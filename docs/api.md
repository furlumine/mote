# Mote HTTP API 参考（v1）

默认服务地址：`http://127.0.0.1:4317`。所有 API 路径都以 `/api/v1/` 开头。除 `DELETE` 和 `OPTIONS` 外，返回内容都是 JSON，字符编码为 UTF-8。

> 这份文档对应 Mote `0.2.0` 与场景 `schemaVersion: 1`。未知的设置字段会被拒绝，避免拼写错误被悄悄忽略。

## 1. 场景对象

场景是 API 的核心输入。POST 时可以只给想改的字段，其余用默认值补齐。完整的规范化后对象如下：

```json
{
  "schemaVersion": 1,
  "title": "未命名场景",
  "source": { "kind": "text", "text": "MOTE", "font": "serif" },
  "effect": {
    "type": "particles",
    "motion": "drift",
    "shape": "dot",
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

### 字段与范围

| 字段 | 类型 | 默认值 | 规则 |
| --- | --- | --- | --- |
| `schemaVersion` | 整数 | `1` | 当前只接受 `1` |
| `title` | 字符串 | `"未命名场景"` | 去除首尾空白后 1–60 个字符 |
| `source.kind` | 字符串 | `"text"` | `"text"` 或 `"image"` |
| `source.text` | 字符串 | `"MOTE"` | 文字场景使用；给定时为 1–240 个字符（按 Unicode 码点计） |
| `source.font` | 字符串 | `"serif"` | `"serif"`（衬线）、`"sans"`（现代）、`"mono"`（等宽）、`"custom"`（自定义字体） |
| `source.fontId` | 字符串 | — | 仅 `source.font = "custom"` 时必填；格式 `ft_` + 12 位小写十六进制，必须已经通过字体上传接口创建。内置字体不能带 `fontId` |
| `source.assetId` | 字符串 | — | 图片场景必填，格式 `as_` + 12 位小写十六进制；必须已经通过上传接口创建 |
| `effect.type` | 字符串 | `"particles"` | v0.1 只支持 `"particles"` |
| `effect.motion` | 字符串 | `"drift"` | 动画方式：`"drift"`（漂浮）、`"wave"`（波浪）、`"orbit"`（环绕）、`"pulse"`（呼吸）、`"ripple"`（涟漪）、`"spiral"`（螺旋）、`"rain"`（雨落）、`"bloom"`（绽放） |
| `effect.shape` | 字符串 | `"dot"` | 粒子形状：`"dot"`（圆点）、`"square"`（方块）、`"diamond"`（菱形）、`"star"`（星形） |
| `effect.count` | 整数 | `3600` | 200–8000（工作台滑杆范围 600–8000） |
| `effect.speed` | 数字 | `0.45` | 0.05–2 |
| `effect.chaos` | 数字 | `0.55` | 0–2；0 表示没有随机漂移，只有闪烁与入场 |
| `effect.size` | 数字 | `1.8` | 0.5–5；逻辑像素半径 |
| `effect.glow` | 数字 | `0.55` | 0–1 |
| `colors.mode` | 字符串 | `"gradient"` | `"original"`、`"gradient"` 或 `"solid"` |
| `colors.from` / `colors.to` | 字符串 | `"#c6ff5e"` / `"#ff8066"` | `#rrggbb` 十六进制颜色；渐变起止色 |
| `colors.color` | 字符串 | `"#c6ff5e"` | `#rrggbb`；单色模式的颜色 |
| `colors.angle` | 数字 | `35` | -180–180；0° 从左到右，90° 从上到下 |
| `canvas.width` | 整数 | `1200` | 320–1920 |
| `canvas.height` | 整数 | `600` | 240–1200 |
| `canvas.background` | 字符串 | `"#080b11"` | `#rrggbb` 或 `"transparent"` |
| `seed` | 整数 | `20261220` | 0–4294967295；相同设置与种子得到相同的取样和运动 |

说明：

