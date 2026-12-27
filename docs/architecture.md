# Mote 架构说明

这份文档解释 Mote 为什么这样拆分、每一层负责什么，以及以后增加新效果时应该改哪里。

## 1. 要解决的问题

目标不是做一个只能在自己的页面里调用的动画库，而是一个**独立的渲染服务**：

- 程序 A、程序 B 可以同时使用它，不必复制粒子算法。
- 改一次效果，所有嵌入它的页面都会跟着升级。
- 使用者不需要理解 Canvas、粒子采样或随机数。
- 第一版功能要完整，同时边界要清楚，后续能继续添加其他视觉效果。

第一版选择「本地 Node.js 服务 + 浏览器 Canvas 引擎」。这带来三个好处：

1. 不需要安装数据库、图像处理库或 npm 依赖。
2. 浏览器已经拥有字体渲染、图片解码和高性能 Canvas，适合实时动画。
3. 要想在其他程序里显示，只要那个程序能发送 HTTP 且能显示网页即可。

代价是：显示动画的程序需要承载一个网页视图（iframe 或 WebView），Node 服务自身不输出视频流。

## 2. 三个运行时入口，一份引擎

```text
浏览器                         Node.js 进程
┌─────────────────────┐       ┌──────────────────────────┐
│ /studio             │       │ server/                  │
│ 控制台：编辑、保存   │──API─▶│  路由 / 校验 / 文件存储   │
│ 直接导入公共引擎     │◀──────│                          │
└──────────┬──────────┘       └────────────┬─────────────┘
           │                               │
           │ uses                          │ serves same files / scene JSON
           ▼                               ▼
┌─────────────────────┐       ┌──────────────────────────┐
│ public/engine       │◀──────│ /embed/:sceneId          │
│  sampler → palette  │       │ 嵌入页（其他程序显示）     │
│  → effect → canvas  │       │ 通过 API 读取场景和图片    │
└─────────────────────┘       └──────────────────────────┘
```

### 控制台 `/studio`

给人使用。它拥有所有编辑控件，但**粒子如何取样、怎样运动、怎样配色都委托给公共引擎**。它还会调用 `/api/v1/scenes`、`/api/v1/assets` 保存数据。

### 嵌入页 `/embed/:sceneId`

给其他程序显示使用。没有标题栏或编辑控件，只显示一块铺满视口的 Canvas；页面背景透明，场景自带背景色时由引擎铺上。它把 `mote:ready` 等消息发送给宿主页面，也接受来自宿主页面的暂停、播放、重播和实时换场景指令。

### HTTP API `/api/v1/...`

给任何程序使用。它只认识场景、图片和请求格式，不认识 Canvas。请求经过校验后写入 `data/`，并返回包含 `embedUrl` 的 JSON。

### 公共引擎 `public/engine/...`

浏览器端唯一的渲染实现。控制台和嵌入页直接导入同一份模块，因此二者的粒子位置、滤镜和颜色一致（显示尺寸不同只会影响 Canvas 的缩放）。

## 3. 目录与职责

```text
server/
  main.mjs              进程入口：加载配置、启动监听、打印地址、处理退出
  app.mjs               HTTP 调度：安全头、CORS、路由、静态文件、错误处理
  config.mjs            默认值与环境变量
  http-utils.mjs        请求体大小限制、JSON 解析、文件与错误响应
  storage.mjs           scenes.json / assets.json / assets/ / fonts.json / fonts/ 的读写
  validation.mjs        把场景校验错误转换成 HTTP 错误
  urls.mjs              基于请求 Host 或 publicBaseUrl 生成绝对地址
  routes/
    system.mjs          /api/v1/health
    scenes.mjs          场景列表、创建、读取、修改、删除
    assets.mjs          图片上传、元数据、原文件
    fonts.mjs           自定义字体上传、列表、元数据、原文件

public/
  studio/               控制台 HTML、CSS、交互逻辑（含示例动画库）
  embed/                嵌入页 HTML、CSS、消息协议
  engine/
    scene.js            场景默认值、校验规则、PATCH 合并规则
    presets.js          SAMPLE_ANIMATIONS 示例场景与 MOTION_LABELS
    fonts.js            内置字体栈、自定义字体加载（FontFace）与缓存
    random.js           哈希、确定性随机数、洗牌
    samplers.js         文字排版、图片摆放、取样点选择
    palettes.js         渐变投影、原图/渐变/单色调色
    runner.js           Canvas 生命周期、尺寸变化、动画循环、PNG 导出
    effects/
      index.js          效果注册表
      particles.js      粒子效果
  favicon.svg / favicon.ico

sdk/
  browser/mote.js       全局 Mote：createScene、uploadImage、mount 等
  embed/
    src/index.js        无服务器的 MoteEmbed.mount API 源码
    mote-embed.js       esbuild 打包生成的 IIFE 版本（全局 MoteEmbed）
    mote-embed.esm.js   esbuild 打包生成的 ESM 版本（给打包器使用）
  examples/             最小服务示例、离线嵌入式示例、Node.js 示例

scripts/
  build-embed.mjs       用 esbuild 重新生成 sdk/embed 的两个 bundle
  build-windows.ps1     构建 Windows 便携包并运行自检
  test-packaged.ps1     打包后启动、隐藏/恢复托盘、静默启动验证

tests/
  engine.test.mjs       不需要浏览器的逻辑测试
  api.test.mjs          临时服务上的接口与存储测试
  browser-smoke.mjs     通过 Edge/Chrome DevTools Protocol 的真实操作测试
```

