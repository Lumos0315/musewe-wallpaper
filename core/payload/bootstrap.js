// Main page-side orchestrator for codexwe-wallpaper
(() => {
  let cfg = window.__CODEXWE_DEFAULTS__ || {};
  let library = { items: [] };
  let hideAll = false;
  let lastPalette = null;
  let wallActive = false;
  let ready = false, initFailed = false, destroyed = false;

  Bridge.ensureFileInput();

  const handlers = {
    openSettings: () => SettingsUI.togglePanel(),
    openQuick: () => FxEngine.openQuickSwitcher(),
    nextWall: () => WallpaperEngine.stepWallpaper(1).catch(() => {}),
    prevWall: () => WallpaperEngine.stepWallpaper(-1).catch(() => {}),
    togglePause: () => Bridge.rpc("saveConfig", { patch: { paused: !cfg.paused } }).catch(() => {}),
    toggleHide: () => {
      hideAll = !hideAll;
      WallpaperEngine.setHideAll(hideAll);
      GlassEngine.update(cfg, { active: wallActive, hidden: hideAll, nextPalette: lastPalette });
      PetPendant.update(cfg, { hidden: hideAll, handlers });
      FxEngine.update(cfg, { hidden: hideAll });
    },
    pickGlass: () => {
      GlassEngine.startPicker(
        (patch) => Bridge.rpc("saveConfig", { patch }).catch(() => {}),
        () => SettingsUI.openPanel("look")
      );
    },
    playSfx: (k) => FxEngine.playSfx(k),
    onLivePatch: (patch) => {
      cfg = Object.assign({}, cfg, patch);
      WallpaperEngine.applyVisualsOnly(cfg);
      GlassEngine.updateFast(cfg, { nextPalette: lastPalette });
      if (patch && "pet" in patch) PetPendant.update(cfg, { hidden: hideAll, handlers });
    }
  };

  SettingsUI.setHandlers(handlers);

  WallpaperEngine.onPalette((pal) => {
    lastPalette = pal;
    GlassEngine.update(cfg, { active: wallActive, hidden: hideAll, nextPalette: pal });
  });

  WallpaperEngine.onStatus((st) => {
    wallActive = !!(st && st.active);
    GlassEngine.update(cfg, { active: wallActive, hidden: hideAll, nextPalette: lastPalette });
  });

  let prevGlassKey = "";
  async function applyAll(nextCfg) {
    if (destroyed) return;
    cfg = nextCfg;
    SettingsUI.updateConfig(cfg);
    PetPendant.update(cfg, { hidden: hideAll, handlers });
    FxEngine.update(cfg, {
      hidden: hideAll,
      callbacks: { onComboMilestone: (n) => PetPendant.say(`连续输入 ${n} 连击啦！`, 3000) }
    });
    await WallpaperEngine.updateConfig(cfg, library);
    if (destroyed) return;
    wallActive = WallpaperEngine.isActive();
    const gKey = JSON.stringify([cfg.enabled, cfg.glass, cfg.glassForce, cfg.glassExclude, wallActive, hideAll]);
    const needRescan = gKey !== prevGlassKey;
    prevGlassKey = gKey;
    GlassEngine.update(cfg, { active: wallActive, hidden: hideAll, nextPalette: lastPalette, rescan: needRescan });
  }

  const unsubHost = Bridge.onHost((ev) => {
    if (ev && ev.type === "config" && ev.config) {
      applyAll(ev.config).catch(() => {});
    }
  });

  function onKeyDown(e) {
    if (!cfg || !cfg.hotkeys) return;
    if (Bridge.hkMatch(e, cfg.hotkeys.settings || "Ctrl+Alt+W")) {
      e.preventDefault(); e.stopPropagation();
      handlers.openSettings();
    } else if (Bridge.hkMatch(e, cfg.hotkeys.quick || "Ctrl+Alt+Q")) {
      e.preventDefault(); e.stopPropagation();
      handlers.openQuick();
    } else if (Bridge.hkMatch(e, cfg.hotkeys.next || "Ctrl+Alt+]")) {
      e.preventDefault(); e.stopPropagation();
      handlers.nextWall();
    } else if (Bridge.hkMatch(e, cfg.hotkeys.prev || "Ctrl+Alt+[")) {
      e.preventDefault(); e.stopPropagation();
      handlers.prevWall();
    } else if (Bridge.hkMatch(e, cfg.hotkeys.hide || "Ctrl+Alt+H")) {
      e.preventDefault(); e.stopPropagation();
      handlers.toggleHide();
    }
  }
  window.addEventListener("keydown", onKeyDown, true);

  // 初始化拉取配置与壁纸库（带可选开屏动画）
  (async () => {
    try {
      const [c, lib] = await Promise.all([
        Bridge.rpc("getConfig"),
        Bridge.rpc("listLibrary", { force: false }).catch(() => ({ items: [] }))
      ]);
      if (destroyed) return;
      library = lib;
      await applyAll(c);
      if (destroyed) return;
      ready = true;
      if (c && c.enabled && c.splash && c.splash.enabled) {
        FxEngine.showSplash(false).catch(() => {});
      }
    } catch (err) {
      if (destroyed) return;
      initFailed = true;
      console.warn("[codexwe] init failed:", err);
    }
  })();

  window.__codexwe = {
    version: window.__CODEXWE_VERSION__,
    openSettings: () => SettingsUI.openPanel(),
    openQuick: () => FxEngine.openQuickSwitcher(),
    getStatus: () => ({
      version: window.__CODEXWE_VERSION__,
      enabled: !!(cfg && cfg.enabled),
      ready, initFailed,
      wallActive: WallpaperEngine.isActive(),
      mode: WallpaperEngine.currentEntry()?.mode || null,
      loading: WallpaperEngine.isLoading(),
      visibility: document.visibilityState,
      hidden: hideAll,
      paused: !!cfg?.paused,
      markedGlass: GlassEngine.markedCount(),
      current: cfg?.current || null
    }),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      window.removeEventListener("keydown", onKeyDown, true);
      unsubHost();
      SettingsUI.destroy();
      FxEngine.destroy();
      PetPendant.destroy();
      GlassEngine.destroy();
      WallpaperEngine.destroy();
      Bridge.destroy();
      delete window.__codexwe;
    }
  };
})();
