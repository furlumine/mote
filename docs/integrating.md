# 让其他应用接入 Mote

这份指南回答一个实际问题：**我的应用要具备什么，才能使用 Mote？**

最短的答案是：

> 应用能发送 HTTP 请求，并且能在某个地方显示网页（iframe 或 WebView）。它不需要包含 Mote 的粒子算法。

> **先确认你要哪一种集成。** 如果宿主本身是网页（或带 WebView 的桌面程序），并且希望**完全不需要运行 Mote 服务**，请看 [嵌入式渲染指南](embedding.md)：把约 28 KB 的 `sdk/embed/mote-embed.js` 直接放进程序即可。本文其余部分讲的是由本地 Mote 服务提供 API、场景库和 `/embed/:id` 画布的集成方式。

如果你使用网页技术做应用，可以直接用 iframe 或浏览器 SDK；如果用 Python、C#、C++ 等语言，用 HTTP 创建场景，再把返回的地址交给系统的网页控件。

---

## 1. 开始前

先在 Mote 项目目录运行：

```powershell
npm start
```

默认地址是 `http://127.0.0.1:4317`，后面把这一节里的 `ORIGIN` / `MOTE_ORIGIN` 都设成这个值。如果你改了端口或通过反向代理访问，请换成客户端实际能访问的完整协议、主机和端口。

工作台在 `ORIGIN/studio`。第一次使用，建议先在工作台保存一个场景，确认视觉和参数，再把它接入程序。

### 新功能速查：运动、字体与示例

- **可编辑动画**：场景的 `effect.motion` 可设为 `drift`（漂浮，默认）、`wave`（波浪）、`orbit`（环绕）、`pulse`（呼吸）、`ripple`（涟漪）、`spiral`（螺旋）、`rain`（雨落）、`bloom`（绽放）；`effect.shape` 可设为 `dot`（圆点，默认）、`square`（方块）、`diamond`（菱形）、`star`（星形）。`speed`、`chaos`（运动幅度）、`size`、`glow` 可继续随场景更改；实时更新时把新的运动字段放进 `render.setScene()` 的完整场景即可。
- **示例动画**：工作台的「示例动画」有 16 个完整示例，覆盖全部 8 种运动方式。载入后改任何字段，再保存会新建一个场景，不会覆盖原示例。嵌入示例 [sdk/examples/embedded-web.html](../sdk/examples/embedded-web.html) 自带 6 个可切换示例。
- **自定义字体（服务版）**：把 TTF / OTF / WOFF / WOFF2 文件的原始字节 `POST /api/v1/fonts?name=…`，`Content-Type` 用 `font/ttf`、`font/otf`、`font/woff` 或 `font/woff2`。得到 `font.id` 后，把场景写成 `source: { kind: "text", text: "…", font: "custom", fontId: font.id }`。字体保存在服务的数据目录里，重新打开场景仍会使用它。
- **自定义字体（嵌入版）**：不需要服务，直接在文字场景里写 `source: { kind: "text", text: "…", fontSrc: "fonts/my-font.woff2" }`，字体文件放在宿主网页自己的资源里。跨源字体服务需要提供 CORS 响应头。

更详细的字段、上传接口和错误码见 [HTTP API 参考](api.md)，嵌入库的 `fontSrc`、`resolveFontUrl` 与 `effect.motion` 示例见 [嵌入式渲染指南](embedding.md)。

---

## 2. 方式 A：直接嵌入已有场景（最简单）

### 适合

- 你的网页、Electron、Tauri 或带 WebView 的桌面应用已经能打开一个网址。
- 场景是固定的；需要时再更新。

### 步骤

1. 在 `ORIGIN/studio` 调好效果，点击 **保存场景**。
2. 点击 **嵌入此场景**，复制 iframe 代码。
3. 粘贴到网页中，或把 `src` 的地址交给 WebView。

```html
<iframe
  src="http://127.0.0.1:4317/embed/sc_0123456789ab"
  title="Mote 粒子动画"
  loading="lazy"
  style="width: 100%; aspect-ratio: 1200 / 600; border: 0; border-radius: 18px"
></iframe>
```

如果场景是透明背景，iframe 默认也是透明的，它会显示宿主页面背后的颜色（在支持透明的 WebView 里）。场景是实色背景时，画布会铺满 iframe 的视口。

### 尺寸