关键依赖方向是单向的：

```text
studio/embed ──▶ engine
studio ─────────▶ HTTP API
server ─────────▶ engine/scene.js（只共享场景契约和校验，不导入 DOM 代码）
sdk/embed/src ──▶ engine ──▶ esbuild ──▶ 可直接放进其他网页程序的单文件
```

`scene.js`、`random.js`、`palettes.js` 和 `effects/particles.js` 不依赖 DOM 或 Node，所以 Node 测试可以直接导入。`samplers.js` 需要 Canvas；`runner.js` 还需要 `window`、`ResizeObserver` 和 `requestAnimationFrame`。

## 4. 场景是唯一的契约

API、工作台、嵌入页和引擎都以「完整场景」为交换格式：

```json
{
  "schemaVersion": 1,
  "title": "Hello, light.",
  "source": { "kind": "text", "text": "Hello, light.", "font": "serif" },
  "effect": {
    "type": "particles",
    "motion": "drift",
    "count": 3600,
    "speed": 0.45,
    "chaos": 0.55,
    "size": 1.8,
    "glow": 0.55
  },
  "colors": {
    "mode": "gradient",
    "from": "#c6ff5e",
    "to": "#ff8066",
    "color": "#c6ff5e",
    "angle": 35
  },
  "canvas": {
    "width": 1200,
    "height": 600,
    "background": "#080b11"
  },
  "seed": 20261220
}
```

`normalizeScene()` 会补全省略字段、统一小写颜色并检查所有范围；未知字段会被拒绝。`source.font` 可选 `serif`、`sans`、`mono` 或 `custom`；`custom` 必须同时带有 `ft_` + 12 位小写十六进制的 `fontId`，内置字体则不能带 `fontId`。`effect.motion` 可选 `drift`（默认）、`wave`、`orbit`、`pulse`、`ripple`、`spiral`、`rain`、`bloom`；`effect.shape` 可选 `dot`（默认）、`square`、`diamond`、`star`。`mergeScene()` 实现 PATCH 的嵌套合并，并在 `source.kind` 或 `source.font` 改变时整体替换 `source`，避免旧的 `text`、`assetId` 或 `fontId` 残留。

API 记录在存储时额外带有 `id`、`createdAt`、`updatedAt`；返回给客户端时再加上 `embedUrl` 和 `studioUrl`。`extractSceneDefinition()` 负责从这些带元数据的记录里取出纯场景。

## 5. 一次请求的路径

### 创建并显示一个新场景

1. 宿主程序的页面执行 `Mote.createScene(settings, { origin })`。
2. SDK 向 `POST /api/v1/scenes` 发送 JSON。
3. `app.mjs` 调度到 `routes/scenes.mjs`。
4. `readJsonBody()` 检查 64 KB 的 JSON 上限并解析。
5. `normalizeScene()` 校验、补全设置；如果是图片场景则确认素材存在。
6. `Store.createScene()` 写入内存索引，并用「先写临时文件，再重命名」的方式落盘 `scenes.json`。
7. 路由返回 `201` 与 `{ scene: { id, ...设置, embedUrl, studioUrl } }`。
8. 宿主页面把 `embedUrl` 交给 `Mote.mount()`，后者创建 iframe；或由原生程序的 WebView 直接打开。
9. 嵌入页请求 `GET /api/v1/scenes/:id`，拿回场景，再交给 `MoteRunner.setScene()`。
10. 引擎取样、生成粒子并开始 Canvas 动画；成功后向宿主发送 `mote:ready`。

