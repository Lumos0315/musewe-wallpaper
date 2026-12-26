import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

export const APP_VERSION = "0.1.2";

export const DEFAULTS = {
  enabled: true,
  autoRelay: true,              // 点原版 Codex 图标冷启动时自动补挂本地回环端口并进入壁纸模式
  current: null,                // { kind: 'we' | 'custom', id }
  favorites: [],                // ['we:<id>', 'custom:<id>']
  hidden: [],
  custom: [],                   // [{ id, path, type: 'video'|'image', title }]
  extraDirs: [],
  recent: [],

  // 播放
  fit: "cover",                 // cover | contain | stretch
  fps: 30,
  renderDpr: 1,                 // 默认 1x 兼顾锐度与低显卡占用（0 = 跟随高分屏）
  volume: 0,
  videoRate: 1,
  scripts: true,
  mouse: true,
  pauseOnBlur: false,
  blurFps: 0,
  particles: "medium",          // high | medium | low
  postProcessing: "medium",     // high | medium | low | off
  lowSpec: false,
  rotate: { enabled: false, minutes: 15, order: "sequential", pool: "favorites" },
  quickPool: "favorites",
  paused: false,

  // 外观与毛玻璃
  glass: true,
  panelOpacity: 0.42,
  contentOpacity: 0.20,
  bubbleOpacity: 0.40,
  dialogOpacity: 0.62,
  dialogBlur: 18,
  floatOpacity: 0.60,
  floatBlur: 18,
  blur: 14,
  overlapBlur: 14,               // 滚动内容与输入框、菜单等重叠时的局部雾化半径；0 关闭额外雾化
  glassBorder: true,
  glassTintOn: false,
  glassTint: "#161a24",
  glassForce: [],
  glassExclude: [],
  composerRing: 0.14,
  dim: 0.22,
  dimMode: "auto",              // auto | darken | lighten
  textShadow: true,
  textHalo: 0.55,
  textBoost: true,
  haloColor: "auto",            // auto | light | dark
  autoContrast: true,
  autoContrastMode: "font",     // font | panel
  contrastTarget: 4.5,
  font: "",
  transition: "fade",           // fade | zoom | blur | slide | none
  transitionSec: 0.85,
  parallax: 0.15,

  // 主题跟随壁纸
  themeFollow: false,
  themeStrength: 0.6,
  themeAccent: true,
  palette: null,

  // 壁纸画面后期滤镜
  wallFx: { brightness: 1, contrast: 1, saturate: 1, temp: 0, vignette: 0, grain: 0, scan: 0 },

  // 顶部挂件，未自选图片时使用随插件打包的 WebP
  showButton: true,
  pet: { image: null, size: 60, cord: 32, xRatio: 0.88, stamp: 0 },
  petWheel: true,
  petPat: true,
  petIdle: {
    on: true,
    freq: "mid",
    follow: true,
    sleepMin: 5,
    chatter: true,
    greet: true,
    lines: "要不要喝口水？\n站起来伸个懒腰吧～\n眼睛累了就看看远处\n今天的代码也很漂亮！\n记得提交代码哦\n有 bug 也没关系，慢慢来"
  },
  outfits: [],                  // [{ id, name, image }]
  outfitRule: { enabled: false, slots: [] },

  // 自动切换
  schedule: { enabled: false, slots: [] },
  bindings: [],

  // 开屏动画
  splash: {
    enabled: false,
    style: "pet",               // pet | curtain | minimal | media
    theme: "auto",
    accent: "#7aa7ff",
    greeting: "{greet}，{name}",
    name: "",
    sub: "{date} · {weekday}",
    showQuote: true,
    quotes: "先跑起来，再变好看。\n小步快跑，及时提交。\n今天也要写出没有 bug 的代码。\n好的命名胜过一行注释。\n慢一点，就是快一点。",
    minSec: 1.5,
    maxSec: 5.5,
    onceADay: false,
    media: null,
    mediaStamp: 0,
    mediaSound: false,
    mediaFit: "cover",
    lastDay: ""
  },

  // 视觉氛围与交互特效（包含滑块动效开关）
  clickFx: "none",              // none | sparkle | petal | heart
  trailFx: "none",              // none | glow | comet | sparkle
  fxColor: "#9ec5ff",
  fxRainbow: false,
  sliderFx: true,               // 滑块发光进度轨 / 悬浮气泡 / 粒子微反馈特效
  typeFx: "none",               // none | spark | confetti | heart | char
  typeShake: false,
  typeCombo: false,
  typeFxCode: false,
  sfx: { on: false, volume: 0.45, pack: "soft", pet: true, wall: true, ui: true, typing: false },

  // 媒体与轻量小组件（默认清爽）
  nowPlaying: true,
  miniPlayer: "off",            // card | pill | off
  miniHideIdle: true,
  clock: { show: false, seconds: false, date: true, h12: false },
  noise: { type: "rain", volume: 0.35 },
  jumpBtns: true,
  charCount: false,

  // 快捷键
  hotkeys: {
    settings: "Ctrl+Alt+W",
    quick: "Ctrl+Alt+Q",
    next: "Ctrl+Alt+]",
    prev: "Ctrl+Alt+[",
    hide: "Ctrl+Alt+H"
  },

  // 每张壁纸自己的属性：{ "we:<id>": { key: value } }
  props: {}
};

