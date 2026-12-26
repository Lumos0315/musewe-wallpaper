"use strict";
const Bridge = (() => {
  const channel = window.chrome.webview;
  let sequence = 0;
  const pending = new Map();
  let scene;
  const send = data => channel.postMessage(data);
  const dispatch = (name, detail) => window.dispatchEvent(new CustomEvent("muse:" + name, { detail }));
  const report = error => send({ type: "fatal", error: String(error?.message || error) });
  window.addEventListener("error", event => { if (event.error) report(event.error); }, { once: true });

  function request(type, method, params) {
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error("操作超时，请重试。"));
      }, type === "choose" ? 600000 : 50000);
      pending.set(id, { resolve, reject, timer });
      send({ type, id, method, params });
    });
  }

  function ensureScene() {
    return scene ??= new Promise(resolve => {
      const tag = document.createElement("script");
      tag.onload = tag.onerror = resolve; // Missing engine uses the built-in preview fallback.
      tag.src = "scene.js";
      document.head.appendChild(tag);
    });
  }

  channel.addEventListener("message", async event => {
    const msg = event.data;
    if (msg.type !== "reply") { dispatch(msg.type, msg); return; }
    const job = pending.get(msg.id);
    if (!job) return;
    pending.delete(msg.id);
    clearTimeout(job.timer);
    try {
      if (!msg.ok) throw new Error(msg.error || "该操作未完成。");
      if (msg.file) {
        const handle = event.additionalObjects?.[0];
        if (!handle?.getFile) throw new Error("未收到壁纸文件，请更新 Microsoft Edge WebView2 运行时。");
        msg.data.file = await handle.getFile();
      }
      if (msg.data?.mode === "scene") await ensureScene();
      job.resolve(msg.data);
    } catch (err) { job.reject(err); }
  });

  async function rpc(method, params = {}) {
    if (method === "getAssetDataUrl" && params.path === "core/payload/assets/default-pendant.webp") {
      return { url: "default-pendant.webp" };
    }
    const result = await request("rpc", method, params);
    if (method === "saveConfig") dispatch("config", result);
    return result;
  }
  return { send, rpc, report, choose: method => request("choose", method, {}) };
})();
