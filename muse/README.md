# MuseWE · Windows Meta Muse 壁纸插件

> [!NOTE]
> **本目录为 Meta Muse Windows 桌面版的独立适配，与仓库根目录的原版 Codex 壁纸插件完全隔离。**
> - 不修改或覆盖根目录的原版 Codex 代码、守护进程（端口 `43318`）、配置目录（`%APPDATA%\Codex\codexwe`）或安装目录（`%LOCALAPPDATA%\Programs\codexwe-wallpaper`）。
> - MuseWE 有两种模式，均保留 Microsoft Store 版 Muse 的程序文件和窗口控件。默认的**页面内模式**通过已有的本机页面调试连接在 Muse 页面里运行播放器和样式。**独立覆盖层**使用单独的透明窗口，供本地预览或启动时指定 `--overlay` 使用。

---

## 页面内模式

已连接时，运行 `start.cmd` 或点击挂件打开 **MuseWE 壁纸引擎**。从 1.1.0 开始，顶部显示“页面内模式”和版本号，“关于”页显示实际配置目录。若 `status.cmd` 返回 `mode: cdp` 且 `attached: true`，使用的是页面内模式。独立预览使用另一套界面和配置。

在**外观 → Muse 阅读与浮层**中调整以下各项。搜索“淡化”可直接找到前三项。隐藏壁纸或关掉“界面毛玻璃”后，这些效果会一起退出。

| 控件 | 初始值 | 范围与用途 |
| --- | --- | --- |
| 聊天区淡化 | 0.40 | 仅为聊天正文衬底，0 关闭 |
| 任务区淡化 | 0.46 | 作用于右侧滚动列表和列表上沿，避开虚拟形象 |
| 输入区淡化 | 0.52 | 为输入框和占位提示衬底，0 关闭 |
| 浮层防透字 | 开 | 为搜索、最近访问和菜单提供整块背板。沿用重叠雾化，低性能或无模糊时加深遮挡。关掉后按浮层基础值显示 |
| 切页防叠字 | 开 | 对已退出的面板和 Muse 命名的旧页快照即时隐藏。页面加载和壁纸切换仍由各自的播放器或应用管理 |

局部淡化会根据 Muse 深色或浅色主题切换底色。原来的面板、对话区背板、气泡、模糊和浮层数值可独立调整。旧配置缺少新字段时，初始值只在内存中补充，首次打开不会改写配置。顶部含窗口按钮的原生标题栏位于网页区域外，保留原色以供拖动及操作。

| 配置 | 位置 |
| --- | --- |
| 页面内模式 | `%APPDATA%\MuseWE\cdp\config.json` |
| 独立覆盖层与预览 | `%APPDATA%\MuseWE\config.json` |

首次创建页面内配置时，会从独立覆盖层导入兼容的壁纸选择、收藏和自选目录等。已有配置分别保存，覆盖层的 `centerFade`、`bottomFade` 与上表三项局部淡化互不覆盖。

## 独立覆盖层与预览

- **原生独立透明覆盖层（`MuseWE.exe`）**：
  - 基于 WPF `WebView2CompositionControl` 与 Win32 DWM 物理像素定位，自动跟随 Muse 窗口移动、缩放、最小化与恢复；
  - 始终保持在 Muse 窗口正上方但不设为全局置顶，避免遮挡其他前台应用；
  - 默认鼠标穿透，仅在悬停/拖动顶部挂件或打开设置面板/右键菜单时临时接收输入，关闭面板立即交还焦点给 Muse；
  - 仅通过父子进程私有 stdio 通道与 WebView2 只读文件句柄传递本地壁纸，不开调试端口、不暴露本地绝对路径给渲染器。
- **完整壁纸播放与区域淡化**：
  - 内置“星潮”动态壁纸，自动扫描本机 Steam Wallpaper Engine 创意工坊（`431960`）、`myprojects`、`defaultprojects`、额外目录及自选本地图片/视频；
  - 支持 Scene 场景（WebWallGL 实时渲染及预览图自动降级）、Video 视频、Image 图片、Web 网页及每张壁纸的自定义属性；
  - 支持「壁纸浓度」、「正文区淡化（`centerFade`）」、「输入区淡化（`bottomFade`）」、「柔焦」、压暗/提亮蒙层与 7 项画面滤镜；拖动画面滑块时面板自动淡出方便实时预览。
