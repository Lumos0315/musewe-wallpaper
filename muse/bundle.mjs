// Only share rendering code. Neither the Codex daemon nor its launcher runs in MuseWE.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = path.dirname(fileURLToPath(import.meta.url));
const payload = path.resolve(root, "../core/payload");
const out = path.join(root, "bin");
const read = file => fs.readFileSync(path.join(payload, file), "utf8");
const put = (file, code) => {
  new vm.Script(code, { filename: file });
  fs.writeFileSync(path.join(out, "web", file), code);
};

function adapt(code, original, replacement, count = 1) {
  if (code.split(original).length !== count + 1) {
    throw new Error("共用播放器接口已更新，请检查 " + original);
  }
  return code.replaceAll(original, () => replacement);
}

fs.mkdirSync(path.join(out, "web"), { recursive: true });
fs.cpSync(path.join(root, "ui"), path.join(out, "web"), { recursive: true });
// Carry each file on its own reply so two async preparations cannot exchange files.
let engine = adapt(read("wallpaper-engine.js"), "Bridge.getStagedFile()", "prep.file", 3);
engine = adapt(engine, "if (!document.hidden && cfg.enabled && !cfg.paused)", "if (!document.hidden && !hideAll && cfg.enabled && !cfg.paused)");
const pendant = adapt(adapt(read("pet-pendant.js"), "手动点选毛玻璃区域", "调整壁纸浓度"),
  "actions.pickGlass && actions.pickGlass()", "actions.adjust && actions.adjust()");
put("player.js", engine + "\n" + pendant);
put("scene.js", "(function(requestAnimationFrame, cancelAnimationFrame){\n" +
  read("vendor/webwallgl.global.min.js") + "\n})(window.__codexweWallRaf,window.__codexweWallCancelRaf);\n");
fs.copyFileSync(path.join(payload, "assets/default-pendant.webp"), path.join(out, "web/default-pendant.webp"));
fs.copyFileSync(path.join(payload, "vendor/LICENSE.webwallgl.txt"), path.join(out, "LICENSE.webwallgl.txt"));
fs.copyFileSync(path.join(root, "../core/library.mjs"), path.join(out, "library.mjs"));
fs.copyFileSync(path.join(root, "../LICENSE"), path.join(out, "LICENSE.txt"));

// Bundle self-contained CDP runtime modules so deployed %LOCALAPPDATA%\Programs\MuseWE
// runs independently without touching or depending on the original Codex workspace.
const coreOut = path.join(out, "core");
fs.mkdirSync(coreOut, { recursive: true });
for (const file of ["cdp-client.mjs", "config.mjs", "library.mjs", "smtc.mjs"]) {
  fs.copyFileSync(path.join(root, "../core", file), path.join(coreOut, file));
}
fs.cpSync(payload, path.join(coreOut, "payload"), { recursive: true });
fs.copyFileSync(path.join(root, "payload", "muse-glass-adapter.js"), path.join(coreOut, "muse-glass-adapter.js"));
