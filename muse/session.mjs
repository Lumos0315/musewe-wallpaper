import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { EventEmitter } from "node:events";
import { Store, DATA_DIR } from "./config.mjs";
import { MediaService } from "./library.mjs";

export const ROOT = path.dirname(fileURLToPath(import.meta.url));

export class Session extends EventEmitter {
  constructor({ dir = DATA_DIR, target, test = false } = {}) {
    super();
    this.store = new Store(dir);
    this.media = new MediaService(this.store);
    this.target = target;
    this.test = test;
    this.status = { ready: false, linked: false, visible: false, playing: false, count: 0 };
  }

  start() {
    const app = path.join(ROOT, "bin/MuseWE.exe");
    const args = this.target ? [String(this.target.pid), this.target.executable] : [this.test ? "test" : "preview", "-"];
    const proc = this.child = spawn(app, [...args, this.store.dir], { windowsHide: true, stdio: ["pipe","pipe","pipe"] });
    proc.stdin.on("error", error => { if (error.code !== "EPIPE") this.fail(error); });
    proc.stderr.on("data", () => {}); // Native diagnostics use the structured channel.
    proc.once("error", err => this.fail(err));
    proc.once("close", code => {
      this.child = null;
      this.status.ready = false;
      this.emit("closed", code);
    });
    const lines = createInterface({ input: proc.stdout, crlfDelay: Infinity });
    lines.on("line", line => {
      let msg;
      try { msg = JSON.parse(line); } catch { this.fail(new Error("无法识别窗口响应。")); return; }
      this.receive(msg).catch(err => this.fail(err));
    });
    return this;
  }
  send(msg) {
    if (this.child?.stdin.writable) this.child.stdin.write(JSON.stringify(msg) + "\n");
  }
  fail(err) {
    this.status.error = String(err?.message || err).slice(0, 450);
    this.emit("failure", this.status.error);
    this.stop();
  }
  stop() {
    const child = this.child;
    if (!child || !child.stdin.writable) return;
    this.send({ type: "quit" });
    child.stdin.end();
    // Only the renderer we started can be reaped. Muse is never terminated.
    const fallback = setTimeout(() => {
      if (child === this.child && child.exitCode === null) child.kill();
    }, 5000);
    fallback.unref();
    child.once("close", () => clearTimeout(fallback));
  }
  async receive(msg) {
    switch (msg.type) {
      case "ready":
        this.status.ready = true;
        this.status.runtime = msg.runtime;
        this.emit("ready");
        break;
      case "fatal": this.fail(new Error(msg.error)); break;
      case "player":
        this.status.playing = !!msg.active;
        this.status.mode = msg.mode;
        this.status.wallpaperError = msg.error;
        break;
      case "state":
        for (const key of ["visible","focused","linked","hotKeyConflicts","width","height"])
          this.status[key] = msg[key];
        break;
      case "measurement":
        if (this.test) this.emit("measurement", msg);
        break;
      case "chosen":
      case "rpc":
        if (!Number.isSafeInteger(msg.id) || msg.id < 1) return;
        try {
          const reply = msg.type === "chosen"
            ? { data: this.media.choose(msg.method, msg.paths) }
            : await this.media.handle(msg.method, msg.params);
          if (msg.method === "listLibrary") this.status.count = reply.data.items.length;
          this.send({ type: "reply", id: msg.id, ok: true, ...reply });
        } catch (err) {
          this.send({ type: "reply", id: msg.id, ok: false, error: String(err.message || err) });
        }
        break;
    }
  }
}
