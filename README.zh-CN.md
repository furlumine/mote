# Mote · 光尘渲染服务

[English README →](README.md)

Mote 是一个本地文字与图片粒子渲染程序。它有同一套引擎的两个形态：带工作台和场景库的**本地渲染服务**，以及可以直接复制进其他网页程序的 **约 28 KB 单文件嵌入式渲染器**。

![Mote 粒子工作台，画布中是一颗由粉橙色粒子组成的心形](docs/screenshots/studio.png)

当前版本是 **v0.2.0**，效果是粒子（`particles`）。它支持：

- 文字粒子：换行、中文、衬线 / 现代 / 等宽字体，以及上传后长期保存的自定义字体（TTF、OTF、WOFF、WOFF2）。
- 图片粒子：上传 PNG、JPG、WebP、GIF；透明 PNG 会得到干净的轮廓。
- 运动：8 种可随时切换的动画方式（漂浮、波浪、环绕、呼吸、涟漪、螺旋、雨落、绽放）和 4 种粒子形状（圆点、方块、菱形、星形）；粒子数量、速度、运动幅度、大小、光晕都可继续编辑。
- 颜色：渐变、单色、图片原始颜色；渐变角度、快速配色预设。
- 背景：透明、墨黑、宣纸或自定义颜色。
- 工作台：实时预览、16 个可直接载入再修改的示例动画、暂停播放、重新播散、撤销 / 重做、画幅预设、导出 PNG 与 WebM 视频、场景 JSON 导入导出、场景库。
- 独立嵌入页、浏览器 SDK、完整 HTTP API。
- 嵌入式渲染器：一个 `mote-embed.js` 文件，无需运行服务、iframe 或端口。
- 场景、图片和自定义字体保存在本机的 `data/` 文件夹，重启服务后仍然存在。

---

## 1. 五分钟开始

### 如果不想用终端：Windows 便携版

已经构建好的 Windows 程序包在 `dist/Mote-Windows-x64.zip`。把它**完整解压**后双击 `Mote.exe`，就会在后台启动服务并自动打开工作台，不需要安装 Node.js，也不需要输入命令。使用说明见压缩包内的 `使用说明.txt`；打包方法和重新构建步骤见 [打包说明](docs/packaging.md)。

托盘图标可以右键选择「隐藏托盘图标（服务继续运行）」；再次双击 `Mote.exe` 会恢复图标并打开工作台。希望完全安静地启动时，给快捷方式加 `--silent`：不打开浏览器、不显示托盘图标、不弹通知，服务仍在后台运行；再双击普通 `Mote.exe` 就能恢复图标并打开工作台。

下面的命令适合在 macOS、Linux 上运行，或者用于开发源项目。

### 需要什么

- Node.js 22 或更新版本（这个项目在 Node.js 26 上开发和验证）。
- 一个现代浏览器（Chrome、Edge、Firefox）。
- **运行服务、测试和直接使用嵌入库都不需要运行 `npm install`**。只有重新生成嵌入式文件时需要 `npm install`（`esbuild` 只是开发依赖）。

### 启动

在这个项目文件夹打开终端，然后运行：

```powershell
npm start
```

看到类似下面的文字就表示启动成功：

```text
MOTE · 光尘渲染服务已启动

工作台     http://127.0.0.1:4317/studio
接口状态   http://127.0.0.1:4317/api/v1/health
```

用浏览器打开 **http://127.0.0.1:4317/studio**。停止服务时回到终端按 `Ctrl+C`。

### 做出第一个场景

1. 想快速开始，点「示例动画」，选一张卡片载入；再在左侧「内容」改文字，或切到「图片」上传一张图片。
2. 在「内容」里选择字体（也可以上传自己的字体文件），在「粒子与运动」里选择动画方式并拖动滑杆，或选一个「快速配色」。
3. 在右侧画布看效果；「重新播散」会换一组随机运动。
4. 点击右上角 **保存场景**。
5. 点击 **嵌入此场景**，复制 iframe 代码，或者只复制嵌入地址。

保存后，浏览器地址会变成 `/studio?scene=sc_…`。下次打开这个地址就能继续编辑；顶部「场景库」可以查看、打开和删除已保存的场景。

> 如果修改了场景但没有再次保存，嵌入地址仍然有效，只是显示上一次保存的版本。点击保存后才会更新。

---

## 2. 把 Mote 放进其他程序

现在有两种方式：

