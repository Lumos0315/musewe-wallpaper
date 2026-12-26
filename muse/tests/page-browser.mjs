// Run the real page-mode bundle against an isolated, synthetic Hatch document.
// No installed user profile, active Muse socket, chat content or wallpaper is used.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { CdpClient } from "../../core/cdp-client.mjs";
import { MUSE_DEFAULTS, buildMuseClientBundle } from "../cdp-daemon.mjs";

const exe = [process.env.CHROME_PATH, "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(p => p && fs.existsSync(p));
if (!exe) throw new Error("Set CHROME_PATH to Chrome or Edge");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "musewe-page-"));
const browser = spawn(exe, [
  "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
  "--disable-background-networking", "--disable-extensions", "--remote-debugging-port=0",
  "--user-data-dir=" + temp, "about:blank"
], { stdio: "ignore", windowsHide: true });
const exited = new Promise(r => browser.once("exit", r));
let client;
const ev = expr => client.evaluate(expr, { awaitPromise: true });
async function until(predicate, name, timeout = 7000) {
  const end = Date.now() + timeout;
  do {
    if (await predicate()) return;
    await wait(60);
  } while (Date.now() < end);
  throw new Error("Timed out waiting for " + name);
}

async function capture(file) {
  if (!process.env.MUSEWE_PAGE_SHOTS) return;
  const dir = fileURLToPath(new URL("../.build/page-check/", import.meta.url));
  fs.mkdirSync(dir, { recursive: true });
  const { data } = await client.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(dir, file + ".png"), Buffer.from(data, "base64"));
}

