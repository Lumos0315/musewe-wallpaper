#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import cp from "node:child_process";
import { fileURLToPath } from "node:url";
import { VERSION, Store, resolveDataDir, cancelMuseRetries } from "./config.mjs";
import { MediaService } from "./library.mjs";
import { MUSE_PORT, queryMuseTarget } from "./daemon.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TASK_NAME = "MuseWEDaemon";
const RUN_REG_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const RUN_REG_NAME = "musewe-daemon";

const RUNTIME_FILES = [
  "activate.ps1",
  "cdp-daemon.mjs",
  "config.mjs",
  "daemon.mjs",
  "install.mjs",
  "library.mjs",
  "session.mjs",
  "start.cmd",
  "stop.cmd",
  "status.cmd",
  "preview.cmd",
  "create-shortcut.cmd",
  "enable-muse-cdp.cmd",
  "disable-muse-cdp.cmd",
  "uninstall.cmd",
  "README.md"
];
const RUNTIME_DIRS = ["bin", "scripts", "payload"];

export function defaultInstallDir() {
  if (process.env.MUSEWE_INSTALL_DIR) return path.resolve(process.env.MUSEWE_INSTALL_DIR);
  const localApp = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || "", "AppData", "Local");
  return path.join(localApp, "Programs", "MuseWE");
}

function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    if (ent.name === ".git" || ent.name === "node_modules" || ent.name.endsWith(".tmp") || ent.name.endsWith(".log")) continue;
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    if (ent.isDirectory()) copyTree(s, d);
    else if (ent.isFile()) {
      try {
        fs.copyFileSync(s, d);
      } catch (err) {
        if ((err.code === "EBUSY" || err.code === "EPERM") && fs.existsSync(d) && fs.statSync(s).size === fs.statSync(d).size) {
          continue;
        }
        throw err;
      }
    }
  }
}

export function copyMuseRuntime(srcDir, dstDir) {
  const exe = path.join(srcDir, "bin", "MuseWE.exe");
  const page = path.join(srcDir, "bin", "web", "index.html");
  if (!fs.existsSync(exe) || !fs.existsSync(page)) {
    throw new Error("缺少已构建的 MuseWE 产物，请先运行 muse\\build.cmd 或 powershell -File muse\\build.ps1 -Offline。");
  }
  fs.mkdirSync(dstDir, { recursive: true });
  for (const dir of RUNTIME_DIRS) {
    const src = path.join(srcDir, dir);
    if (fs.existsSync(src)) copyTree(src, path.join(dstDir, dir));
  }
  for (const file of RUNTIME_FILES) {
    const src = path.join(srcDir, file);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(dstDir, file));
  }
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

async function stopExistingDaemon(dataDir) {
  cancelMuseRetries(dataDir);
  const base = `http://127.0.0.1:${MUSE_PORT}`;
  await fetchJson(base + "/stop", 2000);
  for (let i = 0; i < 30; i++) {
    await new Promise(r => setTimeout(r, 150));
    if (!(await fetchJson(base + "/health", 500))?.ok) return;
  }
  throw new Error("MuseWE 后台守护尚未停止，请检查 %APPDATA%\\MuseWE\\daemon.log 后重试。");
}

export function writeHiddenLauncherVbs(installDir, nodeExe) {
  const vbsPath = path.join(installDir, "scripts", "run-daemon.vbs");
  const template = fs.readFileSync(path.join(__dirname, "scripts", "daemon-host.vbs"), "utf8");
  const content = template.replace('Const pinnedNode = "node.exe"', () =>
    `Const pinnedNode = "${nodeExe.replaceAll('"', '""')}"`);
  fs.mkdirSync(path.dirname(vbsPath), { recursive: true });
  fs.writeFileSync(vbsPath, "\uFEFF" + content.replace(/\r?\n/g, "\r\n"), "utf16le");
  return vbsPath;
}

function registerAutoStart(installDir, nodeExe) {
  if (process.platform !== "win32") return "none";
  const vbsPath = writeHiddenLauncherVbs(installDir, nodeExe);
  const tr = `wscript.exe //B //Nologo "${vbsPath}"`;
  const r = cp.spawnSync(
    "schtasks",
    ["/create", "/tn", TASK_NAME, "/sc", "onlogon", "/rl", "LIMITED", "/tr", tr, "/f"],
    { windowsHide: true, encoding: "utf8" }
  );
  if (r.status === 0) {
    cp.spawnSync("reg", ["delete", RUN_REG_KEY, "/v", RUN_REG_NAME, "/f"], { windowsHide: true, stdio: "ignore" });
    return "schtasks";
  }
  const regR = cp.spawnSync("reg", ["add", RUN_REG_KEY, "/v", RUN_REG_NAME, "/t", "REG_SZ", "/d", tr, "/f"], {
    windowsHide: true, encoding: "utf8"
  });
  if (regR.status !== 0) {
    throw new Error(`注册开机自启失败: ${r.stderr || regR.stderr}`);
  }
  return "registry";
}

function removeAutoStart() {
  if (process.platform !== "win32") return;
  cp.spawnSync("schtasks", ["/delete", "/tn", TASK_NAME, "/f"], { windowsHide: true, stdio: "ignore" });
  cp.spawnSync("reg", ["delete", RUN_REG_KEY, "/v", RUN_REG_NAME, "/f"], { windowsHide: true, stdio: "ignore" });
}

