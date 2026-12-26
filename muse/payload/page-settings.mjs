// Page mode uses Muse's own panes. Keep its controls out of the shared Codex
// defaults and out of the independent desktop overlay's config.
export const PAGE_LOOK = Object.freeze({
  museChatFade: 0.40,
  museTaskFade: 0.46,
  museInputFade: 0.52,
  musePopupShield: true,
  museRouteGuard: true
});

export function pageLookPatch(data) {
  const patch = {};
  for (const [key, fallback] of Object.entries(PAGE_LOOK)) {
    if (!data || !Object.hasOwn(data, key)) continue;
    const value = data[key];
    if (typeof value !== typeof fallback) continue;
    if (typeof fallback === "boolean") patch[key] = value;
    else if (Number.isFinite(value)) patch[key] = Math.min(1, Math.max(0, value));
  }
  return patch;
}

const lookSection = `
          <h4>Muse 阅读与浮层</h4>
          <div class="row"><label>聊天区淡化</label><input aria-label="聊天区淡化" type="range" min="0" max="1" step="0.01" data-k="museChatFade"><output class="val"></output><small>只淡化正文背后的壁纸，调到 0 关闭</small></div>
          <div class="row"><label>任务区淡化</label><input aria-label="任务区淡化" type="range" min="0" max="1" step="0.01" data-k="museTaskFade"><output class="val"></output><small>只作用于右侧列表，保留上方虚拟形象</small></div>
          <div class="row"><label>输入区淡化</label><input aria-label="输入区淡化" type="range" min="0" max="1" step="0.01" data-k="museInputFade"><output class="val"></output><small>衬托输入文字和提示</small></div>
          <div class="row"><label>浮层防透字</label><label class="switch"><input aria-label="浮层防透字" type="checkbox" data-k="musePopupShield"><span></span></label><small>搜索、最近访问和菜单使用独立背板，关闭后沿用浮层设置</small></div>
          <div class="row"><label>切页防叠字</label><label class="switch"><input aria-label="切页防叠字" type="checkbox" data-k="museRouteGuard"><span></span></label><small>切换页面时隐藏旧画面，保留壁纸动画</small></div>
`;

function replaceOnce(src, pattern, next) {
  const result = src.replace(pattern, () => next);
  if (src === result) throw new Error("请检查 Muse 设置页的共用模板 " + pattern);
  return result;
}

export function adaptSettingsUi(src) {
  src = replaceOnce(src, '<h4>主题跟随壁纸</h4>', lookSection + '          <h4>主题跟随壁纸</h4>');
  src = replaceOnce(src, /<section id="tab-about">[\s\S]*?(?=<div id="diaginfo")/,
    '<section id="tab-about">\n          <h4>MuseWE · Windows 桌面版 · 页面内模式</h4>\n' +
    '          <p class="muted">在「外观」中搜索“淡化”可调整正文、右侧列表和输入区。顶部窗口控件由 Muse 桌面版管理。</p>\n          ');
  // Searching from another tab must reveal the first result and not leave
  // unrelated headings behind. Restore every heading when clearing the field.
  src = replaceOnce(src, 'sec.classList.toggle("on", hit);', `sec.classList.toggle("on", hit);
        sec.querySelectorAll(":scope > h4").forEach(heading => {
          let row = heading.nextElementSibling;
          while (row && !row.matches("h4") && !(row.matches(".row") && row.style.display !== "none")) row = row.nextElementSibling;
          heading.hidden = !row || row.matches("h4");
        });`);
  src = replaceOnce(src, 'const kw = sq.value.trim().toLowerCase();', `const kw = sq.value.trim().toLowerCase();
      shadow.querySelector("main").scrollTop = 0;
      if (!kw) shadow.querySelectorAll("main > section > h4").forEach(h => h.hidden = false);`);
  src = replaceOnce(src, 'activeTab = btn.dataset.tab;', `activeTab = btn.dataset.tab;
        if (sq.value) {
          sq.value = "";
          sq.dispatchEvent(new Event("input"));
        }`);
  // Preserve multiple independent edits during the shared slider debounce.
  src = replaceOnce(src, /let saveTimer = null;\s*const queuePatch = \(patch, immediate = false\) => \{[\s\S]*?\n    \};/,
    `let saveTimer = null;
    let pending = {};
    const flush = () => {
      saveTimer = null;
      const patch = pending;
      pending = {};
      Bridge.rpc("saveConfig", { patch }).catch(() => {});
    };
    const queuePatch = (patch, immediate = false) => {
      Object.assign(pending, patch);
      if (saveTimer) clearTimeout(saveTimer);
      if (immediate) flush();
      else saveTimer = setTimeout(flush, 90);
    };`);
  return src
    .replaceAll("CodexWE 壁纸", "MuseWE 壁纸")
    .replaceAll('v${window.__CODEXWE_VERSION__ || "0.1.0"}', '页面内模式 · v${window.__CODEXWE_VERSION__.replace(/^muse-/, "")}')
    .replaceAll("自动将 Codex 侧边栏、面板、输入框变为通透毛玻璃", "调整 Muse 侧边栏、对话、输入框和浮层的背景")
    .replaceAll("关掉时沿用 Codex 原本底色", "关闭时沿用 Muse 原本底色")
    .replaceAll("账号、右键菜单与模型面板", "菜单与搜索浮层的基础值")
    .replaceAll("codexwe-look.json", "musewe-look.json");
}
