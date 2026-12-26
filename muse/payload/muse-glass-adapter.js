// Muse/Hatch page mode. The shared engine still owns wallpaper, palette and native dialogs.
(() => {
  const STYLE_ID = "musewe-glass-adapter-style";
  const CHAT = "[data-hatch-chat-content]";
  const TASKS = "[data-hatch-status-panel-card] .overflow-y-auto";
  const TABS = "[data-hatch-status-panel-card] :has(+ .overflow-y-auto):not(:has([data-hatch-status-sidebar-avatar]))";
  const INPUT = "[data-hatch-composer-chrome]";
  const SEARCH = ':is([data-testid="hatch-quick-search-frame"], [data-slot="popover-content"]:has([data-slot="command"]))';
  const MENU = ':is([data-slot="dropdown-menu-content"], [data-slot="context-menu-content"], [data-radix-popper-content-wrapper] > [role="menu"])';
  const SEARCH_INNER = SEARCH + ' :is([data-slot="command"], [cmdk-root], [role="listbox"])';
  // Keep the generic scanner from overwriting these surfaces with inline !important
  // backgrounds on its next pass. These are renderer rules, never user exclusions.
  const MANAGED = ":is(" + [CHAT, TASKS, TABS, INPUT, SEARCH, SEARCH_INNER, MENU].join(", ") + ")";
  const withSurfaces = cfg => cfg && ({ ...cfg, glassExclude: [...(cfg.glassExclude || []), MANAGED] });
  const unit = n => Math.max(0, Math.min(1, Number(n) || 0));
  let styleEl = null;
  let lastCfg = null;

  // Muse can keep its previous view alive while the next one loads. Do not
  // remove DOM nodes or change the layout, focus, loading or wallpaper timers.
  const routeCss = `
    html[data-codexwe-on="1"] #root [data-hatch-pane-frame="chat"][inert][aria-hidden="true"]:not([data-hatch-vt-pane]),
    html[data-codexwe-on="1"] #root [data-hatch-chat-content].pointer-events-none.opacity-0,
    html[data-codexwe-on="1"] #root [data-hatch-pane-frame="route-panel"].pointer-events-none:not(:has([data-hatch-vt-pane="route-panel"])) {
      opacity: 0 !important;
      transition-property: none !important;
    }
    html[data-codexwe-on="1"] #root [data-hatch-route-key]:is([inert], [aria-hidden="true"]):has(~ [data-hatch-route-key]) {
      visibility: hidden !important;
    }
    ${["hatch-chat", "hatch-route-panel", "hatch-content-panel", "hatch-full-page-shell"].map(name => `
      html[data-codexwe-on="1"]::view-transition-old(${name}) {
        animation: none !important;
        opacity: 0 !important;
      }
      html[data-codexwe-on="1"]::view-transition-new(${name}) {
        mix-blend-mode: normal !important;
      }
    `).join("\n")}
  `;

  function buildMuseCss(cfg) {
    const on = !!(cfg && cfg.enabled && document.documentElement.getAttribute("data-codexwe-on") === "1");
    if (!on || !cfg.glass) return "";

    const fg = getComputedStyle(document.body).color || "rgb(255,255,255)";
    const m = fg.match(/\d+/g);
    const darkText = m && m.length >= 3
      ? (0.2126 * Number(m[0]) + 0.7152 * Number(m[1]) + 0.0722 * Number(m[2])) / 255 < 0.45
      : false;
    const ink = darkText ? "20,24,32" : "255,255,255";
    const baseRgb = darkText ? "246,247,250" : "24,24,25";
    const bubbleRgb = darkText ? "238,240,245" : "31,31,32";
    const showBorder = cfg.glassBorder && Number(cfg.panelOpacity ?? 0) > 0.04;
    const ringA = Math.max(0, Math.min(0.6, Number(cfg.composerRing ?? 0.14)));
    const opts = { ...window.__CODEXWE_DEFAULTS__, ...cfg };
    const chat = unit(opts.museChatFade);
    const tasks = unit(opts.museTaskFade);
    const input = unit(opts.museInputFade);
    const shield = opts.musePopupShield;
    const canBlur = !cfg.lowSpec && Math.max(cfg.floatBlur || 0, cfg.overlapBlur || 0) > 0
      && CSS.supports("backdrop-filter", "blur(1px)");
    const opacity = unit(cfg.floatOpacity);
    // The existing slider remains the base. For text over text, tint and blur the
    // whole portaled surface, including the gap below the last search result.
    const protection = !shield ? 0 : canBlur ? 0.82 : 0.97;
    const popup = opacity + (1 - opacity) * protection;

    const glassCss = `
      /* Follow Muse text, not a potentially bright wallpaper palette. */
      html[data-codexwe-on="1"] {
        --musewe-paper: ${darkText ? "249,250,252" : "15,17,23"};
        --musewe-ink: ${ink};
      }
      html.light[data-codexwe-on="1"] {
        --musewe-paper: 249,250,252;
        --musewe-ink: 20,24,32;
      }
      html.dark[data-codexwe-on="1"] {
        --musewe-paper: 15,17,23;
        --musewe-ink: 255,255,255;
      }
      html[data-codexwe-on="1"],
      html[data-codexwe-on="1"] body,
      html[data-codexwe-on="1"] #root {
        background: transparent !important;
        background-color: transparent !important;
      }
      html[data-codexwe-on="1"] #root {
        --bg-primary: transparent !important;
        --bg-secondary: rgba(var(--cw-tint-override, ${baseRgb}), var(--cw-alpha, 0)) !important;
        --hatch-agent-bubble-bg: rgba(var(--cw-tint-override, ${bubbleRgb}), var(--cw-chip, 0)) !important;
      }

      /* Shell wrappers stay transparent so panels don't stack double opacity */
      html[data-codexwe-on="1"] #root > div,
      html[data-codexwe-on="1"] #root > div > div,
      html[data-codexwe-on="1"] #root .bg-bg-primary:not(nav, [role="dialog"], [role="menu"], [role="listbox"], .hatch-chat-groupable-bubble),
      html[data-codexwe-on="1"] #root [class~="md:bg-bg-primary"]:not(nav, [role="dialog"], [role="menu"]),
      html[data-codexwe-on="1"] #root [class~="dark:bg-bg-primary"]:not(nav, [role="dialog"], [role="menu"], .hatch-chat-groupable-bubble) {
        background-color: transparent !important;
        background-image: none !important;
      }

      /* 2. Left sidebar nav & right companion/task sidebar follow panelOpacity (--cw-alpha) */
      html[data-codexwe-on="1"] #root nav.bg-bg-primary,
      html[data-codexwe-on="1"] #root .border-fill-divider.border-s {
        background-color: rgba(var(--cw-tint-override, ${baseRgb}), var(--cw-alpha, 0)) !important;
        background-image: none !important;
        backdrop-filter: var(--cw-panel-filter) !important;
        -webkit-backdrop-filter: var(--cw-panel-filter) !important;
        border-color: ${showBorder ? `rgba(${ink}, .10)` : `rgba(${ink}, .06)`} !important;
      }

      /* One stable surface under scrolling text. Never filter the foreground or
         the whole status panel, which also contains Muse's animated avatar. */
      html[data-codexwe-on="1"] #root ${CHAT} {
        background-color: rgba(var(--musewe-paper), ${chat}) !important;
      }
      html[data-codexwe-on="1"] #root ${TASKS} {
        background-color: rgba(var(--musewe-paper), ${tasks}) !important;
      }
      html[data-codexwe-on="1"] #root ${TABS} {
        background-image: linear-gradient(transparent, rgba(var(--musewe-paper), ${tasks})) !important;
      }
      html[data-codexwe-on="1"] #root #hatch-chat-scroll {
        background-color: rgba(var(--cw-tint-override, ${baseRgb}), var(--cw-content, 0)) !important;
        background-image: none !important;
      }

      /* Only clear decorative fades in the web chat, never the native title bar. */
      html[data-codexwe-on="1"] #root ${CHAT} div.pointer-events-none.absolute.inset-x-0:is(.top-0, .bottom-0) {
        background: transparent !important;
        background-color: transparent !important;
        background-image: none !important;
        box-shadow: none !important;
      }

      /* 5. Chat bubbles (AI + user + nested card previews) follow bubbleOpacity (--cw-chip) */
      html[data-codexwe-on="1"] #root .hatch-chat-groupable-bubble {
        background-color: rgba(var(--cw-tint-override, var(--cw-c, ${bubbleRgb})), var(--cw-chip, 0)) !important;
        background-image: none !important;
        backdrop-filter: var(--cw-panel-filter) !important;
        -webkit-backdrop-filter: var(--cw-panel-filter) !important;
      }
      html[data-codexwe-on="1"] #root .hatch-chat-groupable-bubble .bg-fill-primary,
      html[data-codexwe-on="1"] #root .hatch-chat-groupable-bubble [class~="dark:bg-bg-primary"] {
        background-color: rgba(var(--cw-tint-override, ${baseRgb}), calc(var(--cw-chip, 0) * 0.75)) !important;
        background-image: none !important;
      }

      /* The composer is mounted outside the chat pane. */
      html[data-codexwe-on="1"] #root ${INPUT} {
        background-color: rgba(var(--cw-tint-override, 36,36,42), var(--cw-alpha, 0)) !important;
        background-image: linear-gradient(rgba(var(--musewe-paper), ${input}), rgba(var(--musewe-paper), ${input})) !important;
        backdrop-filter: var(--cw-panel-fog) !important;
        -webkit-backdrop-filter: var(--cw-panel-fog) !important;
        box-shadow: none !important;
        ${ringA > 0.01 ? `outline: 1px solid rgba(${ink}, ${ringA}) !important;` : "outline: none !important;"}
      }
      html[data-codexwe-on="1"] #root .bg-fill-blur-thick.rounded-full,
      html[data-codexwe-on="1"] #root .bg-fill-secondary.rounded-full {
        background-color: rgba(var(--cw-tint-override, 40,41,45), max(var(--cw-chip, 0), 0.10)) !important;
        background-image: none !important;
        backdrop-filter: var(--cw-panel-filter) !important;
        -webkit-backdrop-filter: var(--cw-panel-filter) !important;
        border-color: rgba(${ink}, .10) !important;
      }

      /* Radix portals live under body, outside #root. Put a single continuous
         backdrop on the frame instead of stacking blur behind command rows. */
      html[data-codexwe-on="1"] body ${SEARCH},
      html[data-codexwe-on="1"] body ${MENU} {
        background-color: ${shield ? `rgba(var(--musewe-paper), ${popup})` : "rgba(var(--cw-tint-override, var(--musewe-paper)), var(--cw-float))"} !important;
        background-image: none !important;
        box-shadow: 0 8px 28px rgba(0,0,0,.18), inset 0 0 0 1px rgba(var(--musewe-ink),.12) !important;
      }
      /* Hatch 7.19 sets !backdrop-blur-none in its utilities layer. A layered
         important declaration beats unlayered important rules regardless of
         selector specificity, so target just these two surfaces in that layer. */
      @layer utilities {
        html[data-codexwe-on="1"] body ${SEARCH},
        html[data-codexwe-on="1"] body ${MENU} {
          backdrop-filter: var(${shield ? "--cw-float-fog" : "--cw-float-filter"}) !important;
        }
      }
      html[data-codexwe-on="1"] body ${SEARCH_INNER} {
        background-color: transparent !important;
        background-image: none !important;
        backdrop-filter: none !important;
      }
      ${shield ? `
      html[data-codexwe-on="1"] :is(body, #root) :is(${SEARCH}, ${MENU}) {
        --text-secondary: rgba(var(--musewe-ink), .86) !important;
        --text-tertiary: rgba(var(--musewe-ink), .8) !important;
      }
      /* Small type on this high-contrast surface needs no heavy wallpaper halo. */
      html[data-codexwe-on="1"] :is(body, #root) :is(${SEARCH}, ${MENU}),
      html[data-codexwe-on="1"] :is(body, #root) :is(${SEARCH}, ${MENU}) :is(div, span, small, input, button, kbd, p) {
        text-shadow: none !important;
        -webkit-text-stroke-width: 0 !important;
      }` : ""}

      /* Soften separator lines */
      html[data-codexwe-on="1"] #root .border-separator,
      html[data-codexwe-on="1"] #root .border-fill-divider {
        border-color: ${showBorder ? `rgba(${ink}, .11)` : `rgba(${ink}, .07)`} !important;
      }

      /* Never apply frosted glass, blur or dim to Muse's virtual avatar/companion area or media */
      html[data-codexwe-on="1"] #root [class*="status-avatar"],
      html[data-codexwe-on="1"] #root [class*="status-avatar"] *,
      html[data-codexwe-on="1"] #root [data-hatch-avatar-media-loading],
      html[data-codexwe-on="1"] #root img,
      html[data-codexwe-on="1"] #root video,
      html[data-codexwe-on="1"] #root picture {
        filter: none !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
      }
      html[data-codexwe-on="1"] #root [class*="status-avatar"] div[role="img"] {
        background-color: ${darkText ? "#f0f1f4" : "#181819"} !important;
      }
      html[data-codexwe-on="1"] #root [class*="status-avatar"] button {
        background-color: ${darkText ? "#e5e7eb" : "#28292b"} !important;
      }
    `;

    const museTextBoost = cfg.textBoost ? `
      html[data-codexwe-on="1"] #root {
        --text-secondary: rgba(var(--musewe-ink), .96) !important;
        --text-tertiary: rgba(var(--musewe-ink), .92) !important;
      }
      html[data-codexwe-on="1"] #root :is(.text-text-secondary, .text-text-tertiary, .text-caption-1, .text-caption-2):not(:disabled, [aria-disabled="true"]) {
        color: rgba(var(--musewe-ink), .95) !important;
      }
      html[data-codexwe-on="1"] #root [data-hatch-composer-placeholder-label],
      html[data-codexwe-on="1"] #root ${INPUT} :is(input, textarea)::placeholder {
        color: rgba(var(--musewe-ink), .96) !important;
        opacity: 1 !important;
      }
    ` : "";

    return glassCss + "\n" + museTextBoost + (opts.museRouteGuard ? routeCss : "");
  }

  function sync(cfg) {
    if (cfg) lastCfg = cfg;
    if (!styleEl || !styleEl.isConnected) {
      styleEl = document.getElementById(STYLE_ID) || document.createElement("style");
      styleEl.id = STYLE_ID;
      document.head.appendChild(styleEl);
    }
    const next = buildMuseCss(lastCfg);
    if (styleEl.textContent !== next) styleEl.textContent = next;
  }

  if (typeof GlassEngine === "object" && GlassEngine) {
    const origUpdate = GlassEngine.update;
    const origUpdateFast = GlassEngine.updateFast;
    const origDestroy = GlassEngine.destroy;
    const origPicker = GlassEngine.startPicker;
    GlassEngine.startPicker = function (onChange, onDone) {
      return origPicker.call(this, patch => {
        if (patch.glassExclude) patch.glassExclude = patch.glassExclude.filter(s => s !== MANAGED);
        onChange?.(patch);
      }, onDone);
    };
    GlassEngine.update = function (nextCfg, opts) {
      const r = origUpdate.call(this, withSurfaces(nextCfg), opts);
      sync(nextCfg);
      return r;
    };
    GlassEngine.updateFast = function (nextCfg, opts) {
      const r = origUpdateFast.call(this, withSurfaces(nextCfg), opts);
      sync(nextCfg);
      return r;
    };
    GlassEngine.destroy = function () {
      lastCfg = null;
      if (styleEl) { try { styleEl.remove(); } catch {} styleEl = null; }
      return origDestroy.call(this);
    };
  }
})();
