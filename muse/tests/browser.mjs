// End-to-end verification of the MuseWE UI (muse/bin/web/index.html) inside a real headless
// Chromium browser, wired to the real Muse Store & MediaService backend via a simulated
// WebView2 host channel. Verifies player, pendant, center/bottom fade mask, search, favorites,
// filtering, switching, quick switcher, properties, custom media/dirs, and config persistence.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { CdpClient } from "../../core/cdp-client.mjs";
import { mimeOf } from "../../core/library.mjs";
import { Store } from "../config.mjs";
import { MediaService } from "../library.mjs";

const MUSE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEB_ROOT = path.join(MUSE_ROOT, "bin", "web");
const DEFAULT_WEBP = path.join(WEB_ROOT, "default-pendant.webp");

function makeTinyPng() {
  // 1x1 solid bright cyan PNG
  return Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64"
  );
}

function createFixtureSteam(root) {
  const ws = path.join(root, "steamapps", "workshop", "content", "431960");

  // 1) Corrupt scene -> degrades to preview image, carries properties & tags
  const dScene = path.join(ws, "4001");
  fs.mkdirSync(dScene, { recursive: true });
  fs.writeFileSync(path.join(dScene, "scene.pkg"), Buffer.from("INVALID_PKG_FOR_FALLBACK"));
  fs.writeFileSync(path.join(dScene, "preview.png"), makeTinyPng());
  fs.writeFileSync(path.join(dScene, "project.json"), JSON.stringify({
    title: "Starfall Valley",
    type: "scene",
    preview: "preview.png",
    tags: ["Anime", "Night"],
    general: {
      properties: {
        speed: { type: "slider", text: "流速", value: 1.0, min: 0.2, max: 3.0, step: 0.1 },
        glow: { type: "bool", text: "辉光", value: true },
        mood: { type: "combo", text: "氛围", value: "calm", options: [{ value: "calm", label: "静谧" }, { value: "vivid", label: "绚丽" }] },
        schemecolor: { type: "color", text: "主色", value: "0.2 0.8 0.6" },
        note: { type: "text", text: "签名", value: "Muse" }
      }
    }
  }));

  // 2) Web wallpaper with properties
  const dWeb = path.join(ws, "4002");
  fs.mkdirSync(dWeb, { recursive: true });
  fs.writeFileSync(path.join(dWeb, "index.html"), `<!doctype html><html><body style="margin:0;background:linear-gradient(135deg,#255c99,#e87a5d);width:100vw;height:100vh">
    <script>
      window.__lastProps = null;
      window.wallpaperPropertyListener = { applyUserProperties(p) { window.__lastProps = p; } };
    </script>
  </body></html>`);
  fs.copyFileSync(DEFAULT_WEBP, path.join(dWeb, "preview.webp"));
  fs.writeFileSync(path.join(dWeb, "project.json"), JSON.stringify({
    title: "Sunset Horizon Web",
    type: "web",
    file: "index.html",
    preview: "preview.webp",
    tags: ["Warm", "Gradient"],
    general: {
      properties: {
        intensity: { type: "slider", text: "强度", value: 50, min: 0, max: 100, step: 5 },
        banner: { type: "text", text: "文字", value: "Default" }
      }
    }
  }));

  // 3) Image wallpaper
  const dImg = path.join(ws, "4003");
  fs.mkdirSync(dImg, { recursive: true });
  fs.copyFileSync(DEFAULT_WEBP, path.join(dImg, "art.webp"));
  fs.writeFileSync(path.join(dImg, "project.json"), JSON.stringify({
    title: "Crystal Garden Image",
    type: "image",
    file: "art.webp",
    preview: "art.webp",
    tags: ["Flora", "Art"]
  }));
}

function startStaticServer() {
  const server = http.createServer((req, res) => {
    const clean = (req.url || "/").split("?")[0].replace(/^\/+/, "") || "index.html";
    const full = path.resolve(WEB_ROOT, clean);
    if (!full.startsWith(WEB_ROOT) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
      res.writeHead(404); res.end(); return;
    }
    res.writeHead(200, { "Content-Type": mimeOf(full) });
    fs.createReadStream(full).pipe(res);
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server)));
}

