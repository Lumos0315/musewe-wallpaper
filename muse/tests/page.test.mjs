import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createMuseConfigStore, MuseCdpDaemon, MUSE_DEFAULTS, buildMuseClientBundle } from "../cdp-daemon.mjs";
import { PAGE_LOOK } from "../payload/page-settings.mjs";

function existingPage(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "musewe-existing-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "cdp"));
  const legacy = JSON.stringify({ centerFade: 0.35, bottomFade: 0, current: { kind: "builtin", id: "tide" } });
  const shared = structuredClone(MUSE_DEFAULTS);
  for (const k in PAGE_LOOK) delete shared[k];
  Object.assign(shared, {
    current: { kind: "we", id: "example" }, favorites: ["we:one", "we:two"],
    recent: ["we:three", "we:example"], glassExclude: [".private-surface"],
    props: { "we:example": { color: "yellow" } }
  });
  const page = path.join(dir, "cdp", "config.json");
  const overlay = path.join(dir, "config.json");
  fs.writeFileSync(overlay, legacy);
  const raw = "\uFEFF" + JSON.stringify(shared);
  fs.writeFileSync(page, raw);
  return { dir, page, overlay, raw, legacy, shared };
}

test("Opening a v1.0 page adds in-memory controls only, without reading overlay fade values", t => {
  const { dir, page, overlay, raw, legacy, shared } = existingPage(t);
  const store = createMuseConfigStore(dir);
  assert.deepEqual(store.load(), { ...shared, ...PAGE_LOOK });
  assert.equal(store.exportLook().museChatFade, PAGE_LOOK.museChatFade);
  assert.equal(fs.readFileSync(page, "utf8"), raw);
  assert.equal(fs.readFileSync(overlay, "utf8"), legacy);
});

test("Page look persists only valid edits, including explicit zeros and false", async t => {
  const { dir, overlay, legacy, shared } = existingPage(t);
  const store = createMuseConfigStore(dir);
  await store.save({ museChatFade: 0, museTaskFade: 5, museInputFade: 0.68, musePopupShield: false, museRouteGuard: false });
  await store.save({ museChatFade: null, museTaskFade: NaN, museInputFade: "red", musePopupShield: "false" });
  assert.deepEqual(createMuseConfigStore(dir).load(), {
    ...shared, museChatFade: 0, museTaskFade: 1, museInputFade: 0.68, musePopupShield: false, museRouteGuard: false
  });
  assert.equal(fs.readFileSync(overlay, "utf8"), legacy);
});

test("The settings UI and RPC agree on look import, export, and active mode diagnostics", async t => {
  const { dir, shared } = existingPage(t);
  const daemon = new MuseCdpDaemon({ dataDir: dir, daemonPort: 12123 });
  const rpc = (method, params = {}) => daemon.handleRpc({ port: 13579 }, method, params);
  const { ok, data } = await rpc("exportLook");
  assert.equal(ok, true);
  assert.equal(data.musePopupShield, true);
  assert.equal(data.floatOpacity, 0.12);
  assert.equal(data.current, undefined);
  await rpc("importLook", { data: { museInputFade: 0.64, favorites: [], current: null, museRouteGuard: false } });
  const update = await rpc("getConfig");
  assert.deepEqual(update, { ...shared, ...PAGE_LOOK, museInputFade: 0.64, museRouteGuard: false });
  await assert.rejects(rpc("importLook", { data: null }), /无效/);
  const diag = await rpc("getDiag");
  assert.deepEqual([diag.pid, diag.daemonPort, diag.cdpPort], [process.pid, 12123, 13579]);
  const ui = buildMuseClientBundle().split("/* ===== settings-ui.js ===== */")[1].split("/* ===== bootstrap.js ===== */")[0];
  for (const key of Object.keys(PAGE_LOOK)) assert.equal(ui.split('data-k="' + key + '"').length, 2);
  assert.doesNotMatch(ui, /Codex|自动接力|data-k="autoRelay"/);
  assert.match(ui, /页面内模式/);
});
