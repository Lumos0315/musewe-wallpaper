import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";

const SUPPORTED = new Set(["scene", "video", "web"]);

export const MIME = {
  ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif", ".bmp": "image/bmp",
  ".ico": "image/x-icon", ".apng": "image/apng",
  ".mp4": "video/mp4", ".m4v": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".mkv": "video/x-matroska",
  ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav", ".m4a": "audio/mp4",
  ".ttf": "font/ttf", ".otf": "font/otf", ".woff": "font/woff", ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8"
};

export const VIDEO_EXT = new Set([".mp4", ".m4v", ".webm", ".mov", ".mkv"]);
export const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".bmp", ".apng"]);

export function mimeOf(p) {
  return MIME[path.extname(String(p || "")).toLowerCase()] || "application/octet-stream";
}

export function idFor(dir) {
  return crypto.createHash("sha1").update(String(dir).toLowerCase()).digest("hex").slice(0, 16);
}

export function insideDir(root, rel) {
  if (!rel || typeof rel !== "string") return null;
  const r = path.resolve(root);
  const full = path.resolve(r, rel.replace(/^[\\/]+/, ""));
  if (full !== r && !full.toLowerCase().startsWith(r.toLowerCase() + path.sep)) return null;
  return full;
}

async function exists(p) {
  try { await fsp.access(p); return true; } catch { return false; }
}

function regQuery(key, name) {
  return new Promise((resolve) => {
    if (process.platform !== "win32") return resolve(null);
    execFile("reg", ["query", key, "/v", name], { windowsHide: true, timeout: 4000 }, (err, stdout) => {
      if (err || !stdout) return resolve(null);
      const m = String(stdout).match(new RegExp(name + "\\s+REG_\\w+\\s+(.+)", "i"));
      resolve(m ? m[1].trim() : null);
    });
  });
}

function probeDrivesForSteam() {
  const out = [];
  if (process.platform !== "win32") return out;
  for (const ch of "CDEFGHIJKLMNOPQRSTUVWXYZ") {
    const drive = ch + ":\\";
    if (!fs.existsSync(drive)) continue;
    for (const rel of ["Steam", "steam", "Program Files (x86)\\Steam", "Program Files\\Steam", "Games\\Steam"]) {
      const cand = path.join(drive, rel);
      if (fs.existsSync(path.join(cand, "steamapps"))) out.push(cand);
    }
  }
  return out;
}