1. **真嵌入**：把 `mote-embed.js` 复制进你的网页程序，渲染器就在程序里面，不需要运行 Mote 服务。
2. **服务提供画布**：启动 Mote，让其他程序调用 HTTP API，并把 `/embed/sc_…` 地址交给 iframe 或 WebView。

### 方式一：直接嵌入网页程序（不需要运行 Mote 服务）

把 [mote-embed.js](sdk/embed/mote-embed.js)（约 28 KB，单文件、无依赖）复制进程序的网页资源，然后：

```html
<div id="art"></div>
<script src="./mote-embed.js"></script>
<script>
  const view = MoteEmbed.mount("#art", {
    source: { kind: "text", text: "Make it move.", font: "serif" },
    effect: { motion: "wave", count: 3200, speed: 0.45, chaos: 0.55 },
    colors: { mode: "gradient", from: "#c6ff5e", to: "#ff8066" },
    canvas: { width: 1200, height: 600, background: "#080b11" }
  }, {
    aspectRatio: "2 / 1",
    borderRadius: "18px"
  });
  view.ready.catch((error) => console.error(error));
</script>
```

图片用 `source: { kind: "image", src: "images/logo.png" }`；自定义字体用 `source: { kind: "text", text: "…", fontSrc: "fonts/my-font.woff2" }`。`effect.motion` 可选 `drift`、`wave`、`orbit`、`pulse`、`ripple`、`spiral`、`rain`、`bloom`，`effect.shape` 可选 `dot`、`square`、`diamond`、`star`。`setScene()` 可以不用刷新页面就换内容，`pause()`、`play()`、`replay()`、`exportPng()`、`destroy()` 都在返回的 `view` 上。

可以直接双击 [sdk/examples/embedded-web.html](sdk/examples/embedded-web.html) 查看完整离线示例。详细说明见 **[嵌入式渲染指南](docs/embedding.md)**。

![Mote 无需服务的嵌入式示例](docs/screenshots/embedded.png)

这个方式适合网站、Electron/Tauri 的页面部分，以及带 WebView 的桌面程序。它仍然需要宿主程序能显示网页（浏览器/WebView），但**不需要 Mote 服务、端口或手动启动任何东西**。

### 方式二：由 Mote 服务提供画布

其他程序只需要具备两种能力：

1. **能发送 HTTP 请求**：几乎每种语言和平台都能做到。
2. **能显示网页**：网页用 `iframe`，桌面程序用内置浏览器（WebView），手机应用用 WebView。

在这个方式里，应用不需要包含粒子算法，只需要向 Mote 提交设置，再显示它返回的页面。

```text
你的应用
  │  1. POST /api/v1/scenes  { 文字或图片、粒子、颜色 }
  ▼
Mote 服务（默认只运行在这台电脑）
  │  2. 保存场景，返回 { id, embedUrl }
  ▼
你的应用
  │  3. <iframe src="embedUrl"> 或 WebView.open(embedUrl)
  ▼
嵌入页面 ──使用──▶ 公共渲染引擎 ──▶ Canvas 动画
```

### 最直接的方式：iframe

保存一个场景后，把这样的代码放进网页：

```html
<iframe
  src="http://127.0.0.1:4317/embed/sc_你的场景编号"
  title="Mote 粒子动画"
  loading="lazy"
  style="width: 100%; aspect-ratio: 1200 / 600; border: 0; border-radius: 18px"
></iframe>
```

工作台的「嵌入此场景」会自动生成完整的代码，并已填好当前场景的尺寸。

### 浏览器 SDK

```html
<div id="my-canvas"></div>
<script src="http://127.0.0.1:4317/sdk/mote.js"></script>
<script>
  (async () => {
    const ORIGIN = "http://127.0.0.1:4317";

    const scene = await Mote.createScene(
      {
        source: { kind: "text", text: "Hello, light." },
        colors: { mode: "gradient", from: "#57efd0", to: "#7a84ff" },
        effect: { count: 3200 },
      },
      { origin: ORIGIN },
    );

    Mote.mount("#my-canvas", scene.embedUrl, {
      aspectRatio: `${scene.canvas.width} / ${scene.canvas.height}`,
      borderRadius: "18px",
    });
  })();
</script>
```

项目里有一个可以直接打开的完整网页示例：

```text
http://127.0.0.1:4317/examples/minimal-web.html
```

它演示了创建场景、挂载 iframe，以及不刷新页面就更新文字。源码在 [sdk/examples/minimal-web.html](sdk/examples/minimal-web.html)。

### 任何语言：直接调用 HTTP