### 保存图片

1. 工作台或 SDK 把图片文件的原始字节 `POST /api/v1/assets`，`Content-Type` 为 `image/png`、`image/jpeg`、`image/webp` 或 `image/gif`。
2. 服务检查声明类型、字节上限、文件头魔数；不接受 SVG 或伪装成图片的其他文件。
3. 原文件保存为 `data/assets/as_….<扩展名>`，元数据保存到 `assets.json`。
4. 场景通过 `source: { kind: "image", assetId }` 引用它；嵌入页再用同源地址读取图片。

嵌入页、工作台和图片同源，所以 Canvas 读取像素不会遇到跨域污染（`samplers.js` 仍设置了 `crossOrigin = "anonymous"`，便于将来通过 CORS 从别处提供素材）。

## 6. 渲染管线

### 6.1 取样

`sampleSource(scene, { resolveAssetUrl, resolveFontUrl })` 返回固定数量的点：

```text
{ points: [{ x, y, color: [r,g,b], alpha }], hasOriginalColors, width, height }
```

**取样画布**的大小不是场景原尺寸：宽度不超过 640 像素，面积不超过约 220,000 像素，以保持打字和拖动滑杆时的响应速度。点坐标最后映射回场景的逻辑尺寸（默认 1200 × 600）。

**文字取样**

- 根据场景字体取得字体栈。内置字体直接使用系统字体栈；`font: "custom"` 先用 `ensureTextFont()` 通过 `FontFace` 从 `/api/v1/fonts/:id/content`（嵌入实例则用 `resolveFontUrl`，或由 `source.fontSrc` 合成的地址）加载字体并等待就绪，加载失败会明确报错，而不是静默退回别的字体。加载成功的字体按 `fontId` 缓存在页面中。
- 用二分查找选出能放进画布宽度 84%、高度 64% 的最大字号。
- 支持显式换行、中文按字换行、长英文单词按字形拆分。
- 将白字绘制到透明取样画布，读取所有 alpha ≥ 36 的像素作为候选。

**图片取样**

- 加载素材原图，保持比例放在画布中央，占据宽高的约 86%。
- 绘制到透明取样画布，同样读取 alpha ≥ 36 的像素。
- 全不透明的照片会有整块矩形候选；透明 PNG 会自然留下透明空洞。

**选点**

- 候选像素按固定种子的 Fisher–Yates 洗牌，取前 `effect.count` 个。
- 候选不够时，实际粒子数等于候选数（界面显示实际值）。
- 相同的 `seed`、来源、尺寸和数量得到同样的目标点与运动相位。

### 6.2 调色

`buildParticlePalette(scene, sample)` 按 `colors.mode` 给每个点生成 RGB：

- `original`：当图片取样带有原始颜色时，直接使用对应像素的 RGB；对文字会回退到渐变（文字本身没有有意义的原始颜色）。
- `gradient`：把点投影到由 `angle` 决定的方向，在该方向上按 `from → to` 插值。0° 从左到右，90° 从上到下。
- `solid`：所有粒子使用 `colors.color`。

颜色变化不需要重新取样。`ParticleEffect.update(scene)` 只重新计算每个粒子的 CSS 颜色字符串和运动参数，保留目标点与相位。

### 6.3 粒子效果

每个粒子保存：

- 固定目标点 `(x, y)`（轮廓由它决定）；
- 独立的 6 个相位、波动频率系数、漂移幅度、大小抖动、闪烁相位；
- 从中心外随机位置出发的入场起点；
- `sourceAlpha`（透明 PNG 边缘的半透明会被保留）。

每种运动都从固定的目标点出发，先算 `amplitude = min(场景宽, 场景高) × 0.026 × effect.chaos` 和 `motionTime = 时间 × effect.speed`，再按 `effect.motion` 选择位移：

