import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { Store, DEFAULTS, DEFAULT_REF, normalize, keyOf } from "../config.mjs";
import { MediaService } from "../library.mjs";
import { MuseDaemon } from "../daemon.mjs";
import { MuseCdpDaemon, isLocalMuseTarget, buildMuseClientBundle } from "../cdp-daemon.mjs";
import { copyMuseRuntime, writeHiddenLauncherVbs } from "../install.mjs";

const MUSE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_WEBP = path.join(MUSE_ROOT, "bin", "web", "default-pendant.webp");

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeFakePkgBuffer(fileCount = 2) {
  const magic = Buffer.from("PKGV0018", "latin1");
  const buf = Buffer.alloc(4 + magic.length + 4 + 32);
  buf.writeInt32LE(magic.length, 0);
  magic.copy(buf, 4);
  buf.writeInt32LE(fileCount, 4 + magic.length);
  return buf;
}

function createFixtureSteam(root) {
  const ws = path.join(root, "steamapps", "workshop", "content", "431960");

  // 1) Valid scene with 5 property types
  const dScene = path.join(ws, "3001");
  fs.mkdirSync(dScene, { recursive: true });
  fs.writeFileSync(path.join(dScene, "scene.pkg"), makeFakePkgBuffer(4));
  fs.copyFileSync(DEFAULT_WEBP, path.join(dScene, "preview.webp"));
  fs.writeFileSync(path.join(dScene, "project.json"), JSON.stringify({
    title: "Aurora Ridge Scene",
    type: "scene",
    preview: "preview.webp",
    tags: ["Nature", "Aurora"],
    general: {
      properties: {
        speed: { type: "slider", text: "Flow Speed", value: 1.2, min: 0.2, max: 3, step: 0.1 },
        glow: { type: "bool", text: "Glow", value: true },
        theme: { type: "combo", text: "Palette", value: "cool", options: [{ value: "cool", label: "Cool" }, { value: "warm", label: "Warm" }] },
        schemecolor: { type: "color", text: "Accent", value: "0.2 0.6 0.9" },
        label: { type: "text", text: "Caption", value: "Muse" }
      }
    }
  }));

  // 2) Corrupt scene with preview fallback
  const dBroken = path.join(ws, "3002");
  fs.mkdirSync(dBroken, { recursive: true });
  fs.writeFileSync(path.join(dBroken, "scene.pkg"), Buffer.from("CORRUPT_HEADER"));
  fs.copyFileSync(DEFAULT_WEBP, path.join(dBroken, "preview.webp"));
  fs.writeFileSync(path.join(dBroken, "project.json"), JSON.stringify({
    title: "Broken Scene Fallback",
    type: "scene",
    preview: "preview.webp",
    tags: ["Fallback"]
  }));

  // 3) Web wallpaper
  const dWeb = path.join(ws, "3003");
  fs.mkdirSync(dWeb, { recursive: true });
  fs.writeFileSync(path.join(dWeb, "style.css"), "body{margin:0;background:#102536;}");
  fs.writeFileSync(path.join(dWeb, "index.html"), '<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body><h1>Muse Web</h1></body></html>');
  fs.copyFileSync(DEFAULT_WEBP, path.join(dWeb, "preview.webp"));
  fs.writeFileSync(path.join(dWeb, "project.json"), JSON.stringify({
    title: "Neon Grid Web",
    type: "web",
    file: "index.html",
    preview: "preview.webp",
    tags: ["Cyber", "Minimal"],
    general: {
      properties: {
        caption: { type: "text", text: "Title", value: "Hello" }
      }
    }
  }));

  // 4) Video wallpaper
  const dVid = path.join(ws, "3004");
  fs.mkdirSync(dVid, { recursive: true });
  fs.writeFileSync(path.join(dVid, "clip.mp4"), Buffer.from("not-a-real-mp4"));
  fs.writeFileSync(path.join(dVid, "project.json"), JSON.stringify({
    title: "Midnight Rain Loop",
    type: "video",
    file: "clip.mp4",
    tags: ["Rain"]
  }));

  // 5) Unsupported project without usable file or preview
  const dBad = path.join(ws, "3005");
  fs.mkdirSync(dBad, { recursive: true });
  fs.writeFileSync(path.join(dBad, "project.json"), JSON.stringify({
    title: "Empty Application",
    type: "application"
  }));
}

