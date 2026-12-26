#!/usr/bin/env node
import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { VERSION, resolveDataDir, cancelMuseRetries } from "./config.mjs";
import { PAGE_LOOK, adaptSettingsUi, pageLookPatch } from "./payload/page-settings.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const MUSE_PORT = Number(process.env.MUSEWE_PORT || 43328);
export const MUSE_CDP_PORTS = (process.env.MUSEWE_CDP_PORTS || "9235,9236")
  .split(",")
  .map(s => Number(s.trim()))
  .filter(n => Number.isInteger(n) && n > 0 && n < 65536);

const BINDING_NAME = "__codexwe_rpc";
const ALLOWED_COMMANDS = new Set(["open", "settings", "quick", "hide", "pause", "prev", "next", "close"]);

function resolveCoreRoot() {
  const bundled = path.join(__dirname, "bin", "core");
  if (fs.existsSync(path.join(bundled, "cdp-client.mjs"))) return bundled;
  return path.resolve(__dirname, "..", "core");
}

const CORE_ROOT = resolveCoreRoot();
const PAYLOAD_DIR = path.join(CORE_ROOT, "payload");
const MUSE_ADAPTER_PATH = fs.existsSync(path.join(__dirname, "payload", "muse-glass-adapter.js"))
  ? path.join(__dirname, "payload", "muse-glass-adapter.js")
  : path.join(CORE_ROOT, "muse-glass-adapter.js");

const [cdpMod, cfgMod, libMod, smtcMod] = await Promise.all([
  import(pathToFileURL(path.join(CORE_ROOT, "cdp-client.mjs")).href),
  import(pathToFileURL(path.join(CORE_ROOT, "config.mjs")).href),
  import(pathToFileURL(path.join(CORE_ROOT, "library.mjs")).href),
  import(pathToFileURL(path.join(CORE_ROOT, "smtc.mjs")).href)
]);

const { CdpClient } = cdpMod;
const { ConfigStore, DEFAULTS: CORE_DEFAULTS, LOOK_PRESETS } = cfgMod;
const { WallpaperLibrary, VIDEO_EXT, IMAGE_EXT, pickWindowsFiles } = libMod;
const { SmtcService } = smtcMod;

export const MUSE_DEFAULTS = {
  ...CORE_DEFAULTS,
  ...PAGE_LOOK,
  enabled: true,
  autoRelay: false,
  fps: 60,
  pauseOnBlur: true,
  panelOpacity: 0,
  contentOpacity: 0,
  bubbleOpacity: 0,
  dialogOpacity: 0.12,
  floatOpacity: 0.12,
  blur: 0,
  dialogBlur: 0,
  floatBlur: 0,
  overlapBlur: 14,
  dim: 0.22,
  dimMode: "auto",
  textShadow: true,
  textHalo: 0.55,
  textBoost: true,
  themeFollow: true,
  themeStrength: 0.6,
  themeAccent: true,
  glassExclude: ['[class*="status-avatar"]', '[class*="status-avatar"] *'],
  splash: { ...CORE_DEFAULTS.splash, enabled: false }
};

export function isLocalMuseTarget(t, port) {
  if (!t || t.type !== "page" || !t.id || !t.url || !t.webSocketDebuggerUrl) return false;
  let url;
  try { url = new URL(t.url); } catch { return false; }
  const isMuseOrigin = url.protocol === "https:" && /(?:^|\.)muse\.ai$/i.test(url.hostname);
  if (!isMuseOrigin) return false;
  let ws;
  try { ws = new URL(t.webSocketDebuggerUrl); } catch { return false; }
  return ws.protocol === "ws:" &&
    (ws.hostname === "127.0.0.1" || ws.hostname === "localhost") &&
    Number(ws.port) === Number(port) &&
    ws.pathname === `/devtools/page/${t.id}`;
}

