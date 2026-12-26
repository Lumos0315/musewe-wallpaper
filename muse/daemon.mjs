#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { VERSION, resolveDataDir, cancelMuseRetries } from "./config.mjs";
import { Session, ROOT } from "./session.mjs";
import { MuseCdpDaemon } from "./cdp-daemon.mjs";

export const MUSE_PORT = Number(process.env.MUSEWE_PORT || 43328);
export const ALLOWED_COMMANDS = new Set(["open", "settings", "quick", "hide", "pause", "prev", "next", "close"]);

export function queryMuseTarget({ launch = false, scriptPath = path.join(ROOT, "activate.ps1") } = {}) {
  return new Promise((resolve, reject) => {
    if (process.platform !== "win32") {
      return reject(new Error("MuseWE 仅支持 Windows 桌面版 Meta Muse。"));
    }
    const args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", scriptPath];
    if (launch) args.push("-Launch");
    execFile("powershell.exe", args, { windowsHide: true, timeout: 15000, encoding: "utf8" }, (err, stdout, stderr) => {
      if (err) {
        const msg = String(stderr || stdout || err.message || err).trim();
        return reject(new Error(msg || "无法查询 Meta Muse 状态。"));
      }
      const line = String(stdout || "").trim().split(/\r?\n/).filter(Boolean).at(-1) || "";
      try {
        resolve(JSON.parse(line));
      } catch {
        reject(new Error("无法解析 Muse 入口信息：" + line.slice(0, 160)));
      }
    });
  });
}

async function fetchJson(url, timeoutMs = 1500) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

function defaultCreateSession(opts) {
  return new Session(opts);
}

export class MuseDaemon {
  constructor({
    dataDir,
    port = MUSE_PORT,
    queryTarget = queryMuseTarget,
    createSession = defaultCreateSession,
    pollMs = 2500,
    retryDelays = [5000, 15000, 45000],
    now = Date.now
  } = {}) {
    this.dataDir = resolveDataDir(dataDir);
    this.logPath = path.join(this.dataDir, "daemon.log");
    this.port = port;
    this.queryTarget = queryTarget;
    this.createSession = createSession;
    this.pollMs = pollMs;
    this.retryDelays = retryDelays;
    this.now = now;

    this.server = null;
    this.session = null;
    this.target = null;
    this.lastMuseInfo = null;
    this.lastError = null;
    this.retryState = { pid: 0, attempts: 0, nextAt: 0, exhausted: false };
    this.stopping = false;
    this.startedAt = this.now();
    this.pollTimer = null;
    this._polling = false;
  }