function getAutoStartMode() {
  if (process.platform !== "win32") return "none";
  const t = cp.spawnSync("schtasks", ["/query", "/tn", TASK_NAME], { windowsHide: true, stdio: "ignore" });
  if (t.status === 0) return "schtasks";
  const r = cp.spawnSync("reg", ["query", RUN_REG_KEY, "/v", RUN_REG_NAME], { windowsHide: true, encoding: "utf8" });
  if (r.status === 0 && /musewe-daemon/i.test(r.stdout || "")) return "registry";
  return "none";
}

function startDaemonPersistent(installDir, nodeExe, autoStartMode) {
  if (process.platform === "win32" && autoStartMode === "schtasks") {
    const r = cp.spawnSync("schtasks", ["/run", "/tn", TASK_NAME], { windowsHide: true, encoding: "utf8" });
    if (r.status === 0) return;
  }
  const windows = process.platform === "win32";
  const args = windows ? ["//B", "//Nologo", path.join(installDir, "scripts", "run-daemon.vbs")]
    : [path.join(installDir, "daemon.mjs")];
  const child = cp.spawn(windows ? "wscript.exe" : nodeExe, args, {
    cwd: installDir, detached: true, stdio: "ignore", windowsHide: true
  });
  child.unref();
}

async function cmdInstall(skipMuseCheck = false) {
  const installDir = defaultInstallDir();
  const sameDir = path.resolve(__dirname).toLowerCase() === path.resolve(installDir).toLowerCase();
  const nodeExe = process.execPath;

  console.log(`[musewe] 正在安装 MuseWE v${VERSION}（独立于 Codex 版，不会覆盖或影响原版）...`);
  const museInfo = skipMuseCheck ? null : await queryMuseTarget({ launch: false });
  await stopExistingDaemon();

  if (!sameDir) {
    copyMuseRuntime(__dirname, installDir);
    console.log(`[musewe] 已部署程序文件到：${installDir}`);
  }

  const autoStartMode = registerAutoStart(installDir, nodeExe);
  console.log(`[musewe] 已注册开机静默守护（模式：${autoStartMode}，无需管理员权限，无黑框）。`);

  startDaemonPersistent(installDir, nodeExe, autoStartMode);
  let health = null;
  for (let i = 0; i < 25; i++) {
    health = await fetchJson(`http://127.0.0.1:${MUSE_PORT}/health`, 800);
    if (health?.ok && health.app === "musewe") break;
    await new Promise(r => setTimeout(r, 250));
  }
  if (!health?.ok) {
    throw new Error("MuseWE 后台守护启动超时，请检查 %APPDATA%\\MuseWE\\daemon.log");
  }

  const status = await fetchJson(`http://127.0.0.1:${MUSE_PORT}/status`, 2000);
  console.log(JSON.stringify({
    ok: true,
    version: VERSION,
    installDir,
    daemonPid: health.pid,
    autoStartMode: getAutoStartMode(),
    museAppId: museInfo?.appId || null,
    museVersion: museInfo?.version || null,
    museRunningPid: museInfo?.pid || 0,
    attached: Boolean(status?.attached),
    wallpaperCount: status?.wallpaperCount ?? 0
  }, null, 2));

  console.log("\n安装完成！打开 Meta Muse 后壁纸覆盖层会自动挂载（若 Muse 已打开，无需重启即可生效）。");
}

async function cmdUninstall(purge = false) {
  console.log("[musewe] 正在卸载 MuseWE 守护并移除壁纸覆盖层（不会关闭 Muse 或影响 Codex 版）...");
  await stopExistingDaemon();
  removeAutoStart();
  const dataDir = resolveDataDir();
  if (purge && fs.existsSync(dataDir)) {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
  console.log(JSON.stringify({
    ok: true,
    autoStartMode: getAutoStartMode(),
    configPreserved: !purge,
    dataDir
  }, null, 2));
  console.log("\n已停止 MuseWE 守护并清理开机自启。");
}

async function cmdStatus() {
  const status = await fetchJson(`http://127.0.0.1:${MUSE_PORT}/status`, 1500);
  const museInfo = await queryMuseTarget({ launch: false }).catch(err => ({ error: err.message }));
  const store = new Store();
  const media = new MediaService(store);
  const list = status?.attached ? null : await media.list(false).catch(() => ({ items: [] }));
  console.log(JSON.stringify({
    ok: Boolean(status?.ok),
    version: VERSION,
    installDir: defaultInstallDir(),
    installedOnDisk: fs.existsSync(path.join(defaultInstallDir(), "bin", "MuseWE.exe")),
    autoStartMode: getAutoStartMode(),
    museAppId: museInfo?.appId || null,
    museVersion: museInfo?.version || null,
    musePid: museInfo?.pid || 0,
    museError: museInfo?.error || null,
    daemonRunning: Boolean(status?.ok),
    daemon: status || null,
    wallpaperCount: status?.attached ? status.wallpaperCount : (list?.items?.length ?? 0)
  }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const sub = (process.argv[2] || "status").toLowerCase();
  if (sub === "install") {
    cmdInstall(process.argv.includes("--skip-muse-check")).catch(err => {
      console.error("[musewe] 安装失败:", err.message || err);
      process.exit(1);
    });
  } else if (sub === "uninstall") {
    cmdUninstall(process.argv.includes("--purge")).catch(err => {
      console.error("[musewe] 卸载失败:", err.message || err);
      process.exit(1);
    });
  } else {
    cmdStatus().catch(err => {
      console.error("[musewe] 状态检查失败:", err.message || err);
      process.exit(1);
    });
  }
}