export async function discoverMuseTargetsDetailed(ports = MUSE_CDP_PORTS) {
  const hits = [];
  const answered = new Set();
  await Promise.all(ports.map(async (port) => {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1200) });
      if (!res.ok) return;
      answered.add(port);
      const list = await res.json();
      for (const t of list) {
        if (isLocalMuseTarget(t, port)) hits.push({ ...t, port });
      }
    } catch {}
  }));
  return { hits, answered };
}

// The shared store merges only known keys. Extend its in-memory configuration
// once per load; opening an existing installation must not rewrite config.json.
class MusePageStore extends ConfigStore {
  load() {
    if (this._config) return this._config;
    const config = super.load();
    let page = {};
    try {
      page = pageLookPatch(JSON.parse(fs.readFileSync(this.configPath, "utf8").replace(/^\uFEFF/, "")));
    } catch {}
    return Object.assign(config, PAGE_LOOK, page);
  }

  save(patch) {
    const shared = { ...patch };
    for (const k of Object.keys(PAGE_LOOK)) delete shared[k];
    return super.save({ ...shared, ...pageLookPatch(patch) });
  }

  exportLook() {
    return { ...super.exportLook(), ...pageLookPatch(this.load()) };
  }

  async importLook(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("无效的外观配置文件");
    const patch = pageLookPatch(data);
    for (const k of cfgMod.LOOK_KEYS) if (Object.hasOwn(data, k)) patch[k] = data[k];
    if (patch.pet && typeof patch.pet === "object") {
      patch.pet = { ...this.load().pet, ...patch.pet, stamp: Date.now() };
    }
    return this.save(patch);
  }
}

export function createMuseConfigStore(dataDir) {
  const resolvedDir = resolveDataDir(dataDir);
  const cdpDir = path.join(resolvedDir, "cdp");
  const cdpFile = path.join(cdpDir, "config.json");
  const legacyFile = path.join(resolvedDir, "config.json");

  fs.mkdirSync(cdpDir, { recursive: true });
  if (!fs.existsSync(cdpFile)) {
    const seed = structuredClone(MUSE_DEFAULTS);
    // Migrate previously chosen wallpaper / favorites / custom files / dirs / pendant from overlay config if present
    try {
      if (fs.existsSync(legacyFile)) {
        const legacy = JSON.parse(fs.readFileSync(legacyFile, "utf8").replace(/^\uFEFF/, ""));
        if (legacy?.current && legacy.current.kind !== "builtin") seed.current = legacy.current;
        if (Array.isArray(legacy?.favorites)) seed.favorites = legacy.favorites.filter(x => typeof x === "string" && !x.startsWith("builtin:"));
        if (Array.isArray(legacy?.custom)) seed.custom = legacy.custom;
        if (Array.isArray(legacy?.extraDirs)) seed.extraDirs = legacy.extraDirs;
        if (legacy?.props && typeof legacy.props === "object") seed.props = legacy.props;
        if (legacy?.pet && typeof legacy.pet === "object") {
          seed.pet = { ...seed.pet, ...legacy.pet };
        }
      }
    } catch {}
    fs.writeFileSync(cdpFile, JSON.stringify(seed, null, 2), "utf8");
  }
  return new MusePageStore(cdpDir);
}

export function buildMuseClientBundle() {
  const files = [
    "bridge.js",
    "wallpaper-engine.js",
    "glass-engine.js",
    "pet-pendant.js",
    "fx-engine.js",
    "settings-ui.js",
    "bootstrap.js"
  ];
  const parts = [];
  for (const name of files) {
    const full = path.join(PAYLOAD_DIR, name);
    let src = fs.readFileSync(full, "utf8");
    if (name === "settings-ui.js") src = adaptSettingsUi(src);
    parts.push(`\n/* ===== ${name} ===== */\n${src}\n`);
    if (name === "glass-engine.js" && fs.existsSync(MUSE_ADAPTER_PATH)) {
      parts.push(`\n/* ===== muse-glass-adapter.js ===== */\n${fs.readFileSync(MUSE_ADAPTER_PATH, "utf8")}\n`);
    }
  }
  const banner = `window.__CODEXWE_VERSION__ = ${JSON.stringify("muse-" + VERSION)};\nwindow.__CODEXWE_DEFAULTS__ = ${JSON.stringify(MUSE_DEFAULTS)};\nwindow.__CODEXWE_PRESETS__ = ${JSON.stringify(LOOK_PRESETS)};\n`;
  return `(function(){\n"use strict";\ntry { window.__codexwe?.destroy?.(); } catch {}\n${banner}${parts.join("\n")}\n})();`;
}