- `colors.from`、`to`、`color` 总是需要是合法颜色，即使用户当前选择了其他模式。客户端可以只改 `mode`，其余保持不变。
- 文字场景使用 `colors.mode = "original"` 时，渲染器会回退到渐变；图片场景使用 `original` 时会保留取样像素的原始 RGB。
- `source.kind` 为 `text` 时，`source` 里不能再出现 `assetId`；为 `image` 时不能再出现 `text`、`font` 或 `fontId`。
- `source.font` 为内置字体时不能出现 `fontId`；为 `"custom"` 时必须给出已经上传的 `fontId`。切换 `source.font` 的值会整体替换 `source`，因此从自定义字体切回内置字体时旧的 `fontId` 会被丢弃。
- `effect.motion` 只改变运动方式；`effect.chaos` 是运动幅度，为 `0` 时粒子保持在取样位置（仍保留闪烁与入场）。旧客户端不传 `motion` 时默认使用 `drift`。`effect.shape` 只改变粒子的绘制形状，不影响取样；旧场景不传 `shape` 时默认使用 `dot`。
- 未知字段（包括把 `count` 拼成 `cout`）会得到 `INVALID_SCENE`，错误信息里的 `details.path` 会指出位置。

## 2. 接口总览

| 方法与路径 | 作用 |
| --- | --- |
| `GET /api/v1/health` | 健康检查、版本、数量与限制 |
| `GET /api/v1/scenes?limit=50` | 列出已保存场景，按更新时间倒序 |
| `POST /api/v1/scenes` | 创建场景 |
| `GET /api/v1/scenes/:id` | 读取一个场景 |
| `PATCH /api/v1/scenes/:id` | 部分修改一个场景 |
| `DELETE /api/v1/scenes/:id` | 删除一个场景 |
| `POST /api/v1/assets` | 上传图片原文件（不是 multipart 表单） |
| `GET /api/v1/assets/:id` | 读取图片元数据 |
| `GET /api/v1/assets/:id/content` | 读取图片原文件 |
| `POST /api/v1/fonts` | 上传自定义字体原文件（不是 multipart 表单） |
| `GET /api/v1/fonts` | 列出已上传字体 |
| `GET /api/v1/fonts/:id` | 读取字体元数据 |
| `GET /api/v1/fonts/:id/content` | 读取字体原文件 |
| `OPTIONS /api/v1/...` | CORS 预检 |

`:id` 对场景而言形如 `sc_0123456789ab`，对图片而言形如 `as_0123456789ab`，对字体而言形如 `ft_0123456789ab`。格式不合法的路径不会匹配接口，会得到一般的 `404 NOT_FOUND`。

## 3. 接口详情

### 3.1 健康检查

```http
GET /api/v1/health
```

```json
{
  "ok": true,
  "status": "ok",
  "service": "Mote Render Service",
  "version": "0.2.0",
  "apiVersion": "v1",
  "uptimeSeconds": 128,
  "counts": { "scenes": 3, "assets": 2, "fonts": 1 },
  "limits": {
    "maxImageBytes": 8388608,
    "maxFontBytes": 5242880,
    "maxJsonBytes": 65536,
    "maxScenes": 1000
  }
}
```

### 3.2 创建场景

```http
POST /api/v1/scenes
Content-Type: application/json
```

最小请求：

```json
{ "source": { "kind": "text", "text": "Hello" } }
```

带完整设置的请求：

```json
{
  "title": "Hello, light.",
  "source": { "kind": "text", "text": "Hello, light.", "font": "serif" },
  "effect": { "motion": "wave", "count": 3200, "speed": 0.5, "chaos": 0.6, "size": 1.8, "glow": 0.55 },
  "colors": { "mode": "gradient", "from": "#57efd0", "to": "#7a84ff", "angle": 35 },
  "canvas": { "width": 1200, "height": 600, "background": "#080b11" },
  "seed": 20261220
}
```

成功返回 `201 Created`：