```text
drift（默认）  x/y 各自由三组频率叠加的摆动 × amplitude × 个体幅度
wave           wavePhase = (x/宽)·2π·1.25 − motionTime·1.15 + 相位；
               主要沿 y 方向：sin(wavePhase) × amplitude·1.3 × 个体幅度，x 有较小摆动
orbit          angle = 初始相位 + 个体时间·(0.62 + rate·0.28)；
               绕目标点做椭圆轨道：半径 amplitude·1.45 × 个体幅度，y 方向压缩 0.72
pulse          breath = sin(motionTime·1.05) × chaos·0.06；
               以画布中心为原点按 (1 + breath) 放大/收缩，另加 amplitude·0.16 的小抖动
ripple         取目标点到中心的距离 d；波长为 max(1, min(宽,高)·0.085)；
               沿径向位移 sin(d/波长 − motionTime·1.8 + 相位) × amplitude·1.25 × 个体幅度
spiral         绕画布中心整体旋转 swirlAngle = motionTime·0.62·min(1,chaos) + 相位·0.02·min(1,chaos)；
               旋转后的偏移按原位移相减，另加 amplitude·0.22 的小摆动
rain           rainAmount = min(1, chaos)；fallPhase = (t·0.42 + 相位/2π) mod 1；
               沿 y 下落 fallPhase·高·0.55·rainAmount，x 方向 sin(t·1.1+相位)·amplitude·0.35；
               透明度乘以 1 − fallPhase·0.7·rainAmount（落下时淡出，再回到原位）
bloom          opening = 0.5 + 0.5·sin(t·0.7 + 相位)；
               沿径向向外推 amplitude·2.2·opening·个体幅度，并叠加切向 twist = sin(t·0.5+相位)·amplitude·0.35
```

所有模式都围绕固定目标点运动，不会漂成不可辨认的一团；切换运动方式不需要重新取样。`effect.size` 决定核心半径，`effect.shape` 决定核心的绘制形状（圆点 / 方块 / 菱形 / 星形），`effect.glow` 决定外层柔和光晕的透明度；外加低频闪烁和 1.25 秒的聚合入场动画。`effect.chaos = 0` 时振幅、旋转量和雨落量都归零，粒子停在目标点。

### 6.4 Runner

`MoteRunner` 负责浏览器层面的杂事：

- 用 `ResizeObserver` 跟踪显示尺寸，Canvas 像素缓冲限制在设备像素比的 2 倍以内。
- 每帧按背景设置清空或铺底色，再把场景逻辑尺寸「等比包含」进显示区域。
- 只有取样相关字段变化（来源、效果类型、数量、种子、场景宽高）时才重新取样；运动方式、速度、混乱（运动幅度）、大小、光晕、颜色、背景的变化只更新效果或重绘。粒子形状（`effect.shape`）也不影响取样。
- 通过递增的 `loadToken` 丢弃已经过期的异步图片加载结果，避免快速连续输入时旧结果覆盖新结果。
- 当系统开启「减少动态效果」时，把时间推进速度降到 16%；暂停状态完全不推进时间。
- `exportPng()` 用临时 Canvas 按场景逻辑尺寸绘制当前效果，支持透明背景。
- `exportWebM({ seconds, fps, onProgress })` 用临时 Canvas + `captureStream()` + `MediaRecorder` 实时录制 WebM（VP9 优先，回退 VP8）；透明背景会铺成 `#080b11`。这是浏览器端能力，服务端不提供视频流。

## 7. 服务端设计

### 路由与响应

- 所有响应带 `X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer` 和受限制的 `Permissions-Policy`。
- 控制台和嵌入页都有 CSP，只加载同源脚本/样式与图片；嵌入页额外允许被任意来源的父页面用 `file:` 来源嵌入（`frame-ancestors * file:`）。
- `Access-Control-Allow-Origin` 默认是 `*`，可用 `MOTE_CORS_ORIGIN` 限制。`OPTIONS` 预检返回允许的方法和请求头。
- 未处理的异常只在终端打印，客户端只收到统一的 `INTERNAL_ERROR`，不泄露文件路径或堆栈。
- 错误格式统一为 `{ "error": { "code", "message", "details"? } }`。

### 存储

`Store` 使用内存 `Map` 作为索引，`scenes.json`、`assets.json` 与 `fonts.json` 作为持久化记录，`assets/` 保存原图，`fonts/` 保存上传的字体原文件。写入通过一条 Promise 队列串行化，先写唯一临时文件再 `rename`，避免并发写入互相覆盖。写入失败时回滚内存状态；图片或字体写盘失败时会清理文件。场景保存时，`fontId` 指向的字体必须已存在于存储中。

### 安全边界