export class MuseCdpDaemon {
  constructor({
    dataDir,
    daemonPort = MUSE_PORT,
    cdpPorts = MUSE_CDP_PORTS,
    discover = discoverMuseTargetsDetailed
  } = {}) {
    this.rootDataDir = resolveDataDir(dataDir);
    this.configStore = createMuseConfigStore(this.rootDataDir);
    this.library = new WallpaperLibrary(this.configStore);
    this.smtc = new SmtcService();
    this.daemonPort = daemonPort;
    this.cdpPorts = cdpPorts;
    this.discover = discover;
    this.sessions = new Map();
    this.stopping = false;
    this.server = null;
    this.pollTimer = null;
    this.startedAt = Date.now();
    this.logPath = path.join(this.rootDataDir, "daemon.log");
  }

  log(...args) {
    const line = `[${new Date().toISOString()}] [cdp] ${args.map(a => typeof a === "string" ? a : JSON.stringify(a)).join(" ")}\n`;
    try {
      fs.mkdirSync(this.rootDataDir, { recursive: true });
      if (fs.existsSync(this.logPath) && fs.statSync(this.logPath).size > 512 * 1024) {
        const tail = fs.readFileSync(this.logPath, "utf8").slice(-256 * 1024);
        fs.writeFileSync(this.logPath, tail + line, "utf8");
      } else {
        fs.appendFileSync(this.logPath, line, "utf8");
      }
    } catch {}
  }

  actualPort() {
    const addr = this.server?.address();
    return addr && typeof addr === "object" ? addr.port : this.daemonPort;
  }

  async start() {
    this.configStore.load();
    await this._startControlServer();
    this.log(`MuseWE CDP daemon v${VERSION} started on 127.0.0.1:${this.actualPort()} cdpPorts=${JSON.stringify(this.cdpPorts)} pid=${process.pid}`);
    await this.scanAndAttach();
    const scheduleNext = () => {
      const delay = this.sessions.size > 0 ? 4000 : 1200;
      this.pollTimer = setTimeout(async () => {
        try { await this.scanAndAttach(); }
        catch (e) { this.log("poll err", String(e?.message || e)); }
        if (this.server && !this.stopping) scheduleNext();
      }, delay);
      this.pollTimer.unref?.();
    };
    if (!this.stopping) scheduleNext();
  }

  async _startControlServer() {
    this.server = http.createServer(async (req, res) => {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      const sendJson = (code, obj) => {
        res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(JSON.stringify(obj));
      };
      if (url.pathname === "/health") {
        return sendJson(200, { ok: true, app: "musewe", mode: "cdp", version: VERSION, pid: process.pid });
      }
      if (url.pathname === "/status") {
        const lib = await this.library.listPublic(false).catch(() => ({ items: [] }));
        const cfg = this.configStore.load();
        return sendJson(200, {
          ok: true,
          app: "musewe",
          mode: "cdp",
          version: VERSION,
          pid: process.pid,
          port: this.actualPort(),
          cdpPorts: this.cdpPorts,
          uptimeSec: Math.round((Date.now() - this.startedAt) / 1000),
          dataDir: this.configStore.dataDir,
          attached: this.sessions.size > 0,
          attachedTargets: [...this.sessions.values()].map(s => ({
            port: s.port, url: s.url, webwallLoaded: s.webwallLoaded, wallpaper: s.wallpaper || null
          })),
          wallpaperCount: lib.items.length,
          enabled: cfg.enabled,
          current: cfg.current
        });
      }
      if (url.pathname === "/command") {
        const action = url.searchParams.get("action") || "open";
        const result = await this.sendCommand(action);
        return sendJson(result.ok ? 200 : 409, result);
      }
      if (url.pathname === "/attach") {
        await this.scanAndAttach().catch(() => {});
        return sendJson(200, { ok: true, attached: this.sessions.size > 0 });
      }
      if (url.pathname === "/stop") {
        this.stopping = true;
        try { cancelMuseRetries(this.rootDataDir); } catch {}
        sendJson(200, { ok: true, stopping: true });
        setTimeout(() => this.shutdown(true).then(() => process.exit(0)), 50);
        return;
      }
      sendJson(404, { ok: false, error: "not-found" });
    });

    await new Promise((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(this.daemonPort, "127.0.0.1", resolve);
    });
  }

