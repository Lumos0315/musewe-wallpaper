export class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this._nextId = 1;
    this._pending = new Map();
    this._listeners = new Map();
    this.closed = false;
  }

  connect(timeoutMs = 6000) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      const timer = setTimeout(() => {
        try { ws.close(); } catch {}
        reject(new Error("CDP connection timeout"));
      }, timeoutMs);

      ws.addEventListener("open", () => {
        clearTimeout(timer);
        resolve();
      });

      ws.addEventListener("error", () => {
        clearTimeout(timer);
        reject(new Error("CDP WebSocket error"));
      });

      ws.addEventListener("close", () => {
        clearTimeout(timer);
        reject(new Error("CDP connection closed"));
        this.closed = true;
        this._cancelPending();
        this._emit("close", {});
      });

      ws.addEventListener("message", (event) => {
        let msg;
        try { msg = JSON.parse(String(event.data)); } catch { return; }
        if (msg.id && this._pending.has(msg.id)) {
          const waiter = this._pending.get(msg.id);
          this._pending.delete(msg.id);
          clearTimeout(waiter.timer);
          if (msg.error) waiter.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else waiter.resolve(msg.result);
        } else if (msg.method) {
          this._emit(msg.method, msg.params || {});
        }
      });
    });
  }

  on(eventName, fn) {
    let set = this._listeners.get(eventName);
    if (!set) { set = new Set(); this._listeners.set(eventName, set); }
    set.add(fn);
    return () => set.delete(fn);
  }

  _emit(eventName, params) {
    const set = this._listeners.get(eventName);
    if (!set) return;
    for (const fn of [...set]) {
      try { fn(params); } catch {}
    }
  }

  send(method, params = {}, timeoutMs = 30000) {
    if (!this.ws || this.closed) return Promise.reject(new Error("CDP client closed"));
    const id = this._nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this._pending.has(id)) {
          this._pending.delete(id);
          reject(new Error(`CDP timeout: ${method}`));
        }
      }, timeoutMs);
      this._pending.set(id, { resolve, reject, timer });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (err) {
        clearTimeout(timer);
        this._pending.delete(id);
        reject(err);
      }
    });
  }

  async evaluate(expression, { awaitPromise = false, returnByValue = true, timeoutMs = 30000 } = {}) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise,
      returnByValue
    }, timeoutMs);
    if (res && res.exceptionDetails) {
      const desc = res.exceptionDetails.exception?.description || res.exceptionDetails.text || "Runtime.evaluate exception";
      throw new Error(desc);
    }
    return res?.result?.value;
  }

  // 把本机任意路径的文件句柄直接塞进页面隐藏的 <input type="file">，实现零拷贝 File/Blob 读取（不受 CSP 限制）
  async setFileInputFiles(selector, files) {
    const { root } = await this.send("DOM.getDocument", { depth: 1 });
    const { nodeId } = await this.send("DOM.querySelector", { nodeId: root.nodeId, selector });
    if (!nodeId) throw new Error(`File input not found: ${selector}`);
    await this.send("DOM.setFileInputFiles", { nodeId, files });
    return true;
  }

  _cancelPending() {
    for (const waiter of this._pending.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error("CDP connection closed"));
    }
    this._pending.clear();
  }

  close() {
    this.closed = true;
    this._cancelPending();
    try { this.ws && this.ws.close(); } catch {}
  }
}

export function isLocalCodexTarget(item, port) {
  return item?.type === "page" && typeof item.id === "string" && /^[\w-]+$/.test(item.id) &&
    typeof item.url === "string" && /^app:\/\/-\/index\.html(?:[?#]|$)/.test(item.url) &&
    item.webSocketDebuggerUrl === `ws://127.0.0.1:${port}/devtools/page/${item.id}`;
}

// 返回 { hits, answered }：answered 是本次确实应答了 /json/list 的端口。
// 轮询超时或端口短暂无响应不代表页面消失，调用方不能据此丢弃仍连着的会话。
export async function discoverCodexTargetsDetailed(ports = [9229, 9230, 9231, 9232, 9233]) {
  const hits = [], answered = new Set();
  for (const port of ports) {
    try {
      // 浏览器 UI 线程繁忙（截图、重排）时 DevTools 的 HTTP 端点可能要等一会才应答；关闭的端口会立刻拒绝，不受此超时影响。
      const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1500) });
      if (!res.ok) continue;
      const list = await res.json();
      if (!Array.isArray(list)) continue;
      answered.add(port);
      for (const item of list) {
        if (isLocalCodexTarget(item, port)) hits.push({ ...item, port });
      }
      // 在当前端口已找到 Codex 主页就直接返回，避免白白探测后续未开放端口拖慢轮询
      if (hits.length) break;
    } catch {}
  }
  return { hits, answered };
}

export async function discoverCodexTargets(ports) {
  return (await discoverCodexTargetsDetailed(ports)).hits;
}
