import fs from "node:fs";
import path from "node:path";
import os from "node:os";

export const VERSION = "1.1.0";
export function resolveDataDir(overrideDir) {
  if (overrideDir) return path.resolve(overrideDir);
  if (process.env.MUSEWE_DATA_DIR) return path.resolve(process.env.MUSEWE_DATA_DIR);
  return path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "MuseWE");
}
export const DATA_DIR = resolveDataDir();
export function cancelMuseRetries(dir) {
  const target = resolveDataDir(dir);
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, "muse-stop.token"), String(Date.now()) + "-" + process.pid, "ascii");
}
export const DEFAULT_REF = { kind: "builtin", id: "tide" };
export const DEFAULTS = {
  current: DEFAULT_REF,
  strength: 0.33, centerFade: 0.48, bottomFade: 0.55, softBlur: 0, dim: 0.05,
  dimMode: "darken", fit: "cover", transition: "fade", transitionSec: 0.8,
  pauseOnBlur: true, paused: false, fps: 30, renderDpr: 1, lowSpec: false,
  scripts: false, mouse: false, parallax: 0.12, volume: 0, videoRate: 1,
  wallFx: { brightness: 1.05, contrast: 1.08, saturate: 1.12, temp: 0, vignette: 0, grain: 0, scan: 0 },
  showButton: true,
  pet: { image: null, stamp: 0, xRatio: 0.79, size: 62, cord: 44 },
  petWheel: true, petPat: true,
  petIdle: { on: true, follow: false, sleepMin: 5, chatter: false, greet: false, freq: "low" },
  rotate: { enabled: false, minutes: 15, order: "sequential" },
  quickPool: "favorites", favorites: [], custom: [], extraDirs: [], props: {}
};
const limit = (v, lo, hi, fallback) => Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
const pick = (v, values, fallback) => values.includes(v) ? v : fallback;
const bool = (v, fallback) => typeof v === "boolean" ? v : fallback;
export const keyOf = ref => ref && ref.kind + ":" + ref.id;
export function refOf(ref) {
  if (ref?.kind === "builtin" && ref.id === "tide") return { ...DEFAULT_REF };
  if (["we", "custom"].includes(ref?.kind) && typeof ref.id === "string" && /^[a-f0-9]{16}$/.test(ref.id))
    return { kind: ref.kind, id: ref.id };
  return null;
}
const object = x => x && typeof x === "object" && !Array.isArray(x) ? x : {};
const strings = v => Array.isArray(v) ? [...new Set(v.filter(x => typeof x === "string"))] : [];