  async sendCommand(action) {
    if (!ALLOWED_COMMANDS.has(action)) return { ok: false, error: "不支持的指令：" + action };
    const sess = [...this.sessions.values()][0];
    if (!sess || sess.client.closed) return { ok: false, error: "Muse 窗口尚未连接（请确认已启用 9235 调试端口并打开 Muse）。" };
    const expr = action === "open" || action === "settings"
      ? "window.__codexwe?.openSettings?.()"
      : action === "quick"
        ? "window.__codexwe?.openQuick?.()"
        : null;
    if (expr) await sess.client.evaluate(expr, { returnByValue: false }).catch(() => {});
    return { ok: true, action };
  }

  async scanAndAttach() {
    const { hits: targets, answered } = await this.discover(this.cdpPorts);
    if (this.stopping) return;
    const activeIds = new Set(targets.map(t => t.id));
    for (const [tid, sess] of [...this.sessions.entries()]) {
      if (sess.client.closed) { sess.client.close(); this.sessions.delete(tid); continue; }
      sess.misses = answered.has(sess.port) && !activeIds.has(tid) ? sess.misses + 1 : 0;
      if (sess.misses >= 2) { sess.client.close(); this.sessions.delete(tid); }
    }
    for (const target of targets) {
      if (this.stopping) return;
      if (this.sessions.has(target.id)) {
        const sess = this.sessions.get(target.id);
        try {
          const state = await this._readPageState(sess);
          sess.probeFailures = 0;
          if (state?.version !== "muse-" + VERSION) await this._injectIntoSession(sess);
          else if (state.initFailed && !sess.retriedInit) {
            sess.retriedInit = true;
            await this._injectIntoSession(sess);
          }
        } catch (err) {
          sess.probeFailures++;
          this.log("probe failed", target.id, String(err?.message || err), `count=${sess.probeFailures}`);
          if (sess.probeFailures >= 2 && this.sessions.get(target.id) === sess) {
            sess.client.close();
            this.sessions.delete(target.id);
          }
        }
        continue;
      }
      await this._attachTarget(target);
    }
  }

  async _readPageState(sess) {
    const state = await sess.client.evaluate("window.__codexwe?.getStatus?.() || null", { timeoutMs: 5000 });
    if (state?.version === "muse-" + VERSION) {
      const { wallActive, mode, loading, visibility, hidden, paused, initFailed, markedGlass } = state;
      sess.wallpaper = { wallActive, mode, loading, visibility, hidden, paused, initFailed, markedGlass };
      if (state.ready) sess.retriedInit = false;
    } else {
      sess.wallpaper = null;
    }
    return state;
  }

