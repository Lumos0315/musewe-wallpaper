import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { Session, ROOT } from "../session.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "musewe-test-"));
process.env.CODEXWE_STEAM_ONLY = "1";
process.env.CODEXWE_STEAM_LIBRARY = path.join(dir, "fixture");
try {
  const session = new Session({ dir, test: true });
  const failure = new Promise((_,reject) => session.once("failure", reason => reject(new Error(reason))));
  const ended = once(session, "closed");
  function withTimeout(job, ms = 14000) {
    let timer;
    const timeout = new Promise((_, reject) => timer = setTimeout(() => reject(new Error("操作超时 " + JSON.stringify(session.status))), ms));
    return Promise.race([failure, job, timeout]).finally(() => clearTimeout(timer));
  }
  async function measure(action = "inspect", delay = 350) {
    await wait(delay);
    const next = once(session, "measurement");
    session.send({ type: "test", action });
    const [m] = await withTimeout(next);
    m.result = JSON.parse(JSON.parse(m.result));
    return m;
  }
  try {
  const ready = once(session, "ready");
  session.start();
  await withTimeout(ready, 30000);
  const startup = await measure("inspect", 950);
  console.log("startup", startup);
  assert(startup.visible && startup.linked && startup.passthrough && startup.layered);
  assert(startup.result.active && startup.result.pet);
  assert(startup.alphaMin < 80 && startup.alphaMax > 80);
  await measure("move", 0);
  const moved = await measure();
  assert(moved.linked, "overlay follows resized test window");
  await measure("minimize", 0);
  const minimized = await measure();
  assert(!minimized.visible, "overlay hidden with minimized window");
  await measure("restore", 0);
  const restored = await measure("inspect", 700);
  assert(restored.visible && restored.linked, "overlay restored in place");
  session.send({ type: "command", action: "settings" });
  const panel = await measure();
  assert(panel.modal && !panel.passthrough && panel.result.panel, "settings accept clicks");
  session.send({ type: "command", action: "close" });
  const closed = await measure();
  assert(!closed.modal && closed.passthrough, "closing returns mouse to the application");
  session.send({ type: "command", action: "hide" });
  const hidden = await measure();
  assert(hidden.result.hidden && !hidden.result.active && hidden.passthrough);
  session.send({ type: "command", action: "hide" });
  const media = session.media.choose("media", [path.join(ROOT, "bin/web/default-pendant.webp")]);
  const updated = session.store.save({
    strength: 0.44,
    centerFade: 0.62,
    bottomFade: 0.78,
    favorites: ["builtin:tide", "custom:" + media.config.current.id]
  });
  session.send({ type: "config", config: updated });
  const photo = await measure("inspect", 900);
  console.log("file", photo.result);
  assert.equal(photo.result.mode, "image");
  assert.equal(photo.result.strength, 0.44);
  assert.equal(photo.result.centerFade, 0.62);
  assert.equal(photo.result.bottomFade, 0.78);
  assert.equal(photo.result.favoritesCount, 2);
  session.send({ type: "command", action: "quick" });
  const quick = await measure();
  assert(quick.modal && quick.result.quick, "quick switcher opens natively");
  session.send({ type: "command", action: "close" });
  const quickClosed = await measure();
  assert(!quickClosed.modal && quickClosed.passthrough, "quick switcher closes cleanly");
  console.log("PASS native MuseWE window, player, fade mask, quick switcher and read-only file transfer");
  } finally {
    session.stop();
    await ended;
  }

  // Restart a fresh Session against the same config directory to confirm disk persistence
  const session2 = new Session({ dir, test: true });
  const failure2 = new Promise((_, reject) => session2.once("failure", reason => reject(new Error(reason))));
  const ended2 = once(session2, "closed");
  async function measure2(action = "inspect", delay = 350) {
    await wait(delay);
    const next = once(session2, "measurement");
    session2.send({ type: "test", action });
    let timer;
    const timeout = new Promise((_, reject) => timer = setTimeout(() => reject(new Error("重启复验超时 " + JSON.stringify(session2.status))), 14000));
    const [m] = await Promise.race([failure2, next, timeout]).finally(() => clearTimeout(timer));
    m.result = JSON.parse(JSON.parse(m.result));
    return m;
  }
  try {
    const ready2 = once(session2, "ready");
    session2.start();
    let timer;
    const timeout = new Promise((_, reject) => timer = setTimeout(() => reject(new Error("重启启动超时")), 30000));
    await Promise.race([failure2, ready2, timeout]).finally(() => clearTimeout(timer));
    const persisted = await measure2("inspect", 950);
    assert.equal(persisted.result.mode, "image");
    assert.equal(persisted.result.strength, 0.44);
    assert.equal(persisted.result.centerFade, 0.62);
    assert.equal(persisted.result.bottomFade, 0.78);
    assert.equal(persisted.result.favoritesCount, 2);
    console.log("PASS native MuseWE persistence across session restart");
  } finally {
    session2.stop();
    await ended2;
  }
} finally {
  // Remove only the disposable profile created for this run.
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 12, retryDelay: 180 });
}