- `width: 100%; aspect-ratio: 1200 / 600` 会按场景比例适应容器。
- 嵌入页会把场景等比放在视口里，不拉伸粒子。所以 iframe 的宽高比和场景不一致时，实色背景仍铺满，但粒子区域会居中留边。
- 想得到最佳效果，让 iframe 的宽高比与 `scene.canvas.width / scene.canvas.height` 一致，例如 1200:600 就是 2:1。
- 最小推荐宽度约 320 px；如果容器非常小，文字和粒子可能拥挤。

### 更新

在工作台修改并再次保存后，已有的 `embedUrl` 不变，下次 iframe 重新加载时会显示新版本。已经在显示的 iframe 不会自动重新加载；宿主程序需要重新设置 `src`，或使用下面的 SDK 实时更新。

---

## 3. 方式 B：浏览器内的 JavaScript SDK

### 适合

- 宿主是普通网页、Electron 的渲染进程或带网页视图的桌面应用。
- 想用代码创建场景、上传图片、调整尺寸、之后实时换文字或暂停动画。

### 最小例子

```html
<div id="my-render"></div>

<script src="http://127.0.0.1:4317/sdk/mote.js"></script>
<script>
  async function start() {
    const ORIGIN = "http://127.0.0.1:4317";

    const scene = await Mote.createScene(
      {
        title: "My heading",
        source: { kind: "text", text: "Make it move.", font: "serif" },
        effect: { type: "particles", motion: "wave", count: 3200, speed: 0.45, chaos: 0.55 },
        colors: { mode: "gradient", from: "#c6ff5e", to: "#ff8066" },
        canvas: { width: 1200, height: 600, background: "#080b11" },
      },
      { origin: ORIGIN },
    );

    const render = Mote.mount("#my-render", scene.embedUrl, {
      origin: ORIGIN,
      aspectRatio: `${scene.canvas.width} / ${scene.canvas.height}`,
      borderRadius: "18px",
      title: "My heading particles",
    });

    await render.ready;
    console.log("画布显示完成", scene.id);
  }

  start();
</script>
```

普通的 `<script>` 不能直接写顶层 `await`，所以例子把异步代码放在了 `async function start()` 里。SDK 自己通过普通 `<script>` 加载，不需要把宿主页面改成模块类型。仓库里的示例 [sdk/examples/minimal-web.html](../sdk/examples/minimal-web.html) 也可以直接运行。

### 跨端口 / 跨域名

`origin` 是 Mote 服务的协议、主机和端口，不是宿主网页的地址。

- 宿主在 `http://localhost:3000`，Mote 在 `http://127.0.0.1:4317`：**必须传 `{ origin: "http://127.0.0.1:4317" }`**，或者先 `Mote.configure({ origin: "..." })`。
- 宿主也是由 Mote 在 `http://127.0.0.1:4317` 提供（例如 `/examples/minimal-web.html`）：可以省略，SDK 默认使用页面 origin。
- 服务默认 `MOTE_CORS_ORIGIN=*`，允许浏览器从其他源调用 API。如果你把它改成了某个具体来源，记得与宿主地址一致。

浏览器会把 `http://127.0.0.1:4317` 和 `http://localhost:4317` 当作不同 origin。请在整个应用里统一用一种写法。若你想让 SDK 自动用当前页面 origin，而服务绑定的是 `localhost`，那么页面也要用 `localhost` 打开，而不是 `127.0.0.1`。

### 上传图片并制作图片场景

```html
<input id="pick" type="file" accept="image/png,image/jpeg,image/webp,image/gif" />
<div id="my-render"></div>

<script src="http://127.0.0.1:4317/sdk/mote.js"></script>
<script>
  const ORIGIN = "http://127.0.0.1:4317";
  let render = null;

  document.getElementById("pick").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;

    // asset.id 保存了原图；场景通过 assetId 引用它。
    const asset = await Mote.uploadImage(file, { origin: ORIGIN });

    const scene = await Mote.createScene(
      {
        title: "My image",
        source: { kind: "image", assetId: asset.id },
        colors: { mode: "original" },
        effect: { count: 3600, speed: 0.45 },
      },
      { origin: ORIGIN },
    );

    if (!render) {
      render = Mote.mount("#my-render", scene.embedUrl, {
        aspectRatio: `${scene.canvas.width} / ${scene.canvas.height}`,
        borderRadius: "18px",
      });
      await render.ready;
    } else {
      await render.setScene(scene);
    }
  });
</script>
```

`Mote.uploadImage` 接受浏览器 `File` 或 `Blob`。它把原始字节直接传给 `POST /api/v1/assets`，并不会把图片转成 base64。SVG 会被拒绝；透明背景 PNG 最容易生成清楚的人物、图标或 logo 轮廓；普通照片会填满整个矩形区域。