- **挂件与快捷控制**：
  - 复用顶部垂绳挂件（点击或下拉打开设置、左右拖动保存位置、滚轮切壁纸、摸头反馈、闲置动作、右键快捷菜单、自选图片与恢复默认）；
  - 仅在 Muse 窗口获得焦点时动态注册快捷键，失焦自动注销：
    - `Ctrl+Alt+W`：打开 / 关闭壁纸设置
    - `Ctrl+Alt+Q`：快捷壁纸切换条
    - `Ctrl+Alt+[` / `Ctrl+Alt+]`：上一张 / 下一张壁纸
    - `Ctrl+Alt+H`：一键隐藏 / 恢复壁纸与挂件

---

## 快速使用

### 环境要求
- Windows 10 / 11（x64）
- Microsoft Store 版 **Meta Muse**（`Facebook.Muse`）
- **Node.js 22+**
- 系统内置 **Microsoft Edge WebView2 运行时**（Windows 11 默认自带）

### 常用入口（均位于 `muse/` 目录）

首次从源码运行，请先执行 `build.cmd`。第一次构建会从 NuGet 下载并校验 WebView2 SDK。已有缓存时，可执行 `build.cmd -Offline`。

| 操作 | 入口 | 说明 |
| :--- | :--- | :--- |
| 一键安装并开启静默守护 | `muse\install.cmd` | 部署到 `%LOCALAPPDATA%\Programs\MuseWE`，注册独立开机任务 `MuseWEDaemon`（端口 `43328`） |
| 启动 / 连接或唤起设置 | `muse\start.cmd` | 已连接时可直接打开设置面板。页面内模式需要已可用的 Muse 本机调试连接 |
| 停止守护并移除壁纸 | `muse\stop.cmd` | 移除页面内插件或覆盖层，保留 Muse 窗口 |
| 查看运行与壁纸库状态 | `muse\status.cmd` | 检查安装状态、守护状态、Muse 连接与壁纸数量 |
| 独立预览模式 | `muse\preview.cmd` | 无需 Meta Muse，打开本地预览窗口体验壁纸与设置面板 |
| 卸载并清理开机自启 | `muse\uninstall.cmd` | 默认保留 `%APPDATA%\MuseWE` 下的个人配置 |
| 编译与打包 | `muse\build.cmd` | 调用 .NET Framework 4.8 `csc.exe` 编译 `bin\MuseWE.exe` 并运行 `bundle.mjs` |

---

## 数据、端口与隔离说明

| 项目 | 原版 Codex | MuseWE 独立版 |
| :--- | :--- | :--- |
| 配置与日志目录 | `%APPDATA%\Codex\codexwe` | `%APPDATA%\MuseWE` |
| 安装目录 | `%LOCALAPPDATA%\Programs\codexwe-wallpaper` | `%LOCALAPPDATA%\Programs\MuseWE` |
| 本地控制端口 | `127.0.0.1:43318` | `127.0.0.1:43328` |
| 开机自启任务 | `CodexWeDaemon` | `MuseWEDaemon` |
| 显示方式 | Codex 页面内 | Muse 页面内或独立覆盖窗口 |

---

## 测试与验证

```powershell
# 1. Muse 离线单元测试（配置、媒体库、守护状态机、安装打包、PS1 编码语法）
node --test muse/tests/offline.test.mjs muse/tests/page.test.mjs

# 页面内模式会使用临时浏览器配置和虚构页面测试淡化、浮层、切页、设置搜索与退出
node muse/tests/page-browser.mjs

# 2. Muse 真实 Chromium 浏览器全流程 E2E 验收（播放器、挂件、淡化、搜索、收藏、切换、设置持久化）
node muse/tests/browser.mjs

# 3. Muse 原生 WPF + WebView2 窗口测试（需在 Windows 桌面会话运行）
node muse/tests/windows.mjs
```