```json
{
  "scene": {
    "schemaVersion": 1,
    "title": "Hello, light.",
    "source": { "kind": "text", "text": "Hello, light.", "font": "serif" },
    "effect": { "type": "particles", "motion": "wave", "count": 3200, "speed": 0.5, "chaos": 0.6, "size": 1.8, "glow": 0.55 },
    "colors": { "mode": "gradient", "from": "#57efd0", "to": "#7a84ff", "color": "#c6ff5e", "angle": 35 },
    "canvas": { "width": 1200, "height": 600, "background": "#080b11" },
    "seed": 20261220,
    "id": "sc_0123456789ab",
    "createdAt": "2026-12-20T05:00:00.000Z",
    "updatedAt": "2026-12-20T05:00:00.000Z",
    "embedUrl": "http://127.0.0.1:4317/embed/sc_0123456789ab",
    "studioUrl": "http://127.0.0.1:4317/studio?scene=sc_0123456789ab"
  }
}
```

`embedUrl` 与 `studioUrl` 的主机部分来自 `MOTE_PUBLIC_BASE_URL`，未设置时来自当前请求的 `Host`（本地即 `127.0.0.1:端口`）。

### 3.3 列出场景

```http
GET /api/v1/scenes?limit=50
```

- `limit` 可省略，默认 50，最大 100；小于 1 或非数字时使用 50。
- 按 `updatedAt` 倒序。

```json
{
  "scenes": [ { "id": "sc_0123456789ab", "title": "Hello, light.", "…": "完整场景与 embedUrl / studioUrl" } ],
  "total": 1,
  "limit": 50
}
```

`total` 是已保存场景总数，不受本次 `limit` 影响。

### 3.4 读取场景

```http
GET /api/v1/scenes/sc_0123456789ab
```

成功返回 `200` 与 `{ "scene": { … } }`。不存在返回 `404 SCENE_NOT_FOUND`。

### 3.5 修改场景

```http
PATCH /api/v1/scenes/sc_0123456789ab
Content-Type: application/json
```

正文是局部设置。嵌套对象会合并，例如：

```json
{
  "effect": { "speed": 0.8, "glow": 0.2 },
  "colors": { "mode": "solid", "color": "#ffcc66" }
}
```

只会改 `effect.speed`、`effect.glow`、`colors.mode`、`colors.color`，`effect.count`、`colors.from` 等保持不变。规则：

- 在已有场景上深度合并，然后重新运行与创建时相同的校验。
- 若 `source.kind` 和原来不同，**整个 `source` 替换**为 patch 里的 `source`。所以从文字切到图片可以发送：
  ```json
  { "source": { "kind": "image", "assetId": "as_0123456789ab" }, "colors": { "mode": "original" } }
  ```
  不需要发送旧的 `text` / `font` 字段。
- 若 `source.kind` 没变，但 patch 里的 `source.font` 与原来不同，**整个 `source` 也会替换**。所以切到自定义字体要同时给出 `font: "custom"` 和 `fontId`；切回内置字体只需 `{ "source": { "font": "serif" } }`，旧 `fontId` 会被丢弃。
- 若 `source.kind` 和 `source.font` 都没变，只提供想改的字段即可；例如 `{ "source": { "text": "New words" } }` 保留当前字体（包括自定义 `fontId`）。
- 成功返回 `200` 与更新后的 `{ "scene": … }`；`createdAt` 不变，`updatedAt` 更新。
- 不存在的场景返回 `404 SCENE_NOT_FOUND`。没有并发冲突检测；多个客户端同时改时后写入者生效。

### 3.6 删除场景

```http
DELETE /api/v1/scenes/sc_0123456789ab
```

成功返回 `204 No Content`，没有 JSON 正文。删除后读取或再次删除都返回 `404`。v0.1 不会立刻删除可能只被这个场景引用的图片文件。

### 3.7 上传图片

```http
POST /api/v1/assets
Content-Type: image/png

<PNG 文件的原始字节>
```

支持的四组 `Content-Type` 与文件格式：

