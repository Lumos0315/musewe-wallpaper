// Visual FX engine: click FX, pointer trail, typing FX, slider micro-sparks, synthesized SFX, splash screen & quick wallpaper switcher
const FxEngine = (() => {
  const CANVAS_ID = "codexwe-fx-canvas";
  const QUICK_ID = "codexwe-quick-host";
  const SPLASH_ID = "codexwe-splash-host";
  const DOCK_ID = "codexwe-dock-host";

  let cfg = null;
  let hideAll = false;
  let canvas = null;
  let ctx = null;
  let raf = 0;
  let particles = [];
  let trail = [];
  let hue = 210;
  let audioCtx = null;
  let combo = 0, comboTimer = null, comboEl = null;
  let quickHost = null, quickOpen = false;
  let splashHost = null, splashShownOnce = false;
  let dockHost = null, dockShadow = null, dockTimer = null;
  let noiseNode = null, noisePlaying = false;
  let jumpHost = null;
  let handlers = {};

  function ensureCanvas() {
    if (canvas && canvas.isConnected) return;
    canvas = document.getElementById(CANVAS_ID) || document.createElement("canvas");
    canvas.id = CANVAS_ID;
    canvas.setAttribute("data-codexwe-ui", "1");
    canvas.style.cssText = "position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;pointer-events:none!important;z-index:2147483644!important;display:none!important;background:transparent!important;border:0!important;box-shadow:none!important;";
    document.body.appendChild(canvas);
    ctx = canvas.getContext("2d", { alpha: true });
    resizeCanvas();
  }

  function resizeCanvas() {
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(window.innerWidth * dpr));
    canvas.height = Math.max(1, Math.round(window.innerHeight * dpr));
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function pickColor(override) {
    if (override) return override;
    if (cfg && cfg.fxRainbow) {
      hue = (hue + 14) % 360;
      return `hsl(${hue}, 92%, 74%)`;
    }
    return (cfg && cfg.fxColor) || "#9ec5ff";
  }

  function startLoop() {
    if (canvas && canvas.style.display === "none") canvas.style.setProperty("display", "block", "important");
    if (raf) return;
    raf = requestAnimationFrame(tick);
  }

  function drawHeart(g, x, y, s) {
    g.beginPath();
    g.moveTo(x, y + s * 0.3);
    g.bezierCurveTo(x - s, y - s * 0.5, x - s * 1.1, y + s * 0.7, x, y + s * 1.2);
    g.bezierCurveTo(x + s * 1.1, y + s * 0.7, x + s, y - s * 0.5, x, y + s * 0.3);
    g.fill();
  }

  function drawStar(g, x, y, r) {
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const rad = i % 2 === 0 ? r : r * 0.36;
      const px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad;
      if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.closePath();
    g.fill();
  }

  function tick() {
    raf = 0;
    if (!ctx || !canvas) return;
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    const now = performance.now();

    // 鼠标拖尾
    if (trail.length) {
      for (let i = trail.length - 1; i >= 0; i--) {
        if (now - trail[i].t > 360) trail.splice(i, 1);
      }
      if (trail.length > 1) {
        const mode = cfg?.trailFx || "none";
        if (mode === "glow" || mode === "comet") {
          for (let i = 1; i < trail.length; i++) {
            const a = trail[i - 1], b = trail[i];
            const k = i / trail.length;
            ctx.save();
            ctx.globalAlpha = k * (mode === "comet" ? 0.85 : 0.55);
            ctx.strokeStyle = b.color;
            ctx.lineWidth = mode === "comet" ? Math.max(1, k * 5.5) : 3.2;
            ctx.lineCap = "round";
            ctx.shadowBlur = 12;
            ctx.shadowColor = b.color;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
            ctx.restore();
          }
        }
      }
    }

    // 粒子
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life += 1;
      if (p.life >= p.maxLife) { particles.splice(i, 1); continue; }
      const prog = p.life / p.maxLife;
      const alpha = (1 - prog) * (p.alpha ?? 1);
      p.x += p.vx;
      p.y += p.vy;
      p.vy += p.g || 0;
      p.vx *= p.drag ?? 0.96;
      p.vy *= p.drag ?? 0.96;
      p.rot += p.vrot || 0;

      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.fillStyle = p.color;
      ctx.strokeStyle = p.color;
      if (p.glow) { ctx.shadowBlur = p.glow; ctx.shadowColor = p.color; }
      if (p.kind === "star") {
        ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        drawStar(ctx, 0, 0, p.size * (1 - prog * 0.4));
      } else if (p.kind === "heart") {
        ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        drawHeart(ctx, 0, 0, p.size * (1 - prog * 0.3));
      } else if (p.kind === "petal") {
        ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size, p.size * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === "char") {
        ctx.font = `700 ${Math.round(p.size)}px "Segoe UI", sans-serif`;
        ctx.fillText(p.ch || "*", p.x, p.y);
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.8, p.size * (1 - prog * 0.5)), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    if (particles.length > 0 || trail.length > 1) startLoop();
    else if (canvas) canvas.style.setProperty("display", "none", "important");
  }

  function spawnClick(x, y, mode) {
    // 兼容仍在运行的旧守护进程发来的已移除选项。
    if (!["sparkle", "heart", "petal"].includes(mode)) return;
    ensureCanvas();
    const count = mode === "petal" ? 10 : 12;
    const kind = mode === "sparkle" ? "star" : mode;
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const sp = 1.6 + Math.random() * 3.2;
      particles.push({
        kind, x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (kind === "heart" ? 1.2 : 0),
        g: kind === "petal" ? 0.08 : 0.04, size: 4 + Math.random() * 4.5,
        rot: Math.random() * 6, vrot: (Math.random() - 0.5) * 0.16,
        life: 0, maxLife: 28 + Math.random() * 18, color: pickColor(), glow: 8
      });
    }
    startLoop();
  }

  // 给动态滑块拖动时调用的星尘微光特效
  function burstSlider(x, y, color) {
    if (!cfg || !cfg.enabled || cfg.lowSpec || cfg.sliderFx === false) return;
    ensureCanvas();
    for (let i = 0; i < 4; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
      const sp = 0.8 + Math.random() * 2.0;
      particles.push({
        kind: i === 0 ? "star" : "dot",
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 0.4,
        g: 0.05, size: 2.2 + Math.random() * 2.6, rot: Math.random() * 6, vrot: 0.12,
        life: 0, maxLife: 22 + Math.random() * 10, color: i === 0 ? "#fff" : pickColor(color), glow: 13, alpha: 1
      });
    }
    startLoop();
  }

  // ---- 现场合成 WebAudio 音效 ----
  function playSfx(kind) {
    if (!cfg || !cfg.sfx || !cfg.sfx.on) return;
    if (kind !== "test" && cfg.sfx[kind] === false) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
      const vol = Math.max(0.02, Math.min(1, Number(cfg.sfx.volume ?? 0.45))) * 0.18;
      const pack = cfg.sfx.pack || "soft";
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = pack === "retro" ? "square" : pack === "crisp" ? "triangle" : "sine";
      const now = audioCtx.currentTime;
      const freqMap = { pet: [520, 740], wall: [380, 560], ui: [620, 760], slider: [720, 820], typing: [320, 380] };
      const [f1, f2] = freqMap[kind] || [480, 660];
      osc.frequency.setValueAtTime(f1, now);
      osc.frequency.exponentialRampToValueAtTime(f2, now + 0.08);
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.11);
      osc.connect(gain); gain.connect(audioCtx.destination);
      osc.start(now); osc.stop(now + 0.12);
    } catch {}
  }

  // ---- 白噪音合成 ----
  function toggleNoise(on) {
    if (!on) {
      if (noiseNode) { try { noiseNode.src.stop(); noiseNode.src.disconnect(); } catch {} noiseNode = null; }
      noisePlaying = false;
      return false;
    }
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
      toggleNoise(false);
      const len = audioCtx.sampleRate * 3;
      const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      const type = cfg?.noise?.type || "rain";
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + (type === "fire" ? 0.03 : 0.06) * white) / (type === "fire" ? 1.03 : 1.06);
        data[i] = last * 2.8;
      }
      const src = audioCtx.createBufferSource();
      src.buffer = buf; src.loop = true;
      const filt = audioCtx.createBiquadFilter();
      filt.type = type === "fan" ? "lowpass" : "bandpass";
      filt.frequency.value = type === "wave" ? 420 : type === "stream" ? 1200 : type === "fan" ? 280 : 850;
      const gain = audioCtx.createGain();
      gain.gain.value = Math.max(0.02, Math.min(1, Number(cfg?.noise?.volume ?? 0.35))) * 0.25;
      src.connect(filt); filt.connect(gain); gain.connect(audioCtx.destination);
      src.start();
      noiseNode = { src, gain };
      noisePlaying = true;
      return true;
    } catch { return false; }
  }

  // ---- 开屏动画 ----
  async function showSplash(forcePreview = false) {
    if (!cfg || !cfg.splash) return;
    const sp = cfg.splash;
    if (!forcePreview) {
      if (!cfg.enabled || !sp.enabled || splashShownOnce) return;
      const today = new Date().toISOString().slice(0, 10);
      if (sp.onceADay && sp.lastDay === today) return;
      splashShownOnce = true;
      if (sp.onceADay) Bridge.rpc("saveConfig", { patch: { splash: { ...sp, lastDay: today } } }).catch(() => {});
    }
    if (splashHost) { try { splashHost.remove(); } catch {} splashHost = null; }

    const now = new Date();
    const hr = now.getHours();
    const greet = hr < 6 ? "夜深了" : hr < 11 ? "早上好" : hr < 14 ? "中午好" : hr < 18 ? "下午好" : "晚上好";
    const days = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
    const dateStr = `${now.getMonth() + 1}月${now.getDate()}日`;
    const timeStr = `${String(hr).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const fmt = (s) => String(s || "")
      .replace(/\{greet\}/g, greet)
      .replace(/\{name\}/g, sp.name || "")
      .replace(/\{date\}/g, dateStr)
      .replace(/\{weekday\}/g, days[now.getDay()])
      .replace(/\{time\}/g, timeStr)
      .replace(/[，,]\s*$/, "");

    const quotes = String(sp.quotes || "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const quote = sp.showQuote && quotes.length ? quotes[Math.floor(Math.random() * quotes.length)] : "";
    const accent = sp.accent || "#7aa7ff";
    const dark = sp.theme === "dark" || (sp.theme !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);

    splashHost = document.createElement("div");
    splashHost.id = SPLASH_ID;
    splashHost.setAttribute("data-codexwe-ui", "1");
    const sh = splashHost.attachShadow({ mode: "open" });
    let mediaUrl = null;
    if (sp.style === "media" && sp.media) {
      try { const r = await Bridge.rpc("getAssetDataUrl", { path: sp.media }); mediaUrl = r?.url || null; } catch {}
    }

    sh.innerHTML = `<style>
      :host { all: initial; position: fixed; inset: 0; z-index: 2147483645; font-family: "Segoe UI","Microsoft YaHei UI",sans-serif; }
      .wrap {
        position: fixed; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px;
        background: ${dark ? "rgba(12,14,20,.92)" : "rgba(244,247,255,.92)"}; color: ${dark ? "#f1f5f9" : "#1e293b"};
        backdrop-filter: blur(28px); transition: opacity .65s ease, transform .65s ease; cursor: pointer;
      }
      .wrap.out { opacity: 0; transform: scale(1.03); pointer-events: none; }
      .hero { width: 92px; height: 92px; animation: cw-sp-drop .7s cubic-bezier(.2,.9,.3,1.25); }
      .hero img { width: 100%; height: 100%; object-fit: contain; }
      @keyframes cw-sp-drop { 0%{transform:translateY(-80px) scale(.7);opacity:0} 100%{transform:translateY(0) scale(1);opacity:1} }
      h1 { margin: 4px 0 0; font-size: 32px; font-weight: 700; letter-spacing: .02em; }
      .sub { font-size: 14px; opacity: .74; }
      .quote { margin-top: 10px; font-size: 13px; padding: 6px 14px; border-radius: 999px; background: ${accent}22; border: 1px solid ${accent}55; }
      .bar { width: 160px; height: 3px; border-radius: 99px; background: rgba(128,128,128,.22); overflow: hidden; margin-top: 14px; }
      .bar i { display: block; height: 100%; background: linear-gradient(90deg, ${accent}, #c49bff); animation: cw-bar ${Math.max(1, Number(sp.minSec) || 1.6)}s ease forwards; }
      @keyframes cw-bar { from{width:0} to{width:100%} }
      .hint { position: fixed; bottom: 22px; font-size: 12px; opacity: .5; }
      .bgmedia { position: fixed; inset: 0; width: 100%; height: 100%; object-fit: ${sp.mediaFit || "cover"}; z-index: -1; opacity: .82; }
    </style>
    <div class="wrap">
      ${mediaUrl ? (/\.(mp4|webm)/i.test(sp.media || "") ? `<video class="bgmedia" src="${mediaUrl}" autoplay loop ${sp.mediaSound ? "" : "muted"} playsinline></video>` : `<img class="bgmedia" src="${mediaUrl}">`) : ""}
      ${sp.style !== "media" ? '<div class="hero"></div>' : ""}
      <h1>${fmt(sp.greeting)}</h1>
      <div class="sub">${fmt(sp.sub)}</div>
      ${quote ? `<div class="quote">${quote}</div>` : ""}
      <div class="bar"><i></i></div>
      <div class="hint">点击任意位置或按 Esc 立即进入</div>
    </div>`;
    document.body.appendChild(splashHost);
    if (sp.style !== "media") PetPendant.renderImage(sh.querySelector(".hero"), cfg.pet?.image, cfg.pet?.stamp);

    const wrap = sh.querySelector(".wrap");
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      window.removeEventListener("keydown", onEsc, true);
      wrap.classList.add("out");
      setTimeout(() => { try { splashHost && splashHost.remove(); } catch {} splashHost = null; }, 680);
    };
    const onEsc = (e) => { if (e.key === "Escape") close(); };
    wrap.addEventListener("click", close);
    window.addEventListener("keydown", onEsc, true);
    setTimeout(close, Math.max(800, Math.min(Number(sp.maxSec || 5.5), Number(sp.minSec || 1.5)) * 1000));
  }

  // ---- 快捷切换壁纸面板（Ctrl+Alt+Q）----
  async function openQuickSwitcher() {
    if (quickOpen) { closeQuickSwitcher(); return; }
    quickOpen = true;
    const lib = await Bridge.rpc("listLibrary", { force: false }).catch(() => ({ items: [] }));
    const hidden = new Set(cfg?.hidden || []);
    const all = (lib.items || []).filter(it => it.supported && !hidden.has(`${it.kind}:${it.id}`));
    let filterText = "";
    let selIdx = 0;

    quickHost = document.createElement("div");
    quickHost.id = QUICK_ID;
    quickHost.setAttribute("data-codexwe-ui", "1");
    const sh = quickHost.attachShadow({ mode: "open" });
    sh.innerHTML = `<style>
      :host { all: initial; position: fixed; inset: 0; z-index: 2147483500; font-family: "Segoe UI","Microsoft YaHei UI",sans-serif; }
      .bg { position: fixed; inset: 0; background: rgba(0,0,0,.1); }
      .bar {
        position: fixed; left: 50%; bottom: 26px; transform: translateX(-50%); width: min(860px, 92vw);
        background: rgba(20,22,30,var(--cw-float,.6)); border: 1px solid rgba(255,255,255,.16); border-radius: 16px;
        padding: 12px 14px; backdrop-filter: var(--cw-float-fog,blur(18px)); box-shadow: 0 12px 32px rgba(0,0,0,.16);
        color: #eef1f8; text-shadow: 0 1px 2px #000d, 0 0 5px #000b;
      }
      .top { display: flex; gap: 10px; align-items: center; margin-bottom: 10px; }
      input { flex: 1; background: rgba(0,0,0,.3); border: 1px solid rgba(255,255,255,.15); color: #fff; border-radius: 8px; padding: 6px 10px; font: inherit; outline: none; }
      input:focus { border-color: #7aa7ff; }
      .strip { display: flex; gap: 10px; overflow-x: auto; padding-bottom: 4px; }
      ${GlassEngine.scrollbarCss(".strip")}
      .item { flex: none; width: 146px; border-radius: 10px; overflow: hidden; background: rgba(255,255,255,.06); border: 2px solid transparent; cursor: pointer; transition: transform .15s, border-color .15s; }
      .item:hover, .item.on { border-color: #7aa7ff; transform: translateY(-2px); }
      .th { height: 82px; background: #111 center/cover no-repeat; display: grid; place-items: center; font-size: 22px; }
      .nm { padding: 5px 7px; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .hint { font-size: 11px; color: #94a3b8; }
    </style>
    <div class="bg"></div>
    <div class="bar">
      <div class="top"><input type="search" placeholder="输入关键词筛选壁纸 · ← → 选择 · Enter 切换 · Esc 关闭"><span class="hint"></span></div>
      <div class="strip"></div>
    </div>`;
    document.body.appendChild(quickHost);

    const inp = sh.querySelector("input");
    const strip = sh.querySelector(".strip");
    const hint = sh.querySelector(".hint");
    sh.querySelector(".bg").addEventListener("click", closeQuickSwitcher);

    let filtered = all;
    const render = () => {
      const q = filterText.trim().toLowerCase();
      filtered = q ? all.filter(it => it.title.toLowerCase().includes(q) || String(it.workshopId || "").includes(q)) : all;
      selIdx = Math.max(0, Math.min(filtered.length - 1, selIdx));
      hint.textContent = `${filtered.length} 张可用`;
      strip.innerHTML = "";
      filtered.slice(0, 40).forEach((it, idx) => {
        const card = document.createElement("div");
        card.className = "item" + (idx === selIdx ? " on" : "");
        card.innerHTML = `<div class="th">🖼</div><div class="nm"></div>`;
        card.querySelector(".nm").textContent = it.title;
        card.addEventListener("click", () => applyIdx(idx));
        strip.appendChild(card);
        if (it.hasPreview) {
          Bridge.rpc("getThumb", { ref: { kind: it.kind, id: it.id } }).then(r => {
            if (r && r.url) {
              const th = card.querySelector(".th");
              th.textContent = "";
              th.style.backgroundImage = `url("${r.url}")`;
            }
          }).catch(() => {});
        }
      });
    };

    const applyIdx = (idx) => {
      const it = filtered[idx];
      if (!it) return;
      playSfx("wall");
      Bridge.rpc("saveConfig", { patch: { current: { kind: it.kind, id: it.id } } }).catch(() => {});
      closeQuickSwitcher();
    };

    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); closeQuickSwitcher(); }
      else if (e.key === "ArrowRight") { e.preventDefault(); selIdx = Math.min(filtered.length - 1, selIdx + 1); render(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); selIdx = Math.max(0, selIdx - 1); render(); }
      else if (e.key === "Enter") { e.preventDefault(); applyIdx(selIdx); }
    };
    inp.addEventListener("input", () => { filterText = inp.value; selIdx = 0; render(); });
    window.addEventListener("keydown", onKey, true);
    quickHost._cleanup = () => window.removeEventListener("keydown", onKey, true);
    render();
    setTimeout(() => inp.focus(), 20);
  }

  function closeQuickSwitcher() {
    quickOpen = false;
    if (quickHost) {
      if (quickHost._cleanup) quickHost._cleanup();
      quickHost.remove();
      quickHost = null;
    }
  }

  // ---- 迷你小组件坞（时钟 + 迷你媒体播放器，默认关闭，开启才渲染）----
  function syncDock() {
    const wantClock = !!(cfg && cfg.enabled && !hideAll && cfg.clock && cfg.clock.show);
    const wantPlayer = !!(cfg && cfg.enabled && !hideAll && cfg.miniPlayer && cfg.miniPlayer !== "off");
    if (!wantClock && !wantPlayer) {
      if (dockTimer) { clearInterval(dockTimer); dockTimer = null; }
      if (dockHost) { dockHost.remove(); dockHost = null; dockShadow = null; }
      return;
    }
    if (!dockHost || !dockHost.isConnected) {
      dockHost = document.createElement("div");
      dockHost.id = DOCK_ID;
      dockHost.setAttribute("data-codexwe-ui", "1");
      dockShadow = dockHost.attachShadow({ mode: "open" });
      dockShadow.innerHTML = `<style>
        :host { all: initial; position: fixed; right: 18px; bottom: 18px; z-index: 2147482900; font-family: "Segoe UI","Microsoft YaHei UI",sans-serif; }
        .dock { display: flex; flex-direction: column; gap: 8px; align-items: flex-end; }
        .card { padding: 8px 12px; border-radius: 12px; background: rgba(20,22,30,var(--cw-float,.6)); border: 1px solid rgba(255,255,255,.14); color: #f1f5f9; backdrop-filter: var(--cw-float-fog,blur(18px)); text-shadow: 0 1px 3px #000; }
        .clk-t { font-size: 20px; font-weight: 700; font-variant-numeric: tabular-nums; }
        .clk-d { font-size: 11px; color: #cbd5e1; }
        .mp { display: flex; align-items: center; gap: 8px; max-width: 260px; }
        .mp-info { flex: 1; min-width: 0; }
        .mp-t { font-size: 12.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .mp-a { font-size: 11px; color: #94a3b8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .mp button { all: unset; cursor: pointer; padding: 3px 6px; border-radius: 6px; font-size: 13px; }
        .mp button:hover { background: rgba(255,255,255,.14); }
      </style><div class="dock"><div class="card clk" hidden><div class="clk-t"></div><div class="clk-d"></div></div><div class="card mp" hidden><div class="mp-info"><div class="mp-t"></div><div class="mp-a"></div></div><button data-a="prev">⏮</button><button data-a="toggle">⏯</button><button data-a="next">⏭</button></div></div>`;
      dockShadow.querySelectorAll(".mp button").forEach(b => {
        b.addEventListener("click", () => Bridge.rpc("controlMedia", { action: b.dataset.a }).catch(() => {}));
      });
      document.body.appendChild(dockHost);
    }
    const refreshDock = async () => {
      if (!dockShadow) return;
      const clk = dockShadow.querySelector(".clk");
      if (wantClock) {
        clk.hidden = false;
        const d = new Date();
        let h = d.getHours();
        const suffix = cfg.clock.h12 ? (h >= 12 ? " 下午" : " 上午") : "";
        if (cfg.clock.h12) h = h % 12 || 12;
        const mm = String(d.getMinutes()).padStart(2, "0");
        const ss = cfg.clock.seconds ? ":" + String(d.getSeconds()).padStart(2, "0") : "";
        clk.querySelector(".clk-t").textContent = `${String(h).padStart(2, "0")}:${mm}${ss}${suffix}`;
        clk.querySelector(".clk-d").textContent = cfg.clock.date ? `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}` : "";
      } else clk.hidden = true;

      const mp = dockShadow.querySelector(".mp");
      if (wantPlayer) {
        const np = await Bridge.rpc("getNowPlaying").catch(() => ({ active: false }));
        if (np && np.active) {
          mp.hidden = false;
          mp.querySelector(".mp-t").textContent = np.title || "正在播放";
          mp.querySelector(".mp-a").textContent = np.artist || "";
        } else {
          mp.hidden = !!cfg.miniHideIdle;
          mp.querySelector(".mp-t").textContent = "暂无媒体播放";
          mp.querySelector(".mp-a").textContent = "";
        }
      } else mp.hidden = true;
    };
    refreshDock();
    if (!dockTimer) dockTimer = setInterval(refreshDock, 2000);
  }

  // ---- 对话区快捷回到顶部/底部按钮 ----
  function syncJumpBtns() {
    const on = !!(cfg && cfg.enabled && !hideAll && cfg.jumpBtns);
    if (!on) { if (jumpHost) { jumpHost.remove(); jumpHost = null; } return; }
    if (jumpHost && jumpHost.isConnected) return;
    jumpHost = document.createElement("div");
    jumpHost.id = "codexwe-jump-btns";
    jumpHost.setAttribute("data-codexwe-ui", "1");
    const sh = jumpHost.attachShadow({ mode: "open" });
    sh.innerHTML = `<style>
      :host { all: initial; position: fixed; right: 16px; bottom: 86px; z-index: 2147482800; }
      .box { display: flex; flex-direction: column; gap: 6px; }
      button {
        width: 30px; height: 30px; border-radius: 50%; border: 1px solid rgba(255,255,255,.16);
        background: rgba(20,22,30,.72); color: #e2e8f0; cursor: pointer;
        font-size: 13px; display: grid; place-items: center; transition: transform .15s, background .15s;
      }
      button:hover { transform: scale(1.1); background: rgba(122,167,255,.35); }
    </style><div class="box"><button id="top" title="回到顶部">↑</button><button id="bot" title="跳到底部">↓</button></div>`;
    const findScroller = () => {
      const cands = [...document.querySelectorAll("main, [role='main'], [class*='scroll'], div")]
        .filter(el => el.scrollHeight > el.clientHeight + 120 && el.getBoundingClientRect().width > 300);
      cands.sort((a, b) => (b.clientWidth * b.clientHeight) - (a.clientWidth * a.clientHeight));
      return cands[0] || document.scrollingElement;
    };
    sh.getElementById("top").addEventListener("click", () => { const s = findScroller(); s && s.scrollTo({ top: 0, behavior: "smooth" }); });
    sh.getElementById("bot").addEventListener("click", () => { const s = findScroller(); s && s.scrollTo({ top: s.scrollHeight, behavior: "smooth" }); });
    document.body.appendChild(jumpHost);
  }

  // ---- 事件监听 ----
  function onPointerDown(e) {
    if (!cfg || !cfg.enabled || hideAll || cfg.lowSpec) return;
    if (cfg.clickFx && cfg.clickFx !== "none") spawnClick(e.clientX, e.clientY, cfg.clickFx);
  }

  let lastTrailAt = 0;
  function onPointerMove(e) {
    if (!cfg || !cfg.enabled || hideAll || cfg.lowSpec) return;
    if (!cfg.trailFx || cfg.trailFx === "none") return;
    const now = performance.now();
    if (now - lastTrailAt < 14) return;
    lastTrailAt = now;
    if (cfg.trailFx === "sparkle") {
      ensureCanvas();
      particles.push({
        kind: "star", x: e.clientX, y: e.clientY,
        vx: (Math.random() - 0.5) * 1.4, vy: -0.3 - Math.random() * 1.1, g: 0.04,
        size: 3 + Math.random() * 3, rot: Math.random() * 6, vrot: 0.1,
        life: 0, maxLife: 22, color: pickColor(), glow: 8
      });
      startLoop();
    } else {
      ensureCanvas();
      trail.push({ x: e.clientX, y: e.clientY, t: now, color: pickColor() });
      if (trail.length > 26) trail.shift();
      startLoop();
    }
  }

  function onInputKey(e) {
    if (!cfg || !cfg.enabled || hideAll || cfg.lowSpec) return;
    const t = e.target;
    if (!t || !(t.tagName === "TEXTAREA" || t.isContentEditable || (t.tagName === "INPUT" && t.type === "text"))) return;
    if (!cfg.typeFxCode && t.closest && t.closest(".monaco-editor, .xterm, pre, code")) return;
    if (e.key.length > 1 && e.key !== "Enter") return;

    playSfx("typing");
    if (cfg.typeShake) {
      const box = t.closest("form") || t.parentElement;
      if (box) {
        box.style.transform = `translate(${(Math.random() - 0.5) * 2.4}px, ${(Math.random() - 0.5) * 2.4}px)`;
        setTimeout(() => { box.style.transform = ""; }, 70);
      }
    }
    if (cfg.typeFx && cfg.typeFx !== "none") {
      ensureCanvas();
      const r = t.getBoundingClientRect();
      const x = r.left + Math.min(r.width - 20, 40 + Math.random() * Math.max(40, r.width - 80));
      const y = r.top + Math.min(r.height, 18);
      for (let i = 0; i < (cfg.typeFx === "char" ? 1 : 4); i++) {
        particles.push({
          kind: cfg.typeFx === "heart" ? "heart" : cfg.typeFx === "char" ? "char" : cfg.typeFx === "confetti" ? "petal" : "star",
          ch: e.key, x, y, vx: (Math.random() - 0.5) * 2.6, vy: -1.8 - Math.random() * 2.2, g: 0.08,
          size: cfg.typeFx === "char" ? 14 : 4 + Math.random() * 3, rot: Math.random() * 6, vrot: 0.12,
          life: 0, maxLife: 24, color: pickColor(), glow: 8
        });
      }
      startLoop();
    }
    if (cfg.typeCombo) {
      combo++;
      if (!comboEl) {
        comboEl = document.createElement("div");
        comboEl.id = "codexwe-combo";
        comboEl.style.cssText = "position:fixed;right:24px;bottom:140px;z-index:2147483400;font:700 20px 'Segoe UI',sans-serif;color:#9ec5ff;text-shadow:0 2px 12px rgba(0,0,0,.65);pointer-events:none;transition:transform .1s;";
        document.body.appendChild(comboEl);
      }
      comboEl.textContent = `×${combo}`;
      comboEl.style.transform = "scale(1.18)";
      setTimeout(() => comboEl && (comboEl.style.transform = "scale(1)"), 80);
      if (combo % 50 === 0) handlers.onComboMilestone && handlers.onComboMilestone(combo);
      if (comboTimer) clearTimeout(comboTimer);
      comboTimer = setTimeout(() => { combo = 0; if (comboEl) { comboEl.remove(); comboEl = null; } }, 1600);
    }
  }

  let wired = false;
  function update(nextCfg, { hidden, callbacks } = {}) {
    if (nextCfg) cfg = nextCfg;
    if (hidden !== undefined) hideAll = !!hidden;
    if (callbacks) handlers = { ...handlers, ...callbacks };
    if (!wired) {
      wired = true;
      window.addEventListener("resize", resizeCanvas);
      window.addEventListener("pointerdown", onPointerDown, true);
      window.addEventListener("pointermove", onPointerMove, { passive: true });
      window.addEventListener("keydown", onInputKey, true);
    }
    syncDock();
    syncJumpBtns();
    if (noiseNode && cfg?.noise) {
      noiseNode.gain.gain.value = Math.max(0.02, Math.min(1, Number(cfg.noise.volume ?? 0.35))) * 0.25;
    }
  }

  function destroy() {
    closeQuickSwitcher();
    toggleNoise(false);
    if (raf) cancelAnimationFrame(raf);
    if (dockTimer) clearInterval(dockTimer);
    if (comboTimer) clearTimeout(comboTimer);
    window.removeEventListener("resize", resizeCanvas);
    window.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("keydown", onInputKey, true);
    wired = false;
    [canvas, splashHost, dockHost, jumpHost, comboEl].forEach(el => { try { el && el.remove(); } catch {} });
    canvas = null; splashHost = null; dockHost = null; jumpHost = null; comboEl = null;
  }

  return {
    update,
    burstSlider,
    playSfx,
    showSplash,
    openQuickSwitcher,
    closeQuickSwitcher,
    toggleNoise,
    isNoisePlaying: () => noisePlaying,
    destroy
  };
})();