const browser = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
].find(x => x && fs.existsSync(x));
if (!browser) throw new Error("Set CHROME_PATH to an existing Chrome or Edge executable");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "musewe-browser-"));
const dataDir = path.join(tmp, "data");
const steamDir = path.join(tmp, "steam");
const extraDir = path.join(tmp, "extra-wall");
const profileDir = path.join(tmp, "browser-profile");
createFixtureSteam(steamDir);
fs.mkdirSync(extraDir, { recursive: true });
fs.writeFileSync(path.join(extraDir, "pic.png"), makeTinyPng());
fs.writeFileSync(path.join(extraDir, "project.json"), JSON.stringify({ title: "Extra Folder Wall", type: "image", file: "pic.png", preview: "pic.png" }));

const prevLib = process.env.CODEXWE_STEAM_LIBRARY;
const prevOnly = process.env.CODEXWE_STEAM_ONLY;
process.env.CODEXWE_STEAM_LIBRARY = steamDir;
process.env.CODEXWE_STEAM_ONLY = "1";

const server = await startStaticServer();
const baseUrl = `http://127.0.0.1:${server.address().port}/index.html`;

const proc = spawn(browser, [
  "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
  "--disable-background-networking", "--disable-extensions", "--remote-debugging-port=0",
  "--user-data-dir=" + profileDir, "about:blank"
], { stdio: "ignore", windowsHide: true });
const browserDone = new Promise(resolve => proc.once("exit", resolve));

let client;
let store = new Store(dataDir);
let media = new MediaService(store);
let pendingChooseResult = null;
const hostEvents = [];

async function waitFor(fn, label, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    last = await fn();
    if (last) return last;
    await wait(60);
  }
  throw new Error(`Timed out waiting for: ${label} (last=${JSON.stringify(last)})`);
}

async function deliverToPage(msg, filePath) {
  if (!client || client.closed) return;
  let filePayload = null;
  if (filePath) {
    const bytes = fs.readFileSync(filePath);
    filePayload = {
      name: path.basename(filePath),
      type: mimeOf(filePath),
      b64: bytes.toString("base64")
    };
  }
  try {
    await client.evaluate(`window.__deliverHostMessage(${JSON.stringify(msg)}, ${JSON.stringify(filePayload)})`);
  } catch (err) {
    if (!client.closed) throw err;
  }
}

async function openFreshPage() {
  hostEvents.length = 0;
  await client.send("Page.navigate", { url: baseUrl });
  await waitFor(() => hostEvents.some(e => e.type === "ready"), "Muse ready event", 12000);
  await waitFor(async () => {
    const d = await client.evaluate("window.museDiagnostics?.()");
    return d?.active && d?.pet && d?.count >= 4 ? d : null;
  }, "player active + pendant loaded + library scanned");
}

async function capture(name) {
  if (!process.env.MUSEWE_SCREENSHOTS) return;
  const out = path.resolve(process.env.MUSEWE_SCREENSHOTS);
  fs.mkdirSync(out, { recursive: true });
  const { data } = await client.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(out, name + ".png"), Buffer.from(data, "base64"));
}