export async function steamLibraries() {
  const roots = new Set();
  if (process.env.CODEXWE_STEAM_LIBRARY) {
    roots.add(path.normalize(process.env.CODEXWE_STEAM_LIBRARY));
    if (process.env.CODEXWE_STEAM_ONLY === "1") return [...roots];
  }
  const candidates = [
    await regQuery("HKCU\\Software\\Valve\\Steam", "SteamPath"),
    await regQuery("HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam", "InstallPath"),
    await regQuery("HKLM\\SOFTWARE\\Valve\\Steam", "InstallPath"),
    ...probeDrivesForSteam()
  ].filter(Boolean).map(p => path.normalize(p.replace(/\//g, "\\")));

  for (const c of candidates) {
    if (!(await exists(c))) continue;
    roots.add(c);
    try {
      const vdf = await fsp.readFile(path.join(c, "steamapps", "libraryfolders.vdf"), "utf8");
      for (const m of vdf.matchAll(/"path"\s+"([^"]+)"/g)) {
        roots.add(path.normalize(m[1].replace(/\\\\/g, "\\")));
      }
    } catch {}
  }

  const seen = new Map();
  for (const r of roots) seen.set(r.toLowerCase(), r);
  return [...seen.values()];
}

export async function findWePaths() {
  const libs = await steamLibraries();
  const workshop = [];
  const installs = [];
  let assets = null;
  for (const lib of libs) {
    const ws = path.join(lib, "steamapps", "workshop", "content", "431960");
    if (await exists(ws)) workshop.push(ws);
    const inst = path.join(lib, "steamapps", "common", "wallpaper_engine");
    if (await exists(inst)) {
      installs.push(inst);
      if (!assets && await exists(path.join(inst, "assets"))) assets = path.join(inst, "assets");
    }
  }
  return { libs, workshop, installs, assets };
}

export async function readProjectJson(dir) {
  try {
    let txt = await fsp.readFile(path.join(dir, "project.json"), "utf8");
    if (txt.charCodeAt(0) === 0xfeff) txt = txt.slice(1);
    return JSON.parse(txt);
  } catch {
    return null;
  }
}

export function isScenePkgUsable(pkgPath) {
  let fd = null;
  try {
    const st = fs.statSync(pkgPath);
    if (!st.isFile() || st.size < 12) return false;
    fd = fs.openSync(pkgPath, "r");
    const buf = Buffer.alloc(Math.min(256, st.size));
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    if (n < 12) return false;
    const magicLen = buf.readInt32LE(0);
    if (magicLen <= 0 || magicLen > 32 || 4 + magicLen + 4 > n) return false;
    const magic = buf.subarray(4, 4 + magicLen).toString("latin1");
    const count = buf.readInt32LE(4 + magicLen);
    return magic.startsWith("PKGV") && count >= 0 && count < 200000;
  } catch {
    return false;
  } finally {
    if (fd !== null) { try { fs.closeSync(fd); } catch {} }
  }
}

export function parseProperties(proj) {
  const raw = proj && proj.general && proj.general.properties;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
  const out = [];
  for (const [key, v] of Object.entries(raw)) {
    if (!v || typeof v !== "object" || Array.isArray(v)) continue;
    const declared = String(v.type || "").toLowerCase();
    const type = declared || (key.toLowerCase() === "schemecolor" ? "color" : "");
    if (!["bool", "slider", "combo", "color", "text"].includes(type)) continue;
    const item = {
      key: String(key).slice(0, 80),
      type,
      text: String(v.text || key).replace(/<[^>]*>/g, "").trim().slice(0, 120) || key,
      order: Number.isFinite(Number(v.order)) ? Number(v.order) : 9999,
      condition: typeof v.condition === "string" ? v.condition.slice(0, 240) : ""
    };
    if (type === "bool") {
      item.value = v.value === true || v.value === "true" || v.value === 1;
    } else if (type === "slider") {
      const min = Number.isFinite(Number(v.min)) ? Number(v.min) : 0;
      const max = Number.isFinite(Number(v.max)) && Number(v.max) > min ? Number(v.max) : min + 100;
      const step = Number.isFinite(Number(v.step)) && Number(v.step) > 0
        ? Number(v.step)
        : (v.fraction || (max - min) <= 2 ? 0.01 : 1);
      const val = Number.isFinite(Number(v.value)) ? Number(v.value) : min;
      item.min = min; item.max = max; item.step = step;
      item.value = Math.min(max, Math.max(min, val));
    } else if (type === "combo") {
      const opts = [];
      if (Array.isArray(v.options)) {
        for (const o of v.options.slice(0, 48)) {
          if (o && typeof o === "object" && o.value !== undefined) {
            opts.push({ value: String(o.value), label: String(o.label ?? o.value) });
          } else if (o !== undefined) {
            opts.push({ value: String(o), label: String(o) });
          }
        }
      } else if (v.options && typeof v.options === "object") {
        for (const [ov, ol] of Object.entries(v.options).slice(0, 48)) {
          opts.push({ value: String(ov), label: String(ol) });
        }
      }
      if (!opts.length) continue;
      item.options = opts;
      item.value = String(v.value ?? opts[0].value);
      if (!opts.some(o => o.value === item.value)) item.value = opts[0].value;
    } else if (type === "color") {
      item.value = typeof v.value === "string" ? v.value : "1 1 1";
    } else {
      item.value = String(v.value ?? "").slice(0, 500);
    }
    out.push(item);
  }
  out.sort((a, b) => a.order - b.order);
  return out;
}

export class WallpaperLibrary {
  constructor(configStore) {
    this.configStore = configStore;
    this._cache = null;
    this._scanning = null;
    this._thumbCache = new Map();
  }

  async _addItem(dir, source, out, folderName) {
    const proj = await readProjectJson(dir);
    if (!proj) return false;
    const rawType = String(proj.type || "").toLowerCase();
    let type = rawType;
    const declared = proj.file ? insideDir(dir, String(proj.file)) : null;
    const declaredExt = declared ? path.extname(declared).toLowerCase() : "";

    let mediaFile = null;
    let scenePkg = null;
    let webEntry = null;

    if (declared && fs.existsSync(declared)) {
      if (VIDEO_EXT.has(declaredExt)) { type = "video"; mediaFile = declared; }
      else if (IMAGE_EXT.has(declaredExt)) { type = "image"; mediaFile = declared; }
      else if (declaredExt === ".html" || declaredExt === ".htm") { type = "web"; webEntry = declared; }
      else if (declaredExt === ".pkg") { type = "scene"; scenePkg = declared; }
    }
    if (!mediaFile && !webEntry && !scenePkg) {
      const candPkg = path.join(dir, "scene.pkg");
      if (fs.existsSync(candPkg)) { type = "scene"; scenePkg = candPkg; }
    }

    let previewPath = null;
    const previewCands = [
      proj.preview ? insideDir(dir, String(proj.preview)) : null,
      path.join(dir, "preview.jpg"),
      path.join(dir, "preview.png"),
      path.join(dir, "preview.webp"),
      path.join(dir, "preview.gif")
    ].filter(Boolean);
    for (const p of previewCands) {
      if (fs.existsSync(p)) { previewPath = p; break; }
    }

    const sceneUsable = scenePkg ? isScenePkgUsable(scenePkg) : false;
    const supported =
      (type === "scene" && (sceneUsable || !!previewPath)) ||
      (type === "video" && !!mediaFile) ||
      (type === "image" && !!mediaFile) ||
      (type === "web" && !!webEntry);

    const id = idFor(dir);
    out.push({
      id,
      kind: "we",
      title: String(proj.title || folderName || path.basename(dir)),
      type: type || "unknown",
      supported,
      sceneUsable,
      file: proj.file ? String(proj.file) : null,
      mediaFile,
      scenePkg: sceneUsable ? scenePkg : null,
      webEntry,
      previewPath,
      workshopId: proj.workshopid ? String(proj.workshopid) : (/^\d+$/.test(folderName || "") ? folderName : null),
      tags: Array.isArray(proj.tags) ? proj.tags.map(String) : [],
      rating: proj.contentrating ? String(proj.contentrating) : "",
      source,
      dir,
      projectJson: proj,
      properties: parseProperties(proj)
    });
    return true;
  }

  async _scanContainer(container, source, out) {
    let entries = [];
    try { entries = await fsp.readdir(container, { withFileTypes: true }); } catch { return; }
    await Promise.all(entries.filter(e => e.isDirectory()).map(e => this._addItem(path.join(container, e.name), source, out, e.name)));
  }

  async scan(force = false) {
    if (this._cache && !force) return this._cache;
    if (this._scanning) return this._scanning;
    this._scanning = (async () => {
      const paths = await findWePaths();
      const items = [];
      for (const ws of paths.workshop) await this._scanContainer(ws, "workshop", items);
      for (const inst of paths.installs) {
        await this._scanContainer(path.join(inst, "projects", "myprojects"), "myprojects", items);
        await this._scanContainer(path.join(inst, "projects", "defaultprojects"), "default", items);
      }
      const cfg = this.configStore.load();
      for (const extra of cfg.extraDirs || []) {
        if (await exists(path.join(extra, "project.json"))) {
          await this._addItem(extra, "extra", items, path.basename(extra));
        } else {
          await this._scanContainer(extra, "extra", items);
        }
      }
      const byId = new Map();
      for (const it of items) {
        if (!byId.has(it.id)) byId.set(it.id, it);
      }
      const list = [...byId.values()].sort((a, b) => a.title.localeCompare(b.title, "zh-CN"));
      this._cache = { items: list, byId, scannedAt: Date.now(), paths };
      return this._cache;
    })();
    try { return await this._scanning; } finally { this._scanning = null; }
  }

  customItems() {
    const cfg = this.configStore.load();
    return (cfg.custom || []).map(c => ({
      id: c.id,
      kind: "custom",
      title: c.title || path.basename(c.path),
      type: c.type,
      supported: fs.existsSync(c.path),
      file: c.path,
      mediaFile: c.path,
      previewPath: c.type === "image" ? c.path : null,
      source: "custom",
      tags: [],
      properties: []
    }));
  }

  async listPublic(force = false) {
    const lib = await this.scan(force);
    const weList = lib.items.map(it => ({
      id: it.id,
      kind: it.kind,
      title: it.title,
      type: it.type,
      supported: it.supported,
      sceneUsable: it.sceneUsable,
      workshopId: it.workshopId,
      tags: it.tags,
      rating: it.rating,
      source: it.source,
      folder: it.dir,
      hasPreview: !!it.previewPath,
      properties: it.properties
    }));
    const customList = this.customItems().map(c => ({
      id: c.id,
      kind: "custom",
      title: c.title,
      type: c.type,
      supported: c.supported,
      source: "custom",
      folder: c.file,
      hasPreview: !!c.previewPath,
      tags: [],
      properties: []
    }));
    return { items: [...weList, ...customList], paths: lib.paths, scannedAt: lib.scannedAt };
  }

  async resolveRef(ref) {
    if (!ref || !ref.kind || !ref.id) return null;
    if (ref.kind === "custom") {
      return this.customItems().find(c => c.id === ref.id) || null;
    }
    const lib = await this.scan(false);
    return lib.byId.get(ref.id) || null;
  }

  async readFileAsDataUrl(filePath, maxBytes = 6 * 1024 * 1024) {
    if (!filePath || !fs.existsSync(filePath)) return null;
    const st = await fsp.stat(filePath);
    if (!st.isFile() || st.size > maxBytes) return null;
    const buf = await fsp.readFile(filePath);
    return `data:${mimeOf(filePath)};base64,${buf.toString("base64")}`;
  }

  async getThumbDataUrl(ref) {
    const key = `${ref.kind}:${ref.id}`;
    if (this._thumbCache.has(key)) return this._thumbCache.get(key);
    const item = await this.resolveRef(ref);
    if (!item || !item.previewPath) return null;
    const url = await this.readFileAsDataUrl(item.previewPath, 3 * 1024 * 1024);
    if (url) {
      if (this._thumbCache.size > 240) this._thumbCache.clear();
      this._thumbCache.set(key, url);
    }
    return url;
  }

  // 把 Wallpaper Engine 的 type: "web" 网页壁纸内联打包成单文件 srcdoc（不依赖网络 fetch）
  async buildWebSrcdoc(item) {
    if (!item || !item.webEntry || !fs.existsSync(item.webEntry)) return null;
    const baseDir = path.dirname(item.webEntry);
    let html = await fsp.readFile(item.webEntry, "utf8");
    const MAX_INLINE = 12 * 1024 * 1024;
    let total = 0;

    const inlineAsset = async (rawRef, asText = false) => {
      const cleaned = String(rawRef || "").split(/[?#]/)[0].trim();
      if (!cleaned || /^(https?:|data:|blob:|mailto:|javascript:|#)/i.test(cleaned)) return null;
      const target = insideDir(baseDir, cleaned);
      if (!target || !fs.existsSync(target)) return null;
      const st = await fsp.stat(target);
      if (!st.isFile() || total + st.size > MAX_INLINE) return null;
      total += st.size;
      if (asText) return await fsp.readFile(target, "utf8");
      const buf = await fsp.readFile(target);
      return `data:${mimeOf(target)};base64,${buf.toString("base64")}`;
    };

    // 内联 <link rel="stylesheet" href="...">
    const linkMatches = [...html.matchAll(/<link\b[^>]*href=["']([^"']+)["'][^>]*>/gi)];
    for (const m of linkMatches) {
      const tag = m[0];
      const href = m[1];
      if (/rel=["'][^"']*stylesheet/i.test(tag)) {
        const css = await inlineAsset(href, true);
        if (css !== null) html = html.replace(tag, `<style>${css}</style>`);
      } else {
        const dataUrl = await inlineAsset(href, false);
        if (dataUrl) html = html.replace(tag, tag.replace(href, dataUrl));
      }
    }

    // 内联 <script src="...">
    const scriptMatches = [...html.matchAll(/<script\b[^>]*src=["']([^"']+)["'][^>]*>\s*<\/script>/gi)];
    for (const m of scriptMatches) {
      const js = await inlineAsset(m[1], true);
      if (js !== null) html = html.replace(m[0], `<script>${js.replace(/<\/script>/gi, "<\\/script>")}</script>`);
    }

    // 内联 <img/video/audio/source src="...">
    const srcMatches = [...html.matchAll(/(<(?:img|video|audio|source)\b[^>]*\bsrc=)(["'])([^"']+)\2/gi)];
    for (const m of srcMatches) {
      const dataUrl = await inlineAsset(m[3], false);
      if (dataUrl) html = html.replace(m[0], `${m[1]}${m[2]}${dataUrl}${m[2]}`);
    }

    // 注入属性监听器桥接
    const bridge = `<script>
      window.addEventListener("message", function(ev){
        var d = ev && ev.data;
        if (!d || d.type !== "codexwe:web-props") return;
        if (window.wallpaperPropertyListener && typeof window.wallpaperPropertyListener.applyUserProperties === "function") {
          try { window.wallpaperPropertyListener.applyUserProperties(d.properties || {}); } catch {}
        }
      });
    </script>`;
    if (/<\/head>/i.test(html)) html = html.replace(/<\/head>/i, bridge + "</head>");
    else html = bridge + html;
    return html;
  }
}

// 原生 Windows 文件 / 目录选择对话框（PowerShell WinForms，零第三方依赖）
export function pickWindowsFiles({ title = "选择文件", filter = "所有文件 (*.*)|*.*", multi = false, folder = false, initialDir = "" } = {}) {
  return new Promise((resolve) => {
    if (process.platform !== "win32") return resolve([]);
    const esc = (s) => String(s || "").replace(/'/g, "''");
    const ps = folder
      ? `
        Add-Type -AssemblyName System.Windows.Forms
        [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
        $d = New-Object System.Windows.Forms.FolderBrowserDialog
        $d.Description = '${esc(title)}'
        if ('${esc(initialDir)}' -and (Test-Path '${esc(initialDir)}')) { $d.SelectedPath = '${esc(initialDir)}' }
        if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.SelectedPath }
      `
      : `
        Add-Type -AssemblyName System.Windows.Forms
        [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
        $d = New-Object System.Windows.Forms.OpenFileDialog
        $d.Title = '${esc(title)}'
        $d.Filter = '${esc(filter)}'
        $d.Multiselect = $${multi ? "true" : "false"}
        if ('${esc(initialDir)}' -and (Test-Path '${esc(initialDir)}')) { $d.InitialDirectory = '${esc(initialDir)}' }
        if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
          foreach ($f in $d.FileNames) { Write-Output $f }
        }
      `;
    execFile("powershell.exe", ["-NoProfile", "-STA", "-Command", ps], { windowsHide: false, timeout: 120000, encoding: "utf8" }, (err, stdout) => {
      if (err || !stdout) return resolve([]);
      const lines = String(stdout).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      resolve(lines);
    });
  });
}