- 默认只绑定 `127.0.0.1`，不假设可以公开到互联网。
- 没有身份认证；部署到不可信网络前需要增加验证层、HTTPS 和访问控制。
- 文本始终作为纯文本进入 Canvas 或 `textContent`，不使用 `innerHTML`。
- 只允许 PNG、JPEG、WebP、GIF 四种位图，不接受 SVG；字体只允许 TTF、OTF、WOFF、WOFF2；两者都检查魔数与 `Content-Type` 是否一致。
- JSON、图片和字体有字节上限（默认 5 MB/字体），场景有数量上限；静态文件只来自白名单路径；`/engine/` 路径做了目录逃逸检查。

## 8. 扩展点

### 增加新效果

第一版有意把效果隔离在 `public/engine/effects/`。新增效果时：

1. 新建 `public/engine/effects/<name>.js`，导出工厂函数，返回带 `particleCount`（或类似统计）、`update(scene)`、`render(ctx, time)`、`dispose()` 的对象。
2. 在 `effects/index.js` 的注册表里登记。
3. 在 `scene.js` 的效果校验中允许新的 `effect.type`，并为它补充字段/默认值。
4. 在控制台增加该效果的控制项；嵌入页无需改动。
5. 补引擎测试。

目前的校验器只接受 `particles`，所以新增效果需要同步改 `scene.js` 的允许列表。这不是公共 API 的破坏性变化；`/api/v1` 的路径与场景响应形状不变。

### 增加导出能力

`Runner.exportPng()` 已经示范了如何把同一效果渲染到离屏 Canvas。将来如需服务端 GIF / 视频，可以把效果代码放到无头浏览器或共享的 Node 绘图实现里，并新增 `POST /api/v1/scenes/:id/exports` 之类的异步任务接口；现有嵌入路径不需要改动。

### 接入更多客户端

SDK 只是对 HTTP API 和 iframe 的薄封装。桌面程序（例如 Electron、Tauri、WPF/WebView2、Qt WebEngine）可以直接调用 HTTP 并打开 `embedUrl`，无需等待特定语言的 SDK。

## 9. 嵌入式渲染器（无服务器模式）

`sdk/embed/src/index.js` 是 `MoteRunner` 外面的一层轻量宿主封装。它不导入任何服务端代码，也不知道 Mote 服务是否存在：

- `MoteEmbed.mount(target, scene, options)` 在宿主容器中创建 `div.mote-embed-root` 和 `<canvas>`，然后在本地实例化 `MoteRunner`。
- 它复用了 `scene.js` 的校验/默认值、`samplers.js` 的取样、`palettes.js` 的配色和 `particles.js` 的动画。
- 场景里的图片可以使用 `source.src`（相对路径、同源/远程 URL 或 data URL）。wrapper 在当前实例中为每个 `src` 生成一个私有的 `as_…` 合成 id，并通过 `resolveAssetUrl` 把它交还给采样器；因此**不需要 Mote 的资源服务器**。也支持 `assetId` + `resolveAssetUrl` 来读取其他来源的图片。
- 自定义字体可以在文字场景里写 `source.fontSrc`（字体文件路径）；wrapper 为每个路径生成私有的 `ft_…` 合成 id，把 `source` 规范成 `{ font: "custom", fontId }`，再通过 `resolveFontUrl` 交还给 `ensureTextFont()`。也支持服务端格式的 `source.fontId` + 宿主提供的 `resolveFontUrl(fontId)`。内置字体不需要任何请求；只有在显式提供 `fontSrc` / `resolveFontUrl` 且场景使用自定义字体时，浏览器才会去取字体文件。
- 示例 [sdk/examples/embedded-web.html](../sdk/examples/embedded-web.html) 内置 6 个完整示例场景（覆盖 5 种运动方式），并在页面里提供切换按钮；每个示例都可以改写文字、运动、颜色、画布和字体。
- `setScene()` 替换当前场景；返回的 controller 暴露 `ready`、`pause`、`play`、`replay`、`exportPng`、`getScene`、`destroy`。同一个 `MoteRunner` 实例被复用，所以颜色、速度等参数更新不需要重新取样（规则与服务版相同）。
- 每个实例是一个独立 canvas；宿主程序负责销毁（`destroy()`）。没有全局单例、全局样式表或必须存在的 DOM id。