try {
  const portFile = path.join(profileDir, "DevToolsActivePort");
  for (let i = 0; i < 150 && !fs.existsSync(portFile); i++) await wait(100);
  const port = Number(fs.readFileSync(portFile, "utf8").split("\n")[0]);
  const targets = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
  const target = targets.find(t => t.type === "page" && t.url === "about:blank");

  client = new CdpClient(target.webSocketDebuggerUrl);
  await client.connect();
  await client.send("Page.enable");
  await client.send("Runtime.enable");
  await client.send("Runtime.addBinding", { name: "__museHostPost" });
  await client.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

  // Inject simulated WebView2 chrome.webview channel before any page script executes
  await client.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `
      (() => {
        const listeners = new Set();
        window.chrome = window.chrome || {};
        window.chrome.webview = {
          postMessage(data) {
            window.__museHostPost(JSON.stringify(data));
          },
          addEventListener(type, fn) {
            if (type === "message") listeners.add(fn);
          },
          removeEventListener(type, fn) {
            if (type === "message") listeners.delete(fn);
          }
        };
        window.__deliverHostMessage = (data, fileInfo) => {
          let additionalObjects = [];
          if (fileInfo) {
            const bin = atob(fileInfo.b64);
            const arr = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
            const blobFile = new File([arr], fileInfo.name, { type: fileInfo.type });
            additionalObjects = [{ getFile: async () => blobFile }];
          }
          for (const fn of [...listeners]) fn({ data, additionalObjects });
        };
      })();
    `
  });

  const pageErrors = [];
  client.on("Runtime.exceptionThrown", e => {
    pageErrors.push(e.exceptionDetails.exception?.description || e.exceptionDetails.text);
  });

  client.on("Runtime.bindingCalled", async ev => {
    if (ev.name !== "__museHostPost") return;
    let msg;
    try { msg = JSON.parse(ev.payload); } catch { return; }
    hostEvents.push(msg);
    if (msg.type === "rpc") {
      try {
        const reply = await media.handle(msg.method, msg.params);
        await deliverToPage({ type: "reply", id: msg.id, ok: true, data: reply.data, file: reply.file ? true : undefined }, reply.file);
      } catch (err) {
        await deliverToPage({ type: "reply", id: msg.id, ok: false, error: String(err.message || err) });
      }
    } else if (msg.type === "choose") {
      try {
        const paths = typeof pendingChooseResult === "function" ? pendingChooseResult(msg.method) : (pendingChooseResult || []);
        const data = media.choose(msg.method, paths);
        await deliverToPage({ type: "reply", id: msg.id, ok: true, data });
      } catch (err) {
        await deliverToPage({ type: "reply", id: msg.id, ok: false, error: String(err.message || err) });
      }
    }
  });

  // 1. Startup: player, pendant, transparent mask & center/bottom fade defaults
  await openFreshPage();
  const initialDiag = await client.evaluate("window.museDiagnostics()");
  assert.equal(initialDiag.active, true);
  assert.equal(initialDiag.mode, "web");
  assert.equal(initialDiag.current, "builtin:tide");
  assert.equal(initialDiag.pet, true);
  assert.equal(initialDiag.centerFade, 0.48);
  assert.equal(initialDiag.bottomFade, 0.55);
  assert.equal(initialDiag.count, 4);

  const maskInfo = await client.evaluate(`(() => {
    const cs = getComputedStyle(document.documentElement);
    const wr = getComputedStyle(document.getElementById("codexwe-wall-root"));
    return {
      strength: cs.getPropertyValue("--strength").trim(),
      center: cs.getPropertyValue("--center").trim(),
      bottom: cs.getPropertyValue("--bottom").trim(),
      softness: cs.getPropertyValue("--softness").trim(),
      opacity: wr.opacity,
      maskImage: wr.maskImage || wr.webkitMaskImage,
      maskComposite: wr.maskComposite || wr.webkitMaskComposite
    };
  })()`);
  assert.equal(Number(maskInfo.opacity).toFixed(2), "0.33");
  assert.match(maskInfo.maskImage, /linear-gradient/i);
  assert.match(maskInfo.maskImage, /linear-gradient.*linear-gradient/i, "must compose horizontal center fade and vertical bottom fade");
  await capture("01-stage-and-pendant");
  console.log("PASS 1. Startup player, pendant & dual-axis fade mask");

  // 2. Open settings by clicking pendant, verify hitBox & modal state
  await client.evaluate(`(() => {
    const charm = document.getElementById("codexwe-pendant-host").shadowRoot.querySelector(".cw-charm");
    charm.dispatchEvent(new PointerEvent("pointerdown", { button: 0, clientX: 500, clientY: 60, pointerId: 1, bubbles: true }));
    charm.dispatchEvent(new PointerEvent("pointerup", { button: 0, clientX: 500, clientY: 60, pointerId: 1, bubbles: true }));
  })()`);
  await waitFor(() => client.evaluate("window.museDiagnostics().panel === true"), "panel opened via pendant");
  assert.ok(hostEvents.some(e => e.type === "hit" && e.modal === true), "host must be notified modal=true");
  await capture("02-settings-library");
  console.log("PASS 2. Pendant click opens settings & updates hit modal");

  // 3. Search (by title, by tag, empty state recovery, and no #cover rebuild flicker!)
  await client.evaluate(`window.__coverNodeBeforeSearch = document.querySelector("#cover > *"); true`);
  await client.evaluate(`(() => {
    const input = document.getElementById("search");
    input.value = "aurora";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  assert.equal(await client.evaluate("document.querySelectorAll('#grid .tile').length"), 0);
  assert.equal(await client.evaluate("document.getElementById('empty').hidden"), false);

  await client.evaluate(`(() => {
    const input = document.getElementById("search");
    input.value = "anime"; // matches tag on Starfall Valley
    input.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  assert.equal(await client.evaluate("document.querySelectorAll('#grid .tile').length"), 1);
  assert.equal(await client.evaluate("document.querySelector('#grid .tile .name').textContent"), "Starfall Valley");
  assert.equal(await client.evaluate("document.querySelector('#cover > *') === window.__coverNodeBeforeSearch"), true,
    "typing in search must not destroy and rebuild #cover");

  // Empty search -> click "显示全部壁纸"
  await client.evaluate(`(() => {
    const input = document.getElementById("search");
    input.value = "nonexistent-xyz";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  assert.equal(await client.evaluate("document.getElementById('empty').hidden"), false);
  await client.evaluate(`document.querySelector('#empty button').click()`);
  assert.equal(await client.evaluate("document.getElementById('search').value"), "");
  assert.equal(await client.evaluate("document.querySelectorAll('#grid .tile').length"), 4);
  console.log("PASS 3. Search by title/tag, empty state reset, zero cover flicker");

  // 4. Filter & Favorites (tile heart <-> aside star sync, favorites filter, unfavorite updates list)
  await client.evaluate(`document.querySelector('#filters [data-kind="web"]').click()`);
  assert.equal(await client.evaluate("document.querySelectorAll('#grid .tile').length"), 2); // builtin tide + Sunset Horizon Web
  await client.evaluate(`document.querySelector('#filters [data-kind="scene"]').click()`);
  assert.equal(await client.evaluate("document.querySelectorAll('#grid .tile').length"), 1);
  await client.evaluate(`document.querySelector('#filters [data-kind="all"]').click()`);

  // Favorite Sunset Horizon Web via tile button, and Starfall Valley via aside star after switching
  await client.evaluate(`(() => {
    const tile = [...document.querySelectorAll('#grid .tile')].find(t => t.querySelector('.name').textContent === 'Sunset Horizon Web');
    tile.querySelector('.favorite').click();
  })()`);
  await waitFor(async () => (await client.evaluate("window.museDiagnostics().favoritesCount")) === 1, "first favorite saved");

  // Click Starfall Valley tile to switch (verifies degraded scene -> preview image playback)
  await client.evaluate(`(() => {
    const tile = [...document.querySelectorAll('#grid .tile')].find(t => t.querySelector('.name').textContent === 'Starfall Valley');
    tile.querySelector('.pick').click();
  })()`);
  await waitFor(async () => {
    const d = await client.evaluate("window.museDiagnostics()");
    return d.mode === "image" && d.active && d.current.startsWith("we:") ? d : null;
  }, "switched to degraded scene preview");
  assert.equal(await client.evaluate("document.getElementById('trackName').textContent"), "Starfall Valley");
  assert.equal(await client.evaluate("document.getElementById('trackInfo').textContent"), "场景预览图");

  // Star current wallpaper via aside #star
  await client.evaluate(`document.getElementById('star').click()`);
  await waitFor(async () => (await client.evaluate("window.museDiagnostics().favoritesCount")) === 2, "second favorite saved");
  assert.equal(await client.evaluate("document.getElementById('star').getAttribute('aria-pressed')"), "true");

  // Switch to favorites filter -> must show exact 2 favorites
  await client.evaluate(`document.querySelector('#filters [data-kind="favorites"]').click()`);
  assert.equal(await client.evaluate("document.querySelectorAll('#grid .tile').length"), 2);
  console.log("PASS 4. Filtering, tile & sidebar favorites sync, degraded scene switch");

  // 5. Wallpaper switching: next / prev (uses favorites pool when >=2), quick switcher, wheel, pause & hide
  const keyBeforeNext = await client.evaluate("window.museDiagnostics().current");
  await client.evaluate(`document.getElementById('next').click()`);
  await waitFor(async () => {
    const d = await client.evaluate("window.museDiagnostics()");
    return d.current !== keyBeforeNext && d.mode === "web" && d.active;
  }, "next switches to other favorite (Sunset Horizon Web)");
  assert.equal(await client.evaluate("document.getElementById('trackName').textContent"), "Sunset Horizon Web");

  // Quick switcher (Ctrl+Alt+Q command)
  await deliverToPage({ type: "command", action: "quick" });
  await waitFor(() => client.evaluate("window.museDiagnostics().quick === true"), "quick switcher opened");
  assert.equal(await client.evaluate("document.querySelectorAll('#grid .tile').length"), 2, "quickPool=favorites shows 2 favorites");
  await capture("03-quick-switcher");
  // Click Starfall Valley in quick switcher -> switches and auto-closes panel
  await client.evaluate(`(() => {
    const tile = [...document.querySelectorAll('#grid .tile')].find(t => t.querySelector('.name').textContent === 'Starfall Valley');
    tile.querySelector('.pick').click();
  })()`);
  await waitFor(() => client.evaluate("window.museDiagnostics().panel === false"), "quick pick closes panel");

  // Hide & restore via command
  await deliverToPage({ type: "command", action: "hide" });
  await waitFor(() => client.evaluate("window.museDiagnostics().hidden === true && !window.museDiagnostics().active"), "hidden active=false");
  await deliverToPage({ type: "command", action: "hide" });
  await waitFor(() => client.evaluate("window.museDiagnostics().hidden === false && window.museDiagnostics().active"), "restored active=true");

  // Blur focus -> pauseOnBlur pauses
  await deliverToPage({ type: "state", visible: true, focused: false, linked: true, hotKeyConflicts: "" });
  await waitFor(() => client.evaluate("window.museDiagnostics().paused === true"), "blur pauses when pauseOnBlur=true");
  await deliverToPage({ type: "state", visible: true, focused: true, linked: true, hotKeyConflicts: "" });
  await waitFor(() => client.evaluate("window.museDiagnostics().paused === false"), "focus resumes");
  console.log("PASS 5. Switching, favorite pool, quick switcher, hide/restore & blur pause");

  // 6. Center fade, bottom fade, look sliders preview state, controls & wallpaper custom properties
  await deliverToPage({ type: "command", action: "open" });
  await waitFor(() => client.evaluate("window.museDiagnostics().panel === true"), "reopened panel");

  // Test slider preview class activates on pointerdown and clears on pointerup
  const previewCycle = await client.evaluate(`(() => {
    const slider = document.querySelector('#controls input[aria-label="正文区淡化"]');
    slider.dispatchEvent(new PointerEvent("pointerdown", { button: 0, pointerId: 2, bubbles: true }));
    const during = document.getElementById("shade").classList.contains("preview");
    slider.value = "0.82";
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    const cssCenter = getComputedStyle(document.documentElement).getPropertyValue("--center").trim();
    slider.dispatchEvent(new Event("change", { bubbles: true }));
    slider.dispatchEvent(new PointerEvent("pointerup", { button: 0, pointerId: 2, bubbles: true }));
    const after = document.getElementById("shade").classList.contains("preview");
    return { during, after, cssCenter };
  })()`);
  assert.equal(previewCycle.during, true, "dragging look slider should enter preview fade");
  assert.equal(previewCycle.after, false, "releasing look slider must exit preview fade");
  assert.equal(Number(previewCycle.cssCenter).toFixed(2), "0.18");

  // Adjust bottomFade, strength, softBlur, dimMode, wallFx
  await client.evaluate(`(() => {
    const setRange = (label, val) => {
      const el = document.querySelector('#controls input[aria-label="' + label + '"]');
      el.value = String(val);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    };
    setRange("壁纸浓度", 0.52);
    setRange("输入区淡化", 0.9);
    setRange("柔焦", 4);
    setRange("亮度", 1.25);
  })()`);
  await waitFor(async () => {
    const d = await client.evaluate("window.museDiagnostics()");
    return Math.abs(d.strength - 0.52) < 0.001 && Math.abs(d.centerFade - 0.82) < 0.001 &&
      Math.abs(d.bottomFade - 0.9) < 0.001 && d.softBlur === 4;
  }, "look fade & blur saved");

  // Edit pet tab & play tab settings
  await client.evaluate(`document.querySelector('#tabs [data-tab="pet"]').click()`);
  await client.evaluate(`(() => {
    const el = document.querySelector('#controls input[aria-label="挂件大小"]');
    el.value = "84";
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  await client.evaluate(`document.querySelector('#tabs [data-tab="play"]').click()`);
  await client.evaluate(`(() => {
    const select = [...document.querySelectorAll('#controls .row')].find(r => r.textContent.includes('切换范围')).querySelector('select');
    select.value = 'all';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);

  // Edit wallpaper custom properties on Starfall Valley & verify persistence + reset
  await client.evaluate(`document.querySelector('#tabs [data-tab="props"]').click()`);
  await client.evaluate(`(() => {
    const speed = document.querySelector('#controls input[aria-label="流速"]');
    speed.value = "2.4";
    speed.dispatchEvent(new Event("change", { bubbles: true }));
    const note = document.querySelector('#controls input[type="text"]');
    note.value = "SavedNote";
    note.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  await waitFor(() => {
    const props = store.load().props;
    const vals = Object.values(props);
    return vals.some(v => v.speed === 2.4 && v.note === "SavedNote");
  }, "wallpaper custom properties persisted");
  console.log("PASS 6. Center/bottom fade, look preview, pet/play controls & custom properties");

  // 7. Custom media choose + removeCustom + extra directory choose + removeDir
  const customImgPath = path.join(extraDir, "pic.png");
  pendingChooseResult = () => [customImgPath];
  await client.evaluate(`document.getElementById('add').click(); document.querySelector('[data-pick="media"]').click();`);
  await waitFor(async () => (await client.evaluate("window.museDiagnostics().current")).startsWith("custom:"), "custom media selected");
  assert.equal(await client.evaluate("document.getElementById('remove').hidden"), false);
  await client.evaluate(`document.getElementById('remove').click()`);
  await waitFor(async () => (await client.evaluate("window.museDiagnostics().current")) === "builtin:tide", "removeCustom reverted to builtin");

  pendingChooseResult = () => [extraDir];
  await client.evaluate(`document.getElementById('add').click(); document.querySelector('[data-pick="directory"]').click();`);
  await waitFor(async () => (await client.evaluate("window.museDiagnostics().count")) === 5, "extra directory rescanned");
  await client.evaluate(`document.getElementById('add').click(); document.getElementById('paths').click();`);
  assert.ok(await client.evaluate("document.querySelector('#controls code').textContent.includes('extra-wall')"));
  await client.evaluate(`document.querySelector('#controls .row button').click()`); // remove directory
  await waitFor(async () => (await client.evaluate("window.museDiagnostics().count")) === 4, "extra directory removed");
  console.log("PASS 7. Custom media add/remove & extra directory add/remove");

  // Switch back to Starfall Valley so we verify non-default current wallpaper across restart
  await client.evaluate(`(() => {
    const tile = [...document.querySelectorAll('#grid .tile')].find(t => t.querySelector('.name').textContent === 'Starfall Valley');
    tile.querySelector('.pick').click();
  })()`);
  await waitFor(async () => (await client.evaluate("window.museDiagnostics().current")).startsWith("we:"), "selected Starfall Valley before restart");

  // 8. Responsive layout screenshots & checks (narrow <=730px, ultra-narrow <=470px)
  await client.send("Emulation.setDeviceMetricsOverride", { width: 640, height: 700, deviceScaleFactor: 1, mobile: false });
  await wait(120);
  await capture("04-narrow-grid");
  await client.evaluate(`document.getElementById('compact').click()`);
  await wait(120);
  assert.equal(await client.evaluate("document.getElementById('shade').classList.contains('details')"), true);
  await capture("05-narrow-details");
  await client.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

  // 9. Full reload with brand-new Store instance reading config.json from disk!
  store = new Store(dataDir);
  media = new MediaService(store);
  await openFreshPage();
  const afterReload = await client.evaluate("window.museDiagnostics()");
  assert.equal(Math.abs(afterReload.strength - 0.52) < 0.001, true, "strength persisted");
  assert.equal(Math.abs(afterReload.centerFade - 0.82) < 0.001, true, "centerFade persisted");
  assert.equal(Math.abs(afterReload.bottomFade - 0.9) < 0.001, true, "bottomFade persisted");
  assert.equal(afterReload.softBlur, 4, "softBlur persisted");
  assert.equal(afterReload.favoritesCount, 2, "favorites persisted");
  assert.ok(afterReload.current.startsWith("we:"), "current wallpaper persisted");

  const reloadedCfg = store.load();
  assert.equal(reloadedCfg.pet.size, 84);
  assert.equal(reloadedCfg.quickPool, "all");
  assert.equal(reloadedCfg.wallFx.brightness, 1.25);
  assert.equal(reloadedCfg.props[afterReload.current].speed, 2.4);
  assert.equal(reloadedCfg.props[afterReload.current].note, "SavedNote");

  // Verify reset look + reset properties buttons work cleanly
  await deliverToPage({ type: "command", action: "open" });
  await waitFor(() => client.evaluate("window.museDiagnostics().panel === true"), "opened panel after reload");
  await client.evaluate(`document.querySelector('#tabs [data-tab="props"]').click()`);
  await client.evaluate(`(() => {
    const btn = [...document.querySelectorAll('#controls button')].find(b => b.textContent === '重置属性');
    btn.click();
  })()`);
  await waitFor(() => Object.keys(store.load().props[afterReload.current] || {}).length === 0, "properties reset");

  await client.evaluate(`document.querySelector('#tabs [data-tab="look"]').click()`);
  await client.evaluate(`document.getElementById('reset').click()`);
  await waitFor(async () => {
    const d = await client.evaluate("window.museDiagnostics()");
    return Math.abs(d.strength - 0.33) < 0.001 && Math.abs(d.centerFade - 0.48) < 0.001 && Math.abs(d.bottomFade - 0.55) < 0.001;
  }, "look reset to defaults");

  // Right-click pendant menu -> "调整壁纸浓度" opens look tab
  await deliverToPage({ type: "command", action: "close" });
  await waitFor(() => client.evaluate("window.museDiagnostics().panel === false"), "panel closed");
  await client.evaluate(`(() => {
    const shadow = document.getElementById("codexwe-pendant-host").shadowRoot;
    const charm = shadow.querySelector(".cw-charm");
    charm.dispatchEvent(new MouseEvent("contextmenu", { clientX: 600, clientY: 80, bubbles: true, cancelable: true }));
    const adjustBtn = [...shadow.querySelectorAll(".cw-menu button")].find(b => b.textContent.includes("调整壁纸浓度"));
    adjustBtn.click();
  })()`);
  await waitFor(() => client.evaluate("window.museDiagnostics().panel === true"), "pendant context menu opened look tab");
  assert.equal(await client.evaluate("document.querySelector('#tabs [data-tab=\"look\"]').classList.contains('selected')"), true);
  console.log("PASS 8. Cross-restart persistence, reset look/props & pendant context menu");

  assert.deepEqual(pageErrors, [], "expected zero uncaught page exceptions");
  console.log("PASS ALL MuseWE browser E2E checks (0 page errors)");
} finally {
  if (client) {
    await client.send("Browser.close").catch(() => {});
    client.close();
  }
  await browserDone;
  await new Promise(resolve => server.close(resolve));
  if (prevLib === undefined) delete process.env.CODEXWE_STEAM_LIBRARY; else process.env.CODEXWE_STEAM_LIBRARY = prevLib;
  if (prevOnly === undefined) delete process.env.CODEXWE_STEAM_ONLY; else process.env.CODEXWE_STEAM_ONLY = prevOnly;
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 });
}
