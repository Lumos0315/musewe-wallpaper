"use strict";
window.createMusePanel = function (api) {
  const $ = selector => document.querySelector(selector);
  const all = selector => [...document.querySelectorAll(selector)];
  const element = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const icons = {
    search: "M20 20l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0",
    image: "M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2M4 17l5-5 4 4 3-3 5 5M17 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0",
    plus: "M12 5v14M5 12h14", close: "M6 6l12 12M18 6L6 18",
    refresh: "M20 9a8.5 8.5 0 1 0-.4 7M20 4v5h-5",
    folder: "M2 7h20l-2 13H4L2 7V4h8l2 3",
    sliders: "M3 7h5m4 0h9M3 17h9m4 0h5M12 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M16 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
    heart: "M12 21C9 18 2 14 2 8.5A5.45 5.45 0 0 1 12 5.5 5.45 5.45 0 0 1 22 8.5C22 14 15 18 12 21Z",
    prev: "M5 5v14M19 5L8 12l11 7z", next: "M19 5v14M5 5l11 7-11 7z",
    play: "M6 4l13 8-13 8z", pause: "M8 5v14M16 5v14",
    check: "M4 12l5 5L20 6", arrow: "M4 12h16m-6-6 6 6-6 6"
  };
  function icon(name) {
    const ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg");
    const path = document.createElementNS(ns, "path");
    for (const [attr, val] of Object.entries({ class: "glyph", "aria-hidden": "true", viewBox: "0 0 24 24",
      fill: "none", stroke: "currentColor", "stroke-width": name === "pause" ? 4 : 1.8,
      "stroke-linecap": "round", "stroke-linejoin": "round" })) svg.setAttribute(attr, val);
    path.setAttribute("d", icons[name]);
    svg.append(path);
    return svg;
  }
  for (const el of all("[data-icon]")) el.append(icon(el.dataset.icon));
  const shade = $("#shade"), grid = $("#grid"), catalog = $(".catalog"), search = $("#search");
  const types = { scene: "场景", image: "图片", video: "视频", web: "网页" };
  const ref = ({ kind, id }) => ({ kind, id });
  const favorite = it => api.config.favorites.includes(api.key(it));
  const opened = () => !shade.hidden;
  const quick = () => shade.classList.contains("quick");
  let filter = "all", tab = "look", currentList, filterSignature, selection, controlsId, currentCover;
  let thumbQueue = [], loading = 0;
  const observer = new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting) {
      observer.unobserve(e.target);
      thumbQueue.push(e.target);
    }
    loadThumbs();
  }, { rootMargin: "140px" });
  function loadThumbs() {
    while (loading < 4 && thumbQueue.length) {
      const box = thumbQueue.shift();
      if (!box.isConnected || !opened()) continue;
      loading++;
      Bridge.rpc("getThumb", { ref: box.ref }).then(({url}) => {
        if (!url || !box.isConnected) return;
        const img = element("img");
        img.alt = ""; img.decoding = "async"; img.src = url;
        img.onload = () => box.replaceChildren(img);
      }).catch(() => {}).finally(() => { loading--; loadThumbs(); });
    }
  }
  function art(it) {
    const box = element("div", "art");
    if (it?.kind === "builtin") {
      const canvas = element("canvas");
      canvas.width = 560; canvas.height = 320;
      paintTide(canvas);
      box.append(canvas);
    } else {
      box.append(icon(it?.type === "video" ? "play" : "image"));
      if (it?.hasPreview) { box.ref = ref(it); observer.observe(box); }
    }
    return box;
  }
  function star(it) {
    if (!it) return;
    const fav = new Set(api.config.favorites), id = api.key(it);
    if (fav.has(id)) fav.delete(id); else fav.add(id);
    api.save({ favorites: [...fav] });
  }
  function tile(it) {
    const wrap = element("div", "tile");
    wrap.dataset.key = api.key(it);
    const pick = element("button", "pick");
    pick.disabled = !it.supported;
    pick.title = it.supported ? it.title : "项目缺少可用文件";
    const artwork = element("div","frame");
    artwork.append(art(it), element("span", "tag", !it.supported ? "不可用" : it.kind === "builtin" ? "内置" : types[it.type]));
    const tick = element("span","tick"); tick.append(icon("check")); artwork.append(tick);
    pick.append(artwork, element("span", "name", it.title));
    pick.onclick = () => {
      api.save({ current: ref(it) });
      if (quick()) close();
    };
    const button = element("button","icon favorite");
    button.append(icon("heart")); button.onclick = () => star(it);
    button.setAttribute("aria-label", "收藏 " + it.title);
    wrap.append(pick, button);
    return wrap;
  }

  function drawLibrary() {
    const q = search.value.trim().toLowerCase();
    const flags = [filter, q, quick(), quick() && api.config.quickPool,
      (filter === "favorites" || quick()) && api.config.favorites.join()];
    const signature = JSON.stringify(flags);
    const source = api.library;
    const usable = source.filter(it => it.supported);
    let list = source;
    if (filter === "favorites") list = source.filter(favorite);
    else if (filter !== "all") list = source.filter(it => it.type === filter);
    if (quick()) {
      const favs = usable.filter(favorite);
      list = (api.config.quickPool === "favorites" && favs.length >= 2 && !q) ? favs : usable;
    }
    if (q) list = list.filter(i => [i.title, ...(i.tags || [])].join(" ").toLowerCase().includes(q));
    if (source !== currentList || signature !== filterSignature) {
      currentList = source; filterSignature = signature;
      observer.disconnect(); thumbQueue = [];
      for (const btn of all("[data-kind]")) {
        btn.classList.toggle("selected", btn.dataset.kind === filter);
        btn.setAttribute("aria-pressed", btn.dataset.kind === filter);
      }
      grid.replaceChildren(...list.map(tile));
      catalog.scrollTop = catalog.scrollLeft = 0;
      $("#empty").hidden = !!list.length;
      $("#empty strong").textContent = q ? "没找到匹配的壁纸" : filter === "favorites" ? "还没有收藏" : "这里还没有壁纸";
      $("#empty > span").textContent = q ? "换一个名称或标签试试。" : filter === "favorites" ?
        "点缩略图右上角的爱心，把喜欢的壁纸放在一起。" : "可以添加本地图片、视频或 Wallpaper Engine 项目。";
    }
    $("#count").textContent = api.busy ? "正在扫描本机壁纸…" :
      filter === "all" && !q && !quick() ? usable.length + " 张可用" : list.length + " / " + source.length + " 张";
    $("#refresh").disabled = api.busy;
    const current = api.key(api.config.current);
    const changed = current !== selection;
    selection = current;
    const fav = new Set(api.config.favorites);
    for (const el of grid.children) {
      const active = el.dataset.key === current, saved = fav.has(el.dataset.key);
      el.firstChild.setAttribute("aria-pressed", active);
      el.lastChild.setAttribute("aria-pressed", saved);
      el.lastChild.title = saved ? "取消收藏" : "收藏壁纸";
      if (active && changed && !q) el.scrollIntoView({ block:"nearest", inline:"center" });
    }
  }
  function sync() {
    if (!opened()) return;
    drawLibrary();
    const it = api.title(), config = api.config;
    if (it !== currentCover || !$("#cover").childElementCount) {
      currentCover = it;
      $("#cover").replaceChildren(art(it));
    }
    $("#trackName").textContent = it?.title || "当前壁纸不可用";
    $("#trackName").title = it?.title || "";
    const status = api.player;
    $("#trackInfo").textContent = status.error ? "加载失败" : status.key !== api.key(config.current) ?
      "正在加载…" : status.mode === "image-fallback" || (it?.type === "scene" && status.mode === "image") ?
      "场景预览图" : (it?.kind === "builtin" ? "内置动态壁纸" : types[it?.type] || "本地壁纸") +
      (config.paused ? " · 已暂停" : !api.state.focused && config.pauseOnBlur ? " · 后台暂停" : "");
    $("#star").setAttribute("aria-pressed", !!it && favorite(it));
    $("#star").disabled = !it;
    $("#star").title = it && favorite(it) ? "取消收藏" : "收藏当前壁纸";
    $("#play").replaceChildren(icon(config.paused ? "play" : "pause"));
    $("#play").title = config.paused ? "继续播放" : "暂停播放";
    $("#play").setAttribute("aria-label", $("#play").title);
    $("#remove").hidden = config.current.kind !== "custom";
    const id = [tab, selection, config.pet.stamp, config.extraDirs.join("|"), api.state.hotKeyConflicts, it?.properties?.length].join("/");
    if (controlsId !== id) {
      controlsId = id;
      for (const el of all("[data-tab]")) {
        el.classList.toggle("selected", el.dataset.tab === tab);
        el.setAttribute("aria-pressed", el.dataset.tab === tab);
      }
      $("#reset").hidden = tab !== "look";
      renderControls($("#controls"), tab, api, choose);
    }
  }
  function setTab(name) {
    tab = name;
    shade.classList.add("details");
    $("#compact").textContent = "壁纸库";
    sync();
  }
  function showGrid() {
    shade.classList.remove("details");
    $("#compact").textContent = "调节";
  }
  function clearFilter() {
    search.value = "";
    filter = "all";
    showGrid();
    sync();
  }
  function menu(show) {
    $("#addMenu").hidden = !show;
    $("#add").setAttribute("aria-expanded", show);
  }
  function open(which) {
    shade.hidden = false;
    shade.classList.toggle("quick", which === "quick");
    selection = filterSignature = controlsId = null;
    clearFilter();
    if (which === "look") setTab("look");
    api.updateHit();
    requestAnimationFrame(() => { if (opened()) search.focus({ preventScroll: true }); });
  }
  function close() {
    menu(false);
    shade.hidden = true;
    shade.classList.remove("preview");
    observer.disconnect();
    thumbQueue = [];
    // Drop decoded images when the panel is closed. The host caches small thumbnails.
    grid.replaceChildren(); $("#cover").replaceChildren();
    currentList = null;
    currentCover = null;
    api.updateHit();
  }
  async function choose(method) {
    menu(false);
    try {
      const result = await Bridge.choose(method);
      if (result.cancelled) return;
      if (method === "pendant") { await api.apply(result.config); return; }
      await api.apply(result.config);
      await api.refresh(result.rescan);
      clearFilter();
      api.notify(method === "media" ? "已添加，原文件保留在原位置。" : "目录已添加，已重新扫描。");
    } catch (err) { api.onError(err); }
  }

  for (const btn of all("[data-kind]")) btn.onclick = () => { filter = btn.dataset.kind; sync(); };
  for (const btn of all("[data-tab]")) btn.onclick = () => setTab(btn.dataset.tab);
  for (const btn of all("[data-pick]")) btn.onclick = () => choose(btn.dataset.pick);
  $("#empty button").onclick = clearFilter;
  $("#compact").onclick = () => shade.classList.contains("details") ? showGrid() : setTab(tab);
  $("#refresh").onclick = () => api.refresh(true).then(() => api.notify("壁纸库已更新。")).catch(api.onError);
  $("#openFull").onclick = () => open("library");
  $("#done").onclick = $("#close").onclick = close;
  $("#previous").onclick = api.handlers.prevWall;
  $("#next").onclick = api.handlers.nextWall;
  $("#play").onclick = api.handlers.togglePause;
  $("#star").onclick = () => star(api.title());
  $("#add").onclick = () => menu($("#addMenu").hidden);
  $("#paths").onclick = () => { menu(false); setTab("paths"); };
  $("#remove").onclick = async () => {
    try {
      await api.apply(await Bridge.rpc("removeCustom", { ref: api.config.current }));
      await api.refresh();
      api.notify("已从列表移除，原文件仍在。");
    } catch (err) { api.onError(err); }
  };
  $("#reset").onclick = () => {
    controlsId = null;
    api.save({ strength: .33, centerFade: .48, bottomFade: .55, softBlur: 0, dim: .05, dimMode: "darken", fit: "cover",
      wallFx: { brightness: 1.05, contrast: 1.08, saturate: 1.12, temp: 0, vignette: 0, grain: 0, scan: 0 } });
  };
  shade.addEventListener("pointerdown", e => {
    if (!e.target.closest(".import")) menu(false);
    if (e.target === shade) close();
  });
  shade.addEventListener("keydown", e => {
    if (e.key !== "Tab") return;
    const focusable = all("#panel :is(button,input,select):not(:disabled)").filter(el => el.getClientRects().length);
    const first = focusable[0], last = focusable.at(-1);
    if ((e.shiftKey && document.activeElement === first) || (!e.shiftKey && document.activeElement === last)) {
      e.preventDefault(); (e.shiftKey ? last : first)?.focus();
    }
  });
  search.oninput = sync;
  catalog.addEventListener("wheel", e => {
    if (quick() && Math.abs(e.deltaY) > Math.abs(e.deltaX) && catalog.scrollWidth > catalog.clientWidth) {
      catalog.scrollLeft += e.deltaY; e.preventDefault();
    }
  }, { passive: false });
  return { open, close, sync, opened, quick };
};