### 不刷新页面实时更新

`render.setScene(settings)` 只改变当前 iframe 里的画面，**不会写入服务端**。下次别人打开这个 `embedUrl` 时仍是旧版本。若希望保存下来，先调用 `Mote.updateScene(scene.id, patch, { origin })` 或直接 PATCH API。

```javascript
// 只换显示：当前打开的画布立刻变化，不保存。
await render.setScene({
  title: "Live change",
  source: { kind: "text", text: "New words", font: "serif" },
  effect: { motion: "orbit", count: 3600, speed: 0.45, chaos: 0.55, size: 1.8, glow: 0.55 },
  colors: { mode: "gradient", from: "#57efd0", to: "#7a84ff", color: "#c6ff5e", angle: 35 },
  canvas: { width: 1200, height: 600, background: "#080b11" },
  seed: 20261220,
});

// 同时保存到服务端。
const updated = await Mote.updateScene(scene.id, { title: "Live change" }, { origin: ORIGIN });
```

`setScene` **不会**把新内容与旧场景合并；它会按一个新手场景来校验，缺少的字段会回到默认值。所以推荐传入完整场景，例如保存的完整设置，或 `Mote.updateScene()` 返回的 `updated`。SDK 不会自动把 PATCH 的结果推送到已经打开的 iframe。

### 画布控制

```javascript
render.pause();     // 暂停时间推进
render.play();      // 继续播放
render.replay();    // 时间归零，重新播放入场
render.destroy();   // 移除 iframe 与消息监听；离开页面时调用
```

`render.ready` 是一个 Promise：等到嵌入页完成取样并开始显示后兑现。如果地址写错、服务停止、场景被删除或浏览器无法加载，它会失败；SDK 示例中的 `try/catch` 可以把错误显示给用户。

### 直接使用消息协议（不加载 SDK）

