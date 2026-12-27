# 把 Mote 打包成 Windows 程序

第一版 Windows 便携包把三样东西放进同一个文件夹：

```text
Mote/
├─ Mote.exe                 双击的启动程序（原生 Windows 托盘程序）
├─ 使用说明.txt             给使用者看的快速说明
├─ assets/
│  └─ mote.ico              托盘与程序图标
├─ runtime/
│  └─ node.exe             随包附带的 Node.js 运行时
└─ resources/
   └─ app/                  原项目中运行需要的文件：server、public、sdk、docs
```

用户不需要安装 Node.js，也不需要打开终端。整个文件夹是「便携版」：可以复制、放到 U 盘、发给另一台 Windows 10/11 64 位电脑。必须先完整解压，再双击 `Mote.exe`；`Mote.exe` 不能脱离旁边的 `runtime` 和 `resources` 单独运行。

便携版包含工作台的全部动画功能：16 个可编辑的示例动画、8 种运动方式（`drift` / `wave` / `orbit` / `pulse` / `ripple` / `spiral` / `rain` / `bloom`）、4 种粒子形状（`dot` / `square` / `diamond` / `star`）、画幅预设、撤销 / 重做、PNG 与 WebM 视频导出、场景 JSON 导入导出，以及自定义字体上传（TTF / OTF / WOFF / WOFF2，默认 5 MB 上限）。`Embed` 中的约 28 KB 嵌入式渲染器也带 6 个离线示例；它不需要服务，但字体文件需要由宿主网页自行提供。

> 这是便携程序，不是安装器。它不会写入 `Program Files`，不会创建开机启动项，也没有购买代码签名证书。首次运行可能出现 Windows SmartScreen 提示：“更多信息 → 仍要运行”。如果要分发给不熟悉电脑的使用者，下一阶段应使用代码签名证书，并可用 Inno Setup 或 WiX 做安装器。

## 启动程序做什么

`Mote.exe` 是一个 C# WinForms 托盘程序，由 Windows 自带的 .NET Framework 4.8 的 `csc.exe` 编译。源码在 `packaging/launcher/MoteLauncher.cs`。

1. 用命名互斥量确保只运行一个 Mote 启动器实例。
2. 检查 `127.0.0.1:4317` 上是否已经有 Mote 服务；如果有，直接打开工作台，不重复启动。
3. 生成一个只存在于本次启动内存中的随机关闭令牌。
4. 用隐藏窗口启动 `runtime/node.exe resources/app/server/main.mjs`；传入：
   - `MOTE_HOST=127.0.0.1`
   - `MOTE_PORT`（默认 4317）
   - `MOTE_DATA_DIR=%LOCALAPPDATA%\Mote\data`
   - `MOTE_SHUTDOWN_TOKEN=<随机令牌>`
5. 等待 `/api/v1/health` 通过后，用默认浏览器打开 `/studio`。
6. 在任务栏通知区域显示 Mote 图标；服务保持后台运行。
7. 退出时调用带令牌的 `POST /api/v1/shutdown`，让 Node 完成响应、关闭 HTTP 服务并退出；若 5 秒内没有退出，才强制结束子进程。

服务日志（包括 Node 的 stdout/stderr）追加到 `%LOCALAPPDATA%\Mote\logs\mote.log`，超过 2 MB 自动换名成 `mote.log.old`。

### 托盘图标隐藏

托盘右键菜单包含“隐藏托盘图标（服务继续运行）”。隐藏后 `NotifyIcon.Visible = false`，但进程和服务都还在。

要恢复，用户再次双击 `Mote.exe`。第二个启动器发现互斥量已存在，会设置命名事件 `Local\MoteShowTray`；第一个启动器的 WinForms 定时器每 350 ms 检查该事件，恢复图标，同时第二个实例打开浏览器。

命令行参数：

| 参数 | 行为 |
| --- | --- |
| `--start-hidden` | 显示托盘图标后立刻隐藏，仍按默认打开浏览器 |
| `--no-browser` | 不打开浏览器，仍显示托盘图标 |
| `--silent` | 完全静默：不打开浏览器、不创建托盘图标、不弹通知；服务在后台运行 |
| `--self-test` | 启动内置服务、检查页面、优雅退出并返回退出码（构建和诊断用） |

`--silent` 启动时不会创建 `NotifyIcon`，所以不会出现托盘图标“闪一下”或气球通知。用户再次双击普通的 `Mote.exe` 时，第二个实例设置 `Local\MoteShowTray` 事件；正在运行的静默启动器收到事件后才创建托盘图标并打开工作台。再次运行 `Mote.exe --silent` 本身则保持静默且不重复启动服务。