export const LOOK_KEYS = [
  "glass", "panelOpacity", "contentOpacity", "bubbleOpacity", "dialogOpacity", "dialogBlur",
  "floatOpacity", "floatBlur", "blur", "overlapBlur", "glassBorder", "glassTintOn", "glassTint",
  "glassForce", "glassExclude", "composerRing", "dim", "dimMode", "textShadow", "textHalo",
  "textBoost", "haloColor", "autoContrast", "autoContrastMode", "contrastTarget", "font",
  "transition", "transitionSec", "parallax", "fit", "themeFollow", "themeStrength",
  "themeAccent", "wallFx", "clickFx", "trailFx", "fxColor", "fxRainbow", "sliderFx",
  "typeFx", "typeShake", "typeCombo", "typeFxCode", "sfx", "showButton", "pet", "petWheel",
  "petPat", "petIdle", "jumpBtns", "charCount", "miniPlayer", "miniHideIdle", "clock"
];

export const LOOK_PRESETS = {
  clear: {
    glass: true, panelOpacity: 0.36, contentOpacity: 0.16, bubbleOpacity: 0.34,
    dialogOpacity: 0.56, dialogBlur: 18, floatOpacity: 0.56, floatBlur: 18,
    blur: 14, dim: 0.14, textShadow: true, textHalo: 0.65, glassBorder: true,
    glassTintOn: false, composerRing: 0.14
  },
  frost: {
    glass: true, panelOpacity: 0.58, contentOpacity: 0.32, bubbleOpacity: 0.48,
    dialogOpacity: 0.68, dialogBlur: 22, floatOpacity: 0.66, floatBlur: 22,
    blur: 24, dim: 0.24, textShadow: true, textHalo: 0.45, glassBorder: true,
    glassTintOn: false, composerRing: 0.16
  },
  night: {
    glass: true, panelOpacity: 0.72, contentOpacity: 0.48, bubbleOpacity: 0.60,
    dialogOpacity: 0.78, dialogBlur: 20, floatOpacity: 0.76, floatBlur: 20,
    blur: 20, dim: 0.46, dimMode: "darken", textShadow: true, textHalo: 0.35,
    glassBorder: true, glassTintOn: true, glassTint: "#12151e", composerRing: 0.18
  }
};

export function mergeConfig(base, patch) {
  const out = structuredClone(base);
  if (!patch || typeof patch !== "object") return out;
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in base)) continue;
    if (k === "clickFx" && !["none", "sparkle", "petal", "heart"].includes(v)) {
      out.clickFx = "none";
      continue;
    }
    if (
      base[k] && typeof base[k] === "object" && !Array.isArray(base[k]) &&
      v && typeof v === "object" && !Array.isArray(v)
    ) {
      out[k] = { ...base[k], ...v };
    } else {
      out[k] = v;
    }
  }
  return out;
}

const SPILL_MIN = 64 * 1024;
const DATA_EXT = {
  "image/png": ".png", "image/apng": ".png", "image/gif": ".gif",
  "image/webp": ".webp", "image/jpeg": ".jpg", "image/jpg": ".jpg",
  "image/svg+xml": ".svg", "image/bmp": ".bmp"
};

export function resolveDataDir(overrideDir) {
  if (overrideDir) return path.resolve(overrideDir);
  if (process.env.CODEXWE_DATA_DIR) return path.resolve(process.env.CODEXWE_DATA_DIR);
  const appData = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
  return path.join(appData, "Codex", "codexwe");
}

// WScript may still be waiting to restart a crashed process when /stop is offline.
export function cancelDaemonRetries(dataDir) {
  const dir = resolveDataDir(dataDir);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "daemon-stop.token"), crypto.randomUUID(), "ascii");
}

export class ConfigStore {
  constructor(dataDir) {
    this.dataDir = resolveDataDir(dataDir);
    this.configPath = path.join(this.dataDir, "config.json");
    this.assetsDir = path.join(this.dataDir, "assets");
    this._config = null;
    this._writeChain = Promise.resolve();
    this._seq = 0;
  }

