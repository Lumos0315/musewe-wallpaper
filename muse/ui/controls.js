"use strict";
function renderControls(box, tab, api, choose) {
  const create = (name, value, cls) => {
    const el = document.createElement(name);
    if (cls) el.className = cls;
    if (value !== undefined) el.textContent = value;
    return el;
  };
  const row = name => {
    const line = create("label", undefined, "row");
    line.append(create("span", name)); box.append(line); return line;
  };
  const button = (name, label, fn) => {
    const el = create("button", label);
    el.onclick = fn;
    row(name).append(el);
  };
  const title = s => box.append(create("h3", s));
  const note = s => box.append(create("p", s, "note"));
  const input = type => { const el = create("input"); el.type = type; return el; };
  const initial = (keys, fallback) => keys.reduce((o, k) => o?.[k], api.config) ?? fallback;
  function delta(keys, value) {
    return keys.reduceRight((acc, k) => ({ [k]: acc }), value);
  }
  function withValue(base, keys, value) {
    const next = { ...base };
    let obj = next;
    for (const k of keys.slice(0, -1)) obj = obj[k] = { ...obj[k] };
    obj[keys.at(-1)] = value;
    return next;
  }
  const keys = path => Array.isArray(path) ? path : path.split(".");
  function bind(el, path, read, live) {
    const segs = keys(path);
    if (live) el.addEventListener("input", () => {
      api.preview(withValue(api.config, segs, read()));
    });
    el.addEventListener("change", () => api.save(delta(segs, read())));
  }
  function slider(name, path, min, max, step, unit = "%", fallback) {
    const label = create("label"), scale = create("div", undefined, "scale");
    const range = input("range"), out = create("output");
    range.min = min; range.max = max; range.step = step;
    range.value = initial(keys(path), fallback ?? min);
    range.setAttribute("aria-label", name);
    function update() {
      const n = range.valueAsNumber;
      out.textContent = (unit === "%" ? Math.round(n * 100) : n) + unit;
      range.style.setProperty("--val", (100 * (n - min) / (max - min)) + "%");
    }
    range.oninput = update; update();
    bind(range, path, () => range.valueAsNumber, !Array.isArray(path));
    if (tab === "look") range.onpointerdown = event => {
      try { range.setPointerCapture?.(event.pointerId); } catch {}
      document.querySelector("#shade").classList.add("preview");
    };
    const endPreview = () => document.querySelector("#shade").classList.remove("preview");
    range.onlostpointercapture = range.onpointerup = range.onpointercancel = range.onblur = endPreview;
    scale.append(create("span", name), out);
    label.append(scale, range); box.append(label);
  }
  function toggle(name, path, fallback = false) {
    const el = input("checkbox");
    el.checked = !!initial(keys(path), fallback);
    bind(el, path, () => el.checked);
    row(name).append(el);
  }
  function select(name, path, list, fallback) {
    const el = create("select");
    for (const [value, text] of list) el.append(new Option(text, value));
    el.value = initial(keys(path), fallback);
    bind(el, path, () => el.value);
    row(name).append(el);
  }
  box.replaceChildren();
  box.scrollTop = 0;
  if (tab === "look") {
    slider("壁纸浓度", "strength", 0, .7, .01);
    slider("正文区淡化", "centerFade", 0, 1, .01);
    slider("输入区淡化", "bottomFade", 0, 1, .01);
    slider("柔焦", "softBlur", 0, 12, .5, " px");
    select("画面适配", "fit", [["cover","铺满"],["contain","完整显示"],["stretch","拉伸"]]);
    title("光线与颜色");
    select("蒙层", "dimMode", [["darken","压暗"],["lighten","提亮"]]);
    slider("蒙层强度", "dim", 0, .85, .01);
    for (const [key, name, low, high] of [
      ["brightness","亮度",.3,2],["contrast","对比度",.4,2],["saturate","饱和度",0,2.5],
      ["temp","色温",-1,1],["vignette","暗角",0,1],["grain","颗粒",0,1],["scan","扫描线",0,1]
    ]) slider(name, "wallFx." + key, low, high, .01);
    note("淡化按窗口比例计算。拖动滑块时，面板会暂时淡出方便预览。");
  } else if (tab === "pet") {
    toggle("显示顶部挂件", "showButton");
    button("挂件图片", "选择图片", () => choose("pendant"));
    if (api.config.pet.image) button("自选图片", "恢复默认", async () => {
      try { await api.apply(await Bridge.rpc("resetPendant")); } catch (err) { api.onError(err); }
    });
    slider("挂件大小", "pet.size", 32, 130, 1, " px");
    slider("绳长", "pet.cord", 10, 180, 1, " px");
    slider("横向位置", "pet.xRatio", .05, .95, .01);
    toggle("滚轮换壁纸", "petWheel");
    toggle("摸头反馈", "petPat");
    toggle("闲置动作", "petIdle.on");
    note("点击或下拉挂件打开设置，左右拖动调整位置。隐藏挂件后仍可按 Ctrl+Alt+W，或再次启动 MuseWE。");
  } else if (tab === "play") {
    toggle("失焦暂停", "pauseOnBlur");
    toggle("低负载模式", "lowSpec");
    toggle("鼠标视差", "mouse");
    slider("视差幅度", "parallax", 0, .6, .01);
    slider("场景帧率", "fps", 10, 60, 1, " fps");
    slider("视频速度", "videoRate", .25, 2, .05, "×");
    slider("播放音量", "volume", 0, 1, .01);
    select("切换动画", "transition", [["fade","淡入"],["zoom","缩放"],["blur","模糊"],["slide","滑动"],["none","无"]]);
    slider("切换时长", "transitionSec", .1, 3, .1, " s");
    title("自动轮播");
    toggle("定时切换", "rotate.enabled");
    select("切换范围", "quickPool", [["all","全部壁纸"],["favorites","优先收藏"]]);
    select("播放顺序", "rotate.order", [["sequential","顺序"],["random","随机"]]);
    const minutes = input("number");
    minutes.min = 1; minutes.max = 1440; minutes.value = api.config.rotate.minutes;
    minutes.onchange = () => {
      minutes.value = Math.max(1, Math.min(1440, Math.round(minutes.valueAsNumber || 1)));
      api.save({ rotate: { minutes: minutes.valueAsNumber } });
    };
    row("间隔（分钟）").append(minutes);
    note("收藏少于两张会使用全部壁纸。第三方网页能否响应暂停取决于项目本身。");
    title("快捷键");
    note("Ctrl+Alt+W 设置　Ctrl+Alt+Q 快捷切换　Ctrl+Alt+[ / ] 上一张或下一张　Ctrl+Alt+H 隐藏或恢复");
    if (api.state.hotKeyConflicts) note("有快捷键已被其他应用占用，可用挂件菜单代替。");
  }
  else if (tab === "paths") {
    title("壁纸项目目录");
    note("自动扫描 Steam 创意工坊和 Wallpaper Engine 的本地项目。可另选含 project.json 的文件夹或其上级目录。");
    for (const dir of api.config.extraDirs) {
      box.append(create("code", dir));
      button("", "移除目录", async () => {
        try {
          await api.apply(await Bridge.rpc("removeDir", { dir }));
          await api.refresh(true);
          if (!api.title()) await api.save({ current: { kind: "builtin", id: "tide" } });
        } catch (err) { api.onError(err); }
      });
    }
    button("额外目录", "添加目录", () => choose("directory"));
  } else {
    const item = api.title();
    title(item?.title || "当前壁纸");
    const props = item?.properties || [];
    if (!props.length) note("这张壁纸没有额外属性。可在“画面”中调整浓度和颜色。");
    for (const prop of props) {
      if (["__proto__","constructor","prototype"].includes(prop.key)) continue;
      const path = ["props", api.key(item), prop.key], name = prop.text;
      if (prop.type === "slider") slider(name, path, prop.min, prop.max, prop.step, "", prop.value);
      else if (prop.type === "bool") toggle(name, path, prop.value);
      else if (prop.type === "combo") select(name, path, prop.options.map(o => [o.value, o.label]), prop.value);
      else if (prop.type === "color") {
        const field = input("color");
        const raw = String(initial(path, prop.value)).trim().split(/\s+/);
        const parts = [0, 1, 2].map(i => raw[i] ?? "1");
        field.value = "#" + parts.map(n => Math.round(Math.min(1, Math.max(0, +n || 0)) * 255).toString(16).padStart(2,"0")).join("");
        bind(field, path, () => field.value.slice(1).match(/../g).map(s => (parseInt(s,16)/255).toFixed(4)).join(" "));
        row(name).append(field);
      } else if (prop.type === "text") {
        const field = input("text"); field.maxLength = 500;
        field.value = initial(path, prop.value); bind(field, path, () => field.value);
        row(name).append(field);
      }
    }
    if (props.length) button("本张壁纸", "重置属性", async () => {
      const defaults = Object.fromEntries(props.map(p => [p.key, p.value]));
      const cfg = await api.save({ props: { [api.key(item)]: {} } });
      if (cfg && typeof WallpaperEngine !== "undefined") {
        WallpaperEngine.applyLiveProperties(api.key(item), defaults);
      }
      if (cfg && box.isConnected && api.key(api.config.current) === api.key(item))
        renderControls(box, tab, api, choose);
    });
  }
}