try {
  const portFile = path.join(temp, "DevToolsActivePort");
  await until(() => fs.existsSync(portFile), "temporary browser", 14000);
  const port = Number(fs.readFileSync(portFile, "utf8").split("\n")[0]);
  const pages = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
  const { webSocketDebuggerUrl } = pages.find(t => t.type === "page" && t.url === "about:blank");
  client = new CdpClient(webSocketDebuggerUrl);
  await client.connect();
  await client.send("Page.enable");
  await client.send("Emulation.setDeviceMetricsOverride", { width: 1186, height: 760, deviceScaleFactor: 1, mobile: false });
  const { frameTree } = await client.send("Page.getFrameTree");
  const html = fs.readFileSync(new URL("./page-fixture.html", import.meta.url), "utf8");
  await client.send("Page.setDocumentContent", { frameId: frameTree.frame.id, html });
  const fixture = { ...MUSE_DEFAULTS, current: { kind: "we", id: "test" },
    favorites: ["we:test"], pet: { ...MUSE_DEFAULTS.pet, enabled: false }, jumpBtns: false };
  await ev("window.config=" + JSON.stringify(fixture));
  await ev(buildMuseClientBundle());
  await until(() => ev("window.__codexwe?.getStatus().ready"), "renderer startup");
  assert.equal(await ev("window.__codexwe.getStatus().wallActive"), true);
  await ev(`
    window.q = selector => document.querySelector(selector);
    window.css = selector => getComputedStyle(q(selector));
    window.alpha = selector => {
      const bg = css(selector).backgroundColor;
      return bg.startsWith("rgba") ? Number(bg.split(",").pop().replace(")", "")) : 1;
    };
    window.reading = () => ({
      chat: alpha("[data-hatch-chat-content]"),
      tasks: alpha("[data-hatch-status-panel-card] .overflow-y-auto"),
      input: css("[data-hatch-composer-chrome]").backgroundImage,
      hint: css("[data-hatch-composer-placeholder-label]").color,
      avatar: [css("[data-hatch-status-sidebar-avatar]").filter,css("[data-hatch-status-sidebar-avatar]").backdropFilter],
      control: getComputedStyle(document.documentElement).getPropertyValue('--cw-alpha')
    });
    window.panels = () => ({
      search: alpha("[data-testid=hatch-quick-search-frame]"),
      menu: alpha("[role=menu]"),
      lower: alpha("[role=listbox]"),
      filters: ["[data-testid=hatch-quick-search-frame]","[role=menu]","[role=listbox]","[data-slot=command]"].map(s=>css(s).backdropFilter)
    });
    window.mountMenus = () => document.body.append(q('#portals').content.cloneNode(true));
    window.unmountMenus = () => document.querySelectorAll("[data-radix-popper-content-wrapper]").forEach(e=>e.remove());
    true;
  `);
  const checkReading = async () => {
    const state = await ev("reading()");
    assert.equal(state.chat, 0.4);
    assert.equal(state.tasks, 0.46);
    assert.match(state.input, /0\.52/);
    assert.match(state.hint, /255, 255, 255, 0\.96/);
    assert.deepEqual(state.avatar, ["none","none"]);
    assert.equal(state.control, "0");
  };
  const checkMenus = async () => {
    const popup = await ev("panels()");
    assert.ok(popup.search > 0.8 && popup.search < 0.9, JSON.stringify(popup));
    assert.equal(popup.search, popup.menu);
    assert.equal(popup.lower, 0);
    assert.equal(await ev("css('[role=option] small').textShadow"), "none");
    assert.equal(await ev("css('[role=menuitem]').webkitTextStrokeWidth"), "0px");
    assert.deepEqual(popup.filters, ["blur(14px) saturate(1.18)", "blur(14px) saturate(1.18)", "none", "none"]);
  };
  await checkReading();
  await capture("reading");
  await ev("mountMenus()");
  await checkMenus();
  await wait(3800); // palette refresh, the shared MutationObserver and its 3.5 s rescan
  await checkMenus();
  await checkReading();
  await capture("menus");
  console.log("PASS   Chat, task list, composer, avatar, new portals and periodic glass rescan");

  await ev("document.documentElement.className='light'");
  assert.match(await ev("css('[role=menu]').backgroundColor"), /249, 250, 252/);
  assert.match(await ev("reading().hint"), /20, 24, 32/);
  await ev("document.documentElement.className='dark';updateFixture({lowSpec:true})");
  const low = await ev("panels()");
  assert.ok(low.search >= 0.96 && low.menu >= 0.96);
  assert.deepEqual(low.filters, ["none","none","none","none"]);
  await ev("updateFixture({lowSpec:false,musePopupShield:false})");
  assert.equal(await ev("panels().menu"), 0.12);
  assert.equal(await ev("panels().search"), 0.12);
  await ev("updateFixture({musePopupShield:true});unmountMenus();mountMenus()");
  await checkMenus();
  await ev("unmountMenus()");
  console.log("PASS   Theme changes, low-spec fallback and unshielded opacity");

  // Exercise both live DOM panes and named view-transition snapshots.
  await ev(`
    window.chat = q('[data-hatch-pane-frame="chat"]');
    window.route = q('[data-hatch-pane-frame="route-panel"]');
    chat.removeAttribute("data-hatch-vt-pane");
    chat.setAttribute("aria-hidden","true");
    chat.inert = true;
    q("[data-hatch-chat-content]").classList.add("pointer-events-none","opacity-0");
    route.className = "";
    route.innerHTML = '<div data-hatch-vt-pane="route-panel">目标</div>';
    true;
  `);
  assert.deepEqual(await ev("[chat,chat.firstElementChild,route].map(e=>getComputedStyle(e).opacity)"), ["0","0","1"]);
  await ev(`
    chat.setAttribute("data-hatch-vt-pane","chat");
    chat.removeAttribute("aria-hidden");
    chat.inert = false;
    q("[data-hatch-chat-content]").className = "";
    route.classList.add("pointer-events-none");
    route.replaceChildren();
    true;
  `);
  assert.deepEqual(await ev("[chat,route].map(e=>getComputedStyle(e).opacity)"), ["1","0"]);
  const vt = await ev(`(async () => {
    if (!document.startViewTransition) return null;
    route.classList.remove('pointer-events-none');
    route.style.viewTransitionName="hatch-route-panel";
    route.textContent="目标";
    const change = document.startViewTransition(() => {route.textContent="动态"});
    await change.ready;
    const old = getComputedStyle(document.documentElement,"::view-transition-old(hatch-route-panel)").opacity;
    await change.finished;
    route.style.viewTransitionName="";
    return [old, route.textContent, getComputedStyle(route).opacity];
  })()`);
  if (vt) assert.deepEqual(vt, ["0","动态","1"]);
  await ev("route.textContent='';route.classList.add('pointer-events-none');updateFixture({museRouteGuard:false})");
  assert.equal(await ev("getComputedStyle(route).opacity"), "1");
  console.log("PASS   Outgoing pane, restored pane and snapshot", vt || "unsupported");

  await ev("window.__codexwe.openSettings()");
  await ev(`
    window.ui = q("#codexwe-settings-host").shadowRoot;
    window.ctrl = k => ui.querySelector('[data-k="'+k+'"]');
    ui.querySelector('[data-tab="look"]').click();
    ui.getElementById("sq").value = "淡化";
    ui.getElementById("sq").dispatchEvent(new Event("input"));
    true;
  `);
  assert.doesNotMatch(await ev("ui.querySelector('.panel').textContent"), /Codex|自动接力/);
  assert.deepEqual(await ev(`[...ui.querySelectorAll("#tab-look .row")].filter(r => r.getBoundingClientRect().height).map(r=>r.querySelector('label').textContent)`),
    ["聊天区淡化","任务区淡化","输入区淡化"]);
  await wait(250);
  await capture("settings-search");
  assert.equal(await ev("ui.querySelectorAll('#tab-look h4:not([hidden])').length"), 1);
  const fast = await ev(`(() => {
    for (const [key,value] of [["museChatFade",0.28],["museTaskFade",0],["museInputFade",0.61]]) {
      ctrl(key).value=value;
      ctrl(key).dispatchEvent(new Event("input",{bubbles:true}));
    }
    return reading();
  })()`);
  assert.equal(fast.chat, 0.28);
  assert.equal(fast.tasks, 0);
  assert.match(fast.input, /0\.61/);
  await wait(250);
  assert.deepEqual(await ev("patches"), [{museChatFade:0.28,museTaskFade:0,museInputFade:0.61}]);
  assert.deepEqual(await ev("[config.current,config.favorites,config.floatOpacity,config.panelOpacity,config.blur]"),
    [fixture.current,fixture.favorites,0.12,0,0]);
  await ev("ui.querySelector('[data-tab=about]').click()");
  assert.equal(await ev("ui.querySelectorAll('#tab-look h4[hidden]').length"), 0);
  assert.equal(await ev("ui.querySelector('#sq').value"), "");
  await until(() => ev("ui.getElementById('diaginfo').textContent.includes('9235')"), "about diagnostic");
  assert.doesNotMatch(await ev("ui.getElementById('diaginfo').textContent"), /undefined/);
  console.log("PASS   Settings search, branding, slider live preview, batch save and diagnostic");
  await ev("updateFixture({glass:false})");
  assert.equal(await ev("q('#musewe-glass-adapter-style').textContent"), "");
  await ev("updateFixture({glass:true})");
  assert.equal(await ev("reading().chat"), 0.28);
  const hideKey = "window.dispatchEvent(new KeyboardEvent('keydown',{ctrlKey:true,altKey:true,key:'h',code:'KeyH'}))";
  await ev(hideKey);
  assert.equal(await ev("document.documentElement.hasAttribute('data-codexwe-on')"), false);
  await ev(hideKey);
  assert.equal(await ev("reading().chat"), 0.28);
  await ev("window.__codexwe.destroy()");
  assert.equal(await ev("!!q('#musewe-glass-adapter-style, [data-codexwe-glass], [data-codexwe-on]')"), false);
  console.log("PASS   Glass toggle, hide/restore and clean teardown");
} finally {
  if (client) {
    await client.send("Browser.close").catch(() => {});
    client.close();
  } else browser.kill();
  await exited;
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 });
}