```powershell
$sceneJson = @'
{"source":{"kind":"text","text":"Hello"}}
'@
$sceneJson | curl.exe -X POST http://127.0.0.1:4317/api/v1/scenes `
  -H "Content-Type: application/json" --data-binary "@-"
```

（`@'` 到 `'@` 之间是 PowerShell 的“here-string”，里面的 JSON 原样保留，不需要处理引号转义；管道把它直接交给 `curl.exe`。也可以直接运行下面的 Node.js 示例。）

返回结果里会有一个 `scene.embedUrl`。把该地址交给网页的 iframe 或桌面程序的 WebView 即可。也可以用 Node.js 直接运行示例：

```powershell
node sdk/examples/create-scene.mjs
```

更完整的做法见 **[接入指南](docs/integrating.md)**；每个接口的字段和返回值见 **[API 参考](docs/api.md)**。

### 什么情况下还不兼容？

- 如果你的程序**完全不能联网，也不能显示网页**，v0.2 无法直接在它里面显示动画。
- v0.2 还没有「服务端直接输出动画视频 / GIF 流」的接口。工作台可以手动导出 PNG 静帧，或把动画录成 WebM 视频（3 / 5 / 8 秒，30 fps，透明背景会铺成墨黑）。
- 默认只监听本机 `127.0.0.1`。别的电脑或手机不能直接访问；需要改监听地址并自行处理网络、安全和防火墙。
- 如果程序里显示的是某个托管网页（例如在线文档），它通常不能嵌入 `127.0.0.1` 的本地页面。

---

## 3. 工作台里有什么

| 区域 | 可调内容 |
| --- | --- |
| 内容 | 文字 / 图片切换；最多 240 个字符；内置三种字体，或上传并在下拉框中选择自定义字体；上传、更换图片 |
| 粒子与运动 | 动画方式（漂浮 / 波浪 / 环绕 / 呼吸 / 涟漪 / 螺旋 / 雨落 / 绽放）；粒子形状（圆点 / 方块 / 菱形 / 星形）；粒子数量 600–8,000；速度；运动幅度；大小；光晕；画幅预设（横版 1200×600 / 经典 1000×750 / 方图 900×900 / 竖版 540×960） |
| 色彩 | 图片「原图」、两色渐变、单色；渐变角度；5 组配色预设 |
| 背景 | 透明、墨黑、宣纸、自定义颜色 |
| 画布工具条 | 暂停 / 继续、重新播散、粒子数量、分辨率、导出 PNG、导出视频 |
| 右上角 | 撤销 / 重做、保存场景、嵌入此场景、示例动画、场景库、接入说明 |

### 示例动画与自定义字体

- 「示例动画」里有 16 张卡片，覆盖全部 8 种运动方式。点一张卡片会把完整的示例载入工作台，你可以继续改标题、文字、运动方式、形状、颜色、字体等每个字段。
- 载入示例后点「保存场景」会**新建**一个场景，不会覆盖原场景；只有通过「场景库」打开的已保存场景，再次保存才会更新它。
- 自定义字体支持 TTF、OTF、WOFF、WOFF2，默认单个文件最大 **5 MB**。上传后字体保存在本机 `data/`，会出现在字体下拉框中；保存场景后重新打开，仍会使用同一个字体。
- 插入到其他网页的嵌入库使用 `source.fontSrc` 指向你的字体文件地址；这时字体文件由你的网页自己提供。

### 图片的小提示

- 支持 PNG、JPG、WebP、GIF，每张最多 **8 MB**。SVG 不接受。
- **透明背景的 PNG** 最容易得到清楚的物体轮廓，例如透明背景的 logo、图标、贴纸。
- 普通照片没有透明区域，粒子会覆盖整张图片，轮廓是图片本身的矩形；v0.1 不会自动抠图。
- 上传图片后会自动选择「原图」取色。你也可以改回渐变或单色，保留原图的明暗分布但换成新颜色。
- 文字没有「原始颜色」，所以文字场景的「原图」选项不可用；文字请用渐变或单色。

### 导出的 PNG

点击画布右下角 **导出 PNG**，文件会进入浏览器的下载文件夹。它导出当前画面，尺寸为场景画布尺寸（默认 1200 × 600）。如果背景选了「透明」，PNG 也保留透明通道。

点击 **导出视频**，选择 3 / 5 / 8 秒后开始录制。录制按实时进行，结果是一个 WebM 视频（30 fps，优先 VP9，回退 VP8），同样进入下载文件夹。透明背景的视频会铺成墨黑。录制期间不能关闭对话框；需要支持 `MediaRecorder` 和 `captureStream()` 的浏览器。

### 场景 JSON 导入与导出

「场景库」里有 **导出当前场景** 和 **导入 JSON**。导出的文件包含完整的规范化场景（标题、内容、效果、颜色、画布、种子），可以带到另一台电脑再导入。导入时如果引用了本机没有的图片或自定义字体，会提示无法导入；文字场景的「原图」取色会自动回退为渐变。

---

## 4. 配置

不需要配置也能用。要改端口或其他设置，请把 `.env.example` 复制为 `.env`，修改需要的行，然后重新启动。

```powershell
Copy-Item .env.example .env
```

| 设置 | 默认值 | 用途 |
| --- | --- | --- |
| `MOTE_PORT` | `4317` | 服务端口；也可以使用 `PORT` 环境变量 |
| `MOTE_HOST` | `127.0.0.1` | 监听地址；默认只有本机能访问 |
| `MOTE_DATA_DIR` | `./data` | 场景、图片和字体的位置 |
| `MOTE_MAX_IMAGE_MB` | `8` | 单张图片的大小上限（最高 100） |
| `MOTE_MAX_FONT_MB` | `5` | 单个自定义字体文件的大小上限（最高 20） |
| `MOTE_CORS_ORIGIN` | `*` | 允许哪些网页跨域调用 API；可填 `*` 或一个具体来源 |
| `MOTE_PUBLIC_BASE_URL` | 空 | 经过反向代理或使用其他域名时，返回的 `embedUrl` 使用这个前缀 |

例如把端口改成 5000：编辑 `.env`，写入 `MOTE_PORT=5000`，重启后打开 `http://127.0.0.1:5000/studio`。SDK 示例里的 `origin` 或 `MOTE_ORIGIN` 也要一起改。