  async _attachTarget(target) {
    const client = new CdpClient(target.webSocketDebuggerUrl);
    try {
      await client.connect();
      await client.send("Runtime.enable", {}, 6000);
      await client.send("DOM.enable", {}, 6000);
      await client.send("Runtime.addBinding", { name: BINDING_NAME }, 6000);
      if (this.stopping || client.closed) { client.close(); return; }

      const sess = {
        id: target.id, client, port: target.port, url: target.url,
        webwallLoaded: false, attachedAt: Date.now(), misses: 0, probeFailures: 0
      };
      this.sessions.set(target.id, sess);

      client.on("Runtime.bindingCalled", (params) => {
        if (params.name === BINDING_NAME) {
          this._handleBinding(sess, params.payload).catch(err => this.log("rpc err", String(err?.message || err)));
        }
      });

      client.on("close", () => {
        if (this.sessions.get(target.id) !== sess) return;
        this.sessions.delete(target.id);
        this.log("target closed", target.id);
      });

      const state = await this._readPageState(sess);
      if (this.stopping || client.closed) return;
      if (state?.version === "muse-" + VERSION && state.ready) {
        sess.webwallLoaded = state.mode === "scene";
        this.log("reattached existing plugin", target.id, `port=${target.port}`);
      } else {
        await this._injectIntoSession(sess);
        this.log("attached & injected", target.id, target.url, `port=${target.port}`);
      }
    } catch (err) {
      this.log("attach failed", target.id, String(err?.message || err));
      client.close();
    }
  }

  async _ensureWebWallGL(sess) {
    const has = await sess.client.evaluate("Boolean(window.__codexweWebWallRafWrapped && typeof window.WebWallGL === 'object' && typeof window.WebWallGL.bytesSource === 'function')");
    if (has) { sess.webwallLoaded = true; return true; }
    const vendorPath = path.join(PAYLOAD_DIR, "vendor", "webwallgl.global.min.js");
    if (!fs.existsSync(vendorPath)) return false;
    const code = fs.readFileSync(vendorPath, "utf8");
    const wrapped = `(function(requestAnimationFrame, cancelAnimationFrame){\n${code}\n})(function(cb){ return window.__codexweWallRaf ? window.__codexweWallRaf(cb) : window.requestAnimationFrame(cb); }, function(id){ return window.__codexweWallCancelRaf ? window.__codexweWallCancelRaf(id) : window.cancelAnimationFrame(id); });\nwindow.__codexweWebWallRafWrapped = true;`;
    await sess.client.evaluate(wrapped, { returnByValue: false, timeoutMs: 25000 });
    sess.webwallLoaded = true;
    return true;
  }

  async _injectIntoSession(sess) {
    if (this.stopping || sess.client.closed) return;
    sess.webwallLoaded = false;
    sess.wallpaper = null;
    const bundle = buildMuseClientBundle();
    await sess.client.evaluate(bundle, { returnByValue: false, timeoutMs: 25000 });
  }

  async _dispatchToPage(sess, eventObj) {
    if (sess.client.closed) return;
    await sess.client.evaluate(`window.__codexweOnHost && window.__codexweOnHost(${JSON.stringify(eventObj)})`, { returnByValue: false }).catch(() => {});
  }

  async _broadcastConfig(cfg) {
    for (const sess of this.sessions.values()) {
      await this._dispatchToPage(sess, { type: "config", config: cfg });
    }
  }

  async _handleBinding(sess, rawPayload) {
    let req;
    try { req = JSON.parse(rawPayload); } catch { return; }
    const { id, method, params = {} } = req || {};
    if (!id || !method) return;
    try {
      const result = await this.handleRpc(sess, method, params);
      await sess.client.evaluate(
        `window.__codexweRpcResolve && window.__codexweRpcResolve(${JSON.stringify(id)}, true, ${JSON.stringify(result)})`,
        { returnByValue: false }
      );
    } catch (err) {
      await sess.client.evaluate(
        `window.__codexweRpcResolve && window.__codexweRpcResolve(${JSON.stringify(id)}, false, ${JSON.stringify(String(err?.message || err))})`,
        { returnByValue: false }
      );
    }
  }