| Content-Type | 文件头 | 保存扩展名 |
| --- | --- | --- |
| `image/png` | `89 50 4E 47 0D 0A 1A 0A` | `.png` |
| `image/jpeg` | `FF D8 FF` | `.jpg` |
| `image/webp` | `RIFF`…`WEBP` | `.webp` |
| `image/gif` | `GIF87a` 或 `GIF89a` | `.gif` |

请求体是**原始字节**，不是 `multipart/form-data`，也不是 base64 JSON。声明类型必须与实际文件头一致。SVG 和其他格式返回 `415`。

成功返回 `201 Created`：

```json
{
  "asset": {
    "id": "as_0123456789ab",
    "mime": "image/png",
    "bytes": 2084,
    "url": "http://127.0.0.1:4317/api/v1/assets/as_0123456789ab/content",
    "createdAt": "2026-12-20T05:00:00.000Z"
  }
}
```

然后用这个 `id` 创建图片场景：

```json
{
  "title": "My image",
  "source": { "kind": "image", "assetId": "as_0123456789ab" },
  "colors": { "mode": "original" }
}
```

默认单张上限 8 MB（`MOTE_MAX_IMAGE_MB`）。浏览器上传二进制时会让浏览器自动设置 `Content-Length`；`curl --data-binary "@file.png"` 也会。

### 3.8 读取图片元数据与原文件

```http
GET /api/v1/assets/as_0123456789ab
```

返回 `{ "asset": { … } }`，结构与上传时相同。原文件：

```http
GET /api/v1/assets/as_0123456789ab/content
```

返回图片字节，`Content-Type` 为保存时的 MIME，带长期缓存头。不存在返回 `404 ASSET_NOT_FOUND`。场景里的图片引用只保存 `assetId`，不保存绝对路径或原始文件名。

### 3.9 上传与读取自定义字体

```http
POST /api/v1/fonts?name=My%20Typeface
Content-Type: font/woff2

<字体文件的原始字节>
```

请求体是**原始字节**，不是 multipart 表单，也不是 base64 JSON。可选的 `name` 查询参数用来设置显示名称（清除控制字符、合并空白、最多 80 个字符，省略时使用「自定义字体」）。

支持的四种 `Content-Type` 与真实文件头：

| Content-Type | 文件头 | 保存扩展名 |
| --- | --- | --- |
| `font/ttf` | `00 01 00 00` 或 `true` | `.ttf` |
| `font/otf` | `OTTO` | `.otf` |
| `font/woff` | `wOFF` | `.woff` |
| `font/woff2` | `wOF2` | `.woff2` |

声明的类型必须与文件头一致。成功返回 `201 Created`：

```json
{
  "font": {
    "id": "ft_0123456789ab",
    "name": "My Typeface",
    "mime": "font/woff2",
    "extension": "woff2",
    "bytes": 24576,
    "url": "http://127.0.0.1:4317/api/v1/fonts/ft_0123456789ab/content",
    "createdAt": "2026-12-20T05:00:00.000Z"
  }
}
```

默认单个字体文件上限 **5 MB**（`MOTE_MAX_FONT_MB`，最高 20）。上传后用它创建或修改文字场景：

```json
{
  "title": "Custom typeface",
  "source": {
    "kind": "text",
    "text": "My words",
    "font": "custom",
    "fontId": "ft_0123456789ab"
  },
  "effect": { "motion": "orbit" }
}
```

其他接口：

| 方法与路径 | 说明 |
| --- | --- |
| `GET /api/v1/fonts` | 返回 `{ "fonts": [ … ], "total": n }`，按上传顺序排列 |
| `GET /api/v1/fonts/ft_<12位hex>` | 返回 `{ "font": { … } }`；不存在返回 `404 FONT_NOT_FOUND` |
| `GET /api/v1/fonts/ft_<12位hex>/content` | 返回字体原文件，`Content-Type` 为保存时的 MIME，带长期缓存头；不存在返回 `404 FONT_NOT_FOUND` |