高级用法可以在自己的页面监听 `iframe` 的 `message` 事件并发送消息。协议定义、消息类型与 origin 说明见 [api.md 的「嵌入页消息协议」](api.md#6-嵌入页消息协议)。一般不需要这样做，SDK 已经封装了就绪等待、错误和请求编号匹配。

---

## 4. 方式 C：任何语言，直接调用 HTTP 和 WebView

### 适合

- Python、C#、C++、Go、Java 等非浏览器程序。
- 或者你的网页不使用 SDK，只想直接用 `fetch`。

### 例子：Python 创建文字场景

Python 3.7+ 自带 `urllib`，不需要额外安装库：

```python
import json
import urllib.error
import urllib.request

ORIGIN = "http://127.0.0.1:4317"

scene = {
    "title": "From Python",
    "source": {"kind": "text", "text": "Hello from Python", "font": "serif"},
    "effect": {"motion": "pulse", "count": 3200, "speed": 0.45, "chaos": 0.55},
    "colors": {"mode": "gradient", "from": "#c6ff5e", "to": "#ff8066"},
    "canvas": {"width": 1200, "height": 600, "background": "#080b11"},
}

request = urllib.request.Request(
    ORIGIN + "/api/v1/scenes",
    data=json.dumps(scene).encode("utf-8"),
    headers={"Content-Type": "application/json"},
    method="POST",
)

try:
    with urllib.request.urlopen(request) as response:
        created = json.load(response)["scene"]
except urllib.error.HTTPError as error:
    print("Mote 返回错误：", error.read().decode("utf-8"))
    raise

print("场景编号：", created["id"])
print("嵌入地址：", created["embedUrl"])

# 下一步：把 created["embedUrl"] 交给你的 WebView 控件显示。
```

### 从其他语言上传图片

把图片文件的字节作为请求正文，`Content-Type` 使用正确类型：

```http
POST /api/v1/assets HTTP/1.1
Host: 127.0.0.1:4317
Content-Type: image/png
Content-Length: 12345

<原始 PNG 字节>
```

不要用 JSON 包住字节，也不要发送 `multipart/form-data`。得到 `asset.id` 后，用 `source: {"kind": "image", "assetId": asset.id}` 创建场景。

### 从其他语言上传自定义字体

字体同样以原始字节上传，不要包成 JSON 或 multipart。`Content-Type` 必须与真实格式一致（`font/ttf`、`font/otf`、`font/woff`、`font/woff2`），默认单个文件最大 5 MB：

```http
POST /api/v1/fonts?name=My%20Typeface HTTP/1.1
Host: 127.0.0.1:4317
Content-Type: font/woff2
Content-Length: 24576

<原始 WOFF2 字节>
```

返回的 `font.id`（形如 `ft_0123456789ab`）用于文字场景：

```json
{
  "source": {
    "kind": "text",
    "text": "My words",
    "font": "custom",
    "fontId": "ft_0123456789ab"
  },
  "effect": { "motion": "ripple" }
}
```

可以用 `GET /api/v1/fonts` 列出已上传的字体；`GET /api/v1/fonts/:id/content` 返回字体文件本身。上传和错误码的完整说明见 [api.md](api.md)。

### 在桌面或手机程序里显示

拿到 `embedUrl` 后，需要由能执行 JavaScript 的网页控件加载它：

| 宿主技术 | 常用承载方式（示例） |
| --- | --- |
| Electron / Tauri | `<iframe>`、`WebContentsView` / WebView |
| Windows WPF / WinForms | WebView2 控件，`Source = new Uri(embedUrl)` |
| Qt | `QWebEngineView` |
| Python 桌面 | PySide6 / PyQt6 的 `QWebEngineView` |
| Android / iOS | 系统 WebView / WKWebView |
| 有内嵌浏览器的游戏引擎或工具 | 把地址交给其浏览器组件或 iframe 能力 |

具体控件 API 由宿主框架决定，Mote 只提供一个标准网页地址。上表是方向示例，不是 Mote 附带的代码或已验证的所有框架适配。

### 如果目标程序不能显示网页

v0.1 没有可直接显示在你自己的绘制 API 上的逐帧数据，也没有视频流接口。可行方向：

1. 用工作台导出 PNG 静帧，作为静态图使用。
2. 使用带 WebView 的外壳程序显示粒子动画。
3. 在后续版本中，通过 API 取得帧数据或由服务端生成 GIF/视频（当前没有实现）。

### 如果 Mote 和程序不在同一台电脑

默认服务只监听 `127.0.0.1`，只有同一台电脑能访问。跨机器使用时必须同时考虑：

1. 在 Mote 的 `.env` 中设置 `MOTE_HOST=0.0.0.0`（或具体的局域网网卡地址），并重启。
2. 防火墙允许该端口。
3. 确认客户端能访问的 `embedUrl`：建议把 `MOTE_PUBLIC_BASE_URL` 设成客户端实际访问的地址，例如 `http://192.168.1.20:4317`。
4. 建议放在带 HTTPS 和身份验证的反向代理后。v0.1 本身**没有登录或访问令牌**，不应直接暴露给不可信网络。

浏览器会限制从 HTTPS 页面加载 HTTP 资源（混合内容）；如果宿主页面是 HTTPS，Mote 的地址通常也需要通过 HTTPS 反向代理提供。

---

## 5. 在上层程序里管理场景

### 更新设置

```http
PATCH /api/v1/scenes/sc_0123456789ab
Content-Type: application/json

{ "effect": { "speed": 0.7 }, "colors": { "mode": "solid", "color": "#ffcc66" } }
```

返回完整的最新场景。只有 `effect.speed`、`colors.mode`、`colors.color` 改变。之后：

- 重新加载 iframe，或把更新后的场景通过 `render.setScene(updated)` 推给已有画布（不保存）。
- 从文字切图片时，`source.kind` 变化会整体替换 `source`。

### 删除

`DELETE /api/v1/scenes/:id` 返回 `204`。之后已有的 `embedUrl` 不能加载，嵌入页会显示「无法显示这个场景」。依赖它的应用应该捕获这个错误或事先更新自己的记录。

### 列出

`GET /api/v1/scenes?limit=100` 返回最近更新的场景与 `total`，可用于应用自己的管理页面。`Scene.studioUrl` 可以直接在浏览器里打开该场景的编辑工作台。

### 应用接入检查表

- [ ] 程序的 HTTP 请求能访问 Mote 的 origin（同机、局域网或反向代理地址）。
- [ ] 如果宿主与 Mote 不同源，`origin` 设置正确，且未被限制 CORS。
- [ ] 保存了 `scene.id` 或 `embedUrl`；如果更新了设置，知道是否要调用 PATCH 保存。
- [ ] 显示容器有合理的宽高比、非零宽高和足够的对比背景。
- [ ] 处理网络不可用、场景 404、取样失败（`render.ready` 被拒绝或 `mote:error`）。
- [ ] 宿主离开页面时调用 `render.destroy()`，或卸载 WebView。
- [ ] 图片来自上传接口，使用受支持格式并遵守大小上限。
- [ ] 不把无认证的本地端口直接暴露到公网。

---

## 6. 实时更新与生命周期细节

SDK 的控制器：

```javascript
const render = Mote.mount("#target", embedUrl, {
  aspectRatio: "2 / 1",
  borderRadius: 16,
});

await render.ready;       // 第一帧已经准备好
render.pause();           // 暂停时间推进
render.play();
render.replay();          // 重新播放入场

const updated = await Mote.updateScene(sceneId, { source: { text: "Changed" } }, { origin: ORIGIN });
await render.setScene(updated);  // 当前 iframe 立即显示新内容

render.destroy();         // 移除画布与所有监听器
```

- `setScene` 只影响当前 iframe，不改变服务器中的场景。要保存，调用 `Mote.updateScene` 或 `PATCH`。
- 处于暂停状态时 `setScene` 会更新内容但保持静止；如果希望继续动，调用 `play()`。
- 多次快速调用 `setScene` 时，嵌入页与引擎会丢弃过期的图片加载结果；不过生产代码仍建议在上一次 Promise 完成后再发送下一次。
- 嵌入页初始失败（场景不存在、服务断开、图片坏掉）时，`ready` 被拒绝；SDK 会把错误消息交给页面。

---

## 7. 常见问题排查

| 现象 | 可能原因 | 处理 |
| --- | --- | --- |
| `createScene` 报无法连接 | 服务终端关闭，或者 `origin` 端口错误 | 重新 `npm start`；确认 `ORIGIN/health` 能返回 JSON |
| 浏览器控制台出现 CORS 错误 | 宿主页面来自另一个源，但服务没有允许它 | 本地默认 `MOTE_CORS_ORIGIN=*`；如果改过，设为宿主 origin 或改回 `*` |
| `Mote is not defined` | SDK 脚本尚未加载成功，或 CSP 阻止了外部脚本 | 确认 `<script src=".../sdk/mote.js">` 可访问；宿主页 CSP 允许该来源 |
| iframe 显示「无法显示这个场景」 | 场景 id 错了、被删除，或服务地址变了 | 重新保存，使用最新的 `embedUrl`；检查 `GET /api/v1/scenes/:id` |
| iframe 空白但页面能打开 | 容器宽高为 0，或受宿主父级 CSS 影响 | 给容器明确宽高或 `aspect-ratio`；测试 `style="width:100%;aspect-ratio:2/1"` |
| 宿主 HTTPS 页面中 iframe 不显示 | 混合内容：页面 HTTPS，地址 HTTP | 通过 HTTPS 反向代理 Mote，并设置 `MOTE_PUBLIC_BASE_URL` |
| 透明背景变成黑色 | 宿主背景或 WebView 不透明 | 给宿主容器设置想要的背景；透明效果取决于承载页面的背景与 WebView 配置 |
| 缩略图不更新 | 显示的是上一次保存版本，或 iframe 没刷新 | 在工作台再次保存；重新设置 `src` 或使用 `render.setScene` |
| 图片上传后提示 415 | 文件不是 PNG/JPEG/WebP/GIF，或声明的 MIME 不对 | 换格式，或让上传代码使用文件真实 MIME |
| 字体上传后提示 415 | 不是有效的 TTF/OTF/WOFF/WOFF2，或 `Content-Type` 与真实格式不一致 | 确认字体文件有效，并使用对应的 `font/…` 类型 |
| 场景报 `FONT_NOT_FOUND` | 引用了不存在的 `fontId`，或服务的数据目录被换过 | 重新上传字体并用返回的 `font.id`；确认 `MOTE_DATA_DIR` 没变 |
| 中文或特殊字符显示成方块 | 当前字体没有这些字形 | 换内置字体，或上传包含相应字形的字体并设为 `font: "custom"` |
| 导出的 PNG 是空白的 | 导出发生在入场动画刚刚开始的瞬间 | 等画布完全出现（约 1.3 秒）后再导出 |
| 图片变成一整块方形粒子 | 原图没有透明背景 | 用透明 PNG，或仅把当前效果当作铺底纹理使用 |

## 8. 对外部应用的升级承诺

- `/api/v1/` 路径结构与 `/embed/sc_…` 的地址格式保持稳定。
- 场景新增的可选字段会在 v1 内向后兼容；已有字段语义不变。
- 现在创建的场景，以后可以用同一 `embedUrl` 继续打开。
- 应用真正需要固定依赖的是：HTTP API v1、`embedUrl`、SDK 的 `createScene` / `uploadImage` / `mount` / `setScene`；工作台内部 HTML/CSS 不是给外部程序依赖的接口。
- 如果将来引入不兼容变化，会使用新的 API 版本并保留 v1 的过渡支持。

---

## 9. 让宿主程序自动启动 Mote（使用者不用手动运行）

Mote 目前是一个**独立的本地服务**，不是链接进宿主程序进程的库。所谓“把 Mote 集成进另一个程序，让那个程序自己用它”，需要由宿主程序或 Windows 负责自动启动服务。常见有三种做法。

### 9.1 一直运行的本地服务（现在推荐）

让 Mote 在 Windows 登录时静默启动，其他程序直接使用它：

1. 给 `Mote.exe` 创建一个快捷方式，把快捷方式「目标」改为类似 `"…\Mote.exe" --silent`。
2. 按 `Win+R`，输入 `shell:startup` 并回车。
3. 把这个快捷方式放入打开的「启动」文件夹。

之后 Windows 每次登录都会静默启动 Mote：没有浏览器、没有托盘图标、没有通知。任何应用都可以直接访问 `http://127.0.0.1:4317`，不需要用户再手动打开 Mote。要临时管理或退出它，双击普通的 `Mote.exe` 恢复托盘图标即可。

这适合本机的多个程序共享同一个 Mote 服务，也不会出现为每个程序重复复制运行时的问题。注意：宿主程序如果被发给别人，别人的电脑上也需要 Mote 的便携包和这个自动启动设置；只发送场景地址不会把 Mote 一起发送过去。

### 9.2 宿主程序启动时自动拉起随附的 Mote

如果宿主程序是桌面程序（Electron、Tauri、C#、Python 等），并且能启动本机的其他程序，可以把 `Mote.exe` 的整个便携文件夹随程序一起分发，然后：

```text
宿主程序启动
  ↓
GET http://127.0.0.1:4317/api/v1/health
  ├─ 正常：直接使用 Mote
  └─ 连不上：启动随包的 Mote.exe --silent
              ↓
           每秒检查一次 /health，最多等 25 秒
              ↓
           创建场景 → 把 scene.embedUrl 放进 iframe 或 WebView
```

Node.js / Electron 中启动便携版的示例：

```javascript
import { spawn } from "node:child_process";

const MOTE_EXE = "C:\\path\\to\\Mote\\Mote.exe";
const HEALTH = "http://127.0.0.1:4317/api/v1/health";

async function healthy() {
  try {
    const response = await fetch(HEALTH, { cache: "no-store" });
    return response.ok;
  } catch {
    return false;
  }
}

export async function ensureMote() {
  if (await healthy()) return;

  spawn(MOTE_EXE, ["--silent"], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  }).unref();

  for (let attempt = 0; attempt < 100; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    if (await healthy()) return;
  }
  throw new Error("Mote 没有在 25 秒内启动。");
}
```

然后创建或读取场景，把 `embedUrl` 交给 `iframe` / WebView。`--silent` 不会打开浏览器或托盘图标，但 Mote 服务会继续运行，供其他程序再次使用。

注意：

- 当前便携版的启动器是**单实例共享服务**：如果第一个 Mote 已经在运行，第二份 `Mote.exe --silent` 不会另起一个服务。请让这些应用共用默认端口 4317 的 Mote，而不是每个应用都试图启动自己的独立副本。
- `Mote.exe --silent` 是共享常驻的：宿主程序退出后 Mote 默认继续运行。如果要让 Mote 也随宿主程序一起退出，可以改为由宿主程序直接管理内置 `node.exe` 子进程；这需要按具体框架单独实现，当前便携版没有为宿主应用提供“随父进程退出”的开关。
- 普通网页（在浏览器沙箱里的 JavaScript）**不能**直接启动本地 EXE。网页类宿主应使用 9.1 的常驻服务、要求用户自行运行 Mote，或把 Mote 部署到服务器（需要 HTTPS、身份认证等，v0.1 默认未配置）。

### 9.3 把 Mote 架到服务器上

把 Mote 运行在一台各应用都能访问的机器上，返回的 `embedUrl` 使用那台机器的外部地址。这需要额外的网络、HTTPS、身份认证和反向代理配置；Mote v0.1 没有登录和权限系统，不能直接裸露到公网。对当前“本机多个程序共用”的目标，9.1 最简单，9.2 更适合未来分发给别人的桌面应用。