---

## 5. 数据、备份与安全

运行时数据都在 `data/`：

```text
data/
  scenes.json       已保存的场景
  assets.json       已上传图片的记录
  assets/           图片原文件
  fonts.json        已上传字体的记录
  fonts/            自定义字体原文件
```

要备份，先停止服务，再复制整个 `data/` 文件夹。v0.1 删除场景后不会马上清理没有被任何场景使用的旧图片；这不影响使用，只是 `data/assets/` 可能留着不再引用的图片。

Mote v0.1 是**本机单用户工具**：

- 没有登录、没有权限系统、没有密码；不要直接把它开放到互联网。
- 服务只接受 PNG / JPEG / WebP / GIF 图片，以及 TTF / OTF / WOFF / WOFF2 字体；会检查文件头是否与声明的类型一致。不接受 SVG 或其他可执行内容。
- 用户文字只按纯文本处理，不会被当作 HTML 执行。
- 请求内容有大小限制：JSON 默认 64 KB，场景默认最多保存 1,000 个。
- 如果要把服务运行在其他电脑或反向代理后面，请自行增加身份验证、HTTPS 和访问控制。

---

## 6. 项目结构与文档

```text
.
├─ server/                     Node.js 服务：路由、校验、文件存储
├─ public/
│  ├─ studio/                  可视化工作台
│  ├─ embed/                   被其他应用嵌入的简洁播放页
│  └─ engine/                  与界面无关的渲染引擎、取样、配色、粒子效果
├─ sdk/
│  ├─ browser/mote.js          浏览器 SDK（全局 Mote）
│  ├─ embed/                   单文件嵌入式渲染器（mote-embed.js / .esm.js）及源码
│  └─ examples/                最小服务示例、离线嵌入示例、Node.js 示例
├─ packaging/                  Windows 图标与启动器源码
├─ scripts/                    嵌入库构建、Windows 打包、打包验证脚本
├─ dist/                       Windows 便携包（构建产物，已被 Git 忽略）
├─ tests/                      node:test 接口/引擎测试、真实浏览器烟雾测试
├─ docs/                       架构、API、接入指南和截图
├─ data/                       运行时生成，已被 Git 忽略
├─ .env.example                可选配置示例
└─ package.json               启动与测试命令
```

继续阅读：

- [架构说明](docs/architecture.md)：为什么把服务端、引擎和界面分开，以及以后怎样加效果。
- [HTTP API 参考](docs/api.md)：字段范围、默认值、所有接口、错误码、嵌入页消息协议。
- [接入指南](docs/integrating.md)：iframe、SDK、Python、桌面 WebView、图片上传和常见问题。
- [嵌入式渲染指南](docs/embedding.md)：无需运行服务的单文件嵌入方式、API 和限制。
- [打包说明](docs/packaging.md)：Windows 便携包、托盘隐藏、静默启动和重新构建。