字体文件保存在 `data/fonts/`，元数据保存在 `data/fonts.json`。v0.1 不提供删除字体的接口；场景可以引用任何已上传的字体，引用不存在的字体编号会得到 `400 FONT_NOT_FOUND`。通过 Mote 服务保存的场景只引用 `fontId`，不保存字体绝对路径；嵌入库在宿主网页里也可以改用 `source.fontSrc`，见 [embedding.md](embedding.md)。

## 4. 静态页面与 SDK 地址

| 地址 | 内容 |
| --- | --- |
| `/` | `302` 跳转到 `/studio` |
| `/studio` | 可视化工作台，可带 `?scene=sc_…` 重新打开场景 |
| `/embed/sc_<12位hex>` | 嵌入页；不存在的场景仍会返回一个能显示友好错误的页面 |
| `/studio/studio.css`、`/studio/studio.js` | 工作台静态资源 |
| `/embed/embed.css`、`/embed/embed.js` | 嵌入页静态资源 |
| `/engine/...` | 公共渲染引擎 ES 模块（只允许 GET，做了路径逃逸检查） |
| `/sdk/mote.js` | 浏览器 SDK，定义全局 `Mote` |
| `/sdk/embed/mote-embed.js`、`/sdk/embed/mote-embed.esm.js` | 无需服务的嵌入式渲染器（IIFE / ESM 两种版本） |
| `/examples/minimal-web.html` | 真实可运行的 SDK 示例网页 |
| `/sdk/examples/embedded-web.html` | 无需 Mote 服务的嵌入式示例；也可直接双击源文件打开 |
| `/sdk/examples/assets/heart.png` | 嵌入式示例使用的透明心形图片 |
| `/favicon.svg`、`/favicon.ico` | Mote 图标：矢量 SVG / 含 16–256 px 帧的 Windows ICO |

控制台页的 CSP 是 `frame-ancestors 'none'`，嵌入页是 `frame-ancestors * file:` 且 `form-action 'none'`。控制台和嵌入页都只运行同源脚本。

嵌入式渲染器提供的是另一套全局对象 `MoteEmbed`（不依赖本服务），详见 [embedding.md](embedding.md)。

## 5. 浏览器 SDK 速查

通过 `<script src="http://127.0.0.1:4317/sdk/mote.js"></script>` 加载后，全局对象 `Mote` 可用：

| 方法 | 说明 |
| --- | --- |
| `Mote.configure({ origin })` | 设置后续 API 调用默认的服务地址（可选） |
| `Mote.createScene(scene, { origin })` | `POST /api/v1/scenes`，返回带 `id` / `embedUrl` 的场景 |
| `Mote.getScene(id, { origin })` | 读取场景 |
| `Mote.updateScene(id, patch, { origin })` | `PATCH` 并返回更新后的场景 |
| `Mote.deleteScene(id, { origin })` | 删除场景 |
| `Mote.uploadImage(fileOrBlob, { origin })` | 以原始字节上传图片，返回 `asset` 对象 |
| `Mote.mount(target, embedUrlOrSceneId, options)` | 在元素中创建 iframe 并返回控制器 |

`origin` 必须包含 `http://` 或 `https://`，不包含路径。没有传时：优先使用 `Mote.configure` 的值，其次使用当前页面的 origin。宿主页面与 Mote 不同端口时必须明确传入（或先 `configure`）。

### `Mote.mount` 选项

| 选项 | 默认值 | 说明 |
| --- | --- | --- |
| `origin` | 自动 | 当第二个参数只是场景 ID 时必填；也可用于填写 `embedUrl` 的绝对地址 |
| `width` | `"100%"` | 数字会当作像素 |
| `height` | 未设置 | 未设置时使用 `aspectRatio` |
| `aspectRatio` | `"16 / 9"` | 任意 CSS `aspect-ratio` 字符串或数字 |
| `borderRadius` | `"0"` | 数字会当作像素 |
| `title` | `"Mote 粒子动画"` | iframe 的无障碍标题 |
| `className` | 无 | 加到 iframe 上的类名 |
| `lazy` | `false` | 设为 `true` 时使用 `loading="lazy"` |
| `timeoutMs` | `20000` | 等待 `mote:ready` 的超时时间 |
| `onError(error, data)` | 无 | 运行期间收到 `mote:error` 时调用 |