  _spillDataUrl(v) {
    if (typeof v !== "string" || v.length < SPILL_MIN || !v.startsWith("url:data:")) return v;
    const m = /^url:data:([\w.+-]+\/[\w.+-]+)((?:;[^,;]*)*),/.exec(v.slice(0, 300));
    if (!m) return v;
    const ext = DATA_EXT[m[1].toLowerCase()];
    if (!ext) return v;
    let buf;
    try {
      const body = v.slice(m[0].length);
      buf = /;base64/i.test(m[2]) ? Buffer.from(body, "base64") : Buffer.from(decodeURIComponent(body), "utf8");
    } catch { return v; }
    if (!buf || !buf.length) return v;
    const file = path.join(this.assetsDir, crypto.createHash("sha1").update(buf).digest("hex").slice(0, 24) + ext);
    try {
      fs.mkdirSync(this.assetsDir, { recursive: true });
      if (!fs.existsSync(file) || fs.statSync(file).size !== buf.length) {
        const tmp = file + "." + process.pid + ".tmp";
        fs.writeFileSync(tmp, buf);
        fs.renameSync(tmp, file);
      }
      return file;
    } catch {
      return v;
    }
  }

  _spillConfig(c) {
    if (!c || typeof c !== "object") return;
    if (c.pet && typeof c.pet === "object" && typeof c.pet.image === "string") {
      c.pet = { ...c.pet, image: this._spillDataUrl(c.pet.image) };
    }
    if (Array.isArray(c.outfits)) {
      c.outfits = c.outfits.map(o => (o && typeof o === "object" ? { ...o, image: this._spillDataUrl(o.image) } : o));
    }
  }

  load() {
    if (this._config) return this._config;
    let saved = {};
    try {
      const raw = fs.readFileSync(this.configPath, "utf8");
      saved = JSON.parse(raw.replace(/^\uFEFF/, ""));
    } catch {}
    this._config = mergeConfig(DEFAULTS, saved);
    this._spillConfig(this._config);
    return this._config;
  }

  async _writeAtomic(text) {
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    const job = this._writeChain.then(async () => {
      await fsp.mkdir(this.dataDir, { recursive: true });
      const tmp = `${this.configPath}.${process.pid}.${++this._seq}.tmp`;
      await fsp.writeFile(tmp, text, "utf8");
      for (let i = 0; ; i++) {
        try {
          await fsp.rename(tmp, this.configPath);
          return;
        } catch (err) {
          if (i >= 4 || !/^(EPERM|EBUSY|EACCES)$/.test(String(err?.code || ""))) {
            await fsp.unlink(tmp).catch(() => {});
            throw err;
          }
          await sleep(40 * (i + 1));
        }
      }
    });
    this._writeChain = job.then(() => {}, () => {});
    return job;
  }

  async save(patch) {
    const cur = this.load();
    const next = mergeConfig(cur, patch);
    if (patch && patch.current && typeof patch.current === "object" && patch.current.id) {
      const k = `${patch.current.kind}:${patch.current.id}`;
      next.recent = [k, ...(next.recent || []).filter(x => x !== k)].slice(0, 24);
    }
    this._spillConfig(next);
    this._config = next;
    await this._writeAtomic(JSON.stringify(next, null, 2));
    return next;
  }

  exportLook() {
    const cur = this.load();
    const out = { codexweLookVersion: 1 };
    for (const k of LOOK_KEYS) {
      if (k in cur) out[k] = structuredClone(cur[k]);
    }
    // 挂件如果是本地小图片，一并内嵌导出方便分享
    if (out.pet && typeof out.pet.image === "string" && fs.existsSync(out.pet.image)) {
      try {
        const st = fs.statSync(out.pet.image);
        if (st.size <= 4 * 1024 * 1024) {
          const ext = path.extname(out.pet.image).toLowerCase();
          const mime = Object.entries(DATA_EXT).find(([, e]) => e === ext)?.[0] || "image/png";
          out.pet.image = `url:data:${mime};base64,${fs.readFileSync(out.pet.image).toString("base64")}`;
        }
      } catch {}
    }
    return out;
  }

  async importLook(data) {
    if (!data || typeof data !== "object") throw new Error("无效的外观配置文件");
    const patch = {};
    for (const k of LOOK_KEYS) {
      if (k in data) patch[k] = data[k];
    }
    if (patch.pet && typeof patch.pet === "object") {
      patch.pet = { ...this.load().pet, ...patch.pet, stamp: Date.now() };
    }
    return this.save(patch);
  }
}