`samplers.js` 的图片加载只对“跨源 HTTP(S) 图片”设置 `crossOrigin = "anonymous"`。同源图片、同源 file:// 页面里的相对图片和 data URL 不强制 CORS；跨源图片仍要求对方服务器提供 CORS，因为 Canvas 需要 `getImageData()` 读取原图像素。直接用浏览器打开 `file://` 页面时，即使不设置 `crossOrigin`，浏览器也可能把本地文件当作不透明来源；因此离线示例从磁盘打开时用 data URL，通过 HTTP 提供时用相对路径 `assets/heart.png`。

构建脚本 `scripts/build-embed.mjs` 用 esbuild 从同一份 `src/index.js` 产出：

- `sdk/embed/mote-embed.js`：IIFE + `globalName=MoteEmbed`，约 28 KB，普通 `<script>` 加载。
- `sdk/embed/mote-embed.esm.js`：ESM 输出，供 Vite、webpack 等打包器导入。

`esbuild` 仅是开发依赖（`devDependencies`）；运行 Mote 服务、Windows 便携包或使用已生成的嵌入文件都不需要安装 `node_modules`。修改 `public/engine` 或 `sdk/embed/src` 后运行 `npm run build:embed` 同步嵌入文件，再运行 `scripts/build-windows.ps1` 把新文件带进便携包。

嵌入式模式与服务器模式的关系：

```text
                   ┌─ 本地 Mote 服务 ── studio / scene store / API / /embed/:id
public/engine ─────┤
                   └─ sdk/embed/src ── esbuild ── mote-embed.js（宿主程序内直接绘制）
```

这不是把整个 Node 服务嵌进进程；宿主仍然是浏览器/WebView 页面，只是不再需要单独的 Mote 服务或 iframe。没有 WebView 的原生程序无法直接运行这个 JavaScript bundle，仍应使用服务版 `/embed/:id` + WebView，或使用服务端导出能力（未来）。

## 10. 版本兼容规则

- API 路径带 `/api/v1/`；场景内部带 `schemaVersion: 1`。
- v1 内可以增加可选字段、额外响应字段和新的错误细节，不改变现有字段的含义。
- `embedUrl` 的格式是长期契约：`/embed/sc_<12位十六进制>`。
- 嵌入页和宿主的消息以 `mote:` 开头；未知消息类型会被忽略。
- 场景编号在服务的数据目录中是主键；修改场景不会改变 `id` 或 `embedUrl`。
- `public/engine`、`sdk/browser/mote.js` 与 `/api/v1` 是应用真正依赖的部分；控制台 HTML/CSS 的类名不构成公共接口。
- `sdk/embed/mote-embed.js` / `mote-embed.esm.js` 是新的公共入口：`MoteEmbed.mount`、controller 的方法、`version` 以及文档列出的选项保持向后兼容。
- 不兼容的改动必须升级 API 版本并提供过渡路径。

## 11. 已知取舍与下一步

- 只有粒子一种效果类型（内部有 drift / wave / orbit / pulse / ripple / spiral / rain / bloom 八种运动方式，以及 dot / square / diamond / star 四种粒子形状）；没有背景自动分离（对普通照片会是矩形区域）。
- 没有登录、配额或用户隔离；适合本机单一使用者和本地实验。
- 嵌入方通过 iframe/WebView 显示，Node 服务不直接编码视频。
- 编辑 API 是「后写覆盖」，没有版本冲突检测（ETag/If-Match）。多个客户端同时改同一场景时，最后一次 PATCH 生效。
- 删除场景不会清理不再被引用的图片或字体文件，v0.1 也没有删除字体的接口；后续可以加引用计数和清理命令。
- 嵌入页不自动订阅服务端变化。要实时更新，使用 SDK 的 `setScene()` / `replay()` / `pause()`，或者在更新后重新加载 iframe。
- 嵌入式渲染器需要浏览器或 WebView；它没有原生（C#/Python/C++）绘图后端，不提供场景库、字体上传 UI 或示例画廊（示例在 `sdk/examples/` 里），也没有内置的网络图片或字体 CORS 代理；自定义字体的文件由宿主网页自己提供。
- 嵌入式渲染器把场景保存在宿主程序手里；如果宿主需要场景库、上传接口、PC 端托盘等，可以继续使用本地服务模式。
- 如果要公开到局域网或互联网，需要先加 TLS、认证、来源白名单和反向代理；可把 `MOTE_PUBLIC_BASE_URL` 设成外部地址。