返回值：

| 属性 / 方法 | 说明 |
| --- | --- |
| `iframe` | 创建出来的 iframe 元素 |
| `ready` | 收到 `mote:ready` 时兑现的 Promise |
| `send(type, payload)` | 直接向 iframe 发送一条消息，返回布尔值 |
| `pause()` / `play()` / `replay()` | 发送对应的显示控制消息 |
| `setScene(scene)` | 等待就绪后发送 `mote:setScene`，在 `mote:sceneChanged` 后兑现；只改当前显示，不保存到服务端 |
| `destroy()` | 移除 iframe、监听器和等待中的请求 |

## 6. 嵌入页消息协议

SDK 是这些消息的便捷封装。跨源页面也可以直接使用 `iframe.contentWindow.postMessage`（目标 origin 用 Mote 的 origin）。

宿主页面发给嵌入页：

| `type` | 其他字段 | 效果 |
| --- | --- | --- |
| `mote:pause` | — | 暂停动画时间 |
| `mote:play` | — | 继续动画 |
| `mote:replay` | — | 恢复播放并把时间归零，重播入场 |
| `mote:setScene` | `scene`（场景对象或 JSON 字符串）、可选 `requestId` | 校验后实时换场景；失败不破坏当前画面，返回 `mote:error` |

嵌入页发给宿主页面（`window.parent`）：

| `type` | 字段 |
| --- | --- |
| `mote:ready` | `sceneId`, `title`, `width`, `height`, `particleCount` |
| `mote:paused` / `mote:playing` / `mote:replayed` | `sceneId` |
| `mote:sceneChanged` | `sceneId`, `requestId`（若请求带了）, `title`, `particleCount` |
| `mote:error` | `sceneId`, `message`, `code`, `requestId`（若对应更新请求） |

初始加载失败时，嵌入页会显示「无法显示这个场景」、错误原因和前往工作台的链接，同时向宿主发送 `mote:error`。SDK 会用它来拒绝 `ready` 这个 Promise。

## 7. 错误格式

```json
{
  "error": {
    "code": "INVALID_SCENE",
    "message": "effect.count 必须在 200 到 8000 之间。",
    "details": { "path": "effect.count" }
  }
}
```

| HTTP | `code` | 何时出现 |
| --- | --- | --- |
| 400 | `INVALID_SCENE` | 字段类型、范围、颜色格式或未知字段不合法 |
| 400 | `UNSUPPORTED_EFFECT` | `effect.type` 不是 `particles` |
| 400 | `UNSUPPORTED_SCHEMA` | `schemaVersion` 不是 1 |
| 400 | `EMPTY_BODY` | 场景请求没有正文 |
| 400 | `INVALID_JSON` | JSON 无法解析 |
| 400 | `ASSET_NOT_FOUND` | 场景引用的 `assetId` 不存在（`details.assetId`） |
| 400 | `FONT_NOT_FOUND` | 场景引用的 `fontId` 不存在（`details.fontId`） |
| 400 | `EMPTY_IMAGE` | 上传的图片字节数为 0 |
| 400 | `EMPTY_FONT` | 上传的字体字节数为 0 |
| 400 | `REQUEST_ABORTED` | 客户端在请求过程中断开 |
| 404 | `SCENE_NOT_FOUND` | 场景不存在或已删除 |
| 404 | `ASSET_NOT_FOUND` | 图片元数据或原文件不存在 |
| 404 | `FONT_NOT_FOUND` | 字体元数据或原文件不存在 |
| 404 | `NOT_FOUND` | 未知地址或静态文件不存在 |
| 405 | `METHOD_NOT_ALLOWED` | 已知 API 路径用了不支持的方法 |
| 413 | `PAYLOAD_TOO_LARGE` | 超过 JSON、图片或字体字节上限 |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | 上传时 `Content-Type` 不在该资源的支持列表里（图片四种、字体四种） |
| 415 | `UNSUPPORTED_IMAGE` | 字节内容不是 PNG / JPEG / WebP / GIF |
| 415 | `UNSUPPORTED_FONT` | 字节内容不是 TTF / OTF / WOFF / WOFF2 |
| 415 | `MIME_MISMATCH` | 声明的类型与实际文件头不一致 |
| 507 | `SCENE_LIMIT_REACHED` | 场景数达到上限（默认 1,000），先删除旧场景 |
| 500 | `INTERNAL_ERROR` | 未预期错误；详细堆栈只打印在服务终端 |