如果希望 Windows 登录后自动静默启动，可以由用户把 `Mote.exe --silent` 的快捷方式放进 `shell:startup` 文件夹。Mote 自己不会写入开机启动项或计划任务。

## 关于隐藏关闭通道

`MOTE_SHUTDOWN_TOKEN` 是启动器内部使用的秘密值，不会出现在工作台、API 文档或日志中。`server/routes/system.mjs` 只在它存在时注册 `POST /api/v1/shutdown`；必须用等长的 `X-Mote-Shutdown-Token` 请求头并通过 `timingSafeEqual` 比较，才会返回 `202` 并触发服务关闭。由终端 `npm start` 启动时没有这个环境变量，因此该地址不存在（`404`）。

如果服务是由终端 `npm start` 启动的，再双击 `Mote.exe` 只会打开工作台并退出启动器（因为不应也无法关闭别人启动的服务）。想用托盘退出功能，请先关掉终端里的服务，再从 `Mote.exe` 启动。

## 重新构建

前提：

- Windows 10/11 64 位。
- Node.js 22 或更新版本已经安装在构建机器上（用于取 `node.exe` 和运行源项目）。
- 系统存在 `%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe`（Windows 自带的 .NET Framework 4.x）。

在项目根目录执行：

```powershell
npm install
npm run build:embed
powershell -ExecutionPolicy Bypass -File .\scripts\build-windows.ps1
```

`npm install` 只用于开发时的 esbuild 打包器；如果 `sdk/embed/mote-embed.js` 和 `mote-embed.esm.js` 已经是最新构建（仓库中已包含），可以跳过前两行。运行 Mote 服务、使用嵌入库和运行打包后的 Mote.exe 都不需要第三方包。修改过 `public/engine` 或 `sdk/embed/src` 之后必须先运行 `npm run build:embed`，再打 Windows 包，否则便携包里的嵌入文件仍是旧版本。

如果你用的是 PowerShell 7：

```powershell
pwsh -File .\scripts\build-windows.ps1
```

脚本会：

1. 把 `server/`、`public/`、`sdk/`（含 `mote-embed.js`、`mote-embed.esm.js` 和 `examples/embedded-web.html`）、`docs/`、README 等放进 `dist/Mote-Windows-x64/Mote/resources/app/`。
2. 复制当前 `node.exe` 到 `runtime/node.exe`。
3. 用 `csc.exe` 编译 `packaging/launcher/MoteLauncher.cs` 为 `Mote.exe`，并把 `packaging/mote.ico` 嵌进 exe。
4. 用临时端口和临时数据目录运行 `Mote.exe --self-test`，实际确认内置 Node 能启动服务、`/studio`、`/sdk/mote.js` 和嵌入页能访问，然后发送关闭命令并确认进程优雅退出。
5. 用 `Compress-Archive` 生成 `dist/Mote-Windows-x64.zip`。

生成一个可以直接交给使用者的完整文件夹（便携版 + Embed + Source + 文档）可以再运行 `scripts/build-complete.ps1`，产物是 `dist/Mote-<package.json 版本>.zip`（当前为 `dist/Mote-0.2.0.zip`）。

可选开关：

```powershell
pwsh -File .\scripts\build-windows.ps1 -SkipSelfTest
pwsh -File .\scripts\build-windows.ps1 -NoZip
```

也可以单独从已审核的图标母版导出各尺寸（需要 Python + Pillow，仅开发者使用）：

```powershell
python .\packaging\make_icon.py
```

`packaging/mote-icon.svg` 是矢量母版，透明背景的 `packaging/mote-icon-master.png` 是它的 1024 px 渲染。脚本把母版导出为 256 px 预览 `packaging/mote-icon.png`、含 16/32/48/64/128/256 px 帧的 `packaging/mote.ico`，并把相同资源同步到 `public/favicon.svg`、`public/favicon.ico` 供工作台和浏览器使用。`Mote.exe` 及 `assets/mote.ico` 均由构建脚本重新读取这里的图标，所以更新图标后要重新构建便携包。

产物：

```text
dist/
├─ Mote-Windows-x64/
│  └─ Mote/
│     ├─ Mote.exe
│     ├─ 使用说明.txt
│     ├─ assets/mote.ico
│     ├─ runtime/node.exe
│     └─ resources/app/...
└─ Mote-Windows-x64.zip
```