  log(...args) {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      const line = `[${new Date().toISOString()}] ${args.map(a => typeof a === "string" ? a : JSON.stringify(a)).join(" ")}\n`;
      if (fs.existsSync(this.logPath) && fs.statSync(this.logPath).size > 512 * 1024) {
        const tail = fs.readFileSync(this.logPath, "utf8").slice(-256 * 1024);
        fs.writeFileSync(this.logPath, tail + line, "utf8");
      } else {
        fs.appendFileSync(this.logPath, line, "utf8");
      }
    } catch {}
  }

  actualPort() {
    const addr = this.server?.address();
    return addr && typeof addr === "object" ? addr.port : this.port;
  }

  getStatus() {
    return {
      ok: true,
      app: "musewe",
      version: VERSION,
      pid: process.pid,
      port: this.actualPort(),
      dataDir: this.dataDir,
      uptimeSec: Math.max(0, Math.floor((this.now() - this.startedAt) / 1000)),
      attached: Boolean(this.session),
      muse: this.lastMuseInfo,
      session: this.session ? { ...this.session.status } : null,
      wallpaperCount: this.session?.status?.count ?? 0,
      lastError: this.lastError,
      retryExhausted: this.retryState.exhausted
    };
  }

  sendCommand(action) {
    if (!ALLOWED_COMMANDS.has(action)) {
      return { ok: false, error: "不支持的控制指令：" + String(action || "") };
    }
    if (!this.session) {
      return { ok: false, error: "Muse 窗口尚未连接。" };
    }
    this.session.send({ type: "command", action });
    return { ok: true, action };
  }

  _attach(info) {
    const target = { pid: info.pid, executable: info.executable, appId: info.appId, version: info.version };
    this.target = target;
    let wasReady = false;
    let failureMsg = null;
    const session = this.createSession({ dir: this.dataDir, target });
    this.session = session;

    session.on("ready", () => {
      if (this.session !== session) return;
      wasReady = true;
      this.lastError = null;
      this.retryState = { pid: target.pid, attempts: 0, nextAt: 0, exhausted: false };
      this.log("overlay ready", { pid: target.pid, runtime: session.status.runtime });
    });

    session.on("failure", reason => {
      failureMsg = reason;
      this.lastError = reason;
      this.log("overlay failure", { pid: target.pid, reason });
    });

    session.on("closed", code => {
      if (this.session === session) {
        this.session = null;
        this.target = null;
      }
      this.log("overlay closed", { pid: target.pid, code, wasReady, stopping: this.stopping });
      if (this.stopping) return;
      const abnormal = Boolean(failureMsg) || !wasReady || (typeof code === "number" && code !== 0);
      if (abnormal) {
        const samePid = this.retryState.pid === target.pid;
        const attempts = samePid ? this.retryState.attempts + 1 : 1;
        const exhausted = attempts > this.retryDelays.length;
        const waitMs = exhausted ? 0 : this.retryDelays[attempts - 1];
        this.retryState = { pid: target.pid, attempts, nextAt: this.now() + waitMs, exhausted };
        if (exhausted) {
          this.lastError = (failureMsg || "壁纸窗口多次异常退出") + "（已暂停针对该 Muse 实例的自动重试）";
          this.log("retry limit reached for pid", target.pid);
        }
      } else {
        this.retryState = { pid: 0, attempts: 0, nextAt: 0, exhausted: false };
      }
    });

    this.log("attaching overlay to Muse", { pid: target.pid, version: target.version });
    session.start();
  }

  async poll({ launch = false } = {}) {
    if (this.stopping || this._polling || this.session) return;
    this._polling = true;
    try {
      const info = await this.queryTarget({ launch });
      this.lastMuseInfo = info;
      if (!info || !info.pid) return;
      if (this.retryState.pid === info.pid) {
        if (this.retryState.exhausted) return;
        if (this.now() < this.retryState.nextAt) return;
      } else if (this.retryState.pid !== 0) {
        this.retryState = { pid: 0, attempts: 0, nextAt: 0, exhausted: false };
      }
      this._attach(info);
    } catch (err) {
      const message = String(err?.message || err);
      if (this.lastError !== message) {
        this.lastError = message;
        this.log("poll error", message);
      }
    } finally {
      this._polling = false;
    }
  }

  _handleHttp(req, res) {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const send = (code, body) => {
      res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify(body));
    };
    if (url.pathname === "/health") {
      return send(200, { ok: true, app: "musewe", version: VERSION, pid: process.pid });
    }
    if (url.pathname === "/status") {
      return send(200, this.getStatus());
    }
    if (url.pathname === "/command") {
      const action = url.searchParams.get("action") || "open";
      const result = this.sendCommand(action);
      return send(result.ok ? 200 : 409, result);
    }
    if (url.pathname === "/attach") {
      const launch = url.searchParams.get("launch") === "1";
      this.poll({ launch }).catch(() => {});
      return send(200, { ok: true, attached: Boolean(this.session) });
    }
    if (url.pathname === "/stop") {
      send(200, { ok: true, stopping: true });
      setImmediate(() => this.shutdown().catch(() => {}));
      return;
    }
    send(404, { ok: false, error: "not-found" });
  }

  async start({ launch = false } = {}) {
    this.stopping = false;
    this.server = http.createServer((req, res) => this._handleHttp(req, res));
    await new Promise((resolve, reject) => {
      const onError = err => {
        this.server = null;
        reject(err);
      };
      this.server.once("error", onError);
      this.server.listen(this.port, "127.0.0.1", () => {
        this.server.off("error", onError);
        resolve();
      });
    });
    this.log("daemon started", { pid: process.pid, port: this.actualPort(), version: VERSION });
    await this.poll({ launch });
    if (this.pollMs > 0) {
      this.pollTimer = setInterval(() => { this.poll().catch(() => {}); }, this.pollMs);
      this.pollTimer.unref?.();
    }
  }

  async shutdown() {
    if (this.stopping) return;
    this.stopping = true;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    const active = this.session;
    this.session = null;
    this.target = null;
    if (active) {
      await new Promise(resolve => {
        let done = false;
        const finish = () => { if (!done) { done = true; resolve(); } };
        const timer = setTimeout(finish, 5500);
        timer.unref?.();
        active.once("closed", () => { clearTimeout(timer); finish(); });
        try { active.stop(); } catch { clearTimeout(timer); finish(); }
      });
    }
    if (this.server) {
      const srv = this.server;
      this.server = null;
      await new Promise(resolve => srv.close(() => resolve()));
    }
    this.log("daemon stopped");
  }
}

