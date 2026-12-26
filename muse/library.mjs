import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_REF, refOf, keyOf } from "./config.mjs";
import { WallpaperLibrary, IMAGE_EXT, VIDEO_EXT, idFor } from "./bin/library.mjs";

const tideFile = fileURLToPath(new URL("./bin/web/tide.js", import.meta.url));
const tide = '<!doctype html><style>body{margin:0}canvas{display:block;width:100vw;height:100vh}</style>' +
  '<canvas></canvas><script>' + fs.readFileSync(tideFile, "utf8") +
  '\npaintTide(document.querySelector("canvas"), true);</script>';
const builtin = { ...DEFAULT_REF, title: "星潮", supported: true, source: "builtin", type: "web", properties: [] };
const validFile = p => !!p && fs.statSync(p, { throwIfNoEntry: false })?.isFile();
const ext = p => path.extname(p || "").toLowerCase();
const isImage = p => IMAGE_EXT.has(ext(p));
const safeImage = p => isImage(p) && validFile(p);
const failure = error => ({ data: { ok: false, error } });
const safeRef = value => {
  const ref = refOf(value);
  if (!ref) throw new Error("无效的壁纸编号");
  return ref;
};

export class MediaService {
  constructor(store) {
    this.store = store;
    this.library = new WallpaperLibrary(store);
  }

  async list(force = false) {
    const { items } = await this.library.listPublic(force);
    // Display names are sufficient. Windows paths remain on the host.
    const list = items.map(({folder, ...item}) => item);
    return { items: [builtin, ...list.filter(i => i.kind === "custom"), ...list.filter(i => i.kind !== "custom")] };
  }

  async prepare(value) {
    const ref = safeRef(value);
    if (ref.kind === "builtin") return { data: { ...builtin, ok: true, mode: "web", srcdoc: tide } };
    const item = await this.library.resolveRef(ref);
    if (!item) return failure("找不到这张壁纸。请重新扫描或选择其他壁纸。");
    const data = { ok: true, title: item.title, ...ref, mode: item.type };
    if (item.type === "image" || item.type === "video") {
      const formats = item.type === "image" ? IMAGE_EXT : VIDEO_EXT;
      if (!formats.has(ext(item.mediaFile)) || !validFile(item.mediaFile))
        return failure("文件不可用，请检查文件路径或重新导入。");
      return { data, file: item.mediaFile };
    }
    const preview = safeImage(item.previewPath) ? item.previewPath : null;
    if (preview) data.fallbackThumb = await this.library.readFileAsDataUrl(preview, 3 * 1024 * 1024);
    if (item.type === "scene" && item.sceneUsable && ext(item.scenePkg) === ".pkg" && validFile(item.scenePkg))
      return { data: { ...data, project: item.projectJson }, file: item.scenePkg };
    if (item.type === "web" && validFile(item.webEntry)) {
      const srcdoc = await this.library.buildWebSrcdoc(item);
      if (srcdoc) return { data: { ...data, srcdoc } };
    }
    if (preview) return { data: { ...data, mode: "image", degraded: true }, file: preview };
    return failure("该项目没有可播放的文件或预览图。");
  }

  choose(method, paths) {
    if (!Array.isArray(paths) || !paths.length) return { cancelled: true };
    const selected = paths.filter(p => typeof p === "string" && path.isAbsolute(p));
    const cfg = this.store.load();
    if (method === "pendant" && safeImage(selected[0])) {
      if (fs.statSync(selected[0]).size > 8 * 1024 * 1024) throw new Error("请选择 8 MB 以内的挂件图片。");
      return { config: this.store.save({ pet: { image: selected[0], stamp: Date.now() } }, true) };
    }
    if (method === "directory" && fs.statSync(selected[0], { throwIfNoEntry: false })?.isDirectory()) {
      return { config: this.store.save({ extraDirs: [...cfg.extraDirs, selected[0]] }, true), rescan: true };
    }
    if (method === "media") {
      const custom = new Map(cfg.custom.map(it => [it.id, it]));
      let current;
      for (const file of selected) {
        const type = isImage(file) ? "image" : VIDEO_EXT.has(ext(file)) ? "video" : null;
        if (!type || !validFile(file)) continue;
        const id = idFor(file);
        custom.set(id, { id, type, path: file, title: path.basename(file, path.extname(file)) });
        current ??= { kind: "custom", id };
      }
      if (current) return { config: this.store.save({ custom: [...custom.values()], current }, true), rescan: false };
    }
    throw new Error("没有可以添加的文件。");
  }

  async handle(method, p = {}) {
    const cfg = this.store.load();
    switch (method) {
      case "getConfig": return { data: cfg };
      case "saveConfig": return { data: this.store.save(p.patch) };
      case "listLibrary": return { data: await this.list(!!p.force) };
      case "prepareWallpaper": return this.prepare(p.ref);
      case "getThumb": {
        const ref = safeRef(p.ref);
        const item = await this.library.resolveRef(ref);
        const url = item && safeImage(item.previewPath) ? await this.library.getThumbDataUrl(ref) : null;
        return { data: { url } };
      }
      case "getAssetDataUrl": {
        const file = cfg.pet.image;
        const url = file && p.path === file && safeImage(file)
          ? await this.library.readFileAsDataUrl(file, 8 * 1024 * 1024) : null;
        return { data: { url } };
      }
      case "resetPendant":
        return { data: this.store.save({ pet: { image: null, stamp: Date.now() } }, true) };
      case "removeCustom": {
        const ref = safeRef(p.ref);
        if (ref.kind !== "custom") throw new Error("只能移除手动添加的文件。");
        const current = keyOf(cfg.current) === keyOf(ref) ? DEFAULT_REF : cfg.current;
        return { data: this.store.save({ current, custom: cfg.custom.filter(it => it.id !== ref.id),
          favorites: cfg.favorites.filter(k => k !== keyOf(ref)) }, true) };
      }
      case "removeDir":
        return { data: this.store.save({ extraDirs: cfg.extraDirs.filter(d => d !== p.dir) }, true) };
      default: throw new Error("未知的壁纸操作");
    }
  }
}