`dist/` 是构建产物，已写入 `.gitignore`；源代码和打包脚本仍可重复生成它。ZIP 解压后是包含 `Mote.exe` 的一个 `Mote` 文件夹。

## 数据位置与迁移

便携版把用户数据放在：

```text
%LOCALAPPDATA%\Mote\data
```

而不是程序文件夹里。这样把程序移到其他目录、换新版本程序文件夹时，场景、图片和上传的字体都还在。程序会在数据目录里保存 `scenes.json`、`assets.json`、`assets/`、`fonts.json` 和 `fonts/`。卸载程序只需退出并删除程序文件夹；要彻底清除作品时再删除 `%LOCALAPPDATA%\Mote`。

如果启动器收到了环境变量 `MOTE_DATA_DIR`，会优先使用它（测试或高级用户）；`MOTE_LOG_DIR` 同理。默认启动不需要设置任何变量。

从终端 `npm start` 版本迁移到便携版时，两者默认的数据目录不同（源项目是根目录 `data/`，便携版是 `%LOCALAPPDATA%\Mote\data`）。先停止终端服务和已有的托盘启动器，再把旧 `data/` 里的 `scenes.json`、`assets.json`、`assets/` 复制到 `%LOCALAPPDATA%\Mote\data`；如果旧目录里有 `fonts.json` 和 `fonts/`，也一并复制，使用自定义字体的场景才能继续显示。ZIP 构建不会把源项目的 `data/` 打进去，因此不会把本机图片、场景和字体误发给别人。

## 为什么不是单个 EXE

这个版本采用「真正的原生启动器 + 同目录随附 Node 运行时和资源」。这比把 100 MB 的运行时塞进单文件更容易更新、更容易排查，也避免第三方打包器与 Node 26 的兼容风险。用户看到并双击的就是 `Mote.exe`；整个程序文件夹可以打包成一个 ZIP 传输。

要得到单文件安装向导，下一步可以使用带签名的安装器（Inno Setup / WiX），把这份便携目录整体安装到 `%LOCALAPPDATA%\Programs\Mote` 并创建开始菜单和桌面快捷方式。目前没有包含安装器或代码签名。

## 跨平台

- 这份 `Mote.exe` 是 **Windows x64** 程序；Node 的 Windows 可执行文件不能在 macOS 或 Linux 上运行。
- Mote 的网页代码、HTTP API 和浏览器 SDK 本身是跨平台的。在 macOS / Linux 上仍可按照根目录 [README.md](../README.md) 用 `npm start` 运行。
- 如果以后要 macOS 的 `.app` 或 Linux 的 AppImage，需要用对应平台的 Node 运行时重新封装启动器（例如 Electron、Tauri 或平台原生托盘外壳），不能复用这个 `Mote.exe`。

## 打包后的验证

构建脚本的自动自检覆盖“能启动、能访问、能优雅退出”。隐藏托盘图标后恢复的流程可以运行：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\test-packaged.ps1
```

它会用临时端口启动打包后的 `Mote.exe --no-browser --start-hidden`，等待内置服务通过健康检查、创建一个测试场景，再运行第二个 `Mote.exe --no-browser`，通过日志确认：

- 第一次启动时托盘图标被隐藏，服务保持健康；
- 第二次启动恢复了托盘图标；
- 全程只有一个内置服务进程（日志里只有一次 `Server process started`）。

测试结束后会结束测试进程、释放端口并清理 `.tmp/packaged-smoke`。这个脚本不测试真实点击托盘菜单和默认浏览器的界面打开行为；交付前仍建议手动确认：

`--silent` 模式运行同一脚本时加 `-Silent`：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\test-packaged.ps1 -Silent
```

它会确认启动日志是静默启动、没有经过“显示再隐藏托盘图标”的路径，并且第二次普通启动只恢复一次托盘图标、不启动第二个服务。

1. 双击 `Mote.exe`：浏览器是否自动打开工作台；托盘是否出现图标。
2. 保存一个场景，关闭 Mote 再启动，场景库是否还能看到它。
3. 右键托盘 →「隐藏托盘图标」；图标是否消失，已打开的嵌入页是否还在运动。
4. 再次双击 `Mote.exe`：图标是否恢复，是否打开工作台，且没有重复服务。
5. 右键托盘 →「退出 Mote」：托盘图标消失，`http://127.0.0.1:4317/api/v1/health` 不再能打开。
6. 用 ZIP 解压到另一个路径重复第 1 步。
