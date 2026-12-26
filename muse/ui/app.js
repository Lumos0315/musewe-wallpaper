"use strict";
const Muse = (() => {
  let cfg, library = { items: [] }, hidden = false, busy = false, lastHit, player = {};
  let state = { visible: true, focused: true };
  let noticeTimer, revision = 0, panel = null;
  const root = document.documentElement;
  const key = ref => ref && ref.kind + ":" + ref.id;
  const pet = () => document.getElementById("codexwe-pendant-host")?.shadowRoot;
  const title = () => library.items.find(i => key(i) === key(cfg?.current));
  const notify = message => {
    const el = document.getElementById("notice");
    el.textContent = message;
    el.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => el.hidden = true, 3600);
  };
  const onError = e => notify(e.message || String(e));

  function updateHit() {
    const charm = pet()?.querySelector(".cw-charm"), menu = pet()?.querySelector(".cw-menu");
    const r = charm?.getBoundingClientRect();
    const box = r?.width && !hidden && cfg?.showButton
      ? [r.left / innerWidth, r.top / innerHeight, r.right / innerWidth, r.bottom / innerHeight] : null;
    const hit = { type: "hit", modal: !!(panel?.opened() || menu?.classList.contains("open")),
      dragging: !!pet()?.querySelector(".dragging"), pointer: !!(cfg?.mouse && !hidden), box };
    const hash = JSON.stringify(hit);
    if (lastHit !== hash) { lastHit = hash; Bridge.send(hit); }
  }

  function visuals() {
    if (!cfg) return;
    const styles = root.style;
    styles.setProperty("--strength", cfg.strength);
    styles.setProperty("--center", 1 - cfg.centerFade);
    styles.setProperty("--bottom", 1 - cfg.bottomFade);
    styles.setProperty("--softness", cfg.softBlur + "px");
    const paused = !state.visible || hidden || cfg.paused || (!state.focused && cfg.pauseOnBlur);
    const entry = WallpaperEngine.currentEntry();
    if (entry?.ref?.kind === "builtin") entry.iframe?.contentWindow?.postMessage({ type: "muse:play", play: !paused }, "*");
    root.classList.toggle("resting", paused);
    return { ...cfg, enabled: true, paused, pauseOnBlur: false };
  }

  async function apply(next) {
    cfg = next;
    const options = visuals();
    PetPendant.update(options, { hidden, handlers });
    panel?.sync();
    updateHit();
    await WallpaperEngine.updateConfig(options, library);
    visuals();
  }
  const save = patch => Bridge.rpc("saveConfig", { patch }).catch(onError);
  function preview(next) {
    cfg = next;
    WallpaperEngine.applyVisualsOnly(visuals());
    PetPendant.update({ ...cfg, enabled: true }, { hidden, handlers });
    updateHit();
  }

  async function refresh(force = false) {
    const seq = ++revision;
    busy = true; panel?.sync();
    try {
      const list = await Bridge.rpc("listLibrary", { force });
      if (seq !== revision) return;
      library = list;
      await apply(cfg);
    } finally {
      if (seq === revision) { busy = false; panel?.sync(); }
    }
  }

  function show(which) {
    if (hidden) toggleHide();
    panel?.open(which);
    updateHit();
  }
  function toggleHide() {
    hidden = !hidden;
    panel?.close();
    pet()?.querySelector(".cw-menu")?.classList.remove("open");
    WallpaperEngine.setHideAll(hidden);
    if (!hidden) apply(cfg).catch(onError);
    else {
      PetPendant.update({ ...cfg, enabled: true }, { hidden, handlers });
      visuals();
      updateHit();
    }
    Bridge.send({ type: "player", active: WallpaperEngine.isActive(), mode: player.mode, error: player.error });
  }
  const handlers = {
    openSettings: () => show("library"), openQuick: () => show("quick"),
    adjust: () => show("look"), toggleHide,
    nextWall: () => WallpaperEngine.stepWallpaper(1).catch(onError),
    prevWall: () => WallpaperEngine.stepWallpaper(-1).catch(onError),
    togglePause: () => save({ paused: !cfg.paused })
  };
  function command(name) {
    if (!cfg) return;
    if (name === "hide") toggleHide();
    if (name === "prev" || name === "next") {
      if (hidden) toggleHide();
      handlers[name === "prev" ? "prevWall" : "nextWall"]();
    }
    if (name === "settings" || name === "quick") {
      if (panel?.opened() && (name === "quick") === panel.quick()) panel.close();
      else show(name === "settings" ? "library" : "quick");
    }
    if (name === "open") show("library");
    if (name === "close") panel?.close();
    if (name === "pause") handlers.togglePause();
    updateHit();
  }

  window.addEventListener("muse:command", e => command(e.detail.action));
  window.addEventListener("muse:state", e => {
    state = e.detail;
    if (cfg) { WallpaperEngine.applyVisualsOnly(visuals()); panel?.sync(); }
  });
  window.addEventListener("muse:config", e => apply(e.detail.config || e.detail).catch(onError));
  window.addEventListener("muse:pointer", e => {
    if (cfg?.mouse && !hidden) window.dispatchEvent(new PointerEvent("pointermove", {
      clientX: e.detail.x * innerWidth, clientY: e.detail.y * innerHeight
    }));
  });
  window.addEventListener("resize", updateHit);
  window.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      pet()?.querySelector(".cw-menu")?.classList.remove("open");
      panel?.close(); updateHit();
    }
  });
  WallpaperEngine.onStatus(status => {
    player = status;
    Bridge.send({ type: "player", active: !!status.active, mode: status.mode, error: status.error });
    if (status.error) notify(status.error);
    if (status.mode === "image-fallback") notify("场景暂时无法实时播放，已切换到预览图。");
    visuals(); panel?.sync();
  });

  async function start() {
    cfg = await Bridge.rpc("getConfig");
    panel = window.createMusePanel?.({
      get config() { return cfg; }, get library() { return library.items; }, get player() { return player; },
      get busy() { return busy; }, get state() { return state; }, title, key, handlers, apply, save, preview, refresh,
      notify, onError, updateHit
    });
    await apply(cfg);
    const watch = new MutationObserver(updateHit);
    watch.observe(pet(), { attributes: true, attributeFilter: ["class", "style"], subtree: true });
    pet().addEventListener("transitionend", updateHit);
    pet().addEventListener("animationend", updateHit);
    updateHit();
    Bridge.send({ type: "ready" });
    refresh().catch(onError);
  }

  window.museDiagnostics = () => ({
    active: WallpaperEngine.isActive(),
    mode: player.mode,
    key: player.key,
    current: key(cfg?.current),
    error: player.error,
    hidden,
    count: library.items.length,
    paused: root.classList.contains("resting"),
    pet: !!pet()?.querySelector(".cw-charm img")?.naturalWidth,
    panel: !!panel?.opened(),
    quick: !!panel?.quick(),
    strength: cfg?.strength,
    centerFade: cfg?.centerFade,
    bottomFade: cfg?.bottomFade,
    softBlur: cfg?.softBlur,
    favoritesCount: cfg?.favorites?.length || 0,
    visibleTiles: document.querySelectorAll("#grid .tile").length,
    search: document.getElementById("search")?.value || ""
  });
  return { start };
})();
Muse.start().catch(Bridge.report);
