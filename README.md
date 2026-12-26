# MuseWE

为 Windows 桌面版 Muse 适配的壁纸插件。支持本地图片、视频、Wallpaper Engine 壁纸库和动态场景，可分别调整聊天区、任务列表和输入框背后的壁纸明暗。

## 从源码运行

使用 Windows 10 / 11 x64、Node.js 22 或更高版本、.NET Framework 4.8 和 WebView2 运行时。页面内模式面向 Microsoft Store 的 Muse 桌面版。

1. 下载仓库并解压，保留 `core`、`muse` 和 `LICENSE` 在同一级目录。
2. 双击 [muse/build.cmd](muse/build.cmd)。首次构建会从 NuGet 下载指定版本的 WebView2 SDK，校验后缓存。项目无需额外安装 npm 依赖。
3. 想先查看效果，可运行 [muse/preview.cmd](muse/preview.cmd) 打开独立预览。
4. 要安装桌面版插件，运行 [muse/install.cmd](muse/install.cmd)。安装器会复制文件到 `%LOCALAPPDATA%\Programs\MuseWE` 并注册登录时启动。
5. 运行 [muse/status.cmd](muse/status.cmd) 查看连接状态。已连接时可双击 [muse/start.cmd](muse/start.cmd) 打开壁纸设置。

## 选择显示方式

| 模式 | 用途 | 配置文件 |
| --- | --- | --- |
| 页面内模式 | 在 Muse 的页面下方播放壁纸，支持按区域淡化和浮层防透字 | `%APPDATA%\MuseWE\cdp\config.json` |
| 独立覆盖层 | 使用单独的透明窗口，支持独立预览 | `%APPDATA%\MuseWE\config.json` |

默认的页面内模式依赖可用的 Muse 本机页面调试连接。状态中 `mode` 为 `cdp` 且 `attached` 为 `true` 时已连接。未连接时仍可使用独立预览。仓库中的 `enable-muse-cdp.cmd` 和 `disable-muse-cdp.cmd` 会修改或移除 WebView2 策略，构建和安装不会自动执行它们。

在 **外观 → Muse 阅读与浮层** 中搜索“淡化”可找到三个滑杆。这里还可以开关搜索和菜单的防透字效果，以及页面切换时的旧画面隐藏。原生标题栏由 Muse 桌面窗口管理。

停止插件可运行 [muse/stop.cmd](muse/stop.cmd)。[muse/uninstall.cmd](muse/uninstall.cmd) 会移除自启动，默认保留个人配置。更多内容见 [使用说明](muse/README.md)。

## 本地开发与测试

从仓库根目录打开 PowerShell，依次运行以下命令。

```powershell
npm.cmd run build
npm.cmd test
npm.cmd run test:browser
```

有 SDK 缓存时可以使用 `npm.cmd run build -- -Offline`。浏览器测试使用临时配置和测试数据，需要本机安装 Chrome 或 Edge。原生窗口测试可在 Windows 图形桌面中单独运行 `npm.cmd run test:windows`。

`muse/` 包含 Windows 宿主、页面样式、安装脚本和测试。`core/` 包含项目所需的共享播放器、壁纸库和页面通信模块。构建产物位于 `muse/bin/`，缓存位于 `muse/.build/`，均不纳入版本控制。

## 来源与许可

本项目基于 [codexwe-wallpaper](https://github.com/Lumos0315/codexwe-wallpaper) 的共享模块开发，保留原有 [MIT 许可证](LICENSE) 和 [WebWallGL 许可声明](core/payload/vendor/LICENSE.webwallgl.txt)。个人壁纸库、收藏和运行配置均保存在本机。