async function runCli(argv) {
  const args = new Set(argv);
  const base = `http://127.0.0.1:${MUSE_PORT}`;

  if (args.has("--stop")) {
    cancelMuseRetries();
    const res = await fetchJson(base + "/stop", 2000);
    for (let i = 0; i < 30; i++) {
      await new Promise(r => setTimeout(r, 150));
      if (!(await fetchJson(base + "/health", 500))?.ok) {
        console.log(JSON.stringify({ ok: true, stopped: true, wasRunning: Boolean(res?.ok) }));
        return;
      }
    }
    throw new Error("MuseWE 守护尚未停止，请检查 %APPDATA%\\MuseWE\\daemon.log。");
  }

  if (args.has("--status")) {
    const status = await fetchJson(base + "/status", 1500);
    console.log(JSON.stringify(status || { ok: false, running: false, port: MUSE_PORT }, null, 2));
    return;
  }

  for (const cmd of ["open", "settings", "quick", "hide", "pause", "prev", "next", "close"]) {
    if (args.has("--" + cmd)) {
      const res = await fetchJson(`${base}/command?action=${cmd}`, 2000);
      if (!res?.ok) {
        console.error("[musewe]", res?.error || "MuseWE 守护未运行。");
        process.exit(1);
      }
      return;
    }
  }

  if (args.has("--preview")) {
    const session = new Session();
    session.on("failure", reason => {
      console.error("[musewe] 预览启动失败:", reason);
      process.exitCode = 1;
    });
    const stop = () => session.stop();
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    session.once("closed", () => process.exit(process.exitCode || 0));
    session.start();
    return;
  }

  const launch = args.has("--launch");
  const existing = await fetchJson(base + "/health", 1000);
  if (existing?.ok && existing.app === "musewe") {
    if (launch) {
      const st = await fetchJson(base + "/status", 1500);
      if (st?.attached) {
        await fetchJson(base + "/command?action=open", 1500);
      } else {
        await fetchJson(base + "/attach?launch=1", 4000);
      }
    }
    return;
  }

  const useOverlay = args.has("--overlay");
  const daemon = useOverlay ? new MuseDaemon() : new MuseCdpDaemon();
  const stop = () => daemon.shutdown().finally(() => process.exit(0));
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    if (useOverlay) await daemon.start({ launch });
    else {
      await daemon.start();
      if (launch) await queryMuseTarget({ launch: true }).catch(() => {});
    }
  } catch (err) {
    if (err?.code === "EADDRINUSE") {
      const alive = await fetchJson(base + "/health", 1000);
      if (alive?.ok && alive.app === "musewe") return;
    }
    throw err;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli(process.argv.slice(2)).catch(err => {
    console.error("[musewe]", err?.message || err);
    process.exit(1);
  });
}
