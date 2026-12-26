// Full-featured Wallpaper Engine stage: WebWallGL Scene, Video, Image, Web iframe, filters, transitions, parallax & palette sampling
const WallpaperEngine = (() => {
  const ROOT_ID = "codexwe-wall-root";
  const STYLE_ID = "codexwe-wall-style";

  // 240Hz/高刷屏专用 WebWallGL 帧率节流 rAF：按目标帧间隔合批唤醒原生 rAF，消灭 240Hz 空转与 GPU 合成开销
  let wallTargetFps = 30;
  let wallRafSeq = 1;
  let wallNextAt = 0;
  let wallBatchTimer = 0;
  let wallBatchRaf = 0;
  const wallPending = new Map();

  function flushWallBatch(ts) {
    wallBatchRaf = 0;
    const interval = wallTargetFps > 0 && wallTargetFps < 110 ? 1000 / wallTargetFps : 0;
    wallNextAt = interval > 0 ? ts + interval : 0;
    const batch = [...wallPending.entries()];
    wallPending.clear();
    for (const [, cb] of batch) {
      try { cb(ts); } catch {}
    }
  }

  function scheduleWallBatch() {
    if (wallBatchTimer || wallBatchRaf || !wallPending.size) return;
    const interval = wallTargetFps > 0 && wallTargetFps < 110 ? 1000 / wallTargetFps : 0;
    const now = performance.now();
    const wait = interval > 0 ? Math.max(0, wallNextAt - now) : 0;
    const armRaf = () => {
      wallBatchTimer = 0;
      if (!wallPending.size || wallBatchRaf) return;
      wallBatchRaf = window.requestAnimationFrame(flushWallBatch);
    };
    if (wait > 2) {
      // 等满目标间隔再挂 rAF，保证每次唤醒都满足 WebWallGL shouldRender()，零空转且不掉半帧
      wallBatchTimer = setTimeout(armRaf, Math.ceil(wait));
    } else {
      armRaf();
    }
  }

  window.__codexweSetWallFps = (fps) => {
    const n = Number(fps);
    wallTargetFps = Number.isFinite(n) && n > 0 ? n : 30;
  };
  window.__codexweWallRaf = (cb) => {
    const id = wallRafSeq++;
    wallPending.set(id, cb);
    scheduleWallBatch();
    return id;
  };
  window.__codexweWallCancelRaf = (id) => {
    wallPending.delete(id);
    if (!wallPending.size) {
      if (wallBatchTimer) { clearTimeout(wallBatchTimer); wallBatchTimer = 0; }
      if (wallBatchRaf) { window.cancelAnimationFrame(wallBatchRaf); wallBatchRaf = 0; }
    }
  };

  let root = null;
  let stage = null;
  let tintEl = null;
  let vigEl = null;
  let grainEl = null;
  let scanEl = null;
  let dimEl = null;
  let styleEl = null;

  let cfg = null;
  let library = { items: [] };
  let cur = null;             // { key, layer, inst, video, img, iframe, blobUrl, item, mode, ok }
  let loadingKey = "";
  let loadSeq = 0;
  let retry = null, retryTimer = 0, lastContextRetry = 0;
  const retiring = new Set();
  let hideAll = false;
  let winFocused = true;
  let rotateTimer = null;
  let scheduleTimer = null;
  let manualOverride = null;  // { ruleKey, ref }
  let paletteCb = null;
  let statusCb = null;
  let mouseX = 0.5, mouseY = 0.5;
  let parallaxRaf = 0;
  let curPx = 0, curPy = 0;

  const WALL_CSS = `
    #${ROOT_ID} {
      position: fixed !important; inset: 0 !important; z-index: 0 !important;
      pointer-events: none !important; overflow: hidden !important; background: transparent !important;
    }
    #${ROOT_ID}.hidden { display: none !important; }
    #${ROOT_ID} .cw-stage { position: absolute; inset: 0; transition: filter .35s ease; }
    #${ROOT_ID} .cw-layer {
      position: absolute; inset: 0; opacity: 0;
      transition: opacity var(--cw-tr, .85s) ease, filter var(--cw-tr, .85s) ease, transform var(--cw-tr, .85s) cubic-bezier(.2,.8,.2,1);
    }
    #${ROOT_ID} .cw-layer.show { opacity: 1; }
    #${ROOT_ID}.tr-none .cw-layer { transition: none !important; }
    #${ROOT_ID}.tr-zoom .cw-layer:not(.show) { transform: scale(1.08); }
    #${ROOT_ID}.tr-zoom .cw-layer.show { transform: scale(1); }
    #${ROOT_ID}.tr-blur .cw-layer:not(.show) { filter: blur(22px); }
    #${ROOT_ID}.tr-blur .cw-layer.show { filter: none; }
    #${ROOT_ID}.tr-slide .cw-layer:not(.show) { transform: translate3d(6%, 0, 0); }
    #${ROOT_ID}.tr-slide .cw-layer.show { transform: translate3d(0, 0, 0); }
    #${ROOT_ID} .cw-layer > canvas,
    #${ROOT_ID} .cw-layer > video,
    #${ROOT_ID} .cw-layer > img,
    #${ROOT_ID} .cw-layer > iframe {
      position: absolute !important; inset: 0 !important; width: 100% !important; height: 100% !important;
      display: block !important; border: 0 !important; pointer-events: none !important;
    }
    #${ROOT_ID} .cw-layer > video, #${ROOT_ID} .cw-layer > img { object-fit: cover; }
    #${ROOT_ID}.fit-contain .cw-layer > video, #${ROOT_ID}.fit-contain .cw-layer > img { object-fit: contain; }
    #${ROOT_ID}.fit-stretch .cw-layer > video, #${ROOT_ID}.fit-stretch .cw-layer > img { object-fit: fill; }
    #${ROOT_ID} .cw-fx-layer { position: absolute; inset: 0; pointer-events: none; opacity: 0; display: none; }
    #${ROOT_ID} .cw-tint { mix-blend-mode: soft-light; }
    #${ROOT_ID} .cw-vig { background: radial-gradient(ellipse at center, rgba(0,0,0,0) 45%, rgba(0,0,0,.85) 100%); }
    #${ROOT_ID} .cw-grain {
      inset: -80px; mix-blend-mode: overlay;
      background-image: radial-gradient(rgba(255,255,255,.16) 1px, transparent 0), radial-gradient(rgba(0,0,0,.22) 1px, transparent 0);
      background-size: 6px 6px, 9px 9px; background-position: 0 0, 3px 4px;
    }
    #${ROOT_ID} .cw-grain.anim { animation: cw-grain-move .9s steps(6) infinite; }
    @keyframes cw-grain-move { 0%{transform:translate(0,0)} 25%{transform:translate(-18px,12px)} 50%{transform:translate(14px,-18px)} 75%{transform:translate(-10px,-10px)} 100%{transform:translate(0,0)} }
    #${ROOT_ID} .cw-scan { background: repeating-linear-gradient(to bottom, rgba(0,0,0,.5) 0, rgba(0,0,0,.5) 1px, transparent 1px, transparent 3px); }
    #${ROOT_ID} .cw-dim { background: #000; transition: opacity .5s ease, background-color .5s ease; }
  `;

  function ensureDom() {
    if (!styleEl || !styleEl.isConnected) {
      styleEl = document.getElementById(STYLE_ID) || document.createElement("style");
      styleEl.id = STYLE_ID;
      styleEl.textContent = WALL_CSS;
      document.head.appendChild(styleEl);
    }
    if (root && !root.isConnected && !document.getElementById(ROOT_ID)) {
      document.body.prepend(root);
    }
    if (!root || !root.isConnected) {
      root = document.getElementById(ROOT_ID) || document.createElement("div");
      root.id = ROOT_ID;
      root.innerHTML = "";
      stage = document.createElement("div"); stage.className = "cw-stage";
      tintEl = document.createElement("div"); tintEl.className = "cw-fx-layer cw-tint";
      vigEl = document.createElement("div"); vigEl.className = "cw-fx-layer cw-vig";
      grainEl = document.createElement("div"); grainEl.className = "cw-fx-layer cw-grain";
      scanEl = document.createElement("div"); scanEl.className = "cw-fx-layer cw-scan";
      dimEl = document.createElement("div"); dimEl.className = "cw-fx-layer cw-dim";
      root.append(stage, tintEl, vigEl, grainEl, scanEl, dimEl);
      document.body.prepend(root);
    }
    if (cur?.ok && !cur.layer.isConnected) stage.appendChild(cur.layer);
  }

  const keyOf = (ref) => (ref && ref.kind && ref.id ? `${ref.kind}:${ref.id}` : "");

  function effFps() {
    if (!cfg) return 30;
    let f = Number(cfg.fps) || 60;
    if (cfg.lowSpec) f = Math.min(f, 30);
    if (!winFocused && Number(cfg.blurFps) > 0) f = Math.min(f, Number(cfg.blurFps));
    return Math.max(10, f);
  }

  function effDpr() {
    if (!cfg) return 1;
    let d = Number(cfg.renderDpr) || 0;
    if (!d) d = Math.min(window.devicePixelRatio || 1, 2);
    if (cfg.lowSpec) d = Math.min(d, 1);
    return Math.max(0.5, d);
  }

  function effQuality() {
    if (!cfg) return {};
    return {
      particles: cfg.lowSpec ? "low" : (cfg.particles || "high"),
      postProcessing: cfg.lowSpec ? "low" : (cfg.postProcessing || "high")
    };
  }

  function propsFor(refKey) {
    const p = cfg && cfg.props && cfg.props[refKey];
    return p && typeof p === "object" ? { ...p } : {};
  }

  function applyStageVisuals() {
    if (!root || !cfg) return;
    const active = !!(cfg.enabled && !hideAll && cur && cur.ok);
    root.classList.toggle("hidden", !active);

    // 适配方式与过渡模式
    root.classList.remove("fit-cover", "fit-contain", "fit-stretch", "tr-fade", "tr-zoom", "tr-blur", "tr-slide", "tr-none");
    root.classList.add("fit-" + (cfg.fit || "cover"));
    root.classList.add("tr-" + (cfg.transition || "fade"));
    root.style.setProperty("--cw-tr", `${Math.max(0.1, Number(cfg.transitionSec) || 0.85)}s`);

    // 后期滤镜
    const fx = cfg.wallFx || {};
    const b = Number(fx.brightness ?? 1);
    const c = Number(fx.contrast ?? 1);
    const s = Number(fx.saturate ?? 1);
    const filters = [];
    if (Math.abs(b - 1) > 0.005) filters.push(`brightness(${b})`);
    if (Math.abs(c - 1) > 0.005) filters.push(`contrast(${c})`);
    if (Math.abs(s - 1) > 0.005) filters.push(`saturate(${s})`);
    stage.style.filter = filters.join(" ") || "none";

    // 色温（未启用时彻底 display:none 避免全屏 mix-blend-mode GPU 离屏合成）
    const temp = Number(fx.temp || 0);
    if (Math.abs(temp) > 0.01) {
      tintEl.style.display = "block";
      tintEl.style.background = temp > 0 ? "rgb(255, 168, 86)" : "rgb(82, 152, 255)";
      tintEl.style.opacity = String(Math.min(0.65, Math.abs(temp) * 0.55));
    } else {
      tintEl.style.opacity = "0";
      tintEl.style.display = "none";
    }

    // 暗角 / 胶片颗粒 / 扫描线（为 0 时彻底隐藏且停掉动画）
    const vigOp = Math.max(0, Math.min(1, Number(fx.vignette || 0)));
    vigEl.style.display = vigOp > 0.005 ? "block" : "none";
    vigEl.style.opacity = String(vigOp);

    const grainOp = Math.max(0, Math.min(0.85, Number(fx.grain || 0) * 0.7));
    grainEl.style.display = grainOp > 0.005 ? "block" : "none";
    grainEl.style.opacity = String(grainOp);
    grainEl.classList.toggle("anim", grainOp > 0.005 && !cfg.lowSpec);

    const scanOp = Math.max(0, Math.min(0.85, Number(fx.scan || 0) * 0.65));
    scanEl.style.display = scanOp > 0.005 ? "block" : "none";
    scanEl.style.opacity = String(scanOp);

    // 压暗 / 提亮蒙层（自动跟随界面深浅字色）
    const dim = Math.max(0, Math.min(0.92, Number(cfg.dim ?? 0.22)));
    if (dim > 0.005) {
      let lighten = false;
      if (cfg.dimMode === "lighten") lighten = true;
      else if (cfg.dimMode === "auto") {
        try {
          const fg = getComputedStyle(document.body).color;
          const m = fg.match(/\d+/g);
          if (m && m.length >= 3) {
            const lum = (0.2126 * Number(m[0]) + 0.7152 * Number(m[1]) + 0.0722 * Number(m[2])) / 255;
            lighten = lum < 0.45;
          }
        } catch {}
      }
      dimEl.style.display = "block";
      dimEl.style.backgroundColor = lighten ? "#fff" : "#000";
      dimEl.style.opacity = String(dim);
    } else {
      dimEl.style.opacity = "0";
      dimEl.style.display = "none";
    }

    // 同步 240Hz 节流 rAF 目标帧率
    const targetFps = effFps();
    if (window.__codexweSetWallFps) window.__codexweSetWallFps(targetFps);

    // 同步当前视频/Scene 参数
    if (cur && cur.video) {
      cur.video.volume = Math.max(0, Math.min(1, Number(cfg.volume || 0)));
      cur.video.muted = !(Number(cfg.volume || 0) > 0);
      cur.video.playbackRate = Math.max(0.25, Math.min(2, Number(cfg.videoRate || 1)));
    }
    if (cur && cur.inst) {
      try {
        if (typeof cur.inst.setFit === "function") cur.inst.setFit(cfg.fit || "cover");
        if (typeof cur.inst.setFps === "function") cur.inst.setFps(targetFps);
        if (typeof cur.inst.setVolume === "function") cur.inst.setVolume(Number(cfg.volume || 0));
        if (typeof cur.inst.setQuality === "function") cur.inst.setQuality(effQuality());
        // WebWallGL 的 setRenderDpr 即使传入原值也会销毁画布并重新挂载。
        // DPR 只在 mount 时传入，实际变化走双层切换。
      } catch {}
    }
    syncPlayback();
  }

  function shouldPause() {
    if (!cfg || !cfg.enabled || hideAll || cfg.paused) return true;
    if (document.hidden) return true;
    if (cfg.pauseOnBlur && !winFocused) return true;
    return false;
  }

  function syncPlayback() {
    if (!cur) return;
    const p = shouldPause();
    if (cur.video) {
      if (p) { try { cur.video.pause(); } catch {} }
      else { cur.video.play().catch(() => {}); }
    }
    if (cur.inst) {
      try {
        if (p && typeof cur.inst.pause === "function") cur.inst.pause();
        else if (!p && typeof cur.inst.resume === "function") cur.inst.resume();
      } catch {}
    }
  }

  function cancelRetry() {
    clearTimeout(retryTimer);
    retryTimer = 0;
    retry = null;
  }

  function resumePending() {
    if (!retry || loadingKey || shouldPause() || retryTimer) return;
    const wait = retry.at - Date.now();
    if (wait > 0) {
      retryTimer = setTimeout(() => { retryTimer = 0; resumePending(); }, wait);
      return;
    }
    const { ref, reason } = retry;
    cancelRetry();
    if (reason === "context-lost") lastContextRetry = Date.now();
    applyWallpaperRef(ref, { force: true, retrying: true }).catch(() => {});
  }

  function deferRetry(ref, reason, at = 0) {
    cancelRetry();
    retry = { ref, reason, at };
    resumePending();
  }

  async function onContextLost(entry, preview) {
    if (entry !== cur || !entry.ok || loadingKey) return;
    const seq = loadSeq;
    entry.ok = false;
    if (preview) await mountPrepared({ mode: "preview", fallbackThumb: preview }, entry.ref, seq);
    if (seq !== loadSeq) return;
    if (cur === entry) {
      disposeEntry(entry);
      cur = null;
      statusCb?.({ active: false, error: "WebGL context lost" });
    }
    deferRetry(entry.ref, "context-lost", Math.max(Date.now() + 1500, lastContextRetry + 60000));
  }

  function disposeEntry(entry) {
    if (!entry) return;
    retiring.delete(entry);
    clearTimeout(entry.retireTimer);
    if (entry.inst) {
      try { entry.inst.destroy && entry.inst.destroy({ releasePkgCache: true }); } catch {}
      try { entry.inst.dispose && entry.inst.dispose(); } catch {}
    }
    if (entry.video) {
      try { entry.video.pause(); entry.video.removeAttribute("src"); entry.video.load(); } catch {}
    }
    if (entry.blobUrl) {
      try { URL.revokeObjectURL(entry.blobUrl); } catch {}
    }
    if (entry.layer) {
      try { entry.layer.remove(); } catch {}
    }
  }

  function samplePalette(sourceEl) {
    if (!sourceEl || !paletteCb) return;
    try {
      const c = document.createElement("canvas");
      c.width = 24; c.height = 14;
      const g = c.getContext("2d", { willReadFrequently: true });
      if (!g) return;
      g.drawImage(sourceEl, 0, 0, 24, 14);
      const d = g.getImageData(0, 0, 24, 14).data;
      let rSum = 0, gSum = 0, bSum = 0, n = 0;
      let accR = 122, accG = 167, accB = 255, bestSat = -1;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 128) continue;
        const r = d[i], gr = d[i + 1], b = d[i + 2];
        rSum += r; gSum += gr; bSum += b; n++;
        const mx = Math.max(r, gr, b), mn = Math.min(r, gr, b);
        const sat = mx ? (mx - mn) / mx : 0;
        const lum = (0.2126 * r + 0.7152 * gr + 0.0722 * b) / 255;
        if (lum > 0.22 && lum < 0.85 && sat > bestSat) {
          bestSat = sat; accR = r; accG = gr; accB = b;
        }
      }
      if (!n) return;
      const avgR = Math.round(rSum / n), avgG = Math.round(gSum / n), avgB = Math.round(bSum / n);
      const lum = (0.2126 * avgR + 0.7152 * avgG + 0.0722 * avgB) / 255;
      const hex = (r, gr, b) => "#" + [r, gr, b].map(x => x.toString(16).padStart(2, "0")).join("");
      paletteCb({
        avg: [avgR, avgG, avgB],
        avgHex: hex(avgR, avgG, avgB),
        accent: [accR, accG, accB],
        accentHex: hex(accR, accG, accB),
        lum,
        dark: lum < 0.5
      });
    } catch {}
  }

  async function mountPrepared(prep, ref, mySeq, retrying = false) {
    ensureDom();
    const layer = document.createElement("div");
    layer.className = "cw-layer";
    stage.appendChild(layer);

    const entry = { key: keyOf(ref), layer, inst: null, video: null, img: null, iframe: null, blobUrl: null, mode: prep.mode, ok: false, ref };

    const mountFallbackImage = async (dataUrl) => {
      if (!dataUrl) throw new Error("无可用预览图");
      layer.innerHTML = "";
      const img = new Image();
      img.decoding = "async";
      img.src = dataUrl;
      layer.appendChild(img);
      await img.decode();
      entry.img = img;
      entry.mode = "image-fallback";
      return img;
    };

    try {
      if (prep.mode === "preview") {
        await mountFallbackImage(prep.fallbackThumb);
      } else if (prep.mode === "image") {
        const file = Bridge.getStagedFile();
        if (!file) throw new Error("未拿到本地图片文件");
        entry.blobUrl = URL.createObjectURL(file);
        const img = new Image();
        img.decoding = "async";
        img.src = entry.blobUrl;
        layer.appendChild(img);
        await img.decode();
        entry.img = img;
      } else if (prep.mode === "video") {
        const file = Bridge.getStagedFile();
        if (!file) throw new Error("未拿到本地视频文件");
        entry.blobUrl = URL.createObjectURL(file);
        const v = document.createElement("video");
        v.loop = true; v.autoplay = true; v.playsInline = true; v.preload = "auto";
        v.volume = Math.max(0, Math.min(1, Number(cfg.volume || 0)));
        v.muted = !(Number(cfg.volume || 0) > 0);
        v.playbackRate = Math.max(0.25, Math.min(2, Number(cfg.videoRate || 1)));
        v.src = entry.blobUrl;
        layer.appendChild(v);
        await new Promise((res, rej) => {
          const t = setTimeout(() => rej(new Error("视频加载超时")), 15000);
          v.addEventListener("loadeddata", () => { clearTimeout(t); res(); }, { once: true });
          v.addEventListener("error", () => { clearTimeout(t); rej(new Error("视频解码失败（不支持的编码）")); }, { once: true });
        });
        await v.play().catch(() => { v.muted = true; return v.play().catch(() => {}); });
        entry.video = v;
      } else if (prep.mode === "scene") {
        const file = Bridge.getStagedFile();
        const W = window.WebWallGL;
        if (!file || !W || typeof W.bytesSource !== "function") {
          await mountFallbackImage(prep.fallbackThumb);
        } else {
          try {
            const bytes = new Uint8Array(await file.arrayBuffer());
            if (mySeq !== loadSeq) { disposeEntry(entry); return; }
            const source = W.bytesSource(bytes, prep.project || null, prep.id || "scene");
            const fpsNow = effFps();
            if (window.__codexweSetWallFps) window.__codexweSetWallFps(fpsNow);
            entry.dpr = effDpr();
            const opts = {
              source,
              fit: cfg.fit || "cover",
              fps: fpsNow,
              renderDpr: entry.dpr,
              volume: Number(cfg.volume || 0),
              scripts: cfg.scripts !== false,
              properties: propsFor(entry.key),
              localAssets: "lazy",
              quality: effQuality(),
              mountTimeoutMs: 35000
            };
            const inst = await W.mount(layer, opts);
            if (mySeq !== loadSeq) {
              try { inst.destroy && inst.destroy({ releasePkgCache: true }); } catch {}
              disposeEntry(entry);
              return;
            }
            // 校验画布确实存在，防止出现黑屏空容器
            const canvas = layer.querySelector("canvas");
            if (!canvas) {
              inst.destroy?.();
              throw new Error("WebWallGL 未创建渲染画布");
            }
            entry.inst = inst;
            canvas.addEventListener("webglcontextlost", () => {
              onContextLost(entry, prep.fallbackThumb).catch(() => {});
            }, { once: true });
          } catch (sceneErr) {
            try { sceneErr.instance?.destroy(); } catch {}
            if (mySeq !== loadSeq) { disposeEntry(entry); return; }
            console.warn("[codexwe] Scene 渲染失败，降级到预览图:", sceneErr);
            if (!retrying) deferRetry(ref, "mount-failed", Date.now() + 10000);
            await mountFallbackImage(prep.fallbackThumb);
          }
        }
      } else if (prep.mode === "web") {
        const iframe = document.createElement("iframe");
        iframe.setAttribute("sandbox", "allow-scripts");
        iframe.srcdoc = prep.srcdoc;
        layer.appendChild(iframe);
        await new Promise((res, rej) => {
          const t = setTimeout(() => rej(new Error("网页壁纸加载超时")), 15000);
          iframe.addEventListener("load", () => { clearTimeout(t); res(); }, { once: true });
        }).catch(async err => {
          if (!prep.fallbackThumb) throw err;
          await mountFallbackImage(prep.fallbackThumb);
        });
        if (iframe.isConnected) {
          entry.iframe = iframe;
          setTimeout(() => {
            try { iframe.contentWindow?.postMessage({ type: "codexwe:web-props", properties: propsFor(entry.key) }, "*"); } catch {}
          }, 200);
        }
      } else {
        throw new Error("不支持的壁纸类型");
      }

      if (mySeq !== loadSeq) { disposeEntry(entry); return; }
      entry.ok = true;

      // 首次挂载和通知玻璃层必须在同一帧。换图时，旧层一直保留到新层淡入完成。
      const prev = cur;
      cur = entry;
      applyStageVisuals();
      if (prev?.ok) {
        // 确保浏览器已提交新层的初始透明度，包括缓存命中的图片。
        void layer.offsetWidth;
        retiring.add(prev);
        const ms = cfg.transition === "none" ? 60 : Math.round((Number(cfg.transitionSec) || 0.85) * 1000) + 120;
        prev.retireTimer = setTimeout(() => disposeEntry(prev), ms);
      } else {
        if (prev) disposeEntry(prev);
        layer.style.transition = "none";
      }
      layer.classList.add("show");

      // 采样取色（视频延后避开片头黑帧）
      setTimeout(() => {
        if (cur !== entry) return;
        const el = entry.img || entry.video || entry.layer.querySelector("canvas");
        if (el) samplePalette(el);
      }, entry.video ? 900 : 350);

      statusCb && statusCb({ active: true, mode: entry.mode, title: prep.title, key: entry.key });
    } catch (err) {
      disposeEntry(entry);
      if (mySeq !== loadSeq) return;
      statusCb && statusCb({ active: !!(cur && cur.ok), error: String(err?.message || err) });
    }
  }

  function resolveEffectiveRef() {
    if (!cfg) return null;
    if (cfg.schedule && cfg.schedule.enabled && Array.isArray(cfg.schedule.slots) && cfg.schedule.slots.length) {
      const now = new Date();
      const mins = now.getHours() * 60 + now.getMinutes();
      const sorted = cfg.schedule.slots
        .filter(s => s && s.at && s.ref)
        .map(s => {
          const [h, m] = String(s.at).split(":").map(Number);
          return { min: (h || 0) * 60 + (m || 0), ref: s.ref, at: s.at };
        })
        .sort((a, b) => a.min - b.min);
      if (sorted.length) {
        let pick = sorted[sorted.length - 1];
        for (const s of sorted) if (s.min <= mins) pick = s;
        const ruleKey = `sched:${pick.at}:${keyOf(pick.ref)}`;
        if (manualOverride && manualOverride.ruleKey === ruleKey) return manualOverride.ref;
        return pick.ref;
      }
    }
    return cfg.current || null;
  }

  async function applyWallpaperRef(ref, { manual = false, force = false, retrying = false } = {}) {
    if (!cfg || !cfg.enabled || hideAll) {
      clearStage();
      return;
    }
    if (!ref || !ref.kind || !ref.id) {
      clearStage();
      return;
    }
    if (manual && cfg.schedule && cfg.schedule.enabled) {
      const curSched = resolveEffectiveRef();
      manualOverride = { ruleKey: `manual:${keyOf(curSched)}`, ref };
    }
    const targetKey = keyOf(ref);
    if (!force && loadingKey === targetKey) return;
    // 在 prepareWallpaper 前分配序号。慢响应、切回原图和禁用都能作废旧请求。
    const mySeq = ++loadSeq;
    if (!force && cur?.ok && cur.key === targetKey && (!cur.inst || cur.dpr === effDpr())) {
      loadingKey = "";
      if (retry && keyOf(retry.ref) !== targetKey) cancelRetry();
      ensureDom();
      applyStageVisuals();
      resumePending();
      return;
    }
    cancelRetry();
    loadingKey = targetKey;
    try {
      const prep = await Bridge.rpc("prepareWallpaper", { ref, previewOnly: document.hidden });
      if (mySeq !== loadSeq) return;
      if (!prep || !prep.ok) {
        statusCb && statusCb({ active: !!(cur && cur.ok), error: prep?.error || "加载壁纸失败" });
        return;
      }
      if (prep.deferredScene || (prep.mode === "scene" && document.hidden)) {
        deferRetry(ref, "hidden");
        if (prep.mode === "image") await mountPrepared(prep, ref, mySeq);
        else if (prep.fallbackThumb) await mountPrepared({ mode: "preview", fallbackThumb: prep.fallbackThumb }, ref, mySeq);
        return;
      }
      await mountPrepared(prep, ref, mySeq, retrying);
    } catch (err) {
      if (mySeq !== loadSeq) return;
      statusCb?.({ active: !!cur?.ok, error: String(err?.message || err) });
      if (!retrying) deferRetry(ref, "bridge-failed", Date.now() + 5000);
    } finally {
      if (mySeq === loadSeq) {
        loadingKey = "";
        resumePending();
      }
    }
  }

  function clearStage() {
    loadSeq++;
    cancelRetry();
    loadingKey = "";
    for (const entry of retiring) disposeEntry(entry);
    if (cur) { disposeEntry(cur); cur = null; }
    if (root) root.classList.add("hidden");
    statusCb && statusCb({ active: false });
  }

  function applyLiveProperties(refKey, propsObj) {
    if (!cur || !cur.ok || cur.key !== refKey) return;
    if (cur.inst && typeof cur.inst.setProperties === "function") {
      try { cur.inst.setProperties(propsObj); } catch {}
    }
    if (cur.iframe && cur.iframe.contentWindow) {
      try { cur.iframe.contentWindow.postMessage({ type: "codexwe:web-props", properties: propsObj }, "*"); } catch {}
    }
  }

  function getRotationPool(poolPref) {
    const hidden = new Set(cfg.hidden || []);
    const all = (library.items || []).filter(it => it.supported && !hidden.has(`${it.kind}:${it.id}`));
    if (poolPref === "favorites") {
      const favSet = new Set(cfg.favorites || []);
      const favs = all.filter(it => favSet.has(`${it.kind}:${it.id}`));
      if (favs.length >= 2) return favs;
    }
    return all;
  }

  async function stepWallpaper(dir = 1) {
    if (!library.items.length) {
      try { library = await Bridge.rpc("listLibrary", { force: false }); } catch {}
    }
    const pool = getRotationPool(cfg.quickPool || "favorites");
    if (!pool.length) return null;
    const curKey = cur ? cur.key : keyOf(cfg.current);
    let idx = pool.findIndex(it => `${it.kind}:${it.id}` === curKey);
    if (dir === 0) {
      idx = Math.floor(Math.random() * pool.length);
    } else {
      idx = idx < 0 ? 0 : (idx + dir + pool.length) % pool.length;
    }
    const picked = pool[idx];
    const ref = { kind: picked.kind, id: picked.id };
    await Bridge.rpc("saveConfig", { patch: { current: ref } });
    return picked;
  }

  function setupTimers() {
    if (rotateTimer) { clearInterval(rotateTimer); rotateTimer = null; }
    if (scheduleTimer) { clearInterval(scheduleTimer); scheduleTimer = null; }
    if (cfg && cfg.enabled && cfg.rotate && cfg.rotate.enabled) {
      const ms = Math.max(1, Number(cfg.rotate.minutes || 15)) * 60000;
      rotateTimer = setInterval(() => {
        if (!document.hidden && cfg.enabled && !cfg.paused) {
          stepWallpaper(cfg.rotate.order === "random" ? 0 : 1).catch(() => {});
        }
      }, ms);
    }
    if (cfg && cfg.enabled && cfg.schedule && cfg.schedule.enabled) {
      scheduleTimer = setInterval(() => {
        const eff = resolveEffectiveRef();
        if (eff && (!cur || cur.key !== keyOf(eff))) applyWallpaperRef(eff).catch(() => {});
      }, 30000);
    }
  }

  function updateParallax() {
    parallaxRaf = 0;
    if (!stage || !cfg || !cfg.enabled || hideAll || cfg.lowSpec || !cfg.mouse) return;
    const strength = Number(cfg.parallax || 0);
    if (strength <= 0.005 || (cur && cur.mode === "scene")) {
      stage.style.transform = "";
      return;
    }
    const targetX = (0.5 - mouseX) * strength * 36;
    const targetY = (0.5 - mouseY) * strength * 24;
    curPx += (targetX - curPx) * 0.14;
    curPy += (targetY - curPy) * 0.14;
    const scale = 1 + strength * 0.06;
    stage.style.transform = `translate3d(${curPx.toFixed(2)}px, ${curPy.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
    if (Math.abs(targetX - curPx) > 0.2 || Math.abs(targetY - curPy) > 0.2) {
      parallaxRaf = requestAnimationFrame(updateParallax);
    }
  }

  let pendingPtr = null;
  let ptrRaf = 0;

  function flushPointer() {
    ptrRaf = 0;
    const p = pendingPtr;
    pendingPtr = null;
    if (!p || !cfg || !cfg.mouse || hideAll) return;
    if (cur && cur.inst && typeof cur.inst.pushPointer === "function") {
      try { cur.inst.pushPointer(p.u, p.v, p.buttons, p.mods); } catch {}
    }
  }

  function onPointerEvent(e) {
    if (!cfg || !cfg.mouse || hideAll) return;
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const u = Math.max(0, Math.min(1, e.clientX / w));
    const v = Math.max(0, Math.min(1, e.clientY / h));
    mouseX = u;
    mouseY = v;
    if (!parallaxRaf && Number(cfg.parallax || 0) > 0.005 && !cfg.lowSpec && !(cur && cur.mode === "scene")) {
      parallaxRaf = requestAnimationFrame(updateParallax);
    }
    const buttons = (e.buttons | 0);
    const mods = (e.ctrlKey ? 1 : 0) | (e.shiftKey ? 2 : 0) | (e.altKey ? 4 : 0) | (e.metaKey ? 8 : 0);
    if (e.type === "pointerdown" || e.type === "pointerup") {
      pendingPtr = null;
      if (cur && cur.inst && typeof cur.inst.pushPointer === "function") {
        try { cur.inst.pushPointer(u, v, buttons, mods); } catch {}
      }
      return;
    }
    pendingPtr = { u, v, buttons, mods };
    if (!ptrRaf) ptrRaf = requestAnimationFrame(flushPointer);
  }

  function onPointerLeave() {
    pendingPtr = null;
    mouseX = 0.5;
    mouseY = 0.5;
    if (cur && cur.inst && typeof cur.inst.pointerLeave === "function") {
      try { cur.inst.pointerLeave(); } catch {}
    }
  }

  function onVis() {
    if (!document.hidden && cfg?.enabled && !hideAll) ensureDom();
    syncPlayback();
    resumePending();
  }
  function onFocus() { winFocused = true; applyStageVisuals(); onVis(); }
  function onBlur() { winFocused = false; applyStageVisuals(); }

  let wired = false;
  function wireEvents() {
    if (wired) return;
    wired = true;
    window.addEventListener("pointermove", onPointerEvent, { capture: true, passive: true });
    window.addEventListener("pointerdown", onPointerEvent, { capture: true, passive: true });
    window.addEventListener("pointerup", onPointerEvent, { capture: true, passive: true });
    document.addEventListener("mouseleave", onPointerLeave, { passive: true });
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
  }

  async function updateConfig(nextCfg, nextLib) {
    cfg = nextCfg;
    if (nextLib) library = nextLib;
    ensureDom();
    wireEvents();
    setupTimers();
    if (!cfg.enabled || hideAll) {
      clearStage();
      return;
    }
    const eff = resolveEffectiveRef();
    if (eff) {
      await applyWallpaperRef(eff);
      if (cur && cur.ok) applyLiveProperties(cur.key, propsFor(cur.key));
    } else {
      clearStage();
    }
    applyStageVisuals();
  }

  function setHideAll(h) {
    hideAll = !!h;
    if (hideAll) {
      if (root) root.classList.add("hidden");
      syncPlayback();
    } else if (cfg && cfg.enabled) {
      if (cur && cur.ok) {
        if (root) root.classList.remove("hidden");
        syncPlayback();
        resumePending();
      } else {
        updateConfig(cfg).catch(() => {});
      }
    }
  }

  function applyVisualsOnly(nextCfg) {
    if (nextCfg) cfg = nextCfg;
    applyStageVisuals();
  }

  function destroy() {
    paletteCb = statusCb = null;
    if (rotateTimer) clearInterval(rotateTimer);
    if (scheduleTimer) clearInterval(scheduleTimer);
    if (parallaxRaf) cancelAnimationFrame(parallaxRaf);
    if (ptrRaf) { cancelAnimationFrame(ptrRaf); ptrRaf = 0; }
    pendingPtr = null;
    window.removeEventListener("pointermove", onPointerEvent, true);
    window.removeEventListener("pointerdown", onPointerEvent, true);
    window.removeEventListener("pointerup", onPointerEvent, true);
    document.removeEventListener("mouseleave", onPointerLeave);
    document.removeEventListener("visibilitychange", onVis);
    window.removeEventListener("focus", onFocus);
    window.removeEventListener("blur", onBlur);
    wired = false;
    wallPending.clear();
    if (wallBatchTimer) { clearTimeout(wallBatchTimer); wallBatchTimer = 0; }
    if (wallBatchRaf) { window.cancelAnimationFrame(wallBatchRaf); wallBatchRaf = 0; }
    clearStage();
    cfg = null;
    delete window.__codexweSetWallFps;
    delete window.__codexweWallRaf;
    delete window.__codexweWallCancelRaf;
    if (root) { try { root.remove(); } catch {} root = null; }
    if (styleEl) { try { styleEl.remove(); } catch {} styleEl = null; }
  }

  return {
    updateConfig,
    applyVisualsOnly,
    applyWallpaperRef,
    applyLiveProperties,
    stepWallpaper,
    setHideAll,
    isActive: () => !!(cfg?.enabled && !hideAll && cur?.ok && cur.layer.isConnected),
    isLoading: () => !!(loadingKey || retry),
    currentEntry: () => cur,
    onPalette: (fn) => { paletteCb = fn; },
    onStatus: (fn) => { statusCb = fn; },
    destroy
  };
})();
