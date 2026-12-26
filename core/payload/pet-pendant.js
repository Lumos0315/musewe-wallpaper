// Hanging pendant with a bundled transparent WebP and optional custom outfits.
const PetPendant = (() => {
  const HOST_ID = "codexwe-pendant-host";
  const DEFAULT_IMAGE = "core/payload/assets/default-pendant.webp";

  // 资源缺失时保留原有的矢量挂饰，设置入口仍可用。
  const DEFAULT_SVG = `
    <svg class="cw-default-svg" viewBox="0 0 128 128" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="cw-ring" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#c9e2ff"/>
          <stop offset="50%" stop-color="#8ab4ff"/>
          <stop offset="100%" stop-color="#c49bff"/>
        </linearGradient>
        <linearGradient id="cw-gem" x1="0.15" y1="0.05" x2="0.85" y2="0.95">
          <stop offset="0%" stop-color="#f2f8ff"/>
          <stop offset="35%" stop-color="#a5cbff"/>
          <stop offset="78%" stop-color="#7c8cff"/>
          <stop offset="100%" stop-color="#5b4ee6"/>
        </linearGradient>
        <linearGradient id="cw-shine" x1="0" y1="0" x2="0.8" y2="1">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.82"/>
          <stop offset="55%" stop-color="#ffffff" stop-opacity="0.12"/>
          <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
        </linearGradient>
        <radialGradient id="cw-halo" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#fff6c2" stop-opacity="0.95"/>
          <stop offset="55%" stop-color="#a5cbff" stop-opacity="0.35"/>
          <stop offset="100%" stop-color="#a5cbff" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <!-- 顶部金属挂环 -->
      <circle cx="64" cy="11" r="6.5" fill="none" stroke="url(#cw-ring)" stroke-width="3.2"/>
      <!-- 外围倾斜星环（纯矢量无高斯模糊滤镜，0 GPU 滤镜开销） -->
      <ellipse cx="64" cy="69" rx="52" ry="18" transform="rotate(-16 64 69)" fill="none" stroke="#9ec5ff" stroke-width="5.2" stroke-opacity="0.22"/>
      <ellipse cx="64" cy="69" rx="52" ry="18" transform="rotate(-16 64 69)" fill="none" stroke="url(#cw-ring)" stroke-width="2.6" stroke-opacity="0.92"/>
      <circle cx="112" cy="55" r="7.5" fill="url(#cw-halo)"/>
      <circle cx="112" cy="55" r="3.2" fill="#fff8d6"/>
      <circle cx="18" cy="83" r="2.3" fill="#c9e6ff"/>
      <!-- 1:1 饱满圆润水晶核主体 -->
      <rect x="26" y="24" width="76" height="86" rx="36" fill="url(#cw-gem)" stroke="rgba(255,255,255,0.65)" stroke-width="2.4"/>
      <!-- 晶体切面高光 -->
      <path d="M40 34 C54 27, 74 27, 88 35 C77 52, 53 56, 36 48 Z" fill="url(#cw-shine)"/>
      <path d="M64 26 L88 54 L64 106 L40 54 Z" fill="rgba(255,255,255,0.10)"/>
      <!-- 可跟随鼠标微动的星瞳表情 -->
      <g class="cw-eyes">
        <ellipse cx="50" cy="69" rx="5.2" ry="6.6" fill="#18203c"/>
        <ellipse cx="78" cy="69" rx="5.2" ry="6.6" fill="#18203c"/>
        <circle cx="48.3" cy="66.5" r="2.1" fill="#ffffff"/>
        <circle cx="76.3" cy="66.5" r="2.1" fill="#ffffff"/>
        <circle cx="51.8" cy="71.6" r="1.0" fill="#a8d8ff"/>
        <circle cx="79.8" cy="71.6" r="1.0" fill="#a8d8ff"/>
        <ellipse cx="41.5" cy="76.5" rx="4.6" ry="2.4" fill="#ff9ac4" fill-opacity="0.55"/>
        <ellipse cx="86.5" cy="76.5" rx="4.6" ry="2.4" fill="#ff9ac4" fill-opacity="0.55"/>
        <path d="M58 77 Q64 82.5 70 77" fill="none" stroke="#18203c" stroke-width="2.6" stroke-linecap="round"/>
      </g>
      <!-- 底部小星芒吊坠 -->
      <circle cx="64" cy="120" r="8" fill="url(#cw-halo)"/>
      <path d="M64 111 L66.8 117.2 L73 120 L66.8 122.8 L64 127 L61.2 122.8 L55 120 L61.2 117.2 Z" fill="#fff3b8"/>
    </svg>
  `;

  let host = null;
  let shadow = null;
  let wrap = null;
  let cordEl = null;
  let charmEl = null;
  let bubbleEl = null;
  let menuEl = null;

  let cfg = null;
  let hideAll = false;
  let actions = {};
  const imageKeys = new WeakMap();
  let defaultImage = null;
  let idleTimer = null;
  let sleepTimer = null;
  let sleeping = false;
  let bubbleTimer = null;
  let lastInputAt = Date.now();
  let patTrack = { lastX: 0, dir: 0, flips: 0, at: 0 };

  const CSS = `
    :host { all: initial; position: fixed; inset: 0; pointer-events: none; z-index: 2147483000; font-family: "Segoe UI", "Microsoft YaHei UI", sans-serif; }
    .cw-wrap {
      position: fixed; top: 0; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center;
      pointer-events: none; user-select: none; transform-origin: 50% 0;
    }
    .cw-wrap.sway { animation: cw-swing 1.6s ease-in-out 1; }
    .cw-wrap.dragging { animation: none; }
    .cw-wrap.hop { animation: cw-hop .55s cubic-bezier(.25,.9,.3,1.2) !important; }
    .cw-wrap.spin .cw-charm { animation: cw-spin .65s ease !important; }
    .cw-wrap.stretch .cw-charm { animation: cw-stretch .7s ease !important; }
    .cw-wrap.sleep .cw-charm { opacity: .82; }
    @keyframes cw-swing { 0%,100% { transform: translateX(-50%) rotate(0deg); } 25% { transform: translateX(-50%) rotate(3.2deg); } 75% { transform: translateX(-50%) rotate(-3.2deg); } }
    @keyframes cw-hop { 0%{transform:translateX(-50%) translateY(0)} 40%{transform:translateX(-50%) translateY(-14px) scale(1.06)} 100%{transform:translateX(-50%) translateY(0)} }
    @keyframes cw-spin { 0%{transform:rotate(0deg)} 100%{transform:rotate(360deg)} }
    @keyframes cw-stretch { 0%,100%{transform:scale(1,1)} 45%{transform:scale(0.92,1.12)} }
    .cw-cord {
      width: 2px; border-radius: 99px;
      background: linear-gradient(to bottom, rgba(255,255,255,.35), rgba(220,235,255,.88));
      transition: height .18s cubic-bezier(.2,.9,.3,1.3);
      pointer-events: none;
    }
    .cw-charm {
      position: relative; pointer-events: auto; cursor: grab; display: grid; place-items: center;
      transition: transform .18s cubic-bezier(.2,.9,.3,1.3);
    }
    .cw-charm:hover { transform: scale(1.08); }
    .cw-charm:active { cursor: grabbing; transform: scale(0.96); }
    .cw-visual { width: 100%; height: 100%; min-width: 0; min-height: 0; }
    .cw-charm img { width: 100%; height: 100%; object-fit: contain; pointer-events: none; display: block; }
    .cw-wrap:has(.cw-default-pendant) { transform-origin: 32% 0; }
    .cw-charm:has(.cw-default-pendant) { transform-origin: 32% 0; }
    .cw-wrap:has(.cw-default-pendant) .cw-cord {
      width: var(--cw-cord-width);
      transform: translateX(var(--cw-cord-offset));
      background: repeating-linear-gradient(145deg, #dc996f 0 1px, #ffdab0 1px 4px);
      box-shadow: 0 0 0 .7px #613d35, 0 0 2px #fff9;
      border-radius: 0; padding-bottom: 1px; margin-bottom: -1px;
    }
    .cw-zzz { position: absolute; right: -8px; top: -6px; font-size: 13px; font-weight: 700; color: #dbeafe; text-shadow: 0 2px 6px rgba(0,0,0,.6); opacity: 0; pointer-events: none; }
    .cw-wrap.sleep .cw-zzz { opacity: 1; animation: cw-zzz 2.2s ease-in-out infinite; }
    @keyframes cw-zzz { 0%,100%{transform:translate(0,0) scale(.9);opacity:.55} 50%{transform:translate(4px,-8px) scale(1.1);opacity:1} }
    .cw-heart { position: absolute; left: 50%; top: 0; font-size: 14px; pointer-events: none; animation: cw-heart .9s ease-out forwards; }
    @keyframes cw-heart { 0%{transform:translate(-50%,0) scale(.6);opacity:1} 100%{transform:translate(-50%,-34px) scale(1.25);opacity:0} }
    .cw-bubble {
      position: absolute; top: calc(100% + 8px); left: 50%; transform: translateX(-50%) translateY(-4px);
      white-space: nowrap; max-width: 240px; overflow: hidden; text-overflow: ellipsis;
      padding: 6px 12px; border-radius: 999px; font-size: 12px; color: #f1f5f9;
      background: rgba(20,24,34,var(--cw-float,.6)); border: 1px solid rgba(255,255,255,.16);
      backdrop-filter: var(--cw-float-fog, blur(18px)); text-shadow: 0 1px 3px #000;
      opacity: 0; display: none; pointer-events: none; transition: opacity .22s ease, transform .22s ease;
    }
    .cw-bubble.show { display: block; opacity: 1; transform: translateX(-50%) translateY(0); pointer-events: auto; cursor: pointer; }
    .cw-menu {
      position: fixed; min-width: 170px; padding: 6px; border-radius: 12px; display: none; flex-direction: column; gap: 2px;
      background: rgba(22,24,32,var(--cw-float,.6)); border: 1px solid rgba(255,255,255,.16);
      box-shadow: 0 8px 24px rgba(0,0,0,.16); backdrop-filter: var(--cw-float-fog, blur(18px));
      text-shadow: 0 1px 2px #000d, 0 0 5px #000b;
      pointer-events: auto; z-index: 2147483001;
    }
    .cw-menu.open { display: flex; }
    .cw-menu button {
      all: unset; padding: 7px 11px; border-radius: 8px; font-size: 12.5px; color: #e8edf5;
      cursor: pointer; display: flex; align-items: center; justify-content: space-between; gap: 12px;
    }
    .cw-menu button:hover { background: rgba(122,167,255,.22); }
    .cw-menu .sep { height: 1px; background: rgba(255,255,255,.1); margin: 4px 2px; }
    .cw-menu small { color: #d3dcea; font-size: 11px; }
  `;

  function ensureDom() {
    if (host && host.isConnected) return;
    host = document.getElementById(HOST_ID) || document.createElement("div");
    host.id = HOST_ID;
    host.setAttribute("data-codexwe-ui", "1");
    shadow = host.shadowRoot || host.attachShadow({ mode: "open" });
    shadow.innerHTML = `<style>${CSS}</style>
      <div class="cw-wrap">
        <div class="cw-cord"></div>
        <div class="cw-charm" title="点击或下拉打开壁纸设置 · 拖动挪位置 · 滚轮切壁纸 · 右键菜单">
          <div class="cw-visual"></div>
          <span class="cw-zzz">Zzz</span>
        </div>
        <div class="cw-bubble"></div>
      </div>
      <div class="cw-menu"></div>`;
    wrap = shadow.querySelector(".cw-wrap");
    cordEl = shadow.querySelector(".cw-cord");
    charmEl = shadow.querySelector(".cw-charm");
    bubbleEl = shadow.querySelector(".cw-bubble");
    menuEl = shadow.querySelector(".cw-menu");
    document.body.appendChild(host);
    bindInteractions();
  }

  function say(text, ms = 3600) {
    if (!bubbleEl || !text) return;
    bubbleEl.textContent = text;
    bubbleEl.classList.add("show");
    if (bubbleTimer) clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(() => bubbleEl.classList.remove("show"), ms);
  }

  function triggerAnim(cls) {
    if (!wrap) return;
    wrap.classList.remove("hop", "spin", "stretch");
    void wrap.offsetWidth;
    wrap.classList.add(cls);
    setTimeout(() => wrap && wrap.classList.remove(cls), 750);
  }

  function spawnHeart() {
    if (!charmEl) return;
    const h = document.createElement("span");
    h.className = "cw-heart";
    h.textContent = ["💗", "✨", "💙", "⭐"][Math.floor(Math.random() * 4)];
    h.style.left = (30 + Math.random() * 40) + "%";
    charmEl.appendChild(h);
    setTimeout(() => h.remove(), 920);
  }

  function wakeUp() {
    lastInputAt = Date.now();
    if (!sleeping) return;
    sleeping = false;
    wrap && wrap.classList.remove("sleep");
    triggerAnim("hop");
    if (cfg && cfg.petIdle && cfg.petIdle.greet) {
      const hr = new Date().getHours();
      const g = hr < 6 ? "夜深啦，注意休息～" : hr < 11 ? "早上好呀！" : hr < 14 ? "中午好～" : hr < 18 ? "下午好，继续加油！" : "晚上好呀～";
      say(g, 3200);
    }
  }

  function closeMenu() {
    if (menuEl) menuEl.classList.remove("open");
  }

  function openMenu(x, y) {
    if (!menuEl || !cfg) return;
    const items = [
      { label: "⚙ 打开壁纸设置", hint: cfg.hotkeys?.settings || "Ctrl+Alt+W", fn: () => actions.openSettings && actions.openSettings() },
      { label: "🖼 快捷切换壁纸", hint: cfg.hotkeys?.quick || "Ctrl+Alt+Q", fn: () => actions.openQuick && actions.openQuick() },
      { sep: true },
      { label: "⏭ 下一张壁纸", fn: () => actions.nextWall && actions.nextWall() },
      { label: "⏮ 上一张壁纸", fn: () => actions.prevWall && actions.prevWall() },
      { label: cfg.paused ? "▶ 继续播放壁纸" : "⏸ 暂停壁纸", fn: () => actions.togglePause && actions.togglePause() },
      { sep: true },
      { label: "🎯 手动点选毛玻璃区域", fn: () => actions.pickGlass && actions.pickGlass() },
      { label: "👁 一键隐藏 / 恢复", hint: cfg.hotkeys?.hide || "Ctrl+Alt+H", fn: () => actions.toggleHide && actions.toggleHide() }
    ];
    menuEl.innerHTML = "";
    for (const it of items) {
      if (it.sep) {
        const s = document.createElement("div"); s.className = "sep"; menuEl.appendChild(s);
        continue;
      }
      const b = document.createElement("button");
      b.innerHTML = `<span>${it.label}</span>${it.hint ? `<small>${it.hint}</small>` : ""}`;
      b.addEventListener("click", () => { closeMenu(); it.fn(); });
      menuEl.appendChild(b);
    }
    const left = Math.min(window.innerWidth - 200, Math.max(8, x));
    const top = Math.min(window.innerHeight - 280, Math.max(8, y));
    menuEl.style.left = left + "px";
    menuEl.style.top = top + "px";
    menuEl.classList.add("open");
  }

  function bindInteractions() {
    bubbleEl.addEventListener("click", () => bubbleEl.classList.remove("show"));

    // 拖拽挪位置 / 下拉绳子开设置 / 单击开设置
    let drag = null;
    charmEl.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      wakeUp();
      closeMenu();
      e.preventDefault();
      charmEl.setPointerCapture(e.pointerId);
      const baseCord = Number(cfg?.pet?.cord ?? 32);
      const curLeft = parseFloat(wrap.style.left) || (window.innerWidth * Number(cfg?.pet?.xRatio ?? 0.88));
      drag = { sx: e.clientX, sy: e.clientY, curLeft, baseCord, moved: false, pulled: false };
      wrap.classList.add("dragging");
    });

    charmEl.addEventListener("pointermove", (e) => {
      if (!drag) {
        // 摸头互动
        if (cfg && cfg.petPat) {
          const r = charmEl.getBoundingClientRect();
          if (e.clientY - r.top <= r.height * 0.55) {
            const dx = e.clientX - patTrack.lastX;
            if (Math.abs(dx) > 6) {
              const dir = dx > 0 ? 1 : -1;
              const now = Date.now();
              if (now - patTrack.at > 900) patTrack.flips = 0;
              if (patTrack.dir && dir !== patTrack.dir) patTrack.flips++;
              patTrack.dir = dir; patTrack.lastX = e.clientX; patTrack.at = now;
              if (patTrack.flips >= 3) {
                patTrack.flips = 0;
                wakeUp();
                spawnHeart();
                triggerAnim("hop");
                actions.playSfx && actions.playSfx("pet");
              }
            }
          }
        }
        return;
      }
      const dx = e.clientX - drag.sx;
      const dy = e.clientY - drag.sy;
      if (Math.hypot(dx, dy) > 6) drag.moved = true;
      // 垂直下拉触发拉绳
      if (dy > 14 && Math.abs(dy) > Math.abs(dx)) {
        const pull = Math.min(72, dy);
        cordEl.style.height = (drag.baseCord + pull) + "px";
        drag.pulled = pull >= 42;
      } else {
        const nx = Math.max(40, Math.min(window.innerWidth - 40, drag.curLeft + dx));
        wrap.style.left = nx + "px";
      }
    });

    const endDrag = (e) => {
      if (!drag) return;
      const d = drag;
      drag = null;
      wrap.classList.remove("dragging");
      cordEl.style.height = d.baseCord + "px";
      try { charmEl.releasePointerCapture(e.pointerId); } catch {}
      if (!d.moved || d.pulled) {
        triggerAnim("hop");
        actions.playSfx && actions.playSfx("pet");
        actions.openSettings && actions.openSettings();
      } else {
        const ratio = Math.max(0.05, Math.min(0.95, (parseFloat(wrap.style.left) || 0) / Math.max(1, window.innerWidth)));
        if (cfg && cfg.pet) {
          Bridge.rpc("saveConfig", { patch: { pet: { ...cfg.pet, xRatio: +ratio.toFixed(4) } } }).catch(() => {});
        }
      }
    };
    charmEl.addEventListener("pointerup", endDrag);
    charmEl.addEventListener("pointercancel", endDrag);

    // 滚轮切壁纸
    charmEl.addEventListener("wheel", (e) => {
      if (!cfg || !cfg.petWheel) return;
      e.preventDefault();
      wakeUp();
      if (e.deltaY > 0) actions.nextWall && actions.nextWall();
      else actions.prevWall && actions.prevWall();
    }, { passive: false });

    charmEl.addEventListener("pointerenter", () => {
      if (wrap && !wrap.classList.contains("dragging")) {
        wrap.classList.remove("sway");
        void wrap.offsetWidth;
        wrap.classList.add("sway");
      }
    });

    // 右键菜单
    charmEl.addEventListener("contextmenu", (e) => {
      e.preventDefault(); e.stopPropagation();
      openMenu(e.clientX, e.clientY);
    });
  }

  let eyeLastAt = 0;
  let lastEyeX = 999, lastEyeY = 999;
  function onGlobalMouseMove(e) {
    lastInputAt = Date.now();
    if (!charmEl || !cfg || !cfg.petIdle || !cfg.petIdle.follow || sleeping) return;
    const now = performance.now();
    if (now - eyeLastAt < 38) return;
    eyeLastAt = now;
    const eyes = charmEl.querySelector(".cw-eyes");
    if (!eyes) return;
    const r = charmEl.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const dx = +Math.max(-3.2, Math.min(3.2, (e.clientX - cx) / 55)).toFixed(1);
    const dy = +Math.max(-2.2, Math.min(2.2, (e.clientY - cy) / 55)).toFixed(1);
    if (Math.abs(dx - lastEyeX) < 0.25 && Math.abs(dy - lastEyeY) < 0.25) return;
    lastEyeX = dx; lastEyeY = dy;
    eyes.setAttribute("transform", `translate(${dx},${dy})`);
  }

  function onGlobalClick(e) {
    if (menuEl && menuEl.classList.contains("open") && !e.composedPath().includes(menuEl)) closeMenu();
  }

  function onResize() {
    if (!wrap || !cfg) return;
    const ratio = Number(cfg.pet?.xRatio ?? 0.88);
    wrap.style.left = Math.round(window.innerWidth * ratio) + "px";
  }

  // 仅在图片切换时读取资源。预览和实物共用默认图，过期的异步结果不能覆盖新选择。
  async function renderImage(box, path, stamp = 0) {
    const key = path ? `${path}:${stamp}` : DEFAULT_IMAGE;
    if (imageKeys.get(box) === key) return;
    imageKeys.set(box, key);
    const read = file => Bridge.rpc("getAssetDataUrl", { path: file }).then(r => r?.url).catch(() => null);
    const custom = path && await read(path);
    const url = custom || await (defaultImage ??= read(DEFAULT_IMAGE));
    if (imageKeys.get(box) !== key) return;
    if (!url) {
      box.innerHTML = DEFAULT_SVG;
      return;
    }
    const img = new Image();
    img.alt = "";
    if (!custom) img.className = "cw-default-pendant";
    img.onerror = () => {
      if (imageKeys.get(box) !== key) return;
      if (custom) renderImage(box, null);
      else box.innerHTML = DEFAULT_SVG;
    };
    img.src = url;
    box.replaceChildren(img);
  }

  function renderVisual() {
    if (!charmEl || !cfg) return;
    const visual = charmEl.querySelector(".cw-visual");
    if (!visual) return;
    const size = Math.max(32, Math.min(200, Number(cfg.pet?.size ?? 60)));
    const cord = Math.max(0, Math.min(240, Number(cfg.pet?.cord ?? 32)));
    charmEl.style.width = size + "px";
    charmEl.style.height = size + "px";
    cordEl.style.height = cord + "px";
    // 内置图的绳头位于等比缩放后方框宽度的约 32% 处。
    wrap.style.setProperty("--cw-cord-offset", -0.18 * size + "px");
    wrap.style.setProperty("--cw-cord-width", Math.max(2, size * .04) + "px");
    wrap.style.left = Math.round(window.innerWidth * Number(cfg.pet?.xRatio ?? 0.88)) + "px";

    renderImage(visual, resolveActiveImage(), cfg.pet?.stamp);
  }

  function resolveActiveImage() {
    if (cfg && cfg.outfitRule && cfg.outfitRule.enabled && Array.isArray(cfg.outfitRule.slots) && cfg.outfitRule.slots.length) {
      const now = new Date();
      const mins = now.getHours() * 60 + now.getMinutes();
      const sorted = cfg.outfitRule.slots
        .filter(s => s && s.at && s.id)
        .map(s => { const [h, m] = String(s.at).split(":").map(Number); return { min: (h || 0) * 60 + (m || 0), id: s.id }; })
        .sort((a, b) => a.min - b.min);
      if (sorted.length) {
        let pick = sorted[sorted.length - 1];
        for (const s of sorted) if (s.min <= mins) pick = s;
        const outfit = (cfg.outfits || []).find(o => o.id === pick.id);
        if (outfit && outfit.image) return outfit.image;
      }
    }
    return cfg && cfg.pet && cfg.pet.image ? cfg.pet.image : null;
  }

  function setupIdle() {
    if (idleTimer) { clearInterval(idleTimer); idleTimer = null; }
    if (sleepTimer) { clearInterval(sleepTimer); sleepTimer = null; }
    if (!cfg || !cfg.enabled || !cfg.showButton || cfg.lowSpec || !cfg.petIdle || !cfg.petIdle.on) return;

    const gap = cfg.petIdle.freq === "high" ? 28000 : cfg.petIdle.freq === "low" ? 90000 : 52000;
    idleTimer = setInterval(() => {
      if (document.hidden || sleeping || hideAll) return;
      const roll = Math.random();
      if (roll < 0.35) triggerAnim("stretch");
      else if (roll < 0.65) triggerAnim("hop");
      else if (roll < 0.8) triggerAnim("spin");
      else if (cfg.petIdle.chatter) {
        const lines = String(cfg.petIdle.lines || "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
        if (lines.length) say(lines[Math.floor(Math.random() * lines.length)], 4000);
      }
    }, gap);

    sleepTimer = setInterval(() => {
      const min = Number(cfg?.petIdle?.sleepMin ?? 5);
      if (min > 0 && !sleeping && Date.now() - lastInputAt > min * 60000) {
        sleeping = true;
        wrap && wrap.classList.add("sleep");
      }
    }, 15000);
  }

  let wired = false;
  function update(nextCfg, { hidden, handlers } = {}) {
    if (nextCfg) cfg = nextCfg;
    if (hidden !== undefined) hideAll = !!hidden;
    if (handlers) actions = { ...actions, ...handlers };
    ensureDom();
    if (!wired) {
      wired = true;
      window.addEventListener("mousemove", onGlobalMouseMove, { passive: true });
      window.addEventListener("click", onGlobalClick, true);
      window.addEventListener("resize", onResize);
    }
    const visible = !!(cfg && cfg.enabled && cfg.showButton && !hideAll);
    host.style.display = visible ? "block" : "none";
    if (visible) {
      renderVisual();
      setupIdle();
    } else {
      if (idleTimer) { clearInterval(idleTimer); idleTimer = null; }
      if (sleepTimer) { clearInterval(sleepTimer); sleepTimer = null; }
    }
  }

  function runDemo(kind) {
    wakeUp();
    if (kind === "sleep") { sleeping = true; wrap && wrap.classList.add("sleep"); return; }
    if (kind === "chat") {
      const lines = String(cfg?.petIdle?.lines || "今天也要写出好代码！").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      say(lines[Math.floor(Math.random() * lines.length)] || "你好呀～", 3500);
      return;
    }
    if (kind === "greet") { sleeping = true; wakeUp(); return; }
    triggerAnim(kind === "spin" ? "spin" : kind === "stretch" ? "stretch" : "hop");
  }

  function destroy() {
    if (idleTimer) clearInterval(idleTimer);
    if (sleepTimer) clearInterval(sleepTimer);
    if (bubbleTimer) clearTimeout(bubbleTimer);
    window.removeEventListener("mousemove", onGlobalMouseMove);
    window.removeEventListener("click", onGlobalClick, true);
    window.removeEventListener("resize", onResize);
    wired = false;
    if (host) { try { host.remove(); } catch {} host = null; }
  }

  return { update, say, runDemo, renderImage, destroy };
})();