---

## 7. 测试与检查

```powershell
npm test
npm run test:browser
powershell -ExecutionPolicy Bypass -File .\scripts\test-packaged.ps1
```

- `npm test` 运行接口、场景与运动校验、字体上传与引用、示例动画、随机种子、取样、配色和粒子效果的自动测试，不需要浏览器。
- `npm run test:browser` 会临时启动一份服务和一套临时数据，用无头 Edge/Chrome 实际操作工作台、载入示例并修改运动方式与颜色、上传并重新打开自定义字体、上传透明 PNG、保存场景、导出 PNG、打开嵌入页、运行 SDK 示例、检查场景库，以及打开**脱离服务的本地嵌入式示例**、切换示例并验证它没有发出任何 API 请求。它不会改动你的 `data/`。测试截图写入 `.artifacts/browser/`。找不到 Edge 或 Chrome 时会提示并跳过。
- `scripts/test-packaged.ps1` 需要先生成 Windows 便携包；它验证打包后的程序能启动内置服务、创建场景，以及隐藏托盘图标后再次双击能恢复图标且不重复启动服务。
- `scripts/test-packaged.ps1 -Silent` 验证 `--silent` 启动不创建托盘图标，并验证第二次普通启动能恢复图标且仍只有一个服务。

也可以手动验证：

1. 浏览器打开 `http://127.0.0.1:4317/api/v1/health`，应看到 `"ok": true`。
2. 打开工作台，修改文字后画布更新；打开「示例动画」载入一张卡片，切换动画方式，保存后按钮变成「已保存」，可以点「嵌入此场景」。
3. 打开 `http://127.0.0.1:4317/examples/minimal-web.html`，应显示一个可实时换文字的粒子画布。
4. 直接双击 [sdk/examples/embedded-web.html](sdk/examples/embedded-web.html)，或在 Mote 运行时打开 `http://127.0.0.1:4317/sdk/examples/embedded-web.html`，应看到无需 iframe 或服务的嵌入式粒子画布。

---

## 8. 常见问题

| 情况 | 怎么办 |
| --- | --- |
| `npm start` 提示端口被占用 | 关掉占用 4317 的程序，或在 `.env` 设置 `MOTE_PORT` 后重启 |
| 页面显示「无法连接 Mote 服务」 | 确认启动服务的终端仍开着，且地址端口与页面一致 |
| iframe 一片空白 | 先直接在新标签页打开嵌入地址；确认场景没有在「场景库」里被删除 |
| 不想运行 Mote 服务 | 使用 `sdk/embed/mote-embed.js` 直接嵌入网页程序；见 [嵌入式渲染指南](docs/embedding.md) |
| 从另一台电脑访问不了 | 默认仅本机可用；修改 `MOTE_HOST`、防火墙和 `MOTE_PUBLIC_BASE_URL` 前，先阅读上面的安全说明 |
| 修改后嵌入页还是旧的 | 回到工作台点击保存；如果宿主页用了 SDK 的 `setScene`，它只更新当前显示，不会自动写入服务器 |
| 图片是整块矩形粒子 | 原图不是透明背景；v0.2 不会抠图，请换透明 PNG |
| 中文显示成方块 | 换一个已安装中文字形的系统字体，或上传一个包含中文的 TTF / OTF / WOFF / WOFF2 字体后选择它 |
| 自定义字体上传失败 | 确认文件是有效的 TTF / OTF / WOFF / WOFF2，大小不超过 5 MB（或 `.env` 里的 `MOTE_MAX_FONT_MB`），并且文件扩展名与真实格式一致 |
| 导出的 PNG 几乎是空的或内容不完整 | 在动画开始约 1.3 秒后再导出，或等画布完全出现后暂停再导出 |
| 数据不见了 | 确认 `.env` 的 `MOTE_DATA_DIR` 是否改过；默认数据在项目根的 `data/` |
| 要换默认端口启动示例 | 修改示例里的 `MOTE_ORIGIN`，或直接打开由 Mote 服务提供的 `/examples/minimal-web.html` |

当前故意保持小和清楚：只有粒子一种效果类型，但已有 8 种运动方式、4 种粒子形状，服务、引擎、界面和应用接入彼此分开。嵌入式文件由同一引擎打包生成；以后调整引擎时，重新运行 `npm run build:embed` 即可同步到嵌入版本，不需要改变其他应用已经在用的 `/embed/:id` 地址或 `/api/v1/` 接口。
