// Full settings modal in isolated Shadow DOM with upgraded dynamic glowing sliders (no deskpet / usage vial / zh / effort slider)
const SettingsUI = (() => {
  const HOST_ID = "codexwe-settings-host";

  let host = null;
  let shadow = null;
  let isOpen = false;
  let cfg = null;
  let lib = { items: [], paths: {} };
  let activeTab = "lib";
  let actions = {};

  const SETTINGS_CSS = `
    :host {
      all: initial; color-scheme: dark;
      --fg: #f7f9ff; --muted: #d3dcea; --line: rgba(255,255,255,.15);
      --acc: #7aa7ff; --acc2: #b88cff; --card: rgba(255,255,255,.06);
      font-family: "Segoe UI", "Microsoft YaHei UI", "PingFang SC", system-ui, sans-serif;
    }
    * { box-sizing: border-box; }
    ${GlassEngine.scrollbarCss("main, nav, textarea, .wide")}
    .backdrop {
      position: fixed; inset: 0; background: rgba(0,0,0,.1);
      z-index: 2147483200; opacity: 0; transition: opacity .22s ease;
    }
    .backdrop.open { opacity: 1; }
    .panel {
      position: fixed; left: 50%; top: 50%; transform: translate(-50%, -48%) scale(.97);
      width: min(980px, 94vw); height: min(680px, 90vh); z-index: 2147483201;
      display: grid; grid-template-rows: auto 1fr; grid-template-columns: 146px 1fr;
      border-radius: 18px; overflow: hidden; color: var(--fg); font-size: 13px; line-height: 1.5;
      background: rgba(20,22,30,var(--cw-dialog,.62)); border: 1px solid var(--line);
      box-shadow: 0 16px 56px rgba(0,0,0,.18), inset 0 1px rgba(255,255,255,.10);
      text-shadow: 0 1px 2px #000d, 0 0 5px #000b;
      backdrop-filter: var(--cw-dialog-fog, blur(24px) saturate(1.2));
      opacity: 0; transition: opacity .22s ease, transform .24s cubic-bezier(.2,.9,.3,1.08);
    }
    .panel.open { opacity: 1; transform: translate(-50%, -50%) scale(1); }
    header {
      grid-column: 1 / 3; display: flex; align-items: center; gap: 16px;
      padding: 13px 18px; border-bottom: 1px solid var(--line);
      background: linear-gradient(90deg, rgba(122,167,255,.08), rgba(184,140,255,.06), transparent);
    }
    header .title { font-size: 15px; font-weight: 700; flex: 1; display: flex; align-items: center; gap: 8px; }
    .ver { color: var(--muted); font-weight: 500; font-size: 11.5px; padding: 1px 7px; border-radius: 99px; background: rgba(255,255,255,.08); }
    nav { display: flex; flex-direction: column; padding: 10px 8px; gap: 2px; border-right: 1px solid var(--line); overflow-y: auto; }
    nav button {
      text-align: left; background: none; border: 0; color: var(--muted); padding: 8px 12px;
      border-radius: 9px; cursor: pointer; font: inherit; transition: background .15s, color .15s, transform .12s;
    }
    nav button:hover { background: var(--card); color: var(--fg); }
    nav button.on { background: linear-gradient(90deg, rgba(122,167,255,.24), rgba(184,140,255,.14)); color: #fff; font-weight: 600; }
    main { overflow-y: auto; padding: 16px 20px; }
    section { display: none; }
    section.on { display: block; animation: cw-fade-in .18s ease; }
    @keyframes cw-fade-in { from{opacity:0;transform:translateY(4px)} to{opacity:1;transform:none} }
    button {
      font: inherit; color: var(--fg); text-shadow: inherit; background: var(--card); border: 1px solid var(--line);
      border-radius: 8px; padding: 5px 12px; cursor: pointer; transition: border-color .15s, background .15s, transform .1s;
    }
    button:hover { border-color: rgba(255,255,255,.32); background: rgba(255,255,255,.10); }
    button:active { transform: scale(.97); }
    button.primary { background: linear-gradient(135deg, rgba(122,167,255,.30), rgba(184,140,255,.22)); border-color: rgba(122,167,255,.55); }
    button.icon { background: none; border: 0; font-size: 16px; padding: 4px 8px; }
    input[type=search], input[type=text], input[type=number], input[type=time], select, textarea {
      font: inherit; color: var(--fg); text-shadow: inherit; background: rgba(0,0,0,.12); border: 1px solid var(--line);
      border-radius: 8px; padding: 5px 9px; outline: none; transition: border-color .15s;
    }
    input:focus, select:focus, textarea:focus { border-color: var(--acc); }
    select option { background: #1c1f2b; color: #eef0f6; }
    input[type=color] { width: 42px; height: 28px; padding: 2px; border: 1px solid var(--line); border-radius: 8px; background: rgba(0,0,0,.28); cursor: pointer; }
    textarea.wide, input[type=text].wide { flex: 1; min-width: 220px; }
    textarea { resize: vertical; min-height: 76px; }
    .toolbar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; }
    .toolbar input[type=search] { flex: 1; min-width: 160px; }
    .chk { display: inline-flex; align-items: center; gap: 5px; color: var(--muted); cursor: pointer; }
    .muted { color: var(--muted); }
    .indent { margin: 2px 0 10px 142px; font-size: 12px; }
    h4 { margin: 18px 0 6px; font-size: 12.5px; color: #9ec5ff; font-weight: 600; letter-spacing: .02em; }
    .row { display: flex; align-items: center; gap: 12px; padding: 9px 0; border-bottom: 1px solid rgba(255,255,255,.05); flex-wrap: wrap; }
    .row > label:first-child { width: 130px; flex: none; color: #e2e8f0; }
    .row small { color: var(--muted); font-size: 12px; }
    output.val { min-width: 46px; color: #c7d9ff; font-variant-numeric: tabular-nums; font-size: 12px; font-weight: 600; }

    /* ===== 升级版动态发光交互滑块（发光进度轨 + 弹性放大 + 悬浮数值气泡）===== */
    .cw-slider-wrap {
      position: relative; display: inline-flex; align-items: center; width: 236px; height: 28px;
    }
    .cw-slider-wrap input[type=range] {
      -webkit-appearance: none; appearance: none; width: 100%; height: 6px; border-radius: 999px;
      outline: none; cursor: pointer; margin: 0;
      background: linear-gradient(
        90deg,
        var(--acc) 0%,
        var(--acc2) var(--pct, 50%),
        rgba(255,255,255,.14) var(--pct, 50%),
        rgba(255,255,255,.14) 100%
      );
      box-shadow: inset 0 1px 0 rgba(255,255,255,.12);
      transition: box-shadow .2s ease, height .16s ease;
    }
    .cw-slider-wrap.fx-on:hover input[type=range],
    .cw-slider-wrap.fx-on.dragging input[type=range] {
      height: 8px;
      box-shadow: inset 0 1px 0 rgba(255,255,255,.42), 0 0 6px #99caff, 0 0 16px rgba(122,167,255,.72);
    }
    .cw-slider-wrap input[type=range]::-webkit-slider-thumb {
      -webkit-appearance: none; appearance: none; width: 16px; height: 16px; border-radius: 50%;
      background: radial-gradient(circle at 35% 30%, #ffffff, #d9e9ff 65%, #9ec5ff);
      border: 2px solid #ffffff;
      box-shadow: 0 0 0 2px rgba(122,167,255,.28);
      transition: transform .18s cubic-bezier(.2,.9,.3,1.45), box-shadow .2s ease;
    }
    .cw-slider-wrap.fx-on:hover input[type=range]::-webkit-slider-thumb {
      transform: scale(1.18);
      box-shadow: 0 0 0 6px rgba(122,167,255,.22), 0 0 16px rgba(184,140,255,.65);
    }
    .cw-slider-wrap.fx-on.dragging input[type=range]::-webkit-slider-thumb {
      transform: scale(1.30);
      box-shadow: 0 0 0 9px rgba(122,167,255,.30), 0 0 22px rgba(184,140,255,.85);
    }
    .cw-slider-tip {
      position: absolute; bottom: calc(100% + 6px); left: var(--pct, 50%);
      transform: translateX(-50%) translateY(6px) scale(.84) rotate(var(--tilt, 0deg));
      padding: 3px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 700; color: #fff;
      font-variant-numeric: tabular-nums; white-space: nowrap; pointer-events: none;
      background: linear-gradient(135deg, #4268cb, #7445c5);
      box-shadow: 0 6px 18px rgba(80,115,255,.45), inset 0 1px 0 rgba(255,255,255,.35);
      opacity: 0; transition: opacity .15s ease, transform .18s cubic-bezier(.2,.9,.3,1.3);
    }
    .cw-slider-wrap.fx-on.dragging .cw-slider-tip {
      opacity: 1; transform: translateX(-50%) translateY(0) scale(1) rotate(var(--tilt, 0deg));
    }

    /* 开关 */
    .switch { position: relative; display: inline-flex; align-items: center; gap: 8px; cursor: pointer; }
    .switch input { position: absolute; opacity: 0; width: 0; height: 0; }
    .switch span { width: 38px; height: 21px; border-radius: 11px; background: rgba(255,255,255,.18); position: relative; transition: background .2s, box-shadow .2s; flex: none; }
    .switch span::after { content: ""; position: absolute; left: 2px; top: 2px; width: 17px; height: 17px; border-radius: 50%; background: #fff; transition: transform .2s cubic-bezier(.2,.9,.3,1.3); }
    .switch input:checked + span { background: linear-gradient(135deg, var(--acc), var(--acc2)); box-shadow: 0 0 10px rgba(122,167,255,.4); }
    .switch input:checked + span::after { transform: translateX(17px); }

    /* 壁纸网格 */
    #grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(156px, 1fr)); gap: 11px; margin-top: 8px; }
    .card {
      position: relative; border-radius: 11px; overflow: hidden; background: var(--card);
      border: 1px solid var(--line); cursor: pointer; aspect-ratio: 16 / 11;
      display: flex; flex-direction: column; transition: transform .16s ease, border-color .16s ease, box-shadow .16s ease;
    }
    .card:hover { transform: translateY(-2px); border-color: rgba(122,167,255,.5); box-shadow: 0 8px 22px rgba(0,0,0,.4); }
    .card.cur { outline: 2px solid var(--acc); outline-offset: -2px; box-shadow: 0 0 18px rgba(122,167,255,.35); }
    .card.unsup { opacity: .42; cursor: not-allowed; }
    .card.hid { opacity: .48; }
    .card .thumb { flex: 1; background: #101218 center / cover no-repeat; min-height: 0; display: grid; place-items: center; color: var(--muted); font-size: 26px; }
    .card .meta { padding: 5px 8px; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; background: rgba(0,0,0,.35); }
    .card .badge { position: absolute; left: 6px; top: 6px; font-size: 10px; padding: 1px 6px; border-radius: 6px; background: rgba(0,0,0,.68); text-transform: uppercase; }
    .card .acts { position: absolute; right: 4px; top: 4px; display: flex; gap: 3px; opacity: 0; transition: opacity .15s; }
    .card:hover .acts, .card .acts.has-fav { opacity: 1; }
    .card .acts button { padding: 1px 6px; font-size: 12px; background: rgba(0,0,0,.68); border: 0; }
    .card .acts button.on { color: #ffd65a; }

    /* 当前壁纸条与挂件预览 */
    .curbar { display: flex; align-items: center; gap: 12px; padding: 4px 0 12px; border-bottom: 1px solid var(--line); }
    .curthumb { width: 100px; height: 62px; border-radius: 9px; background: #111 center/cover no-repeat; border: 1px solid var(--line); flex: none; display: grid; place-items: center; }
    .curinfo { flex: 1; min-width: 0; }
    .curtitle { font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .petpreview { display: flex; flex-direction: column; align-items: center; height: 220px; margin: -16px 0 10px; border-bottom: 1px solid var(--line); background: radial-gradient(circle at 50% 60%, rgba(122,167,255,.12), transparent 65%); }
    .petcord { width: 2px; background: linear-gradient(rgba(255,255,255,.35), rgba(220,235,255,.88)); flex: none; }
    .petpreview:has(.cw-default-pendant) .petcord {
      transform: translateX(var(--cw-cord-offset)); width: var(--cw-cord-width);
      background: repeating-linear-gradient(145deg, #dc996f 0 1px, #ffdab0 1px 4px);
      box-shadow: 0 0 0 .7px #613d35, 0 0 2px #fff9;
    }
    .petimg { flex: none; animation: pv-swing 3.6s ease-in-out infinite; transform-origin: 50% -18px; }
    .petimg:has(.cw-default-pendant) { transform-origin: 32% 0; }
    .petimg img { display: block; width: 100%; height: 100%; object-fit: contain; }
    @keyframes pv-swing { 0%,100%{transform:rotate(3deg)} 50%{transform:rotate(-3deg)} }
    .outfits { display: flex; flex-wrap: wrap; gap: 10px; padding: 8px 0; }
    .outfit { position: relative; width: 82px; border-radius: 10px; background: var(--card); padding: 6px; cursor: pointer; text-align: center; border: 1px solid var(--line); }
    .outfit:hover { border-color: var(--acc); }
    .outfit img { width: 64px; height: 64px; object-fit: contain; display: block; margin: 0 auto; }
    .outfit .nm { font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 4px; }
    .outfit .del { position: absolute; right: 2px; top: 2px; padding: 0 5px; font-size: 10px; border-radius: 99px; background: rgba(0,0,0,.65); border: 0; }
    .pathline { display: flex; gap: 8px; align-items: center; padding: 6px 0; word-break: break-all; }
    code { background: rgba(0,0,0,.35); padding: 2px 6px; border-radius: 5px; font-size: 12px; }
    .rst { width: 24px; height: 24px; padding: 0; font-size: 12px; opacity: .55; margin-left: auto; }
    .rst:hover { opacity: 1; }
    #sq { margin: 0 0 8px; padding: 7px 10px; min-width: 0; width: 100%; }
  `;

  function getByPath(obj, p) {
    return p.split(".").reduce((acc, k) => (acc && typeof acc === "object" ? acc[k] : undefined), obj);
  }

  function makePatch(p, val) {
    const parts = p.split(".");
    if (parts.length === 1) return { [parts[0]]: val };
    const rootKey = parts[0];
    const next = { ...(cfg[rootKey] || {}) };
    next[parts[1]] = val;
    return { [rootKey]: next };
  }

  function formatVal(val, step) {
    const n = Number(val);
    if (!Number.isFinite(n)) return String(val);
    if (step && Number(step) < 1) {
      const dec = String(step).split(".")[1]?.length || 2;
      return n.toFixed(Math.min(2, dec));
    }
    return String(Math.round(n));
  }

  function upgradeSliders(container) {
    const fxOn = cfg?.sliderFx !== false && !cfg?.lowSpec;
    container.querySelectorAll("input[type=range]").forEach((inp) => {
      if (inp.closest(".cw-slider-wrap")) {
        const wrap = inp.closest(".cw-slider-wrap");
        wrap.classList.toggle("fx-on", fxOn);
        syncSliderVisual(inp);
        return;
      }
      const wrap = document.createElement("span");
      wrap.className = "cw-slider-wrap" + (fxOn ? " fx-on" : "");
      const tip = document.createElement("span");
      tip.className = "cw-slider-tip";
      inp.parentNode.insertBefore(wrap, inp);
      wrap.append(inp, tip);

      let lastVal = Number(inp.value);
      let lastBurstAt = 0;

      const updateTilt = (nextVal) => {
        const min = Number(inp.min || 0), max = Number(inp.max || 100);
        const pct = max > min ? ((nextVal - min) / (max - min)) * 100 : 0;
        const delta = nextVal - lastVal;
        lastVal = nextVal;
        const tilt = Math.max(-14, Math.min(14, (delta / Math.max(0.001, max - min)) * 220));
        wrap.style.setProperty("--pct", pct.toFixed(2) + "%");
        wrap.style.setProperty("--tilt", tilt.toFixed(1) + "deg");
        const formatted = formatVal(nextVal, inp.step);
        tip.textContent = formatted;
        const out = wrap.nextElementSibling;
        if (out && out.tagName === "OUTPUT") out.textContent = formatted;

        if (wrap.classList.contains("fx-on") && wrap.classList.contains("dragging")) {
          const now = performance.now();
          if (now - lastBurstAt > 55) {
            lastBurstAt = now;
            const r = inp.getBoundingClientRect();
            const thumbX = r.left + (pct / 100) * r.width;
            const thumbY = r.top + r.height / 2;
            FxEngine.burstSlider(thumbX, thumbY);
          }
        }
      };

      inp.addEventListener("pointerdown", () => {
        wrap.classList.add("dragging");
        updateTilt(Number(inp.value));
        FxEngine.playSfx("slider");
      });
      const stopDrag = () => {
        wrap.classList.remove("dragging");
        wrap.style.setProperty("--tilt", "0deg");
      };
      inp.addEventListener("pointerup", stopDrag);
      inp.addEventListener("pointercancel", stopDrag);
      inp.addEventListener("blur", stopDrag);
      inp.addEventListener("input", () => updateTilt(Number(inp.value)));
      syncSliderVisual(inp);
    });
  }

  function syncSliderVisual(inp) {
    const wrap = inp.closest(".cw-slider-wrap");
    if (!wrap) return;
    const min = Number(inp.min || 0), max = Number(inp.max || 100), val = Number(inp.value);
    const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    wrap.style.setProperty("--pct", pct.toFixed(2) + "%");
    const formatted = formatVal(val, inp.step);
    const tip = wrap.querySelector(".cw-slider-tip");
    if (tip) tip.textContent = formatted;
    const out = wrap.nextElementSibling;
    if (out && out.tagName === "OUTPUT") out.textContent = formatted;
  }

  const HTML_BODY = `
    <div class="backdrop"></div>
    <div class="panel" role="dialog" aria-label="CodexWE 壁纸设置">
      <header>
        <div class="title">🖼 CodexWE 壁纸引擎 <span class="ver">v${window.__CODEXWE_VERSION__ || "0.1.0"}</span></div>
        <label class="switch" title="总开关"><input type="checkbox" data-k="enabled"><span></span><b>启用</b></label>
        <button id="close" class="icon" title="关闭 (Esc)">✕</button>
      </header>
      <nav>
        <input id="sq" type="search" placeholder="🔍 搜索设置" autocomplete="off">
        <button data-tab="lib" class="on">壁纸库</button>
        <button data-tab="props">壁纸配置</button>
        <button data-tab="switch">自动切换</button>
        <button data-tab="look">外观</button>
        <button data-tab="pet">挂件</button>
        <button data-tab="splash">开屏</button>
        <button data-tab="fx">特效</button>
        <button data-tab="play">播放</button>
        <button data-tab="dirs">目录</button>
        <button data-tab="about">关于</button>
      </nav>
      <main>
        <section id="tab-lib" class="on">
          <div class="toolbar">
            <input id="q" type="search" placeholder="搜索标题 / 标签 / 工坊 ID">
            <select id="ftype">
              <option value="">全部类型</option>
              <option value="scene">场景 Scene</option>
              <option value="video">视频 Video</option>
              <option value="web">网页 Web</option>
              <option value="image">图片 Image</option>
              <option value="custom">自定义</option>
            </select>
            <label class="chk"><input id="ffav" type="checkbox">只看收藏</label>
            <label class="chk"><input id="fhidden" type="checkbox">显示已隐藏</label>
            <button id="refresh">刷新</button>
            <button id="addfiles" class="primary">＋ 图片/视频</button>
          </div>
          <div id="count" class="muted"></div>
          <div id="grid"></div>
        </section>

        <section id="tab-props">
          <div class="curbar">
            <div id="curthumb" class="curthumb">🖼</div>
            <div class="curinfo"><div id="curtitle" class="curtitle">（还没有选壁纸）</div><div id="curtype" class="muted"></div></div>
            <button id="pausebtn">⏸ 暂停</button>
            <button id="clearbtn">清除当前壁纸</button>
          </div>
          <h4>这张壁纸的属性 <small class="muted">（每张壁纸单独保存，实时生效）</small></h4>
          <div id="props"></div>
          <div class="toolbar" style="margin-top:12px"><button id="propsreset">恢复默认属性</button></div>
        </section>

        <section id="tab-switch">
          <h4>按时间自动切换</h4>
          <div class="row"><label>启用定时切换</label><label class="switch"><input type="checkbox" data-k="schedule.enabled"><span></span></label><small>到点自动切换指定壁纸</small></div>
          <div id="schedSlots"></div>
          <div class="row"><label>添加时间点</label><input type="time" id="schedAt" value="08:00"><select id="schedSel"></select><button id="schedAdd" class="primary">添加</button></div>
          <h4>自动轮播</h4>
          <div class="row"><label>开启自动轮播</label><label class="switch"><input type="checkbox" data-k="rotate.enabled"><span></span></label></div>
          <div class="row"><label>间隔（分钟）</label><input type="range" min="1" max="120" step="1" data-k="rotate.minutes"><output class="val"></output></div>
          <div class="row"><label>顺序</label><select data-k="rotate.order"><option value="sequential">顺序</option><option value="random">随机</option></select>
            <select data-k="rotate.pool"><option value="favorites">收藏优先</option><option value="all">全部壁纸</option></select></div>
        </section>

        <section id="tab-look">
          <div class="row"><label>界面毛玻璃</label><label class="switch"><input type="checkbox" data-k="glass"><span></span></label><small>自动将 Codex 侧边栏、面板、输入框变为通透毛玻璃</small></div>
          <div class="row"><label>外观预设</label>
            <button class="preset" data-preset="clear">通透</button>
            <button class="preset" data-preset="frost">磨砂</button>
            <button class="preset" data-preset="night">夜读</button>
            <button id="exportlook">导出 JSON</button>
            <button id="importlook">导入 JSON</button>
          </div>
          <h4>主题跟随壁纸</h4>
          <div class="row"><label>跟随壁纸取色</label><label class="switch"><input type="checkbox" data-k="themeFollow"><span></span></label><small>自动提取当前壁纸主色应用到毛玻璃和强调色</small></div>
          <div class="row"><label>色调浓淡</label><input type="range" min="0" max="1" step="0.05" data-k="themeStrength"><output class="val"></output></div>
          <div class="row"><label>强调色也跟随</label><label class="switch"><input type="checkbox" data-k="themeAccent"><span></span></label></div>

          <h4>面板与分层毛玻璃</h4>
          <div class="row"><label>面板不透明度</label><input type="range" min="0" max="1" step="0.01" data-k="panelOpacity"><output class="val"></output></div>
          <div class="row"><label>对话区背板</label><input type="range" min="0" max="0.9" step="0.01" data-k="contentOpacity"><output class="val"></output><small>垫一层柔和磨砂保障文字清晰</small></div>
          <div class="row"><label>气泡 / 卡片</label><input type="range" min="0" max="1" step="0.01" data-k="bubbleOpacity"><output class="val"></output></div>
          <div class="row"><label>模糊强度</label><input type="range" min="0" max="40" step="1" data-k="blur"><output class="val"></output><small>px</small></div>
          <div class="row"><label>重叠雾化</label><input type="range" min="0" max="40" step="1" data-k="overlapBlur"><output class="val"></output><small>仅在输入框或菜单压住内容时模糊背后区域，0 关闭</small></div>
          <div class="row"><label>浮层不透明度</label><input type="range" min="0" max="1" step="0.01" data-k="floatOpacity"><output class="val"></output><small>账号、右键菜单与模型面板</small></div>
          <div class="row"><label>浮层模糊</label><input type="range" min="0" max="40" step="1" data-k="floatBlur"><output class="val"></output><small>px</small></div>
          <div class="row"><label>弹窗不透明度</label><input type="range" min="0" max="1" step="0.01" data-k="dialogOpacity"><output class="val"></output><small>设置页这类大弹窗</small></div>
          <div class="row"><label>弹窗模糊</label><input type="range" min="0" max="40" step="1" data-k="dialogBlur"><output class="val"></output><small>px</small></div>
          <div class="row"><label>面板描边</label><label class="switch"><input type="checkbox" data-k="glassBorder"><span></span></label><small>边缘一圈细腻高光线</small></div>
          <div class="row"><label>输入框外圈</label><input type="range" min="0" max="0.6" step="0.01" data-k="composerRing"><output class="val"></output></div>
          <div class="row"><label>统一色调</label><label class="switch"><input type="checkbox" data-k="glassTintOn"><span></span></label><input type="color" data-k="glassTint"><small>关掉时沿用 Codex 原本底色</small></div>
          <div class="row"><label>手动调整区域</label><button id="pickglass" class="primary">点选界面区域…</button><button id="pickreset">清除手动调整</button><small id="pickinfo"></small></div>

          <h4>壁纸画面后期</h4>
          <div class="row"><label>亮度</label><input type="range" min="0.3" max="1.8" step="0.01" data-k="wallFx.brightness"><output class="val"></output></div>
          <div class="row"><label>对比度</label><input type="range" min="0.3" max="1.8" step="0.01" data-k="wallFx.contrast"><output class="val"></output></div>
          <div class="row"><label>饱和度</label><input type="range" min="0" max="2.5" step="0.01" data-k="wallFx.saturate"><output class="val"></output></div>
          <div class="row"><label>色温</label><input type="range" min="-1" max="1" step="0.02" data-k="wallFx.temp"><output class="val"></output></div>
          <div class="row"><label>暗角</label><input type="range" min="0" max="1" step="0.02" data-k="wallFx.vignette"><output class="val"></output></div>
          <div class="row"><label>胶片颗粒</label><input type="range" min="0" max="1" step="0.02" data-k="wallFx.grain"><output class="val"></output></div>
          <div class="row"><label>扫描线</label><input type="range" min="0" max="1" step="0.02" data-k="wallFx.scan"><output class="val"></output></div>

          <h4>可读性与过渡</h4>
          <div class="row"><label>壁纸压暗 / 提亮</label><input type="range" min="0" max="0.9" step="0.01" data-k="dim"><output class="val"></output>
            <select data-k="dimMode"><option value="auto">自动跟随字色</option><option value="darken">压暗</option><option value="lighten">提亮</option></select></div>
          <div class="row"><label>文字描边</label><label class="switch"><input type="checkbox" data-k="textShadow"><span></span></label>
            <select data-k="haloColor"><option value="auto">自动反色</option><option value="light">白色</option><option value="dark">黑色</option></select></div>
          <div class="row"><label>描边强度</label><input type="range" min="0" max="1" step="0.01" data-k="textHalo"><output class="val"></output></div>
          <div class="row"><label>文字清晰度增强</label><label class="switch"><input type="checkbox" data-k="textBoost"><span></span></label><small>增强次要文字，配合文字描边突出笔画，面板保持原透明度</small></div>
          <div class="row"><label>界面字体</label><input type="text" data-k="font" class="wide" placeholder="留空 = 默认"></div>
          <div class="row"><label>切换动画</label>
            <select data-k="transition"><option value="fade">淡入淡出</option><option value="zoom">缩放</option><option value="blur">模糊过渡</option><option value="slide">滑入</option><option value="none">无</option></select>
            <input type="range" min="0.2" max="3" step="0.1" data-k="transitionSec"><output class="val"></output><small>秒</small></div>
          <div class="row"><label>鼠标视差</label><input type="range" min="0" max="1" step="0.01" data-k="parallax"><output class="val"></output></div>
          <div class="row"><label>适配方式</label><select data-k="fit"><option value="cover">填满裁切</option><option value="contain">完整显示</option><option value="stretch">拉伸</option></select></div>
          <div class="row"><label>回到顶部/底部</label><label class="switch"><input type="checkbox" data-k="jumpBtns"><span></span></label></div>
        </section>

        <section id="tab-pet">
          <div class="petpreview"><div id="petcord" class="petcord"></div><div id="petimg" class="petimg"></div></div>
          <h4>顶部挂绳挂件 <small class="muted">（内置透明挂饰，也可以换成自己的图片）</small></h4>
          <div class="row"><label>显示挂件</label><label class="switch"><input type="checkbox" data-k="showButton"><span></span></label><small>隐藏后仍可用 Ctrl+Alt+W 打开设置</small></div>
          <div class="row"><label>挂件图片</label><button id="petpick" class="primary">选择图片…</button><button id="petreset">恢复默认挂饰</button><small id="petpath"></small></div>
          <div class="row"><label>挂件大小</label><input type="range" min="32" max="160" step="1" data-k="pet.size"><output class="val"></output><small>px</small></div>
          <div class="row"><label>绳子长度</label><input type="range" min="0" max="200" step="1" data-k="pet.cord"><output class="val"></output><small>px</small></div>
          <div class="row"><label>滚轮换壁纸</label><label class="switch"><input type="checkbox" data-k="petWheel"><span></span></label></div>
          <div class="row"><label>摸头互动</label><label class="switch"><input type="checkbox" data-k="petPat"><span></span></label></div>
          <h4>衣柜换装</h4>
          <div id="outfits" class="outfits"></div>
          <div class="row"><label>衣柜管理</label><button id="outfitAdd" class="primary">添加图片…</button><small>点击任意一套即时切换，最多 30 套</small></div>
          <h4>闲置小动作</h4>
          <div class="row"><label>闲置小动作</label><label class="switch"><input type="checkbox" data-k="petIdle.on"><span></span></label>
            <select data-k="petIdle.freq"><option value="low">偶尔</option><option value="mid">适中</option><option value="high">活泼</option></select></div>
          <div class="row"><label>眼神跟随鼠标</label><label class="switch"><input type="checkbox" data-k="petIdle.follow"><span></span></label></div>
          <div class="row"><label>无操作休眠</label><input type="range" min="0" max="30" step="1" data-k="petIdle.sleepMin"><output class="val"></output><small>分钟（0 = 不休眠）</small></div>
          <div class="row"><label>偶尔冒泡说话</label><label class="switch"><input type="checkbox" data-k="petIdle.chatter"><span></span></label></div>
          <div class="row"><label>台词列表</label><textarea data-k="petIdle.lines" rows="4" class="wide"></textarea></div>
          <div class="row"><label>试一下</label>
            <button data-idletest="stretch">伸懒腰</button><button data-idletest="spin">转圈</button>
            <button data-idletest="hop">蹦一下</button><button data-idletest="chat">说句话</button><button data-idletest="sleep">休眠</button>
          </div>
        </section>

        <section id="tab-splash">
          <div class="row"><label>开屏动画</label><label class="switch"><input type="checkbox" data-k="splash.enabled"><span></span></label><button id="splashPreview" class="primary">▶ 立即预览</button></div>
          <div class="row"><label>样式</label><select data-k="splash.style"><option value="pet">挂件登场</option><option value="curtain">壁纸揭幕</option><option value="minimal">极简</option><option value="media">自定义视频 / 动图</option></select></div>
          <div class="row"><label>自定义媒体</label><button id="splashMedia">选择文件…</button><button id="splashMediaReset">清除</button><small id="splashMediaPath"></small></div>
          <div class="row"><label>问候语</label><input type="text" data-k="splash.greeting" class="wide"></div>
          <div class="row"><label>你的称呼</label><input type="text" data-k="splash.name" class="wide" placeholder="留空仅显示「晚上好」"></div>
          <div class="row"><label>副标题</label><input type="text" data-k="splash.sub" class="wide"></div>
          <div class="row"><label>每日一句</label><label class="switch"><input type="checkbox" data-k="splash.showQuote"><span></span></label></div>
          <div class="row"><label>句子库</label><textarea data-k="splash.quotes" rows="4" class="wide"></textarea></div>
          <div class="row"><label>显示时长</label><input type="range" min="0.5" max="6" step="0.1" data-k="splash.minSec"><output class="val"></output><small>秒</small></div>
          <div class="row"><label>配色与强调色</label><select data-k="splash.theme"><option value="auto">跟随系统</option><option value="dark">深色</option><option value="light">浅色</option></select><input type="color" data-k="splash.accent"></div>
        </section>

        <section id="tab-fx">
          <h4>交互与滑块特效</h4>
          <div class="row"><label>滑块动态特效</label><label class="switch"><input type="checkbox" data-k="sliderFx"><span></span></label><small>滑块发光进度轨、拖拽弹性放大、倾斜悬浮数值气泡与星尘微光反馈</small></div>
          <div class="row"><label>点击特效</label><select data-k="clickFx"><option value="none">关</option><option value="sparkle">星光</option><option value="petal">花瓣</option><option value="heart">爱心</option></select></div>
          <div class="row"><label>鼠标拖尾</label><select data-k="trailFx"><option value="none">关</option><option value="glow">光带</option><option value="comet">彗星</option><option value="sparkle">星屑</option></select></div>
          <div class="row"><label>特效颜色</label><input type="color" data-k="fxColor"><label class="chk"><input type="checkbox" data-k="fxRainbow">彩虹色</label></div>

          <h4>打字特效</h4>
          <div class="row"><label>打字特效</label><select data-k="typeFx"><option value="none">关</option><option value="spark">火花</option><option value="confetti">彩纸</option><option value="heart">爱心</option><option value="char">字飘起来</option></select></div>
          <div class="row"><label>输入栏轻震</label><label class="switch"><input type="checkbox" data-k="typeShake"><span></span></label></div>
          <div class="row"><label>连击计数</label><label class="switch"><input type="checkbox" data-k="typeCombo"><span></span></label></div>

          <h4>现场合成音效</h4>
          <div class="row"><label>开启音效</label><label class="switch"><input type="checkbox" data-k="sfx.on"><span></span></label>
            <select data-k="sfx.pack"><option value="soft">柔和</option><option value="crisp">清脆</option><option value="retro">8-bit</option></select>
            <button id="sfxtest">试听</button></div>
          <div class="row"><label>音效音量</label><input type="range" min="0" max="1" step="0.01" data-k="sfx.volume"><output class="val"></output></div>
        </section>

        <section id="tab-play">
          <h4>性能与画质</h4>
          <div class="row"><label>低配模式</label><label class="switch"><input type="checkbox" data-k="lowSpec"><span></span></label><small>一键关闭特效与模糊、限制 30fps</small></div>
          <div class="row"><label>帧率上限</label><select data-k="fps" data-num="1"><option value="15">15</option><option value="24">24</option><option value="30">30</option><option value="45">45</option><option value="60">60</option><option value="120">120</option></select></div>
          <div class="row"><label>渲染分辨率</label><select data-k="renderDpr" data-num="1"><option value="0">跟随屏幕</option><option value="0.5">0.5x</option><option value="0.75">0.75x</option><option value="1">1x</option><option value="1.5">1.5x</option><option value="2">2x</option></select></div>
          <div class="row"><label>粒子质量</label><select data-k="particles"><option value="high">高</option><option value="medium">中</option><option value="low">低</option></select></div>
          <div class="row"><label>后处理</label><select data-k="postProcessing"><option value="high">高</option><option value="medium">中</option><option value="low">低</option><option value="off">关</option></select></div>
          <div class="row"><label>壁纸音量</label><input type="range" min="0" max="1" step="0.01" data-k="volume"><output class="val"></output></div>
          <div class="row"><label>视频速度</label><input type="range" min="0.25" max="2" step="0.05" data-k="videoRate"><output class="val"></output></div>
          <div class="row"><label>鼠标交互</label><label class="switch"><input type="checkbox" data-k="mouse"><span></span></label></div>
          <div class="row"><label>失焦自动暂停</label><label class="switch"><input type="checkbox" data-k="pauseOnBlur"><span></span></label></div>
          <h4>轻量小组件（可选）</h4>
          <div class="row"><label>迷你媒体播放器</label><select data-k="miniPlayer"><option value="off">关</option><option value="card">卡片</option><option value="pill">胶囊</option></select>
            <label class="chk"><input type="checkbox" data-k="miniHideIdle">无媒体时隐藏</label></div>
          <div class="row"><label>悬浮时钟</label><label class="switch"><input type="checkbox" data-k="clock.show"><span></span></label>
            <label class="chk"><input type="checkbox" data-k="clock.seconds">显示秒</label>
            <label class="chk"><input type="checkbox" data-k="clock.h12">12 小时制</label></div>
          <div class="row"><label>白噪音</label><select data-k="noise.type"><option value="rain">🌧 雨声</option><option value="wave">🌊 海浪</option><option value="fire">🔥 篝火</option><option value="stream">💧 溪流</option><option value="fan">🌀 风扇</option></select>
            <button id="noiseToggle" class="primary">▶ 播放</button>
            <input type="range" min="0" max="1" step="0.01" data-k="noise.volume"><output class="val"></output></div>
          <h4>快捷键</h4>
          <div class="row"><label>打开设置</label><code>Ctrl+Alt+W</code><label style="width:auto;margin-left:16px">快捷切壁纸</label><code>Ctrl+Alt+Q</code><label style="width:auto;margin-left:16px">一键隐藏</label><code>Ctrl+Alt+H</code></div>
        </section>

        <section id="tab-dirs">
          <h4>自动发现的 Steam / Wallpaper Engine 路径</h4>
          <div id="autopaths" class="muted"></div>
          <h4>手动添加的壁纸目录</h4>
          <div id="extradirs"></div>
          <div class="toolbar" style="margin-top:10px"><button id="adddir" class="primary">＋ 添加目录…</button></div>
        </section>

        <section id="tab-about">
          <h4>CodexWE · Windows Codex 壁纸与毛玻璃插件</h4>
          <div class="row"><label>原版图标自动接力</label><label class="switch"><input type="checkbox" data-k="autoRelay"><span></span></label><small>冷启动时，守护进程会在窗口显示前用原图标的应用入口重启一次，打开本地端口并加载壁纸。已打开的窗口会跳过。</small></div>
          <p class="muted">升级后如果仍有两个窗口，请保存工作，从托盘完全退出所有 Codex / ChatGPT 实例，再点原图标启动。插件不会合并或删除旧目录。</p>
          <div id="diaginfo" class="muted" style="margin-top:10px"></div>
        </section>
      </main>
    </div>
  `;

  function ensureDom() {
    if (host && host.isConnected) return;
    host = document.getElementById(HOST_ID) || document.createElement("div");
    host.id = HOST_ID;
    host.setAttribute("data-codexwe-ui", "1");
    shadow = host.shadowRoot || host.attachShadow({ mode: "open" });
    shadow.innerHTML = `<style>${SETTINGS_CSS}</style>${HTML_BODY}`;
    document.body.appendChild(host);
    wireEvents();
  }

  function wireEvents() {
    const close = () => closePanel();
    shadow.querySelector(".backdrop").addEventListener("click", close);
    shadow.getElementById("close").addEventListener("click", close);

    // 页签切换
    shadow.querySelectorAll("nav button[data-tab]").forEach(btn => {
      btn.addEventListener("click", () => {
        activeTab = btn.dataset.tab;
        shadow.querySelectorAll("nav button[data-tab]").forEach(b => b.classList.toggle("on", b === btn));
        shadow.querySelectorAll("main > section").forEach(s => s.classList.toggle("on", s.id === "tab-" + activeTab));
        if (activeTab === "props") renderPropsTab();
        if (activeTab === "pet") renderPetPreview();
        if (activeTab === "dirs") renderDirsTab();
        if (activeTab === "about") renderAboutTab();
        if (activeTab === "switch") renderScheduleTab();
      });
    });

    // 设置搜索
    const sq = shadow.getElementById("sq");
    sq.addEventListener("input", () => {
      const kw = sq.value.trim().toLowerCase();
      shadow.querySelectorAll("main > section").forEach(sec => {
        if (!kw) {
          sec.classList.toggle("on", sec.id === "tab-" + activeTab);
          sec.querySelectorAll(".row").forEach(r => (r.style.display = ""));
          return;
        }
        let hit = false;
        sec.querySelectorAll(".row").forEach(r => {
          const ok = r.textContent.toLowerCase().includes(kw);
          r.style.display = ok ? "" : "none";
          if (ok) hit = true;
        });
        sec.classList.toggle("on", hit);
      });
    });

    // 所有 data-k 绑定控件
    let saveTimer = null;
    const queuePatch = (patch, immediate = false) => {
      if (immediate) {
        if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
        Bridge.rpc("saveConfig", { patch }).catch(() => {});
      } else {
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = setTimeout(() => { saveTimer = null; Bridge.rpc("saveConfig", { patch }).catch(() => {}); }, 90);
      }
    };

    shadow.querySelectorAll("[data-k]").forEach(el => {
      const key = el.dataset.k;
      const isCheck = el.type === "checkbox";
      const isRange = el.type === "range";
      const isNum = el.dataset.num === "1" || isRange || el.type === "number";
      const ev = isRange ? "input" : "change";
      el.addEventListener(ev, () => {
        const val = isCheck ? el.checked : isNum ? Number(el.value) : el.value;
        const patch = makePatch(key, val);
        cfg = Object.assign({}, cfg, patch);
        if (key === "sliderFx" || key === "lowSpec") upgradeSliders(shadow);
        if (key.startsWith("pet.")) renderPetPreview();
        if (isRange && actions.onLivePatch) actions.onLivePatch(patch);
        queuePatch(patch, !isRange);
      });
    });

    // 壁纸库过滤
    ["q", "ftype", "ffav", "fhidden"].forEach(id => {
      shadow.getElementById(id).addEventListener("input", renderLibGrid);
      shadow.getElementById(id).addEventListener("change", renderLibGrid);
    });
    shadow.getElementById("refresh").addEventListener("click", async () => {
      lib = await Bridge.rpc("listLibrary", { force: true });
      renderLibGrid();
    });
    shadow.getElementById("addfiles").addEventListener("click", async () => {
      const r = await Bridge.rpc("pickCustomMedia");
      if (r && r.ok) { lib = await Bridge.rpc("listLibrary", { force: false }); renderLibGrid(); }
    });

    // 属性页按钮
    shadow.getElementById("pausebtn").addEventListener("click", () => {
      Bridge.rpc("saveConfig", { patch: { paused: !cfg.paused } }).catch(() => {});
    });
    shadow.getElementById("clearbtn").addEventListener("click", () => {
      Bridge.rpc("saveConfig", { patch: { current: null } }).catch(() => {});
    });
    shadow.getElementById("propsreset").addEventListener("click", () => {
      if (!cfg?.current) return;
      const k = `${cfg.current.kind}:${cfg.current.id}`;
      const props = { ...(cfg.props || {}) };
      delete props[k];
      Bridge.rpc("saveConfig", { patch: { props } }).catch(() => {});
    });

    // 外观预设与导入导出
    shadow.querySelectorAll("button[data-preset]").forEach(btn => {
      btn.addEventListener("click", () => {
        FxEngine.playSfx("ui");
        Bridge.rpc("applyPreset", { name: btn.dataset.preset }).catch(() => {});
      });
    });
    shadow.getElementById("exportlook").addEventListener("click", async () => {
      const r = await Bridge.rpc("exportLook");
      if (!r || !r.ok) return;
      const blob = new Blob([JSON.stringify(r.data, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "codexwe-look.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
    shadow.getElementById("importlook").addEventListener("click", () => {
      const inp = document.createElement("input");
      inp.type = "file"; inp.accept = ".json";
      inp.onchange = async () => {
        const f = inp.files && inp.files[0];
        if (!f) return;
        try {
          const data = JSON.parse(await f.text());
          await Bridge.rpc("importLook", { data });
        } catch {}
      };
      inp.click();
    });
    shadow.getElementById("pickglass").addEventListener("click", () => {
      closePanel();
      actions.pickGlass && actions.pickGlass();
    });
    shadow.getElementById("pickreset").addEventListener("click", () => {
      Bridge.rpc("saveConfig", { patch: { glassForce: [], glassExclude: [] } }).catch(() => {});
    });

    // 挂件页按钮
    shadow.getElementById("petpick").addEventListener("click", () => Bridge.rpc("pickPetImage").catch(() => {}));
    shadow.getElementById("petreset").addEventListener("click", () => {
      Bridge.rpc("saveConfig", { patch: { pet: { ...cfg.pet, image: null, stamp: Date.now() } } }).catch(() => {});
    });
    shadow.getElementById("outfitAdd").addEventListener("click", () => Bridge.rpc("pickOutfitImage").catch(() => {}));
    shadow.querySelectorAll("button[data-idletest]").forEach(b => {
      b.addEventListener("click", () => { closePanel(); PetPendant.runDemo(b.dataset.idletest); });
    });

    // 开屏 / 特效 / 白噪音 / 定时切换 / 目录
    shadow.getElementById("splashPreview").addEventListener("click", () => { closePanel(); FxEngine.showSplash(true); });
    shadow.getElementById("splashMedia").addEventListener("click", () => Bridge.rpc("pickSplashMedia").catch(() => {}));
    shadow.getElementById("splashMediaReset").addEventListener("click", () => {
      Bridge.rpc("saveConfig", { patch: { splash: { ...cfg.splash, media: null } } }).catch(() => {});
    });
    shadow.getElementById("sfxtest").addEventListener("click", () => FxEngine.playSfx("test"));
    shadow.getElementById("noiseToggle").addEventListener("click", (e) => {
      const on = FxEngine.toggleNoise(!FxEngine.isNoisePlaying());
      e.target.textContent = on ? "⏹ 停止" : "▶ 播放";
    });
    shadow.getElementById("adddir").addEventListener("click", async () => {
      const r = await Bridge.rpc("pickExtraDir");
      if (r && r.ok) { lib = await Bridge.rpc("listLibrary", { force: false }); renderDirsTab(); renderLibGrid(); }
    });
    shadow.getElementById("schedAdd").addEventListener("click", () => {
      const at = shadow.getElementById("schedAt").value;
      const val = shadow.getElementById("schedSel").value;
      if (!at || !val) return;
      const [kind, id] = val.split(":");
      const slots = [...(cfg.schedule?.slots || []), { at, ref: { kind, id } }];
      Bridge.rpc("saveConfig", { patch: { schedule: { ...(cfg.schedule || {}), slots } } }).catch(() => {});
    });
  }

  function syncFormValues() {
    if (!shadow || !cfg) return;
    shadow.querySelectorAll("[data-k]").forEach(el => {
      const v = getByPath(cfg, el.dataset.k);
      if (v === undefined) return;
      if (el.type === "checkbox") el.checked = !!v;
      else el.value = String(v);
      if (el.dataset.k === "clickFx" && !el.value) el.value = "none";
    });
    upgradeSliders(shadow);
    const pickInfo = shadow.getElementById("pickinfo");
    if (pickInfo) {
      const f = (cfg.glassForce || []).length, e = (cfg.glassExclude || []).length;
      pickInfo.textContent = (f || e) ? `已强制 ${f} 处 · 已排除 ${e} 处` : "";
    }
    const pauseBtn = shadow.getElementById("pausebtn");
    if (pauseBtn) pauseBtn.textContent = cfg.paused ? "▶ 继续" : "⏸ 暂停";
  }

  function renderLibGrid() {
    if (!shadow || !cfg) return;
    const grid = shadow.getElementById("grid");
    const q = (shadow.getElementById("q").value || "").trim().toLowerCase();
    const ftype = shadow.getElementById("ftype").value;
    const ffav = shadow.getElementById("ffav").checked;
    const fhid = shadow.getElementById("fhidden").checked;
    const favSet = new Set(cfg.favorites || []);
    const hidSet = new Set(cfg.hidden || []);
    const curKey = cfg.current ? `${cfg.current.kind}:${cfg.current.id}` : "";

    const items = (lib.items || []).filter(it => {
      const k = `${it.kind}:${it.id}`;
      if (!fhid && hidSet.has(k)) return false;
      if (ffav && !favSet.has(k)) return false;
      if (ftype === "custom" && it.kind !== "custom") return false;
      if (ftype && ftype !== "custom" && it.type !== ftype) return false;
      if (q) {
        const hay = `${it.title} ${(it.tags || []).join(" ")} ${it.workshopId || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    shadow.getElementById("count").textContent = `共 ${items.length} 张壁纸（库内总计 ${(lib.items || []).length} 张）`;
    grid.innerHTML = "";

    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        const el = en.target;
        io.unobserve(el);
        const ref = { kind: el.dataset.kind, id: el.dataset.id };
        Bridge.rpc("getThumb", { ref }).then(r => {
          if (r && r.url) {
            const th = el.querySelector(".thumb");
            if (th) { th.textContent = ""; th.style.backgroundImage = `url("${r.url}")`; }
          }
        }).catch(() => {});
      }
    }, { root: shadow.querySelector("main"), rootMargin: "120px" });

    for (const it of items) {
      const k = `${it.kind}:${it.id}`;
      const isFav = favSet.has(k);
      const isHid = hidSet.has(k);
      const card = document.createElement("div");
      card.className = "card" + (k === curKey ? " cur" : "") + (!it.supported ? " unsup" : "") + (isHid ? " hid" : "");
      card.dataset.kind = it.kind;
      card.dataset.id = it.id;
      card.innerHTML = `<div class="thumb">🖼</div><span class="badge">${it.type}</span>
        <div class="acts${isFav ? " has-fav" : ""}"><button class="favbtn${isFav ? " on" : ""}" title="收藏">★</button><button class="hidbtn" title="${isHid ? "取消隐藏" : "隐藏"}">${isHid ? "👁" : "✕"}</button></div>
        <div class="meta"></div>`;
      card.querySelector(".meta").textContent = it.title;
      card.addEventListener("click", (e) => {
        if (e.target.closest(".acts") || !it.supported) return;
        FxEngine.playSfx("wall");
        Bridge.rpc("saveConfig", { patch: { current: { kind: it.kind, id: it.id }, enabled: true } }).catch(() => {});
      });
      card.querySelector(".favbtn").addEventListener("click", (e) => {
        e.stopPropagation();
        const next = isFav ? (cfg.favorites || []).filter(x => x !== k) : [...(cfg.favorites || []), k];
        Bridge.rpc("saveConfig", { patch: { favorites: next } }).catch(() => {});
      });
      card.querySelector(".hidbtn").addEventListener("click", (e) => {
        e.stopPropagation();
        const next = isHid ? (cfg.hidden || []).filter(x => x !== k) : [...(cfg.hidden || []), k];
        Bridge.rpc("saveConfig", { patch: { hidden: next } }).catch(() => {});
      });
      grid.appendChild(card);
      if (it.hasPreview) io.observe(card);
    }
  }

  function renderPropsTab() {
    if (!shadow || !cfg) return;
    const box = shadow.getElementById("props");
    const curRef = cfg.current;
    const item = curRef ? (lib.items || []).find(x => x.kind === curRef.kind && x.id === curRef.id) : null;
    shadow.getElementById("curtitle").textContent = item ? item.title : "（还没有选壁纸）";
    shadow.getElementById("curtype").textContent = item ? `${item.type.toUpperCase()} · ${item.source}` : "";
    const th = shadow.getElementById("curthumb");
    th.style.backgroundImage = ""; th.textContent = "🖼";
    if (item && item.hasPreview) {
      Bridge.rpc("getThumb", { ref: curRef }).then(r => {
        if (r && r.url) { th.textContent = ""; th.style.backgroundImage = `url("${r.url}")`; }
      }).catch(() => {});
    }
    box.innerHTML = "";
    if (!item || !item.properties || !item.properties.length) {
      box.innerHTML = `<p class="muted">当前壁纸没有可调节的属性。</p>`;
      return;
    }
    const key = `${curRef.kind}:${curRef.id}`;
    const saved = (cfg.props && cfg.props[key]) || {};
    const updateProp = (pKey, val) => {
      const nextProps = { ...(cfg.props || {}), [key]: { ...(cfg.props?.[key] || {}), [pKey]: val } };
      cfg.props = nextProps;
      WallpaperEngine.applyLiveProperties(key, nextProps[key]);
      Bridge.rpc("saveConfig", { patch: { props: nextProps } }).catch(() => {});
    };

    for (const p of item.properties) {
      const curVal = p.key in saved ? saved[p.key] : p.value;
      const row = document.createElement("div");
      row.className = "row";
      const lbl = document.createElement("label");
      lbl.textContent = p.text;
      lbl.title = p.key;
      row.appendChild(lbl);

      if (p.type === "bool") {
        const sw = document.createElement("label"); sw.className = "switch";
        const inp = document.createElement("input"); inp.type = "checkbox"; inp.checked = !!curVal;
        inp.addEventListener("change", () => updateProp(p.key, inp.checked));
        sw.append(inp, document.createElement("span"));
        row.appendChild(sw);
      } else if (p.type === "slider") {
        const inp = document.createElement("input");
        inp.type = "range"; inp.min = p.min; inp.max = p.max; inp.step = p.step; inp.value = curVal;
        const out = document.createElement("output"); out.className = "val";
        inp.addEventListener("input", () => updateProp(p.key, Number(inp.value)));
        row.append(inp, out);
      } else if (p.type === "combo") {
        const sel = document.createElement("select");
        for (const o of p.options) {
          const opt = document.createElement("option"); opt.value = o.value; opt.textContent = o.label;
          if (String(curVal) === o.value) opt.selected = true;
          sel.appendChild(opt);
        }
        sel.addEventListener("change", () => updateProp(p.key, sel.value));
        row.appendChild(sel);
      } else if (p.type === "color") {
        const inp = document.createElement("input"); inp.type = "color";
        const parts = String(curVal || "1 1 1").split(/\s+/).map(Number);
        if (parts.length === 3 && parts.every(Number.isFinite)) {
          inp.value = "#" + parts.map(x => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, "0")).join("");
        } else if (/^#/.test(String(curVal))) inp.value = curVal;
        inp.addEventListener("input", () => {
          const hex = inp.value.replace("#", "");
          const rgb = [0, 2, 4].map(i => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(" ");
          updateProp(p.key, rgb);
        });
        row.appendChild(inp);
      } else {
        const inp = document.createElement("input"); inp.type = "text"; inp.className = "wide"; inp.value = String(curVal ?? "");
        inp.addEventListener("change", () => updateProp(p.key, inp.value));
        row.appendChild(inp);
      }
      box.appendChild(row);
    }
    upgradeSliders(box);
  }

  async function renderPetPreview() {
    if (!shadow || !cfg) return;
    const cord = shadow.getElementById("petcord");
    const box = shadow.getElementById("petimg");
    const sz = Math.min(120, Math.max(32, Number(cfg.pet?.size ?? 60)));
    cord.style.height = Math.min(80, Math.max(0, Number(cfg.pet?.cord ?? 32))) + "px";
    box.style.width = sz + "px"; box.style.height = sz + "px";
    cord.style.setProperty("--cw-cord-offset", -0.18 * sz + "px");
    cord.style.setProperty("--cw-cord-width", Math.max(2, sz * .04) + "px");
    shadow.getElementById("petpath").textContent = cfg.pet?.image || "当前使用内置透明挂饰";
    PetPendant.renderImage(box, cfg.pet?.image, cfg.pet?.stamp);

    // 衣柜渲染
    const outBox = shadow.getElementById("outfits");
    outBox.innerHTML = "";
    for (const o of (cfg.outfits || [])) {
      const card = document.createElement("div"); card.className = "outfit";
      card.innerHTML = `<img alt=""><div class="nm"></div><button class="del">✕</button>`;
      card.querySelector(".nm").textContent = o.name || "换装";
      Bridge.rpc("getAssetDataUrl", { path: o.image }).then(r => { if (r && r.url) card.querySelector("img").src = r.url; }).catch(() => {});
      card.addEventListener("click", (e) => {
        if (e.target.closest(".del")) return;
        Bridge.rpc("saveConfig", { patch: { pet: { ...cfg.pet, image: o.image, stamp: Date.now() } } }).catch(() => {});
      });
      card.querySelector(".del").addEventListener("click", (e) => {
        e.stopPropagation();
        const next = (cfg.outfits || []).filter(x => x.id !== o.id);
        Bridge.rpc("saveConfig", { patch: { outfits: next } }).catch(() => {});
      });
      outBox.appendChild(card);
    }
  }

  function renderScheduleTab() {
    if (!shadow || !cfg) return;
    const sel = shadow.getElementById("schedSel");
    sel.innerHTML = "";
    for (const it of (lib.items || []).filter(x => x.supported)) {
      const opt = document.createElement("option");
      opt.value = `${it.kind}:${it.id}`;
      opt.textContent = it.title;
      sel.appendChild(opt);
    }
    const list = shadow.getElementById("schedSlots");
    list.innerHTML = "";
    (cfg.schedule?.slots || []).forEach((s, idx) => {
      const row = document.createElement("div"); row.className = "pathline";
      const it = (lib.items || []).find(x => x.kind === s.ref?.kind && x.id === s.ref?.id);
      row.innerHTML = `<code>${s.at}</code><span style="flex:1">${it ? it.title : (s.ref?.id || "")}</span><button>删除</button>`;
      row.querySelector("button").addEventListener("click", () => {
        const slots = (cfg.schedule?.slots || []).filter((_, i) => i !== idx);
        Bridge.rpc("saveConfig", { patch: { schedule: { ...(cfg.schedule || {}), slots } } }).catch(() => {});
      });
      list.appendChild(row);
    });
  }

  function renderDirsTab() {
    if (!shadow || !cfg) return;
    const auto = shadow.getElementById("autopaths");
    const ws = lib.paths?.workshop || [];
    const inst = lib.paths?.installs || [];
    auto.innerHTML = [...ws.map(p => `<div class="pathline"><code>创意工坊</code> ${p}</div>`), ...inst.map(p => `<div class="pathline"><code>WE 安装目录</code> ${p}</div>`)].join("") || "未检测到 Steam Wallpaper Engine 路径（可点击下方手动添加）";

    const ex = shadow.getElementById("extradirs");
    ex.innerHTML = "";
    for (const d of (cfg.extraDirs || [])) {
      const row = document.createElement("div"); row.className = "pathline";
      row.innerHTML = `<span style="flex:1">${d}</span><button>移除</button>`;
      row.querySelector("button").addEventListener("click", () => {
        const next = (cfg.extraDirs || []).filter(x => x !== d);
        Bridge.rpc("saveConfig", { patch: { extraDirs: next } }).catch(() => {});
      });
      ex.appendChild(row);
    }
  }

  async function renderAboutTab() {
    if (!shadow) return;
    const d = await Bridge.rpc("getDiag").catch(() => null);
    const el = shadow.getElementById("diaginfo");
    if (d && el) {
      el.innerHTML = `<div>数据目录：<code>${d.dataDir}</code></div><div>守护进程 PID：<code>${d.pid}</code> · 控制端口：<code>127.0.0.1:${d.daemonPort}</code> · CDP 端口：<code>127.0.0.1:${d.cdpPort}</code></div><div>当前已标记毛玻璃节点：<code>${GlassEngine.markedCount()}</code></div>`;
    }
  }

  function onEsc(e) {
    if (isOpen && e.key === "Escape") { e.preventDefault(); closePanel(); }
  }

  async function openPanel(tabName) {
    ensureDom();
    if (tabName) activeTab = tabName;
    isOpen = true;
    host.style.display = "block";
    window.addEventListener("keydown", onEsc, true);
    requestAnimationFrame(() => {
      shadow.querySelector(".backdrop").classList.add("open");
      shadow.querySelector(".panel").classList.add("open");
    });
    lib = await Bridge.rpc("listLibrary", { force: false }).catch(() => lib);
    syncFormValues();
    renderLibGrid();
    if (activeTab === "props") renderPropsTab();
    if (activeTab === "pet") renderPetPreview();
    if (activeTab === "dirs") renderDirsTab();
    if (activeTab === "about") renderAboutTab();
    if (activeTab === "switch") renderScheduleTab();
  }

  function closePanel() {
    if (!isOpen) return;
    isOpen = false;
    window.removeEventListener("keydown", onEsc, true);
    if (shadow) {
      shadow.querySelector(".backdrop").classList.remove("open");
      shadow.querySelector(".panel").classList.remove("open");
    }
    setTimeout(() => { if (!isOpen && host) host.style.display = "none"; }, 220);
  }

  function updateConfig(nextCfg) {
    cfg = nextCfg;
    if (isOpen && shadow) {
      syncFormValues();
      renderLibGrid();
      if (activeTab === "props") renderPropsTab();
      if (activeTab === "pet") renderPetPreview();
      if (activeTab === "switch") renderScheduleTab();
      if (activeTab === "dirs") renderDirsTab();
    }
  }

  function destroy() {
    closePanel();
    window.removeEventListener("keydown", onEsc, true);
    if (host) { try { host.remove(); } catch {} host = null; shadow = null; }
  }

  return {
    openPanel,
    closePanel,
    togglePanel: () => (isOpen ? closePanel() : openPanel()),
    updateConfig,
    setHandlers: (h) => { actions = { ...actions, ...h }; },
    isOpen: () => isOpen,
    destroy
  };
})();