test("1. Muse config normalize clamps values, protects security boundary, deduplicates dirs and persists across restarts", () => {
  const dir = makeTmpDir("muse-cfg-");
  try {
    const store = new Store(dir);
    assert.deepEqual(store.load().current, DEFAULT_REF);
    assert.equal(store.load().centerFade, DEFAULTS.centerFade);
    assert.equal(store.load().bottomFade, DEFAULTS.bottomFade);

    // Non-local patches cannot inject arbitrary files, extraDirs, pendant paths, or prototype keys
    const saved = store.save({
      strength: 99,
      centerFade: 0.72,
      bottomFade: 0.85,
      softBlur: -5,
      dim: 0.4,
      dimMode: "lighten",
      fit: "contain",
      transition: "zoom",
      transitionSec: 1.5,
      favorites: ["builtin:tide", "we:0123456789abcdef", "bad:value", "builtin:tide"],
      pet: { xRatio: 0.35, size: 96, cord: 88, image: "C:\\Windows\\evil.png" },
      custom: [{ id: "0123456789abcdef", type: "image", path: "C:\\Windows\\evil.png" }],
      extraDirs: ["C:\\Windows\\System32"],
      props: {
        "we:0123456789abcdef": { speed: 2.5, glow: false, __proto__: "bad", constructor: "bad", long: "x".repeat(600) },
        "invalid:key": { a: 1 }
      }
    }, false);

    assert.equal(saved.strength, 0.7);
    assert.equal(saved.centerFade, 0.72);
    assert.equal(saved.bottomFade, 0.85);
    assert.equal(saved.softBlur, 0);
    assert.equal(saved.dimMode, "lighten");
    assert.deepEqual(saved.favorites, ["builtin:tide", "we:0123456789abcdef"]);
    assert.equal(saved.pet.image, null, "renderer patch must not overwrite pendant path");
    assert.deepEqual(saved.custom, [], "renderer patch must not inject custom files");
    assert.deepEqual(saved.extraDirs, [], "renderer patch must not inject extraDirs");
    assert.deepEqual(saved.props["we:0123456789abcdef"], { speed: 2.5, glow: false });
    assert.equal(saved.props["invalid:key"], undefined);

    // Incremental property updates merge rather than wiping sibling keys; {} resets the wallpaper props
    const mergedProps = store.save({ props: { "we:0123456789abcdef": { note: "keep-speed" } } }, false);
    assert.deepEqual(mergedProps.props["we:0123456789abcdef"], { speed: 2.5, glow: false, note: "keep-speed" });
    const resetProps = store.save({ props: { "we:0123456789abcdef": {} } }, false);
    assert.deepEqual(resetProps.props["we:0123456789abcdef"], {});

    // Local save deduplicates extraDirs case-insensitively on Windows and cleans custom items
    const extraDir = path.join(dir, "MyWalls");
    fs.mkdirSync(extraDir, { recursive: true });
    const localSaved = store.save({
      extraDirs: [extraDir, extraDir.toLowerCase(), extraDir + path.sep],
      custom: [{ id: "fedcba9876543210", type: "image", path: DEFAULT_WEBP, title: "Sample", extraJunk: 123 }]
    }, true);
    assert.equal(localSaved.extraDirs.length, 1);
    assert.equal(localSaved.custom.length, 1);
    assert.equal(localSaved.custom[0].extraJunk, undefined);

    // Reload from disk in a fresh Store instance
    const reloaded = new Store(dir).load();
    assert.equal(reloaded.strength, 0.7);
    assert.equal(reloaded.centerFade, 0.72);
    assert.equal(reloaded.bottomFade, 0.85);
    assert.equal(reloaded.pet.xRatio, 0.35);
    assert.equal(reloaded.pet.size, 96);
    assert.deepEqual(reloaded.favorites, ["builtin:tide", "we:0123456789abcdef"]);
    assert.equal(reloaded.extraDirs.length, 1);

    // Corrupt config must throw an actionable error instead of silently wiping user settings
    fs.writeFileSync(path.join(dir, "config.json"), "{broken json", "utf8");
    assert.throws(() => new Store(dir), /损坏的配置/);

    // Invalid normalize inputs stay safe
    const safe = normalize("not-an-object");
    assert.deepEqual(safe.current, DEFAULT_REF);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("2. Muse MediaService scans fixture library, hides host paths, handles custom media, dirs, pendant and fallback", async () => {
  const dir = makeTmpDir("muse-media-");
  const steam = makeTmpDir("muse-steam-");
  const extra = makeTmpDir("muse-extra-");
  const prevLib = process.env.CODEXWE_STEAM_LIBRARY;
  const prevOnly = process.env.CODEXWE_STEAM_ONLY;
  try {
    createFixtureSteam(steam);
    fs.copyFileSync(DEFAULT_WEBP, path.join(extra, "preview.webp"));
    fs.writeFileSync(path.join(extra, "project.json"), JSON.stringify({ title: "Extra Image", type: "image", file: "preview.webp" }));

    process.env.CODEXWE_STEAM_LIBRARY = steam;
    process.env.CODEXWE_STEAM_ONLY = "1";

    const store = new Store(dir);
    const svc = new MediaService(store);

    const listed = await svc.list(true);
    assert.equal(listed.items[0].kind, "builtin");
    assert.equal(listed.items.length, 6);
    for (const item of listed.items) {
      assert.equal("folder" in item, false, "host Windows paths must not be exposed to renderer");
    }

    const scene = listed.items.find(i => i.title === "Aurora Ridge Scene");
    const broken = listed.items.find(i => i.title === "Broken Scene Fallback");
    const web = listed.items.find(i => i.title === "Neon Grid Web");
    const bad = listed.items.find(i => i.title === "Empty Application");
    assert.equal(scene.supported, true);
    assert.equal(scene.properties.length, 5);
    assert.equal(broken.supported, true);
    assert.equal(bad.supported, false);

    // Prepare scene, degraded scene, web and builtin
    const pBuiltin = await svc.prepare(DEFAULT_REF);
    assert.equal(pBuiltin.data.ok, true);
    assert.equal(pBuiltin.data.mode, "web");
    assert.match(pBuiltin.data.srcdoc, /paintTide/);

    const pScene = await svc.prepare({ kind: scene.kind, id: scene.id });
    assert.equal(pScene.data.mode, "scene");
    assert.ok(pScene.file.endsWith("scene.pkg"));
    assert.ok(pScene.data.fallbackThumb?.startsWith("data:image/webp;base64,"));

    const pBroken = await svc.prepare({ kind: broken.kind, id: broken.id });
    assert.equal(pBroken.data.mode, "image");
    assert.equal(pBroken.data.degraded, true);
    assert.ok(pBroken.file.endsWith("preview.webp"));

    const pWeb = await svc.prepare({ kind: web.kind, id: web.id });
    assert.equal(pWeb.data.mode, "web");
    assert.match(pWeb.data.srcdoc, /#102536/);

    // Thumbnails
    const thumb = await svc.handle("getThumb", { ref: { kind: scene.kind, id: scene.id } });
    assert.ok(thumb.data.url.startsWith("data:image/webp;base64,"));

    // Add custom image, favorite it, then remove it (must revert current to builtin and clean favorites)
    const added = svc.choose("media", [DEFAULT_WEBP]);
    assert.equal(added.config.custom.length, 1);
    const customRef = added.config.current;
    assert.equal(customRef.kind, "custom");
    await svc.handle("saveConfig", { patch: { favorites: [keyOf(customRef), "builtin:tide"] } });
    const removed = await svc.handle("removeCustom", { ref: customRef });
    assert.deepEqual(removed.data.current, DEFAULT_REF);
    assert.deepEqual(removed.data.custom, []);
    assert.deepEqual(removed.data.favorites, ["builtin:tide"]);

    // Add & reset custom pendant (and disallow arbitrary asset paths)
    const petAdded = svc.choose("pendant", [DEFAULT_WEBP]);
    assert.equal(petAdded.config.pet.image, path.normalize(DEFAULT_WEBP));
    const allowedAsset = await svc.handle("getAssetDataUrl", { path: petAdded.config.pet.image });
    assert.ok(allowedAsset.data.url.startsWith("data:image/webp;base64,"));
    const blockedAsset = await svc.handle("getAssetDataUrl", { path: path.join(steam, "steamapps/workshop/content/431960/3001/preview.webp") });
    assert.equal(blockedAsset.data.url, null);
    const petReset = await svc.handle("resetPendant");
    assert.equal(petReset.data.pet.image, null);

    // Extra directory add & remove
    const dirAdded = svc.choose("directory", [extra]);
    assert.equal(dirAdded.rescan, true);
    const withExtra = await svc.list(true);
    assert.ok(withExtra.items.some(i => i.title === "Extra Image"));
    await svc.handle("removeDir", { dir: extra });
    const afterRemove = await svc.list(true);
    assert.equal(afterRemove.items.some(i => i.title === "Extra Image"), false);
  } finally {
    if (prevLib === undefined) delete process.env.CODEXWE_STEAM_LIBRARY; else process.env.CODEXWE_STEAM_LIBRARY = prevLib;
    if (prevOnly === undefined) delete process.env.CODEXWE_STEAM_ONLY; else process.env.CODEXWE_STEAM_ONLY = prevOnly;
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(steam, { recursive: true, force: true });
    fs.rmSync(extra, { recursive: true, force: true });
  }
});

test("3. MuseDaemon attaches to Muse, serves HTTP controls, backs off repeated crashes, and shuts down cleanly", async () => {
  const dir = makeTmpDir("muse-daemon-");
  let fakeNow = 1_700_000_000_000;
  let museInfo = { appId: "Facebook.Muse_8xx8rvfyw5nnt!App", version: "1.0.0.0", executable: "C:\\Fake\\Muse.Root.exe", pid: 0, launched: false };
  const createdSessions = [];
  const commands = [];

  class FakeSession extends EventEmitter {
    constructor(opts) {
      super();
      this.opts = opts;
      this.status = { ready: false, linked: false, visible: false, playing: false, count: 0 };
      this.stopped = false;
      createdSessions.push(this);
    }
    start() {}
    send(msg) { commands.push(msg); }
    stop() {
      if (this.stopped) return;
      this.stopped = true;
      setImmediate(() => this.emit("closed", 0));
    }
  }

  const daemon = new MuseDaemon({
    dataDir: dir,
    port: 0,
    pollMs: 0,
    retryDelays: [5000, 15000],
    now: () => fakeNow,
    queryTarget: async () => museInfo,
    createSession: opts => new FakeSession(opts)
  });

  try {
    await daemon.start();
    const base = `http://127.0.0.1:${daemon.actualPort()}`;

    const health = await (await fetch(base + "/health")).json();
    assert.equal(health.ok, true);
    assert.equal(health.app, "musewe");

    // No Muse running yet
    let st = await (await fetch(base + "/status")).json();
    assert.equal(st.attached, false);
    const cmdBefore = await fetch(base + "/command?action=open");
    assert.equal(cmdBefore.status, 409);

    // Muse starts -> daemon attaches
    museInfo = { ...museInfo, pid: 4242 };
    await daemon.poll();
    assert.equal(createdSessions.length, 1);
    const s1 = createdSessions[0];
    s1.status = { ready: true, linked: true, visible: true, playing: true, count: 12 };
    s1.emit("ready");

    st = await (await fetch(base + "/status")).json();
    assert.equal(st.attached, true);
    assert.equal(st.wallpaperCount, 12);

    // Forward open command & reject unknown command
    const okCmd = await (await fetch(base + "/command?action=open")).json();
    assert.equal(okCmd.ok, true);
    assert.deepEqual(commands.at(-1), { type: "command", action: "open" });
    const badCmd = await fetch(base + "/command?action=destroy-all");
    assert.equal(badCmd.status, 409);

    // Normal Muse exit (code 0 after ready) -> stays idle without error or backoff
    s1.emit("closed", 0);
    assert.equal(daemon.session, null);
    assert.equal(daemon.retryState.exhausted, false);

    // Repeated abnormal crashes on the same PID trigger backoff and eventually stop retrying
    museInfo = { ...museInfo, pid: 5555 };
    await daemon.poll();
    assert.equal(createdSessions.length, 2);
    createdSessions[1].emit("failure", "WebView2 crashed");
    createdSessions[1].emit("closed", 1);

    // Before backoff expires -> must NOT spawn again
    fakeNow += 2000;
    await daemon.poll();
    assert.equal(createdSessions.length, 2);

    // After first backoff (5s) -> retry #1
    fakeNow += 4000;
    await daemon.poll();
    assert.equal(createdSessions.length, 3);
    createdSessions[2].emit("closed", 1);

    // After second backoff (15s) -> retry #2
    fakeNow += 16000;
    await daemon.poll();
    assert.equal(createdSessions.length, 4);
    createdSessions[3].emit("closed", 1);

    // Exhausted for PID 5555 -> even after long wait, does not loop
    assert.equal(daemon.retryState.exhausted, true);
    fakeNow += 120000;
    await daemon.poll();
    assert.equal(createdSessions.length, 4);

    // New Muse PID resets retry state and attaches again
    museInfo = { ...museInfo, pid: 6666 };
    await daemon.poll();
    assert.equal(createdSessions.length, 5);

    // Shutdown cleanly closes active overlay session
    await daemon.shutdown();
    assert.equal(createdSessions[4].stopped, true);
  } finally {
    await daemon.shutdown().catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("4. Muse runtime deployment skips .build/tests and writes UTF-16LE launcher VBS", () => {
  const dst = makeTmpDir("muse-deploy-");
  try {
    copyMuseRuntime(MUSE_ROOT, dst);
    assert.equal(fs.existsSync(path.join(dst, "bin", "MuseWE.exe")), true);
    assert.equal(fs.existsSync(path.join(dst, "bin", "web", "index.html")), true);
    assert.equal(fs.existsSync(path.join(dst, "daemon.mjs")), true);
    assert.equal(fs.existsSync(path.join(dst, "activate.ps1")), true);
    assert.equal(fs.existsSync(path.join(dst, "start.cmd")), true);
    assert.equal(fs.existsSync(path.join(dst, ".build")), false, "must not copy 9MB webview2.nupkg cache");
    assert.equal(fs.existsSync(path.join(dst, "tests")), false, "must not copy test files");

    const vbs = writeHiddenLauncherVbs(dst, "C:\\Program Files\\nodejs\\node.exe");
    const raw = fs.readFileSync(vbs);
    assert.equal(raw[0] === 0xff && raw[1] === 0xfe, true, "VBS must be UTF-16LE with BOM");
    const text = raw.subarray(2).toString("utf16le");
    assert.match(text, /Const pinnedNode = "C:\\Program Files\\nodejs\\node\.exe"/);
    assert.match(text, /muse-stop\.token/);
  } finally {
    fs.rmSync(dst, { recursive: true, force: true });
  }
});

test("5. Muse PowerShell scripts carry UTF-8 BOM, pass PS 5.1 AST check, and bin/web stays synced with ui/", () => {
  if (process.platform === "win32") {
    for (const rel of ["activate.ps1", "build.ps1", "scripts/launcher.ps1", "scripts/stop.ps1", "scripts/create-shortcut.ps1"]) {
      const full = path.join(MUSE_ROOT, rel);
      const bytes = fs.readFileSync(full);
      assert.equal(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf, true, `muse/${rel} must have UTF-8 BOM`);
      const errors = execFileSync("powershell.exe", [
        "-NoProfile", "-Command",
        `$e=$null; [void][System.Management.Automation.Language.Parser]::ParseFile('${full.replace(/'/g, "''")}', [ref]$null, [ref]$e); Write-Output $e.Count`
      ], { encoding: "utf8" }).trim();
      assert.equal(errors, "0", `muse/${rel} must have zero PowerShell syntax errors`);
    }
  }

  for (const name of fs.readdirSync(path.join(MUSE_ROOT, "ui"))) {
    const src = fs.readFileSync(path.join(MUSE_ROOT, "ui", name));
    const built = fs.readFileSync(path.join(MUSE_ROOT, "bin", "web", name));
    assert.deepEqual(built, src, `muse/bin/web/${name} must match muse/ui/${name}`);
  }
});

test("6. Read-only scan of real Steam Wallpaper Engine library through Muse MediaService", async () => {
  const dir = makeTmpDir("muse-realscan-");
  try {
    const svc = new MediaService(new Store(dir));
    const pub = await svc.list(true);
    assert.ok(Array.isArray(pub.items) && pub.items.length >= 1);
    assert.equal(pub.items[0].kind, "builtin");
    console.log(`[muse-offline-test] Real scan returned ${pub.items.length} items (incl. builtin tide)`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("7. MuseCdpDaemon targets only local muse.ai pages, builds valid bundle with avatar glass exclusion, and migrates overlay wallpaper", async () => {
  const dir = makeTmpDir("muse-cdp-");
  try {
    assert.equal(isLocalMuseTarget({
      id: "T1", type: "page", url: "https://muse.ai/",
      webSocketDebuggerUrl: "ws://127.0.0.1:9235/devtools/page/T1"
    }, 9235), true);
    assert.equal(isLocalMuseTarget({
      id: "T2", type: "page", url: "about:blank",
      webSocketDebuggerUrl: "ws://127.0.0.1:9235/devtools/page/T2"
    }, 9235), false);
    assert.equal(isLocalMuseTarget({
      id: "T3", type: "page", url: "https://example.com/",
      webSocketDebuggerUrl: "ws://127.0.0.1:9235/devtools/page/T3"
    }, 9235), false);
    assert.equal(isLocalMuseTarget({
      id: "T4", type: "page", url: "https://muse.ai/",
      webSocketDebuggerUrl: "ws://evil.example:9235/devtools/page/T4"
    }, 9235), false);

    // Client bundle must compile cleanly and include Muse glass adapter + Muse branding + avatar exclusion
    const bundle = buildMuseClientBundle();
    const vm = await import("node:vm");
    new vm.Script(bundle, { filename: "muse-client-bundle.js" });
    assert.match(bundle, /MuseWE 壁纸设置/);
    assert.match(bundle, /musewe-glass-adapter-style/);
    assert.match(bundle, /status-avatar/);

    // Seed legacy overlay config.json -> MuseCdpDaemon must migrate current wallpaper while keeping transparent glass defaults
    fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({
      current: { kind: "we", id: "43d9f3a87c7eda91" },
      favorites: ["we:43d9f3a87c7eda91", "builtin:tide"]
    }), "utf8");

    const daemon = new MuseCdpDaemon({
      dataDir: dir,
      daemonPort: 0,
      cdpPorts: [9235],
      discover: async () => ({ hits: [], answered: new Set() })
    });
    try {
      await daemon.start();
      const base = `http://127.0.0.1:${daemon.actualPort()}`;
      const health = await (await fetch(base + "/health")).json();
      assert.equal(health.ok, true);
      assert.equal(health.app, "musewe");
      assert.equal(health.mode, "cdp");

      const status = await (await fetch(base + "/status")).json();
      assert.deepEqual(status.current, { kind: "we", id: "43d9f3a87c7eda91" });
      const cfg = daemon.configStore.load();
      assert.equal(cfg.panelOpacity, 0);
      assert.equal(cfg.contentOpacity, 0);
      assert.equal(cfg.bubbleOpacity, 0);
      assert.deepEqual(cfg.favorites, ["we:43d9f3a87c7eda91"]);
      assert.ok(cfg.glassExclude.includes('[class*="status-avatar"]'));
    } finally {
      await daemon.shutdown(false);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
