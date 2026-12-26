// Bridge between Codex page and local codexwe daemon via CDP Runtime.addBinding
const Bridge = (() => {
  let seq = 1;
  const pending = new Map();
  const hostListeners = new Set();
  let fileInput = null;

  function ensureFileInput() {
    if (fileInput && fileInput.isConnected) return fileInput;
    let el = document.getElementById("codexwe-file-bridge");
    if (!el) {
      el = document.createElement("input");
      el.type = "file";
      el.id = "codexwe-file-bridge";
      el.tabIndex = -1;
      el.setAttribute("aria-hidden", "true");
      el.style.cssText = "position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;";
      (document.body || document.documentElement).appendChild(el);
    }
    fileInput = el;
    return el;
  }

  window.__codexweRpcResolve = (id, ok, payload) => {
    const waiter = pending.get(id);
    if (!waiter) return;
    pending.delete(id);
    clearTimeout(waiter.timer);
    if (ok) waiter.resolve(payload);
    else waiter.reject(new Error(String(payload || "RPC error")));
  };

  window.__codexweOnHost = (eventObj) => {
    for (const fn of [...hostListeners]) {
      try { fn(eventObj); } catch {}
    }
  };

  function rpc(method, params = {}, timeoutMs = 45000) {
    if (typeof window.__codexwe_rpc !== "function") {
      return Promise.reject(new Error("codexwe daemon binding not available"));
    }
    const id = `r_${Date.now()}_${seq++}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id);
          reject(new Error(`RPC timeout: ${method}`));
        }
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      try {
        window.__codexwe_rpc(JSON.stringify({ id, method, params }));
      } catch (err) {
        clearTimeout(timer);
        pending.delete(id);
        reject(err);
      }
    });
  }

  function getStagedFile() {
    const el = ensureFileInput();
    return el.files && el.files[0] ? el.files[0] : null;
  }

  function onHost(fn) {
    hostListeners.add(fn);
    return () => hostListeners.delete(fn);
  }

  // Hotkey parser/matcher
  const HK_NAMES = {
    BracketRight: "]", BracketLeft: "[", Backquote: "`", Minus: "-", Equal: "=",
    Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", Backslash: "\\",
    Space: "Space", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right"
  };
  const HK_CODES = Object.fromEntries(Object.entries(HK_NAMES).map(([c, n]) => [n.toLowerCase(), c]));

  function hkKeyName(code) {
    code = String(code || "");
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit[0-9]$/.test(code)) return code.slice(5);
    if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
    return HK_NAMES[code] || null;
  }

  function hkParse(str) {
    const parts = String(str || "").split("+").map(x => x.trim()).filter(Boolean);
    if (!parts.length) return null;
    const p = { ctrl: false, alt: false, shift: false, meta: false, code: "" };
    for (const raw of parts) {
      const x = raw.toLowerCase();
      if (x === "ctrl" || x === "control") p.ctrl = true;
      else if (x === "alt") p.alt = true;
      else if (x === "shift") p.shift = true;
      else if (x === "win" || x === "meta" || x === "cmd") p.meta = true;
      else if (p.code) return null;
      else if (/^[a-z]$/.test(x)) p.code = "Key" + x.toUpperCase();
      else if (/^[0-9]$/.test(x)) p.code = "Digit" + x;
      else if (/^f([1-9]|1[0-9]|2[0-4])$/.test(x)) p.code = "F" + x.slice(1);
      else if (HK_CODES[x]) p.code = HK_CODES[x];
      else return null;
    }
    return p.code ? p : null;
  }

  function hkFormat(p) {
    if (!p || !p.code) return "";
    const k = hkKeyName(p.code);
    return k ? [p.ctrl && "Ctrl", p.alt && "Alt", p.shift && "Shift", p.meta && "Win", k].filter(Boolean).join("+") : "";
  }

  function hkAllowed(p) {
    if (!p || !hkKeyName(p.code)) return false;
    const n = [p.ctrl, p.alt, p.shift, p.meta].filter(Boolean).length;
    return /^F\d+$/.test(p.code) ? n >= 1 : n >= 2;
  }

  function hkMatch(e, str) {
    const p = hkParse(str);
    return !!(p && hkAllowed(p) && e.code === p.code && !!e.ctrlKey === p.ctrl && !!e.altKey === p.alt && !!e.shiftKey === p.shift && !!e.metaKey === p.meta);
  }

  function destroy() {
    for (const [, w] of pending) { clearTimeout(w.timer); w.reject(new Error("destroyed")); }
    pending.clear();
    hostListeners.clear();
    delete window.__codexweRpcResolve;
    delete window.__codexweOnHost;
    if (fileInput) { try { fileInput.remove(); } catch {} fileInput = null; }
  }

  return { ensureFileInput, getStagedFile, rpc, onHost, hkParse, hkFormat, hkAllowed, hkMatch, hkKeyName, destroy };
})();