// Paths come only from native file dialogs or the user's local config. Renderer patches
// cannot add files, change directories or substitute an arbitrary pendant path.
export function normalize(source, base = DEFAULTS, local = false) {
  const input = object(source), out = structuredClone(base);
  for (const [key, min, max] of [
    ["strength", 0, 0.7], ["centerFade", 0, 1], ["bottomFade", 0, 1], ["softBlur", 0, 12],
    ["dim", 0, 0.85], ["transitionSec", 0.1, 3], ["fps", 10, 60], ["volume", 0, 1],
    ["videoRate", 0.25, 2], ["parallax", 0, 0.6]
  ]) out[key] = limit(input[key], min, max, base[key]);
  for (const key of ["showButton","petWheel","petPat","paused","pauseOnBlur","lowSpec","mouse","scripts"])
    out[key] = bool(input[key], base[key]);
  for (const [key, values] of Object.entries({
    fit: ["cover","contain","stretch"], transition: ["fade","zoom","slide","blur","none"],
    dimMode: ["darken","lighten"], quickPool: ["all","favorites"]
  })) out[key] = pick(input[key], values, base[key]);
  out.current = refOf(input.current) || out.current;
  if (Array.isArray(input.favorites)) out.favorites = strings(input.favorites).filter(s => /^(builtin:tide|(?:we|custom):[0-9a-f]{16})$/.test(s));
  const pet = object(input.pet);
  for (const [k, min, max] of [["xRatio",0.05,0.95], ["size",32,130], ["cord",10,180]])
    out.pet[k] = limit(pet[k], min, max, base.pet[k]);
  out.petIdle.on = bool(input.petIdle?.on, base.petIdle.on);
  const rotate = object(input.rotate);
  out.rotate.enabled = bool(rotate.enabled, base.rotate.enabled);
  out.rotate.minutes = Math.round(limit(rotate.minutes, 1, 1440, base.rotate.minutes));
  out.rotate.order = pick(rotate.order, ["sequential","random"], base.rotate.order);
  for (const [key, min, max] of [
    ["brightness", 0.3, 2], ["contrast", 0.4, 2], ["saturate", 0, 2.5],
    ["temp",-1,1], ["vignette",0,1], ["grain",0,1], ["scan",0,1]
  ]) out.wallFx[key] = limit(input.wallFx?.[key], min, max, base.wallFx[key]);
  for (const [name, values] of Object.entries(object(input.props))) {
    if (!/^we:[a-f0-9]{16}$/.test(name)) continue;
    if (values === null) {
      out.props[name] = {};
      continue;
    }
    const entries = Object.entries(object(values));
    if (!entries.length) {
      out.props[name] = {};
      continue;
    }
    const cleaned = Object.fromEntries(entries.filter(([k,v]) =>
      k.length <= 80 && !["__proto__", "prototype", "constructor"].includes(k) &&
      (typeof v === "boolean" || Number.isFinite(v) || (typeof v === "string" && v.length <= 500))));
    out.props[name] = { ...object(out.props[name]), ...cleaned };
  }
  if (local) {
    if (Array.isArray(input.custom)) {
      const seen = new Map();
      for (const x of input.custom) {
        if (!x?.id || !refOf({ kind: "custom", id: x.id }) || typeof x.path !== "string" ||
          !path.isAbsolute(x.path) || !["image", "video"].includes(x.type)) continue;
        const cleanPath = path.normalize(x.path);
        const title = typeof x.title === "string" && x.title.trim()
          ? x.title.trim().slice(0, 200) : path.basename(cleanPath, path.extname(cleanPath));
        seen.set(x.id, { id: x.id, type: x.type, path: cleanPath, title });
      }
      out.custom = [...seen.values()];
    }
    if (Array.isArray(input.extraDirs)) {
      const dirs = new Map();
      for (const d of strings(input.extraDirs)) {
        if (!path.isAbsolute(d)) continue;
        const norm = path.resolve(d);
        const key = process.platform === "win32" ? norm.toLowerCase() : norm;
        if (!dirs.has(key)) dirs.set(key, norm);
      }
      out.extraDirs = [...dirs.values()];
    }
    if (pet.image === null || typeof pet.image === "string" && path.isAbsolute(pet.image)) {
      out.pet.image = pet.image === null ? null : path.normalize(pet.image);
      out.pet.stamp = Number(pet.stamp) || 0;
    }
  }
  return out;
}

export class Store {
  constructor(dir) {
    this.dir = resolveDataDir(dir);
    this.file = path.join(this.dir, "config.json");
    try {
      this.value = normalize(JSON.parse(fs.readFileSync(this.file, "utf8").replace(/^\uFEFF/, "")), DEFAULTS, true);
    } catch (e) {
      if (e.code !== "ENOENT") throw new Error("请检查或备份损坏的配置 " + this.file);
      this.value = structuredClone(DEFAULTS);
    }
  }
  load() { return this.value; }
  save(patch, local = false) {
    const next = normalize(patch, this.value, local);
    fs.mkdirSync(this.dir, { recursive: true });
    const temp = this.file + "." + process.pid + ".tmp";
    try {
      fs.writeFileSync(temp, JSON.stringify(next, null, 2), "utf8");
      fs.renameSync(temp, this.file);
    } catch (err) {
      try { fs.unlinkSync(temp); } catch {}
      throw err;
    }
    this.value = next;
    return next;
  }
}