  async handleRpc(sess, method, params) {
    switch (method) {
      case "getConfig":
        return this.configStore.load();
      case "saveConfig": {
        const next = await this.configStore.save(params.patch || {});
        await this._broadcastConfig(next);
        return next;
      }
      case "applyPreset": {
        const preset = LOOK_PRESETS[params.name];
        if (!preset) throw new Error(`未知预设: ${params.name}`);
        const next = await this.configStore.save(preset);
        await this._broadcastConfig(next);
        return next;
      }
      case "listLibrary":
        return await this.library.listPublic(!!params.force);
      case "getThumb":
        return { url: await this.library.getThumbDataUrl(params.ref) };
      case "getAssetDataUrl": {
        const filePath = String(params.path || "");
        if (!filePath) return { url: null };
        if (filePath.startsWith("url:data:") || filePath.startsWith("data:")) {
          return { url: filePath.replace(/^url:/, "") };
        }
        let resolved;
        if (path.isAbsolute(filePath)) {
          resolved = filePath;
        } else if (filePath === "core/payload/assets/default-pendant.webp") {
          resolved = path.join(PAYLOAD_DIR, "assets", "default-pendant.webp");
        } else {
          resolved = path.resolve(CORE_ROOT, "..", filePath);
        }
        return { url: await this.library.readFileAsDataUrl(resolved, 6 * 1024 * 1024) };
      }
      case "prepareWallpaper": {
        const item = await this.library.resolveRef(params.ref);
        if (!item) return { ok: false, error: "找不到该壁纸" };

        if (item.kind === "custom" || item.type === "video" || item.type === "image") {
          if (!item.mediaFile || !fs.existsSync(item.mediaFile)) return { ok: false, error: "壁纸文件不存在" };
          await sess.client.setFileInputFiles("#codexwe-file-bridge", [item.mediaFile]);
          return { ok: true, mode: item.type === "image" ? "image" : "video", via: "file-input", title: item.title, id: item.id, kind: item.kind };
        }

        if (item.type === "scene") {
          if (params.previewOnly) {
            if (item.previewPath && fs.existsSync(item.previewPath)) {
              await sess.client.setFileInputFiles("#codexwe-file-bridge", [item.previewPath]);
              return { ok: true, mode: "image", deferredScene: true, id: item.id, kind: item.kind };
            }
            return { ok: true, mode: "deferred", deferredScene: true };
          }
          if (item.scenePkg && fs.existsSync(item.scenePkg)) {
            const loaded = await this._ensureWebWallGL(sess);
            if (loaded) {
              await sess.client.setFileInputFiles("#codexwe-file-bridge", [item.scenePkg]);
              return {
                ok: true, mode: "scene", via: "file-input", title: item.title, id: item.id, kind: item.kind,
                project: item.projectJson, properties: item.properties,
                fallbackThumb: item.previewPath ? await this.library.readFileAsDataUrl(item.previewPath, 3 * 1024 * 1024) : null
              };
            }
          }
          if (item.previewPath && fs.existsSync(item.previewPath)) {
            await sess.client.setFileInputFiles("#codexwe-file-bridge", [item.previewPath]);
            return { ok: true, mode: "image", via: "file-input", degraded: true, title: item.title, id: item.id, kind: item.kind };
          }
          return { ok: false, error: "场景包损坏且无预览图" };
        }

        if (item.type === "web") {
          const srcdoc = await this.library.buildWebSrcdoc(item);
          if (srcdoc) {
            return {
              ok: true, mode: "web", srcdoc, title: item.title, id: item.id, kind: item.kind,
              properties: item.properties,
              fallbackThumb: item.previewPath ? await this.library.readFileAsDataUrl(item.previewPath, 3 * 1024 * 1024) : null
            };
          }
          if (item.previewPath && fs.existsSync(item.previewPath)) {
            await sess.client.setFileInputFiles("#codexwe-file-bridge", [item.previewPath]);
            return { ok: true, mode: "image", via: "file-input", degraded: true, title: item.title, id: item.id, kind: item.kind };
          }
          return { ok: false, error: "无法加载网页壁纸" };
        }
        return { ok: false, error: `不支持的壁纸类型: ${item.type}` };
      }
      case "pickCustomMedia": {
        const files = await pickWindowsFiles({
          title: "选择自定义图片或视频壁纸",
          filter: "图片与视频|*.mp4;*.webm;*.mov;*.m4v;*.png;*.jpg;*.jpeg;*.webp;*.gif;*.avif|所有文件|*.*",
          multi: true
        });
        if (!files.length) return { added: [] };
        const cfg = this.configStore.load();
        const existing = new Map((cfg.custom || []).map(c => [c.path.toLowerCase(), c]));
        const added = [];
        for (const f of files) {
          const ext = path.extname(f).toLowerCase();
          const type = VIDEO_EXT.has(ext) ? "video" : IMAGE_EXT.has(ext) ? "image" : null;
          if (!type) continue;
          const id = crypto.createHash("sha1").update(f.toLowerCase()).digest("hex").slice(0, 16);
          const item = { id, type, path: f, title: path.basename(f, ext) };
          existing.set(f.toLowerCase(), item);
          added.push(item);
        }
        if (added.length) {
          const next = await this.configStore.save({ custom: [...existing.values()], current: { kind: "custom", id: added[0].id } });
          await this._broadcastConfig(next);
        }
        return { added };
      }
      case "pickExtraDir": {
        const dirs = await pickWindowsFiles({ title: "添加额外的 Wallpaper Engine 壁纸目录", folder: true });
        if (!dirs.length) return { dirs: [] };
        const cfg = this.configStore.load();
        const set = new Set(cfg.extraDirs || []);
        for (const d of dirs) set.add(d);
        const next = await this.configStore.save({ extraDirs: [...set] });
        await this._broadcastConfig(next);
        return { dirs };
      }
      case "pickImageFile": {
        const files = await pickWindowsFiles({
          title: params.title || "选择图片文件",
          filter: "图片文件|*.png;*.jpg;*.jpeg;*.webp;*.gif;*.avif|所有文件|*.*",
          multi: false
        });
        if (!files.length) return { file: null, dataUrl: null };
        const file = files[0];
        const dataUrl = await this.library.readFileAsDataUrl(file, 4 * 1024 * 1024);
        return { file, dataUrl };
      }
      case "pickSplashMedia": {
        const files = await pickWindowsFiles({
          title: "选择开屏图片或短视频",
          filter: "图片与视频|*.png;*.jpg;*.jpeg;*.webp;*.gif;*.mp4;*.webm|所有文件|*.*",
          multi: false
        });
        if (!files.length) return { file: null };
        return { file: files[0], isVideo: VIDEO_EXT.has(path.extname(files[0]).toLowerCase()) };
      }
      case "exportLook":
        return { ok: true, data: this.configStore.exportLook() };
      case "importLook": {
        const next = await this.configStore.importLook(params.data);
        await this._broadcastConfig(next);
        return next;
      }
      case "smtcGet":
        return await this.smtc.getNowPlaying();
      case "smtcControl":
        return await this.smtc.control(params.action);
      case "getDiag":
        return {
          version: "muse-" + VERSION,
          daemonPid: process.pid,
          pid: process.pid,
          daemonPort: this.actualPort(),
          cdpPort: sess?.port ?? this.cdpPorts[0],
          dataDir: this.configStore.dataDir,
          attachedCount: this.sessions.size,
          uptimeSec: Math.round((Date.now() - this.startedAt) / 1000)
        };
      default:
        throw new Error(`未知 RPC 方法: ${method}`);
    }
  }

  async shutdown(cleanUi = true) {
    this.stopping = true;
    if (this.pollTimer) { clearTimeout(this.pollTimer); this.pollTimer = null; }
    for (const sess of [...this.sessions.values()]) {
      if (cleanUi && !sess.client.closed) {
        await sess.client.evaluate("window.__codexwe && window.__codexwe.destroy()", { returnByValue: false, timeoutMs: 2500 }).catch(() => {});
      }
      sess.client.close();
    }
    this.sessions.clear();
    if (this.server) {
      await new Promise(r => this.server.close(r));
      this.server = null;
    }
    this.log("MuseWE CDP daemon stopped");
  }
}