## 8. 请求约定与限制

| 限制 | 默认值 | 来源 |
| --- | --- | --- |
| JSON 正文 | 64 KB | `server/config.mjs` 的 `maxJsonBytes` |
| 单张图片 | 8 MB | `.env` 的 `MOTE_MAX_IMAGE_MB`（1–100） |
| 单个字体 | 5 MB | `.env` 的 `MOTE_MAX_FONT_MB`（最高 20） |
| 已保存场景 | 1,000 个 | `maxScenes` |
| 同时监听地址 | `127.0.0.1:4317` | `.env` 的 `MOTE_HOST` / `MOTE_PORT` |
| 允许跨域调用 API 的来源 | `*` | `.env` 的 `MOTE_CORS_ORIGIN` |

CORS 预检响应允许 `GET, POST, PATCH, DELETE, OPTIONS` 以及请求头 `Content-Type, Accept`。请求正文的 `Content-Type` 建议始终使用 `application/json; charset=utf-8`；服务端目前按正文内容解析 JSON，不依赖这个头决定是否接受请求。

## 9. 用 curl 的完整例子

PowerShell 中 `curl` 可能是 `Invoke-WebRequest` 的别名，建议写 `curl.exe`。

```powershell
# 1. 保存一个文字场景
$sceneJson = @'
{"title":"Hello","source":{"kind":"text","text":"Hello, light."},"colors":{"mode":"gradient","from":"#57efd0","to":"#7a84ff"}}
'@
$sceneJson | curl.exe -X POST http://127.0.0.1:4317/api/v1/scenes `
  -H "Content-Type: application/json" --data-binary "@-"

# 2. 上传一张图片（把 .\heart.png 换成你的文件）
curl.exe -X POST http://127.0.0.1:4317/api/v1/assets `
  -H "Content-Type: image/png" `
  --data-binary "@.\heart.png"

# 3. 用返回的 asset.id 创建图片场景（把 as_… 换成上一步的 id）
$imageJson = @'
{"title":"My image","source":{"kind":"image","assetId":"as_0123456789ab"},"colors":{"mode":"original"}}
'@
$imageJson | curl.exe -X POST http://127.0.0.1:4317/api/v1/scenes `
  -H "Content-Type: application/json" --data-binary "@-"

# 4. 上传一个字体（把 .\my-font.woff2 换成你的文件，类型与真实格式一致）
curl.exe -X POST "http://127.0.0.1:4317/api/v1/fonts?name=My%20Typeface" `
  -H "Content-Type: font/woff2" `
  --data-binary "@.\my-font.woff2"

# 5. 在场景里使用返回的 font.id（把 ft_… 换成上一步的 id）
$fontJson = @'
{"title":"My typeface","source":{"kind":"text","text":"Custom","font":"custom","fontId":"ft_0123456789ab"},"effect":{"motion":"orbit"}}
'@
$fontJson | curl.exe -X POST http://127.0.0.1:4317/api/v1/scenes `
  -H "Content-Type: application/json" --data-binary "@-"
```

在 macOS / Linux 的 shell 里，可以用 here-document（`curl ... --data-binary @- <<'JSON'`）把 JSON 从标准输入交给 `curl`；或者使用浏览器 SDK、[Node.js 示例](../sdk/examples/create-scene.mjs)，不必手写引号。
