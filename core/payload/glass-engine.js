// Adaptive frosted glass engine derived from agywe-wallpaper, tuned for Windows Codex Desktop
const GlassEngine = (() => {
  const STYLE_ID = "codexwe-glass-style";
  const GLASS_PROPS = ["background-color", "background-image", "-webkit-backdrop-filter", "backdrop-filter", "border-color"];
  const SKIP_TAGS = new Set(["SVG", "svg", "path", "g", "use", "IMG", "CANVAS", "VIDEO", "IFRAME", "INPUT", "SELECT", "OPTION", "SCRIPT", "STYLE", "LINK", "META", "BR", "WBR", "SOURCE", "TEMPLATE"]);
  const FIELD_SEL = 'textarea, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"], [role="textbox"]';
  const DIALOG_SEL = '[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog, [role="menu"], [role="menubar"], [role="listbox"], [role="tooltip"], [data-radix-popper-content-wrapper], [data-radix-menu-content], [data-radix-dropdown-menu-content], [data-radix-select-content], [data-radix-popover-content], [data-radix-hover-card-content], [data-popper-placement], [data-side][data-state], [cmdk-root]';
  const MODAL_SEL = '[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog, .codex-dialog, .unified-search-dialog';
  const SUB_OVERLAY_SEL = '[role="menu"], [role="listbox"], [role="tooltip"], [data-side][data-state], [data-popper-placement]';
  const TOGGLE_SEL = '[aria-label*="侧边栏"], [aria-label*="边栏"], [aria-label*="sidebar" i], [title*="侧边栏"], [title*="sidebar" i]';
  const BUBBLE_SEL = '.message-bubble, [class~="bg-user-message"], [data-user-message-bubble]';
  // Codex 的用户消息气泡：属性、类名两种标记都可能出现，底色是 --color-background-user-message，字色是 --color-text-user-message。
  const USER_BUBBLE_SEL = BUBBLE_SEL;
  // 透明气泡改用全界面的文字色，底色完全由用户设置决定。
  const BUBBLE_SOLID_AT = 0.85;
  function bubbleFollowsInk() { return Number((cfg && cfg.bubbleOpacity) ?? 0.45) < BUBBLE_SOLID_AT; }
  const EFFECT_SEL = '[class*="shimmer" i], [class*="glow" i], .bg-clip-text';
  // 内部滚动输入区同样带 data-composer-layout，外圈和雾化只画在最外层。
  const COMPOSER_SEL = ':is([data-composer-surface-variant], [class*="ComposerSurface-"], [data-composer-layout]:not([data-composer-input], [data-composer-input-variant]))';
  const MENU_SEL = ':is([role="menu"], [role="listbox"], [role="tooltip"], [data-radix-menu-content], [data-radix-dropdown-menu-content], [data-radix-select-content], [data-slot="dropdown-menu-content"], [data-slot="context-menu-content"])';
  const POWER_TRACK = ':is([data-animate-ticks], [data-css-animations][data-pointer-down], [class^="Root-"][data-reduced-motion]):has([data-reasoning-slider])';
  const PERMISSIONS_TABLE = 'table:is([data-page-size], [class*="--permissions-site-width"], [style*="--permission-count"])';
  const PINNED_CELL = `${PERMISSIONS_TABLE} :is(th,td):is(:first-child,:last-child)`;
  const FOOTER_BANNER_SEL = ':is([data-thread-scroll-footer], [data-codex-composer-root]) aside[role="status"], [data-thread-scroll-footer] [role="alert"]';
  const ACTION_SEL = 'button, [role="button"], [role="switch"], [role="checkbox"], [role="radio"], [role="tab"], [role^="menuitem"], [role="option"], [cmdk-item], [aria-selected="true"], a[href]';
  const POPUP_SEL = `${DIALOG_SEL}, ${MENU_SEL}, .codex-dialog, .unified-search-dialog, [popover], [data-floating-ui-portal] > *, [data-floating-ui-focusable],
    :is(.absolute, .fixed):has(.sticky.top-0)`;
  const EMOJI_SEL = 'svg, img, [role="img"], [class*="emoji" i]';
  const SOLID_CONTROL = '.bg-primary-solid, .text-primary-solid, .bg-neutral-solid, .text-neutral-solid, button[class*="-solid"]';
  const LAYER_SEL = `${POPUP_SEL}, ${COMPOSER_SEL}, ${FOOTER_BANNER_SEL}, ${PINNED_CELL}, ${PERMISSIONS_TABLE} thead, [data-codexwe-glass="field"],
    [data-codexwe-glass="float"], [data-codexwe-glass="dialog"],
    [data-app-shell-titlebar], [data-app-shell-header-toolbar], [data-sticky], .sticky, .fixed,
    [style*="position: sticky"], [style*="position: fixed"], [style*="position: absolute"][style*="z-index"]`;
  const COLOR_TOKEN = /(rgba?\([^)]*\)|hsla?\([^)]*\)|oklch\([^)]*\)|oklab\([^)]*\)|lab\([^)]*\)|lch\([^)]*\)|color\([^)]*\)|#[0-9a-f]{3,8}\b)/i;

  let cfg = null;
  let wallActive = false;
  let hideAll = false;
  let palette = null;
  let styleEl = null;
  let observer = null;
  let scanTimer = null;
  let freshRaf = 0;
  let pickerState = null;

  const marked = new Set();
  const overlapLayers = new Set();
  let layers = [];
  const baseKind = new WeakMap();
  const origRgb = new WeakMap();
  const origBorder = new WeakMap();
  const savedInline = new WeakMap();
  const dragRegionCache = new WeakMap();
  const chipSeen = new WeakMap();
  const freshSet = new Set();
  const colorCache = new Map();
  let colorCtx = null;
  let chipCursor = 0;
  let lastFull = 0;

  function toRgba(str) {
    if (!str || str === "transparent" || str === "none") return null;
    if (colorCache.has(str)) return colorCache.get(str);
    let out = null;
    try {
      const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(str);
      if (m) {
        let a = m[4] === undefined ? 1 : (m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]));
        out = { r: Math.round(Number(m[1])), g: Math.round(Number(m[2])), b: Math.round(Number(m[3])), a: Number.isFinite(a) ? a : 1 };
      } else {
        if (!colorCtx) {
          const c = document.createElement("canvas");
          c.width = 1; c.height = 1;
          colorCtx = c.getContext("2d", { willReadFrequently: true });
        }
        if (colorCtx) {
          colorCtx.clearRect(0, 0, 1, 1);
          colorCtx.fillStyle = "rgba(0,0,0,0)";
          colorCtx.fillStyle = str;
          colorCtx.fillRect(0, 0, 1, 1);
          const d = colorCtx.getImageData(0, 0, 1, 1).data;
          out = { r: d[0], g: d[1], b: d[2], a: d[3] / 255 };
        }
      }
    } catch { out = null; }
    if (colorCache.size > 500) colorCache.clear();
    colorCache.set(str, out);
    return out;
  }

  function bgOf(cs) {
    const c = toRgba(cs.backgroundColor);
    if (c && c.a >= 0.32) return { c, grad: false, fade: false };
    const bi = String(cs.backgroundImage || "");
    if (bi.includes("gradient")) {
      const m = COLOR_TOKEN.exec(bi);
      const g = m ? toRgba(m[1]) : null;
      const fade = /transparent/.test(bi) || /rgba\([^)]*,\s*0\)|\/\s*0\)/.test(bi);
      if (g && g.a >= 0.32) return { c: g, grad: true, fade };
    }
    return c ? { c, grad: false, fade: false } : null;
  }

  function opaqueBg(cs, min = 0.32) {
    const b = bgOf(cs);
    return b && b.c.a >= min ? b.c : null;
  }

  function safeMatches(el, sel) {
    try { return !!(el && el.matches && el.matches(sel)); } catch { return false; }
  }

  // 文字填充和光晕也用 background 绘制，不能按不透明面板或边缘遮罩处理。
  function isEffect(el, cs) {
    return cs.backgroundClip === "text" || safeMatches(el, EFFECT_SEL) ||
      /(?:radial|conic)-gradient\(/i.test(cs.backgroundImage);
  }

  function isOurs(el) {
    if (!el || el.nodeType !== 1) return false;
    if (typeof el.id === "string" && el.id.startsWith("codexwe-")) return true;
    return !!(el.closest && el.closest('[id^="codexwe-"], [data-codexwe-ui="1"]'));
  }

  function isExcluded(el) {
    const ex = (cfg && cfg.glassExclude) || [];
    return ex.length > 0 && ex.some(s => safeMatches(el, s));
  }

  function isForced(el) {
    const f = (cfg && cfg.glassForce) || [];
    return f.length > 0 && f.some(s => safeMatches(el, s));
  }

  function hasDragRegion(el) {
    const cached = dragRegionCache.get(el);
    if (cached !== undefined) return cached;
    let hit = false;
    try {
      const cs = getComputedStyle(el);
      const ar = cs.getPropertyValue("-webkit-app-region") || cs.getPropertyValue("app-region");
      if (ar && ar !== "none" && ar !== "no-drag") hit = true;
      else {
        const r = el.getBoundingClientRect();
        if (r.top <= 4 && r.height <= 48 && el.querySelectorAll) {
          for (const ch of el.querySelectorAll("*")) {
            const cr = getComputedStyle(ch).getPropertyValue("-webkit-app-region") || getComputedStyle(ch).getPropertyValue("app-region");
            if (cr && cr !== "none" && cr !== "no-drag") { hit = true; break; }
          }
        }
      }
    } catch {}
    dragRegionCache.set(el, hit);
    return hit;
  }

  function saveInline(el) {
    if (savedInline.has(el)) return;
    const s = el.style, o = {};
    for (const p of GLASS_PROPS) {
      const v = s.getPropertyValue(p);
      if (v) o[p] = [v, s.getPropertyPriority(p)];
    }
    savedInline.set(el, o);
  }

  function restoreInline(el) {
    const o = savedInline.get(el) || {};
    for (const p of GLASS_PROPS) {
      if (o[p]) el.style.setProperty(p, o[p][0], o[p][1]);
      else el.style.removeProperty(p);
    }
    savedInline.delete(el);
  }

  function paint(el, kind) {
    if (!origBorder.has(el)) {
      try {
        const cs = getComputedStyle(el);
        origBorder.set(el, parseFloat(cs.borderTopWidth) > 0 ? toRgba(cs.borderTopColor) : null);
      } catch { origBorder.set(el, null); }
    }
    saveInline(el);
    const s = el.style;
    const set = (p, v) => {
      if (s.getPropertyValue(p) !== v || s.getPropertyPriority(p) !== "important") s.setProperty(p, v, "important");
    };
    const unset = (p) => {
      const o = (savedInline.get(el) || {})[p];
      if (o) s.setProperty(p, o[0], o[1]); else s.removeProperty(p);
    };

    if (kind === "clear") {
      set("background-color", "transparent");
      set("background-image", "none");
      unset("-webkit-backdrop-filter"); unset("backdrop-filter");
      return;
    }

    const a =
      kind === "field" ? "min(1, calc(var(--cw-alpha, .55) * 1.18))"
      : kind === "inner" ? "calc(var(--cw-alpha, .55) * .6)"
      : kind === "chip" ? "var(--cw-chip, .45)"
      : kind === "icon" ? "calc(var(--cw-chip, .45) * .45)"
      : kind === "content" ? "var(--cw-content, .3)"
      : kind === "dialog" ? "var(--cw-dialog, .62)"
      : kind === "float" ? "var(--cw-float, .60)"
      : "var(--cw-alpha, .55)";

    const ob = origBorder.get(el);
    if (kind === "chip" && ob && ob.a > 0.3) set("border-color", `rgba(${ob.r},${ob.g},${ob.b},min(.26, var(--cw-chip, .45)))`);
    else unset("border-color");

    // 彩色消息气泡（如蓝色用户气泡）保留自身原色系，不受全局壁纸色调覆盖成灰白
    const useOwnColor = kind === "chip" && safeMatches(el, BUBBLE_SEL);
    set("background-color", useOwnColor
      ? `rgba(var(--cw-c, 36,36,36), ${a})`
      : `rgba(var(--cw-tint-override, var(--cw-c, 22,24,32)), ${a})`);
    set("background-image", "none");

    if (hasDragRegion(el)) {
      set("-webkit-backdrop-filter", "none");
      set("backdrop-filter", "none");
    } else if ((kind === "inner" || kind === "icon") && !overlapLayers.has(el)) {
      unset("-webkit-backdrop-filter");
      unset("backdrop-filter");
    } else {
      // 重叠只改变背后的模糊半径，保留原来的透明度、圆角与前景文字。
      const surface = kind === "dialog" || kind === "float" ? kind : "panel";
      const filter = `var(--cw-${surface}-${overlapLayers.has(el) ? "fog" : "filter"})`;
      set("-webkit-backdrop-filter", filter);
      set("backdrop-filter", filter);
    }
  }

  function mark(el, kind, c) {
    if (!origRgb.has(el)) origRgb.set(el, `${c.r},${c.g},${c.b}`);
    el.style.setProperty("--cw-c", origRgb.get(el));
    baseKind.set(el, kind);
    if (el.getAttribute("data-codexwe-glass") !== kind) el.setAttribute("data-codexwe-glass", kind);
    paint(el, kind);
    marked.add(el);
  }

  function unmark(el) {
    try {
      overlapLayers.delete(el);
      el.removeAttribute("data-codexwe-glass");
      el.removeAttribute("data-codexwe-overlap");
      el.style.removeProperty("--cw-c");
      restoreInline(el);
    } catch {}
    marked.delete(el);
    baseKind.delete(el);
    chipSeen.delete(el);
    origRgb.delete(el);
    origBorder.delete(el);
  }

  function clearGlass() {
    for (const el of overlapLayers) el.removeAttribute("data-codexwe-overlap");
    overlapLayers.clear();
    layers = [];
    for (const el of [...marked]) unmark(el);
    try {
      for (const el of document.querySelectorAll("[data-codexwe-pse-clear]")) {
        el.removeAttribute("data-codexwe-pse-clear");
      }
    } catch {}
  }

  function isHot(el) {
    try {
      if (el.matches(":active")) return true;
      if (!el.matches(":hover")) return false;
      const r = el.getBoundingClientRect();
      return r.width * r.height < window.innerWidth * window.innerHeight * 0.03;
    } catch { return false; }
  }

  function sameColor(a, b) {
    const x = String(a || "").split(",").map(Number);
    const y = String(b || "").split(",").map(Number);
    return x.length === 3 && y.length === 3 && (Math.abs(x[0] - y[0]) + Math.abs(x[1] - y[1]) + Math.abs(x[2] - y[2])) < 14;
  }

  function bigKind(area, VA) {
    return area > VA * 0.90 ? "clear" : area > VA * 0.52 ? "content" : "panel";
  }

  function edgeStrip(r, W, H) {
    const t = Math.min(r.width, r.height), len = Math.max(r.width, r.height);
    if (t < 18 || t > 90 || len < 120) return false;
    return r.width >= r.height ? (r.top <= 2 || r.bottom >= H - 2) : (r.left <= 2 || r.right >= W - 2);
  }

  function overlayKind(el) {
    try {
      const host = el.closest && el.closest(POPUP_SEL);
      if (!host) {
        for (let p = el, n = 0; p && p !== document.body && n < 5; p = p.parentElement, n++) {
          if (isOurs(p)) return "";
          const cs = getComputedStyle(p);
          if (cs.position === "fixed" || (cs.position === "absolute" && (parseInt(cs.zIndex, 10) || 0) >= 40)) {
            const r = p.getBoundingClientRect();
            const VA = window.innerWidth * window.innerHeight;
            if (r.width * r.height < VA * 0.65 && r.width > 120 && r.height > 56) {
              return r.width * r.height >= VA * 0.2 ? "dialog" : "float";
            }
            break;
          }
        }
        return "";
      }
      if (host.matches(MENU_SEL)) return "float";
      const m = el.closest && el.closest(MODAL_SEL);
      if (m) {
        if (!m.matches("[data-side], [data-slot=popover-content]")) return "dialog";
        const r = m.getBoundingClientRect();
        if (r.width * r.height >= window.innerWidth * window.innerHeight * 0.2) return "dialog";
      }
      return "float";
    } catch { return ""; }
  }

  function decideEl(el, W, H, VA) {
    if (SKIP_TAGS.has(el.tagName)) return null;
    const cs = getComputedStyle(el);
    const bgc = cs.backgroundColor;
    if ((!bgc || bgc === "rgba(0, 0, 0, 0)" || bgc === "transparent") && (!cs.backgroundImage || cs.backgroundImage === "none")) return null;
    // 原生主按钮、选中标签和开关的前景色与底色成对设计，不作为面板清空。
    if (isExcluded(el) || isEffect(el, cs) || safeMatches(el, ACTION_SEL)) return null;
    if (el.closest(POWER_TRACK)) return null;
    const bg0 = bgOf(cs);
    if (bg0 && bg0.fade) return isForced(el) ? null : [el, "clear", bg0.c];
    const c = opaqueBg(cs, 0.32);
    const weak = !c && bg0 && bg0.c && bg0.c.a >= 0.05 ? bg0.c : null;
    if (!c && !weak) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.top > H || r.right < 0 || r.left > W) return undefined;
    if (safeMatches(el, COMPOSER_SEL)) return [el, "field", c || weak];
    if (safeMatches(el, MENU_SEL)) return [el, "float", c || weak];
    if (safeMatches(el, MODAL_SEL)) return [el, overlayKind(el) || "dialog", c || weak];
    if (safeMatches(el, '[role="tree"], [data-file-tree], [data-summary-panel-variant]')) return [el, overlayKind(el) || "panel", c || weak];
    const area = Math.max(0, Math.min(r.right, W) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, H) - Math.max(r.top, 0));
    if (area >= VA * 0.005 && r.width >= 100 && r.height >= 44) {
      const ok = overlayKind(el);
      if (ok) return [el, ok, c || weak];
    }
    if (!c) return null;
    if (safeMatches(el, BUBBLE_SEL)) return [el, "chip", c];
    if (isHot(el)) return undefined;
    if (area >= VA * 0.04) return [el, bigKind(area, VA), c];
    if (edgeStrip(r, W, H)) return [el, "panel", c];
    if (c.a < 0.45 || r.width < 40 || r.height < 20 || area < VA * 0.0012) return null;
    const rounded = parseFloat(cs.borderTopLeftRadius) >= 6;
    if (!rounded && !(el.textContent || "").trim()) return null;
    return [el, "chip", c];
  }

  function normalizeGlass() {
    for (const el of [...marked]) {
      if (!el.isConnected || isExcluded(el) || safeMatches(el, ACTION_SEL) && !isForced(el)) { unmark(el); continue; }
      let k = baseKind.get(el);
      if (k !== "clear") {
        let host = null;
        for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
          if (marked.has(p) && origRgb.has(p)) { host = p; break; }
        }
        const hk = host ? baseKind.get(host) : null;
        const keepSubFloat = safeMatches(el, `${SUB_OVERLAY_SEL}, ${MODAL_SEL}, ${COMPOSER_SEL}, ${MENU_SEL}`);
        const keepBubble = k === "chip" && safeMatches(el, BUBBLE_SEL);
        if (host && hk !== "clear" && sameColor(origRgb.get(el), origRgb.get(host)) && !isForced(el) && !keepSubFloat && !keepBubble) {
          k = "clear";
        } else if (!keepSubFloat && !keepBubble && (k === "panel" || k === "field" || k === "content" || k === "dialog" || k === "float") && host) {
          for (let p = host; p && p !== document.documentElement; p = p.parentElement) {
            const bk = marked.has(p) ? baseKind.get(p) : null;
            if (bk === "panel" || bk === "field" || bk === "content" || bk === "dialog" || bk === "float") {
              k = k === "content" ? "panel" : "inner";
              break;
            }
          }
        }
      }
      const changed = el.getAttribute("data-codexwe-glass") !== k;
      if (changed) el.setAttribute("data-codexwe-glass", k);
      if (changed || el.style.getPropertyPriority("background-color") !== "important") paint(el, k);
    }
    updateOverlaps();
  }

  function intersects(a, b) {
    return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  }

  // 模态框会把底层设为 inert 或 pointer-events:none。只靠命中测试看不到这些字行。
  // 仅读取排版几何，不读取输入值。每次只计算落在候选浮层内的可见行。
  function collectLines(bounds, view) {
    const lines = [], clips = new Map([[document.body, view]]);
    const clipFor = el => {
      if (!el) return view;
      if (clips.has(el)) return clips.get(el);
      let clip = clipFor(el.parentElement);
      const cs = getComputedStyle(el);
      if (cs.position === "fixed") clip = view;
      if (cs.display !== "inline" && (cs.overflowX !== "visible" || cs.overflowY !== "visible")) {
        const r = el.getBoundingClientRect();
        const x = cs.overflowX !== "visible", y = cs.overflowY !== "visible";
        clip = { left: x ? Math.max(clip.left, r.left) : clip.left,
          right: x ? Math.min(clip.right, r.right) : clip.right,
          top: y ? Math.max(clip.top, r.top) : clip.top,
          bottom: y ? Math.min(clip.bottom, r.bottom) : clip.bottom };
      }
      clips.set(el, clip);
      return clip;
    };
    function add(el, r, popupOnly = false) {
      if (!intersects(r, view) || !bounds.some(b => intersects(b, r)) || isOurs(el)) return;
      if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return;
      const clip = clipFor(el);
      if (!intersects(clip, r)) return;
      lines.push({ el, popupOnly, left: Math.max(clip.left, r.left), right: Math.min(clip.right, r.right),
        top: Math.max(clip.top, r.top), bottom: Math.min(clip.bottom, r.bottom) });
    }
    const range = document.createRange();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement;
      if (!el || SKIP_TAGS.has(el.tagName) || el.tagName === "TEXTAREA") continue;
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) add(el, r);
    }
    // 空输入框的 placeholder 和原生输入值没有 DOM 文本节点；ProseMirror 空行内含 <br>，不能只靠 :empty。
    for (const el of document.querySelectorAll('input:not([type=hidden]), textarea, [data-placeholder], [aria-placeholder]')) {
      if (el.matches('input, textarea')) { if (!el.placeholder && !el.textLength) continue; }
      else if ((el.textContent || "").trim()) continue;
      add(el, el.getBoundingClientRect());
    }
    // 图片、视频等媒体不是文字，但透进菜单同样干扰阅读，按底层内容一并计入。
    for (const el of document.querySelectorAll("img, video, canvas, iframe, picture")) {
      if (isOurs(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 24 || r.height < 24 || !bounds.some(b => intersects(b, r))) continue;
      add(el, r);
    }
    // 可见按钮、开关与 SVG 图标同样属于底层界面控件；菜单或弹窗压在上面时需雾化背景，避免底层按钮透出。
    // 标记 popupOnly 仅参与浮层（菜单/下拉/对话框）判定，不影响普通吸顶条或输入框。
    const maxCtrlArea = innerWidth * innerHeight * 0.25;
    for (const el of document.querySelectorAll('button, [role="button"], [role="switch"], [role="combobox"], [role="checkbox"], [role="radio"], [role="tab"], svg')) {
      if (isOurs(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 10 || r.height < 10 || r.width * r.height > maxCtrlArea || !bounds.some(b => intersects(b, r))) continue;
      if (el.tagName !== "svg" && el.tagName !== "SVG") {
        const cs = getComputedStyle(el);
        const bg = toRgba(cs.backgroundColor);
        const bd = parseFloat(cs.borderTopWidth) > 0 && ((toRgba(cs.borderTopColor) || {}).a || 0) >= 0.15;
        if ((!bg || bg.a < 0.15) && !bd) continue;
      }
      add(el, r, true);
    }
    return lines;
  }

  function coversText(el, bounds, lines, popup) {
    const upper = [], lower = [];
    for (const line of lines) {
      if (line.popupOnly && !popup) continue;
      if (!intersects(line, bounds)) continue;
      if (el.contains(line.el)) upper.push(line);
      else if (!line.el.contains(el)) lower.push(line);
    }
    if (!lower.length) return false;
    for (const line of lower) {
      // 浮层（菜单、下拉、对话框）只要压着下层内容便雾化背景，不要求和它自己的文字相交。
      // 普通吸顶条属于页面本身，只在文字相交时雾化，错开后恢复透明。
      const hit = popup ? null : upper.find(u => intersects(line, u));
      if (!popup && !hit) continue;
      const area = hit || bounds;
      const x = (Math.max(line.left, area.left) + Math.min(line.right, area.right)) / 2;
      const y = (Math.max(line.top, area.top) + Math.min(line.bottom, area.bottom)) / 2;
      const top = document.elementFromPoint(x, y);
      // 用浏览器真实层叠顺序判定上层，底层不必可点击。
      if (el.contains(top) ||
          (popup && getComputedStyle(el).pointerEvents === "none" && !top?.closest(POPUP_SEL))) return true;
    }
    return false;
  }

  function updateOverlaps(refresh = true) {
    if (refresh) layers = [...document.querySelectorAll(LAYER_SEL)].filter(el =>
      !isOurs(el) && !isExcluded(el) && !safeMatches(el, ACTION_SEL) &&
      !el.matches("[data-radix-popper-content-wrapper]:has([role]), [data-floating-ui-portal]:has([role])"));
    const next = new Set(), candidates = [];
    const view = { top: 0, left: 0, bottom: innerHeight, right: innerWidth };
    for (const el of layers) {
      if (!el.isConnected) continue;
      const r = el.getBoundingClientRect();
      if (!intersects(r, view) || r.width < 8 || r.height < 8) continue;
      const popup = el.matches(POPUP_SEL) || ["float", "dialog"].includes(baseKind.get(el));
      // 输入框的空白、附件和工具栏属于同一块表面，打字改变行宽时不应反复切换雾化。
      const composer = el.matches(COMPOSER_SEL);
      const banner = el.matches(FOOTER_BANNER_SEL);
      if (!composer && !popup && !banner && el.querySelector(COMPOSER_SEL)) continue;
      if (!popup && getComputedStyle(el).pointerEvents === "none") continue;
      if (r.width * r.height > innerWidth * innerHeight * .85 && !el.matches(MODAL_SEL)) continue;
      // 浮层的字段、分区标题和底板属于同一层，不能互相遮挡。
      const host = el.parentElement?.closest(POPUP_SEL);
      if (host && !el.matches(POPUP_SEL) && !host.matches("[data-radix-popper-content-wrapper]")) continue;
      if (!popup && el.parentElement?.closest(COMPOSER_SEL) && !el.matches(COMPOSER_SEL)) continue;
      if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      // 排除圆角边缘和输入框外侧的留白，保持拖动、滚动时的判定稳定。
      const inset = Math.min(12, r.height / 4);
      const bounds = composer ? { top: r.top + inset, bottom: r.bottom - inset, left: r.left + inset, right: r.right - inset } : r;
      candidates.push({ el, r: bounds, popup: popup || composer || banner || el.matches(PINNED_CELL) });
    }
    if (candidates.length) {
      const lines = collectLines(candidates.map(c => c.r), view);
      for (const { el, r, popup } of candidates) {
        if (coversText(el, r, lines, popup)) next.add(el);
      }
    }
    // 几何读取结束后批量写入，只改变发生碰撞的上层，不改变页面或背板。
    for (const el of new Set([...overlapLayers, ...next])) {
      if (next.has(el) === overlapLayers.has(el)) continue;
      if (next.has(el)) {
        overlapLayers.add(el);
        el.setAttribute("data-codexwe-overlap", "1");
      } else {
        overlapLayers.delete(el);
        el.removeAttribute("data-codexwe-overlap");
      }
      if (marked.has(el)) paint(el, el.getAttribute("data-codexwe-glass"));
    }
  }
  function scanGlass(allowHidden = false) {
    if (!cfg || !cfg.enabled || !cfg.glass || !wallActive || hideAll || (document.hidden && !allowHidden)) return;
    const W = window.innerWidth, H = window.innerHeight, VA = W * H;
    if (!VA) return;

    const cols = 6, rows = 5;
    const pts = [];
    for (let i = 0; i < cols; i++) {
      const x = (i + 0.5) * W / cols;
      for (let j = 0; j < rows; j++) pts.push([x, (j + 0.5) * H / rows]);
      pts.push([x, 12], [x, H - 12]);
    }
    pts.push([12, 12], [60, 18], [140, 18], [W - 24, 15], [W - 60, 15], [16, H * 0.45], [W - 24, H * 0.45], [16, H - 14]);

    const seenPt = new Set();
    for (const [x, y] of pts) {
      let stack;
      try { stack = document.elementsFromPoint(x, y); } catch { continue; }
      for (const el of stack) {
        if (el === document.documentElement || el === document.body) break;
        if (seenPt.has(el)) continue;
        seenPt.add(el);
        if (isOurs(el) || marked.has(el)) continue;
        const d = decideEl(el, W, H, VA);
        if (d) mark(d[0], d[1], d[2]);
      }
    }

    // 输入框反向找外壳
    for (const f of document.querySelectorAll(FIELD_SEL)) {
      if (isOurs(f)) continue;
      const fr = f.getBoundingClientRect();
      if (fr.width < 100 || fr.height < 12) continue;
      let el = f, shell = false;
      for (let depth = 0; el && el !== document.body && depth < 10; depth++, el = el.parentElement) {
        if (marked.has(el)) { if (baseKind.get(el) !== "clear") break; continue; }
        if (isExcluded(el)) continue;
        const c = opaqueBg(getComputedStyle(el), 0.22);
        if (!c) continue;
        const r = el.getBoundingClientRect();
        if (r.width * r.height > VA * 0.45) break;
        if (el === f) { mark(el, "clear", c); continue; }
        if (!shell) { mark(el, "field", c); shell = true; }
        else mark(el, "inner", c);
      }
    }

    // 手动强制毛玻璃区域
    for (const sel of (cfg.glassForce || [])) {
      let list = [];
      try { list = [...document.querySelectorAll(sel)].slice(0, 20); } catch { continue; }
      for (const el of list) {
        if (isOurs(el)) continue;
        const c = origRgb.has(el) ? null : (opaqueBg(getComputedStyle(el), 0.05) || { r: 22, g: 24, b: 32 });
        if (!marked.has(el) || baseKind.get(el) === "clear" || baseKind.get(el) === "inner") mark(el, "panel", c || { r: 22, g: 24, b: 32 });
      }
    }

    // 侧栏切换按钮溯源
    for (const b of document.querySelectorAll(TOGGLE_SEL)) {
      if (isOurs(b)) continue;
      let el = b;
      for (let depth = 0; el && el !== document.body && depth < 6; depth++, el = el.parentElement) {
        if (marked.has(el)) { if (baseKind.get(el) !== "clear") break; continue; }
        if (isExcluded(el) || isHot(el) || safeMatches(el, ACTION_SEL)) continue;
        const c = opaqueBg(getComputedStyle(el), 0.32);
        if (!c) continue;
        const r = el.getBoundingClientRect();
        if (r.width * r.height > VA * 0.45) break;
        mark(el, r.width * r.height >= VA * 0.04 || edgeStrip(r, W, H) ? "panel" : "chip", c);
        break;
      }
    }

    // 增量小块扫描（带 10ms 时间片预算，不掉帧）
    const all = document.body ? document.body.getElementsByTagName("*") : [];
    const total = Math.min(all.length, 6000), now = Date.now(), t0 = performance.now();
    if (total) {
      if (chipCursor >= total) chipCursor = 0;
      let checked = 0;
      const todo = [];
      while (checked < total) {
        const el = all[chipCursor];
        chipCursor = (chipCursor + 1) % total;
        checked++;
        if (marked.has(el) || isOurs(el)) continue;
        const cn = el.getAttribute("class") || "";
        const seen = chipSeen.get(el);
        if (seen && seen[0] === cn && now - seen[1] < 22000) continue;
        const d = decideEl(el, W, H, VA);
        if (d === undefined) chipSeen.delete(el);
        else chipSeen.set(el, [cn, now]);
        if (d) todo.push(d);
        if ((checked & 63) === 0 && performance.now() - t0 > 10) break;
      }
      for (const [el, kind, c] of todo) mark(el, kind, c);
    }

    // 消息气泡（含独立对话页签和普通会话气泡）统一按 chip 标记，绝不漏网或按大小分成两套透明度
    for (const bub of document.querySelectorAll(BUBBLE_SEL)) {
      if (marked.has(bub) || isOurs(bub) || isExcluded(bub)) continue;
      const r = bub.getBoundingClientRect();
      if (r.width < 16 || r.height < 16 || r.bottom < -300 || r.top > H + 300) continue;
      const c = opaqueBg(getComputedStyle(bub), 0.25);
      if (c) mark(bub, "chip", c);
    }

    // 通用大面积 pointer-events:none 渐变遮罩与伪元素背景板兜底扫描（解决 elementsFromPoint 穿透导致的黑胶带）
    try {
      const pseCands = document.querySelectorAll('.pointer-events-none, [data-app-shell-surface-backing], [class*="backing"], [class*="footer-"], .sticky, [data-sticky]');
      for (const el of pseCands) {
        if (isOurs(el) || isExcluded(el)) continue;
        const r = el.getBoundingClientRect();
        const sticky = el.matches('.sticky, [data-sticky]');
        if (sticky ? (r.width < 100 || r.height < 16) : (r.width < 240 || r.height < 32)) continue;
        const cs = getComputedStyle(el);
        if (isEffect(el, cs)) continue;
        if (!marked.has(el)) {
          const bi = cs.backgroundImage || "";
          if (bi && bi !== "none" && /gradient/i.test(bi)) {
            mark(el, "clear", { r: 24, g: 24, b: 24 });
          }
        }
        const flags = [];
        for (const [ps, tag] of [["::before", "b"], ["::after", "a"]]) {
          const pcs = getComputedStyle(el, ps);
          if (pcs.content === "none" || isEffect(el, pcs)) continue;
          const c = toRgba(pcs.backgroundColor);
          const hasSolid = c && c.a >= 0.35;
          const hasGrad = pcs.backgroundImage && pcs.backgroundImage !== "none" && /gradient/i.test(pcs.backgroundImage);
          // 资料空间、插件这类页头用吸顶元素的 ::before 铺整条实心底。它在页面内而不是浮层里，
          // 按「普通区域」处理：实心底一并清透，滚动叠字时再由遮挡层临时接管。
          const stickyInPage = el.matches('.sticky, [data-sticky]') && !!el.closest("#root") && !el.closest(POPUP_SEL);
          if (hasGrad || (hasSolid && (stickyInPage || !el.matches('.sticky, [data-sticky]')))) flags.push(tag);
        }
        if (flags.length) {
          const val = flags.join(" ");
          if (el.getAttribute("data-codexwe-pse-clear") !== val) el.setAttribute("data-codexwe-pse-clear", val);
        }
      }
    } catch {}

    if (Date.now() - lastFull > 16000) lastFull = Date.now();
    normalizeGlass();
  }

  function flushFresh() {
    freshRaf = 0;
    if (!cfg || !cfg.enabled || !cfg.glass || !wallActive || hideAll || document.hidden) { freshSet.clear(); return; }
    const W = window.innerWidth, H = window.innerHeight, VA = W * H;
    if (!VA) { freshSet.clear(); return; }
    const list = [], uniq = new Set();
    for (const root of freshSet) {
      if (!root.isConnected || isOurs(root)) continue;
      if (!uniq.has(root)) { uniq.add(root); list.push(root); }
      const d = root.getElementsByTagName ? root.getElementsByTagName("*") : [];
      for (let i = 0; i < d.length && list.length < 900; i++) {
        if (!uniq.has(d[i])) { uniq.add(d[i]); list.push(d[i]); }
      }
    }
    freshSet.clear();
    const todo = [];
    for (const el of list) {
      if (marked.has(el) || isOurs(el)) continue;
      const d = decideEl(el, W, H, VA);
      if (d) todo.push(d);
    }
    for (const [el, kind, c] of todo) mark(el, kind, c);
    normalizeGlass();
  }

  function hexToRgbStr(hex) {
    const c = toRgba(hex);
    return c ? `${c.r},${c.g},${c.b}` : null;
  }

  // Chromium 在使用非 auto 的标准滚动条属性时会忽略 WebKit 伪元素。
  // 文档、设置和快切面板各自有样式作用域，复用同一套轨道与滑块。
  function scrollbarCss(scope) {
    const s = `:is(${scope}):not(.scrollbar-none, [data-w-scrollable], [class*="scrollbar-width:none"])`;
    return `@media (forced-colors: none) {
      ${s} { scrollbar-width: auto !important; scrollbar-color: auto !important; }
      ${s}::-webkit-scrollbar { width: 6px !important; height: 6px !important; }
      ${s}::-webkit-scrollbar,
      ${s}::-webkit-scrollbar-track,
      ${s}::-webkit-scrollbar-track-piece,
      ${s}::-webkit-scrollbar-corner,
      ${s}::-webkit-scrollbar-button,
      ${s}::-webkit-scrollbar-thumb {
        appearance: none !important;
        background: transparent !important;
        border: 0 !important;
        box-shadow: none !important;
      }
      ${s}::-webkit-scrollbar-button {
        display: none !important;
        width: 0 !important;
        height: 0 !important;
      }
      ${s}::-webkit-scrollbar-thumb {
        background: rgba(151,169,191,.76) !important;
        border-radius: 999px !important;
      }
      ${s}::-webkit-scrollbar-thumb:hover { background: rgba(124,165,219,.95) !important; }
    }`;
  }

  function applyRootCss() {
    if (!styleEl || !styleEl.isConnected) {
      styleEl = document.getElementById(STYLE_ID) || document.createElement("style");
      styleEl.id = STYLE_ID;
      document.head.appendChild(styleEl);
    }
    const on = !!(cfg && cfg.enabled && wallActive && !hideAll);
    if (!on) {
      styleEl.textContent = "";
      document.documentElement.removeAttribute("data-codexwe-on");
      return;
    }
    const fg = toRgba(getComputedStyle(document.body).color);
    const darkText = fg && (0.2126 * fg.r + 0.7152 * fg.g + 0.0722 * fg.b) / 255 < 0.45;
    const ink = darkText ? "20,24,32" : "255,255,255";
    document.documentElement.setAttribute("data-codexwe-on", "1");

    const rs = document.documentElement.style;
    rs.setProperty("--cw-alpha", String(cfg.panelOpacity ?? 0.55));
    rs.setProperty("--cw-content", String(cfg.contentOpacity ?? 0.30));
    rs.setProperty("--cw-chip", String(cfg.bubbleOpacity ?? 0.45));
    rs.setProperty("--cw-dialog", String(cfg.dialogOpacity ?? 0.62));
    rs.setProperty("--cw-float", String(cfg.floatOpacity ?? 0.60));
    const fog = Math.max(0, Math.min(40, Number(cfg.overlapBlur ?? 14)));
    const filter = px => cfg.lowSpec || !px ? "none" : `blur(${px}px) saturate(1.18)`;
    for (const [surface, amount] of [["panel", cfg.blur ?? 14], ["float", cfg.floatBlur ?? 18], ["dialog", cfg.dialogBlur ?? 18]]) {
      const px = Math.max(0, Math.min(40, Number(amount)));
      rs.setProperty(`--cw-${surface}-filter`, filter(px));
      rs.setProperty(`--cw-${surface}-fog`, filter(Math.max(px, fog)));
    }

    // 面板取色与文字增强独立。
    let tintRgb = null;
    rs.removeProperty("--cw-accent");
    if (cfg.themeFollow && palette && palette.avg) {
      const s = Math.max(0, Math.min(1, Number(cfg.themeStrength ?? 0.6)));
      const base = palette.dark ? 18 : 242;
      const mix = (v) => Math.round(base * (1 - s * 0.55) + v * (s * 0.55));
      tintRgb = `${mix(palette.avg[0])},${mix(palette.avg[1])},${mix(palette.avg[2])}`;
      if (cfg.themeAccent && palette.accentHex) rs.setProperty("--cw-accent", palette.accentHex);
    } else if (cfg.glassTintOn && cfg.glassTint) {
      tintRgb = hexToRgbStr(cfg.glassTint);
    }
    if (tintRgb) rs.setProperty("--cw-tint-override", tintRgb);
    else rs.removeProperty("--cw-tint-override");

    // 让小字的笔画保持干净。阴影只沿字形扩散，避免给整行或普通面板铺底。
    const textScope = `:is(#root, ${DIALOG_SEL}, [popover], [data-codexwe-glass="float"], [data-codexwe-glass="dialog"])`;
    let haloCss = "";
    if (cfg.textShadow) {
      const h = Math.max(0, Math.min(1, Number(cfg.textHalo ?? 0.55)));
      if (h > 0.02) {
        const lightHalo = cfg.haloColor === "light" || (cfg.haloColor === "auto" && darkText);
        const edge = lightHalo ? "255,255,255" : "0,0,0";
        const shade = strength => `rgba(${edge},${Math.min(.98, strength * h).toFixed(2)})`;
        // 描边画在填充之下，所以字芯亮度不受影响，加粗只加粗黑边、不磨损笔画（实测字芯明亮占比不随宽度变化）。
        // 宽度随字号递减到 24px 为止：12px 的说明文字最粗（约 2.1px），14px 约 2.0px，16px 约 1.9px。
        // Codex 的 OpenAI Sans 笔画比系统字体细，聊天正文默认也只有 13px，所以正文也要加粗。
        // 用当前壁纸、Codex 自带字体和真实引擎实测（DPR 1.25，强度 0.55，亮部最差一成）：小字 5.2:1 → 7.3:1，
        // 14–16px 正文 5.6:1 → 7.9:1；再粗一档只多 6%–8%，黑边却明显更重，所以取这一档。24px 及以上保持 1.49px。
        // em 在每个元素上按自己的字号解析，所以规则要落到每一种文字容器上（含 div），
        // 而不是只写在根上让后代继承一个已换算好的像素值。
        const stroke = cfg.textBoost ? `
          paint-order: stroke fill !important;
          -webkit-text-stroke: max(${(h * 2.7).toFixed(2)}px, calc(${(h * 4.93).toFixed(2)}px - ${(h * .0924).toFixed(4)}em)) rgba(${edge},${Math.min(.92, .55 + .65 * h).toFixed(2)}) !important;
        ` : "";
        // 内层锐利黑边勾清笔画，外层适度柔和暗晕压低复杂壁纸在字缝间的高频亮纹，且不铺整块面板底。
        const shadow = cfg.textBoost
          ? `0 0 1px ${shade(1.8)}, 0 0 2px ${shade(1.68)}, 0 0 4px ${shade(1.52)}, 0 1px 8px ${shade(1.22)}, 0 0 14px ${shade(.84)}`
          : `0 1px 2px ${shade(1)}`;
        // Codex 默认正文和说明用偏细的可变字重（430），12–16px 小字和密集 Markdown 在复杂亮壁纸上字芯易发虚；
        // 轻度抬高常规体字重到 500（不触碰粗体与标题），显著增强字芯存在感且几乎不改变换行。
        const weightBoost = cfg.textBoost ? `
          ${textScope} :is(p, li, td, th, dd, dt, small, .font-content, .text-secondary, .text-tertiary, .text-muted,
            .text-codex-description, .text-token-description-foreground, .text-token-text-secondary, .text-token-text-tertiary,
            [class*="writing-block-editor"] span, [data-app-shell-main-surface] [class*="truncate"]):not(strong, b, h1, h2, h3, h4, h5, h6, strong *, b *, h1 *, h2 *, h3 *, ${EFFECT_SEL}, .bg-primary-solid, .bg-primary-solid *) {
            font-weight: 500 !important;
          }
        ` : "";
        haloCss = `@media (forced-colors: none) {
          ${textScope}, ${textScope} :is(div, p, span, a, button, h1, h2, h3, h4, h5, h6, li, label, pre, code, kbd, small, strong, em, b, i, u,
            td, th, dd, dt, summary, abbr, time, blockquote, figcaption, input, select, .message-bubble, ${FIELD_SEL}),
          ${textScope} :is(input, textarea)::placeholder {
            text-shadow: ${shadow} !important;
            ${stroke}
          }
          ${weightBoost}
          ${textScope} :is(${EMOJI_SEL}, ${EFFECT_SEL}, ${SOLID_CONTROL}),
          ${textScope} :is(${EMOJI_SEL}, ${EFFECT_SEL}, ${SOLID_CONTROL}) * {
            -webkit-text-stroke-width: 0 !important;
            text-shadow: none !important;
          }
          ${cfg.textBoost && !cfg.lowSpec ? `
            ${textScope} :is(button, .app-shell-left-panel, [data-thread-scroll-footer], [data-app-shell-titlebar], [role="menuitem"]) svg:not(.bg-primary-solid *, .text-primary-solid *) {
              filter: drop-shadow(0 1px 1px ${shade(1.55)}) drop-shadow(0 0 2px ${shade(.95)});
            }` : ""}
        }`;
      }
    }
    const showPanelBorder = cfg.glassBorder && Number(cfg.panelOpacity ?? 0.42) > 0.04;
    const borderCss = showPanelBorder
      ? `[data-codexwe-glass="panel"], [data-codexwe-glass="field"], [data-codexwe-glass="dialog"], [data-codexwe-glass="float"] {
          box-shadow: inset 0 1px 0 rgba(255,255,255,.10), 0 0 0 1px rgba(255,255,255,.07) !important;
        }`
      : `[data-codexwe-glass="panel"], [data-codexwe-glass="field"], ${COMPOSER_SEL} {
          box-shadow: none !important;
        }
        [data-codexwe-glass="dialog"], [data-codexwe-glass="float"] {
          box-shadow: inset 0 1px 0 rgba(255,255,255,.10), 0 0 0 1px rgba(255,255,255,.08) !important;
        }`;

    const ringA = Math.max(0, Math.min(0.6, Number(cfg.composerRing ?? 0.14)));
    const composerCss = ringA > 0.01
      ? `[data-codexwe-glass="field"], ${COMPOSER_SEL} { outline: 1px solid rgba(${ink},${ringA}) !important; }`
      : `[data-codexwe-glass="field"], ${COMPOSER_SEL} { outline: none !important; }`;
    const fontCss = cfg.font ? `#root { font-family: ${cfg.font}, inherit !important; }` : "";
    const boostCss = cfg.textBoost && cfg.glass ? `@media (forced-colors: none) {
      ${textScope} {
        --color-text-secondary: rgba(${ink}, .99) !important;
        --color-text-tertiary: rgba(${ink}, .97) !important;
        --color-text-quaternary: rgba(${ink}, .94) !important;
        --color-text-muted: rgba(${ink}, .97) !important;
        --color-token-text-secondary: rgba(${ink}, .99) !important;
        --color-token-text-tertiary: rgba(${ink}, .97) !important;
        --color-token-description-foreground: rgba(${ink}, .98) !important;
        --color-codex-description: rgba(${ink}, .98) !important;
        /* 这几个在 Codex 里是“前景色掺 50%–70% 透明”的次级文字，直接用在说明、标签上会发虚。 */
        --app-color-text-foreground-secondary: rgba(${ink}, .99) !important;
        --app-color-text-foreground-tertiary: rgba(${ink}, .97) !important;
        --app-color-text-foreground-quaternary: rgba(${ink}, .94) !important;
        --color-text-secondary-ghost: rgba(${ink}, .98) !important;
        --color-text-secondary-outline: rgba(${ink}, .98) !important;
        --color-text-secondary-solid: rgba(${ink}, .99) !important;
      }
      ${textScope} :is(.text-muted, .text-secondary, .text-tertiary, .text-token-description-foreground,
        .text-token-text-secondary, .text-token-text-tertiary, .text-codex-description):not(:disabled, [aria-disabled="true"], ${EFFECT_SEL}, .bg-primary-solid, .bg-primary-solid *) {
        color: rgba(${ink}, .98) !important;
      }
      #root .app-shell-left-panel :is(.sidebar-item, .text-default):not(:disabled, [aria-disabled="true"], .bg-primary-solid, .text-primary-solid) {
        color: rgba(${ink}, .98) !important;
      }
      #root .app-shell-left-panel .sidebar-item svg:not([class*="text-"], [class*="status" i]) {
        color: rgba(${ink}, .94) !important;
      }
      ${textScope} :is(input, textarea)::placeholder { color: rgba(${ink}, .9) !important; opacity: 1 !important; }
      ${textScope} :is(button:disabled, button[aria-disabled="true"])[class~="disabled:opacity-40"] { opacity: .68 !important; }
    }` : "";
    // 原本就是透明的浮层外壳（例如 Radix 的定位容器）不能再铺第二层底色。
    const overlapCss = `
      [data-codexwe-overlap="1"] { backdrop-filter: var(--cw-panel-fog) !important; }
      :is(${MENU_SEL}, [data-side][data-state])[data-codexwe-overlap="1"] { backdrop-filter: var(--cw-float-fog) !important; }
      :is(${MODAL_SEL})[data-codexwe-overlap="1"]:not([data-side]) { backdrop-filter: var(--cw-dialog-fog) !important; }
    `;
    const accentCss = cfg.themeFollow && cfg.themeAccent && palette && palette.accentHex
      ? `#root ::selection { background: ${palette.accentHex}55 !important; } #root textarea, #root [contenteditable="true"] { caret-color: ${palette.accentHex} !important; }`
      : "";

    const exclude = (cfg.glassExclude || []).filter(s => typeof s === "string" && CSS.supports("selector(" + s + ")"));
    const unpainted = `:not([data-codexwe-glass]${exclude.length ? ", " + exclude.join(", ") : ""})`;
    const exclNot = exclude.length ? `:not(${exclude.join(", ")})` : "";
    // 用户消息气泡的文字色是按它自己的底色配的。底色被「气泡不透明度」调淡后，这层字就失去了依托。
    // 只有接近实底的气泡才沿用原来的字色。
    const bubbleInkCss = bubbleFollowsInk() ? `
      #root :is(${USER_BUBBLE_SEL}) {
        --color-text-user-message: rgba(${ink}, .96) !important;
        color: rgba(${ink}, .96) !important;
      }` : "";
    const codexNativeCss = cfg.glass ? `
      /* 新路由和预挂载的隐藏页在首帧就遵循原透明度，避免先露出原生深色底。 */
      #root :is(main, section, aside, header, footer, div, nav, article):is(.bg-surface, [class~="electron:bg-surface"],
        [class~="desktop:bg-surface"], [class~="windows:bg-surface"], .bg-page-search, .bg-surface-primary,
        .bg-surface-secondary, .bg-surface-elevated-primary, .bg-surface-elevated-secondary)${unpainted}:not(${ACTION_SEL}, ${POPUP_SEL}, ${EFFECT_SEL}) {
        background-color: rgba(var(--cw-tint-override, 24,24,24), var(--cw-content)) !important;
      }
      #root ${COMPOSER_SEL}${unpainted} {
        background-color: rgba(var(--cw-tint-override, 32,32,32), var(--cw-alpha)) !important;
        background-image: none !important;
        backdrop-filter: var(--cw-panel-filter) !important;
      }
      #root ${COMPOSER_SEL}[data-codexwe-overlap="1"]${exclNot} {
        backdrop-filter: var(--cw-panel-fog) !important;
        overflow: hidden !important;
      }
      /* Codex 主应用壳层和权限表自带 isolation:isolate 与 clip-path:border-box，
         会在 Chromium 中截断 Backdrop Root，导致输入框、吸底状态卡片与固定列的雾化无法穿透下层文字与壁纸。 */
      #root .isolate:has(main[data-app-shell-main-surface], ${COMPOSER_SEL}, ${PERMISSIONS_TABLE}, [data-thread-scroll-footer]),
      main[data-app-shell-main-surface]${exclNot} {
        isolation: auto !important;
        clip-path: none !important;
      }
      /* 会话中的已编辑文件行按钮、变更视图提示条背景与 Shadow DOM Diff 卡片同步走透明/毛玻璃，避免整块死黑底。 */
      #root [class*="turn-diff-file-row"] button[class*="bg-surface"]${exclNot}:not(:hover, :focus-visible) {
        background-color: rgba(var(--cw-tint-override, 24,24,24), var(--cw-content)) !important;
      }
      #root div.bg-primary-soft${exclNot}:not(${ACTION_SEL}, ${EFFECT_SEL}) {
        background-color: rgba(var(--cw-tint-override, 24,24,24), var(--cw-alpha)) !important;
      }
      #root diffs-container${exclNot} {
        --color-surface: rgba(var(--cw-tint-override, 24,24,24), var(--cw-content)) !important;
        --color-surface-secondary: rgba(var(--cw-tint-override, 24,24,24), var(--cw-alpha)) !important;
        --diffs-bg: rgba(var(--cw-tint-override, 24,24,24), var(--cw-content)) !important;
      }
      #root ${COMPOSER_SEL}${exclNot} :is([data-composer-input], [data-composer-body], [data-composer-attachments], .ProseMirror)${exclNot},
      #root [data-thread-composer-backdrop]${exclNot},
      #root [data-thread-scroll-footer]${exclNot} {
        background-color: transparent !important;
        background-image: none !important;
        box-shadow: none !important;
      }
      /* 右侧更改、来源等分组的吸顶标题只有 24–28px，顶部另铺了 8px 的 ::before。 */
      [data-summary-panel-variant] :is(header.sticky, [data-sticky])${exclNot}::before,
      :is(header.sticky, [data-sticky])[class*="before:bg-"][class*="app-shell-panel-background"]${exclNot}::before {
        background: transparent !important;
        box-shadow: none !important;
      }
      /* 菜单在挂载首帧（包括鼠标正停在上方时）即跟随浮层设置，保留菜单项悬停色。 */
      ${MENU_SEL}${unpainted} {
        background-color: rgba(var(--cw-tint-override, ${darkText ? "248,248,250" : "28,30,34"}), var(--cw-float)) !important;
        background-image: none !important;
        border-color: transparent !important;
        box-shadow: none !important;
      }
      ${MENU_SEL}${unpainted}:not([data-codexwe-overlap]) {
        backdrop-filter: var(--cw-float-filter) !important;
      }
      :is(${MENU_SEL}, ${MODAL_SEL}, .codex-dialog)${exclNot} {
        border-color: ${showPanelBorder ? "rgba(" + ink + ",.12)" : "transparent"} !important;
        box-shadow: none !important;
      }
      /* 搜索、创建项目和分享预览只在外层绘制一次玻璃，内层不再叠加底板。 */
      :is(${MODAL_SEL}):not([data-side], [data-slot=popover-content])${unpainted} {
        background: rgba(var(--cw-tint-override, ${darkText ? "248,248,250" : "28,30,34"}), var(--cw-dialog)) !important;
      }
      :is(${MODAL_SEL}):not([data-side], [data-slot=popover-content], [data-codexwe-overlap])${unpainted} {
        backdrop-filter: var(--cw-dialog-filter) !important;
      }
      :is(${MODAL_SEL}, ${MENU_SEL}) :is(.unified-search-surface, [cmdk-root], [cmdk-list], [cmdk-input],
        [data-desktop-search], [data-command-menu-search-state], .bg-surface, .bg-page-search, .bg-surface-secondary,
        .bg-surface-elevated-primary, .bg-surface-elevated-secondary, .sticky, input[type="text"], input[type="search"], textarea)${exclNot}:not(${ACTION_SEL}, ${MENU_SEL}, ${MODAL_SEL}, ${EFFECT_SEL}),
      #root :is([role="tree"], [data-file-tree], [data-summary-panel-variant], aside[data-resize-at-start])
        :is(.bg-surface, .bg-surface-secondary, .bg-page-search, [data-radix-scroll-area-viewport], [role="group"], [role="treeitem"]:not(:hover, [aria-selected="true"]))${exclNot}:not(${ACTION_SEL}) {
        background-color: transparent !important;
        background-image: none !important;
        box-shadow: none !important;
      }
      #root :is([role="tree"], [data-file-tree], aside[data-resize-at-start])${unpainted} {
        background-color: rgba(var(--cw-tint-override, 24,24,24), var(--cw-alpha)) !important;
        box-shadow: none !important;
      }
      dialog::backdrop, .codex-dialog-overlay { background: transparent !important; }
      /* 网站权限表用向外偏移的实色阴影补齐四角，并借助 clip-path 裁剪阴影。
         清除阴影后一并解除 isolation 与固定列 clip-path，保留原生圆角、吸附与滚动，同时让固定列雾化真正穿透底层按钮与壁纸。 */
      ${PERMISSIONS_TABLE}${exclNot},
      ${PERMISSIONS_TABLE}${exclNot} :is(thead, tbody, tr, th, td)${exclNot} {
        background: transparent !important;
        box-shadow: none !important;
        border-color: rgba(${ink},.12) !important;
      }
      ${PERMISSIONS_TABLE}${exclNot},
      ${PINNED_CELL}${exclNot} {
        isolation: auto !important;
        clip-path: none !important;
      }
      ${cfg.sliderFx !== false && !cfg.lowSpec ? `
        /* 只提亮模型选择器自带的粒子画布与刻度，不修改输入值、焦点或手势。 */
        [data-model-picker-power-slider-orbit-field] canvas,
        canvas[data-model-picker-power-slider-orbit-field] {
          filter: brightness(1.55) saturate(1.18) drop-shadow(0 0 1.5px rgba(202,245,255,.92)) !important;
        }
        ${POWER_TRACK} [class*="Tick-"]:not([data-locked="true"]) {
          box-shadow: 0 0 3px #fff, 0 0 6px #81dbff !important;
        }
        ${POWER_TRACK} [class*="Track-"] {
          box-shadow: inset 0 0 0 1px #bceaff66, 0 0 10px #159eff88 !important;
        }
        ${POWER_TRACK} [class*="Thumb-"] {
          box-shadow: 0 0 5px #fff, 0 0 12px #59caff !important;
        }
      ` : ""}
      /* 资料空间、插件等内嵌页头用吸顶元素的 ::before 铺整条实心底。首帧就清透，不等增量扫描。 */
      #root [data-app-shell-inline-page-header] :is(.sticky, [data-sticky])${exclNot}::before {
        background-color: transparent !important;
        background-image: none !important;
        box-shadow: none !important;
      }
      ${bubbleInkCss}
      .codex-dialog-overlay,
      #root .pointer-events-none[class*="app-shell-content-fade"],
      #root :is(.sticky, [data-sticky], header, footer)[class*="after:from-surface"]::after,
      #root :is(.sticky, [data-sticky], header, footer)[class*="before:from-surface"]::before,
      #root :is(.sticky, [data-sticky])[class*="after:bg-linear-"]::after,
      #root :is(.sticky, [data-sticky])[class*="before:bg-linear-"]::before,
      #root :is(.pointer-events-none, [aria-hidden="true"])[class*="from-surface"][class*="to-transparent"] {
        background: transparent !important;
        box-shadow: none !important;
      }
      /* Codex 26.1218+ 原生 pointer-events:none + 渐变黑条 + ::before/::after 不透明纯黑底板清透 */
      [data-app-shell-frame],
      [data-app-shell-surface-backing="true"],
      [data-app-shell-surface-backing="true"]::before,
      [data-app-shell-surface-backing="true"]::after,
      [data-app-shell-page-surface="true"],
      aside.app-shell-left-panel .sidebar-navigation,
      [data-thread-scroll-footer]::before,
      [data-thread-scroll-footer]::after,
      [class*="footer-"]:has([data-thread-composer-backdrop])::before,
      [class*="footer-"]:has([data-thread-composer-backdrop])::after,
      [data-app-shell-main-surface] [class*="footer-"].pointer-events-none::before,
      [data-app-shell-main-surface] [class*="footer-"].pointer-events-none::after,
      [data-app-shell-main-surface] [class*="MainContentTopFade"],
      [data-app-shell-main-surface] [data-app-shell-main-content-top-fade]:not(:has(*)),
      .messaging-root [class*="header-"].pointer-events-none,
      .messaging-root [class*="background-"].pointer-events-none,
      [data-codexwe-pse-clear~="b"]::before,
      [data-codexwe-pse-clear~="a"]::after {
        background-color: transparent !important;
        background-image: none !important;
        box-shadow: none !important;
      }
      /* 消除主面板边缘/分割线硬黑框与暗色描边 */
      [data-app-shell-frame],
      [data-app-shell-main-pane],
      [data-app-shell-main-surface],
      [data-app-shell-surface-backing="true"],
      [data-app-shell-workspace-row="true"],
      aside.app-shell-left-panel {
        border-color: ${showPanelBorder ? "rgba(255,255,255,.08)" : "transparent"} !important;
        box-shadow: none !important;
      }
      ${scrollbarCss("html, body, #root, body *")}
      /* 独立对话页签内的标题胶囊底与跳底圆钮底，改用轻透毛玻璃而非死纯黑 */
      :is([data-app-shell-main-surface], .messaging-root)
        :is(span, [class*="rounded-"]).pointer-events-none[class*="bg-surface"]:not(${EFFECT_SEL}) {
        background-color: rgba(var(--cw-tint-override, 24,24,24), var(--cw-chip, .22)) !important;
        box-shadow: none !important;
      }
      /* 标题栏右侧胶囊控件与停靠侧边栏融入毛玻璃 */
      [data-app-shell-titlebar="true"] [data-control-group]::before {
        background: rgba(var(--cw-tint-override, 28,32,44), var(--cw-alpha, .45)) !important;
        background-image: none !important;
      }
      [class*="app-shell-panel-background"]:not([data-codexwe-glass]) {
        background-color: rgba(var(--cw-tint-override, 22,24,32), var(--cw-alpha, .55)) !important;
        background-image: none !important;
      }
      /* 确保主内容区即使在重排时也由 --cw-content 统一控制 */
      main[data-app-shell-main-surface]${unpainted} {
        background-color: rgba(var(--cw-tint-override, 24,24,24), var(--cw-content, .3)) !important;
        background-image: none !important;
      }
    ` : "";

    const css = `
      html, body { background: transparent !important; }
      #root { position: relative !important; z-index: 1 !important; background: transparent !important; min-height: 100vh !important; }
      ${codexNativeCss}
      ${cfg.glass ? borderCss : ""}
      ${cfg.glass ? composerCss : ""}
      ${haloCss}
      ${fontCss}
      ${boostCss}
      ${overlapCss}
      ${accentCss}
    `;
    // 只改透明度或模糊半径时，根变量已更新，无需重建整张样式表。
    if (styleEl.textContent !== css) styleEl.textContent = css;
  }

  let scrollTimer = 0;
  let overlapTimer = 0;
  let domDirty = true;
  let isPainting = false;
  let visWired = false;

  function onVisChange() {
    if (!document.hidden && cfg && cfg.enabled && cfg.glass && wallActive && !hideAll) {
      domDirty = true;
      isPainting = true;
      try { scanGlass(false); } finally { isPainting = false; }
    }
  }

  function scanVisibleBubbles() {
    scrollTimer = 0;
    if (isPainting || !cfg || !cfg.enabled || !cfg.glass || !wallActive || hideAll || document.hidden) return;
    const H = window.innerHeight;
    let added = 0;
    isPainting = true;
    try {
      for (const bub of document.querySelectorAll(BUBBLE_SEL)) {
        if (marked.has(bub) || isOurs(bub) || isExcluded(bub)) continue;
        const r = bub.getBoundingClientRect();
        if (r.width < 16 || r.height < 16 || r.bottom < -250 || r.top > H + 250) continue;
        const c = opaqueBg(getComputedStyle(bub), 0.25);
        if (c) { mark(bub, "chip", c); added++; }
      }
      if (added) normalizeGlass();
    } finally {
      isPainting = false;
    }
  }

  function onScrollCapture(e) {
    if (!cfg || !cfg.enabled || !cfg.glass || !wallActive || hideAll) return;
    if (e.target && isOurs(e.target)) return;
    scheduleOverlapCheck();
    if (!scrollTimer) scrollTimer = setTimeout(scanVisibleBubbles, 140);
  }

  function scheduleOverlapCheck() {
    if (overlapTimer || !layers.length || document.hidden) return;
    overlapTimer = requestAnimationFrame(() => {
      overlapTimer = 0;
      if (!document.hidden) updateOverlaps(false);
    });
  }

  function startObserver() {
    if (!visWired) {
      visWired = true;
      document.addEventListener("visibilitychange", onVisChange);
      window.addEventListener("scroll", onScrollCapture, { capture: true, passive: true });
      window.addEventListener("resize", scheduleOverlapCheck);
      document.addEventListener("transitionend", scheduleOverlapCheck, true);
      document.addEventListener("animationend", scheduleOverlapCheck, true);
      document.addEventListener("input", scheduleOverlapCheck, true);
    }
    if (observer) return;
    // 绝不监听 "style" 属性！否则我们自己 paint() 写入 style 会触发 60fps 自激死循环导致严重卡顿
    observer = new MutationObserver((muts) => {
      if (isPainting || !cfg || !cfg.enabled || !cfg.glass || !wallActive || hideAll) return;
      let changed = false;
      for (const m of muts) {
        if (m.type === "attributes" && (m.target === document.documentElement || m.target === document.body)) {
          applyRootCss();
        }
        if (isOurs(m.target.nodeType === 1 ? m.target : m.target.parentElement)) continue;
        changed = true;
        if (m.type === "childList") {
          for (const n of m.addedNodes) {
            if (n.nodeType === 1 && !isOurs(n) && !marked.has(n) && freshSet.size < 180) {
              freshSet.add(n);
              domDirty = true;
            }
          }
        } else if (m.type === "attributes" && m.target.nodeType === 1 && freshSet.size < 180) {
          freshSet.add(m.target);
          domDirty = true;
        }
      }
      if (!changed) return;
      if (freshSet.size) {
        if (overlapTimer) { cancelAnimationFrame(overlapTimer); overlapTimer = 0; }
        if (!freshRaf) freshRaf = requestAnimationFrame(flushFresh);
      } else if (!freshRaf) scheduleOverlapCheck();
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme", "data-color-mode"] });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class", "data-theme", "data-state", "hidden", "open", "role", "inert"] });
    scanTimer = setInterval(() => {
      if (!domDirty) return;
      domDirty = false;
      scanGlass();
    }, 3500);
  }

  function stopObserver() {
    if (visWired) {
      document.removeEventListener("visibilitychange", onVisChange);
      window.removeEventListener("scroll", onScrollCapture, true);
      window.removeEventListener("resize", scheduleOverlapCheck);
      document.removeEventListener("transitionend", scheduleOverlapCheck, true);
      document.removeEventListener("animationend", scheduleOverlapCheck, true);
      document.removeEventListener("input", scheduleOverlapCheck, true);
      visWired = false;
    }
    if (observer) { observer.disconnect(); observer = null; }
    if (scanTimer) { clearInterval(scanTimer); scanTimer = null; }
    if (scrollTimer) { clearTimeout(scrollTimer); scrollTimer = 0; }
    if (overlapTimer) { cancelAnimationFrame(overlapTimer); overlapTimer = 0; }
    if (freshRaf) { cancelAnimationFrame(freshRaf); freshRaf = 0; }
    freshSet.clear();
  }

  // ---- 手动点选毛玻璃区域（点击切换强制毛玻璃 / 排除，右键或 Esc 退出）----
  function buildSelector(el) {
    if (!el || el === document.body || el === document.documentElement) return "";
    if (el.id && /^[A-Za-z][\w-]{0,60}$/.test(el.id)) return `#${CSS.escape(el.id)}`;
    const testId = el.getAttribute("data-testid");
    if (testId) return `[data-testid="${CSS.escape(testId)}"]`;
    const parts = [];
    let cur = el;
    for (let depth = 0; cur && cur !== document.body && depth < 4; depth++, cur = cur.parentElement) {
      let seg = cur.tagName.toLowerCase();
      const cls = [...(cur.classList || [])].filter(c => c.length < 40 && !/^(hover|focus|active|open|show)/.test(c)).slice(0, 2);
      if (cls.length) seg += "." + cls.map(c => CSS.escape(c)).join(".");
      const sibs = cur.parentElement ? [...cur.parentElement.children].filter(x => x.tagName === cur.tagName) : [];
      if (sibs.length > 1) seg += `:nth-of-type(${sibs.indexOf(cur) + 1})`;
      parts.unshift(seg);
      if (cur.id) break;
    }
    return parts.join(" > ");
  }

  function stopPicker() {
    if (!pickerState) return;
    pickerState.cleanup();
    pickerState = null;
  }

  function startPicker(onChange, onDone) {
    stopPicker();
    const ov = document.createElement("div");
    ov.id = "codexwe-glass-picker";
    ov.setAttribute("data-codexwe-ui", "1");
    ov.style.cssText = "position:fixed;inset:0;z-index:2147483640;pointer-events:none;";
    const box = document.createElement("div");
    box.style.cssText = "position:fixed;border:2px dashed #7aa7ff;background:rgba(122,167,255,.16);border-radius:8px;transition:all .06s;pointer-events:none;";
    const tip = document.createElement("div");
    tip.style.cssText = "position:fixed;left:50%;top:16px;transform:translateX(-50%);padding:8px 16px;border-radius:999px;background:rgba(18,20,28,.92);color:#eef1f8;font:13px/1.4 'Microsoft YaHei UI',sans-serif;border:1px solid rgba(122,167,255,.5);box-shadow:0 8px 28px rgba(0,0,0,.45);pointer-events:auto;";
    tip.textContent = "左键点选面板切换「毛玻璃 / 排除」 · 右键或按 Esc 结束";
    ov.append(box, tip);
    document.body.appendChild(ov);

    let hoverEl = null;
    const onMove = (e) => {
      const stack = document.elementsFromPoint(e.clientX, e.clientY);
      hoverEl = stack.find(el => el !== document.body && el !== document.documentElement && !isOurs(el)) || null;
      if (!hoverEl) { box.style.display = "none"; return; }
      const r = hoverEl.getBoundingClientRect();
      box.style.display = "block";
      box.style.left = r.left + "px"; box.style.top = r.top + "px";
      box.style.width = r.width + "px"; box.style.height = r.height + "px";
      const isG = marked.has(hoverEl) && baseKind.get(hoverEl) !== "clear";
      box.style.borderColor = isG ? "#ff8a8a" : "#7fdc95";
      box.style.background = isG ? "rgba(255,138,138,.16)" : "rgba(127,220,149,.16)";
      tip.textContent = isG
        ? "红框：该区域已是毛玻璃，左键点击将【还原为不透明】 · 右键或 Esc 结束"
        : "绿框：该区域目前不透明，左键点击将【加上毛玻璃】 · 右键或 Esc 结束";
    };
    const onClick = (e) => {
      e.preventDefault(); e.stopPropagation();
      if (!hoverEl) return;
      const sel = buildSelector(hoverEl);
      if (!sel) return;
      const force = [...(cfg.glassForce || [])];
      const excl = [...(cfg.glassExclude || [])];
      const currentlyGlass = marked.has(hoverEl) && baseKind.get(hoverEl) !== "clear";
      if (currentlyGlass) {
        const fi = force.indexOf(sel);
        if (fi >= 0) force.splice(fi, 1);
        if (!excl.includes(sel)) excl.push(sel);
        unmark(hoverEl);
      } else {
        const ei = excl.indexOf(sel);
        if (ei >= 0) excl.splice(ei, 1);
        if (!force.includes(sel)) force.push(sel);
        mark(hoverEl, "panel", { r: 22, g: 24, b: 32 });
      }
      onChange && onChange({ glassForce: force, glassExclude: excl });
    };
    const onCtx = (e) => { e.preventDefault(); e.stopPropagation(); finish(); };
    const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); finish(); } };

    const cleanup = () => {
      window.removeEventListener("mousemove", onMove, true);
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("contextmenu", onCtx, true);
      window.removeEventListener("keydown", onKey, true);
      ov.remove();
    };
    const finish = () => { stopPicker(); onDone && onDone(); };

    window.addEventListener("mousemove", onMove, true);
    window.addEventListener("click", onClick, true);
    window.addEventListener("contextmenu", onCtx, true);
    window.addEventListener("keydown", onKey, true);
    pickerState = { cleanup };
  }

  function updateFast(nextCfg, { nextPalette } = {}) {
    if (nextCfg) cfg = nextCfg;
    if (nextPalette !== undefined) palette = nextPalette;
    applyRootCss();
  }

  function update(nextCfg, { active, hidden, nextPalette, rescan = true } = {}) {
    if (nextCfg) cfg = nextCfg;
    if (active !== undefined) wallActive = !!active;
    if (hidden !== undefined) hideAll = !!hidden;
    if (nextPalette !== undefined) palette = nextPalette;

    applyRootCss();
    if (cfg && cfg.enabled && cfg.glass && wallActive && !hideAll) {
      startObserver();
      if (rescan) {
        isPainting = true;
        try { scanGlass(true); } finally { isPainting = false; }
      }
    } else {
      stopObserver();
      clearGlass();
    }
  }

  function destroy() {
    stopPicker();
    stopObserver();
    clearGlass();
    if (styleEl) { try { styleEl.remove(); } catch {} styleEl = null; }
    document.documentElement.removeAttribute("data-codexwe-on");
  }

  return { update, updateFast, scanGlass, startPicker, stopPicker, destroy, scrollbarCss, markedCount: () => marked.size };
})();
