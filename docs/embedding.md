# Embedding Mote directly in a program

![The offline embedded Mote demo, opened directly from disk with no server](screenshots/embedded.png)

There are now two ways to put a Mote canvas inside another program:

| | Server-backed embed (existing) | **Embedded renderer (new)** |
| --- | --- | --- |
| What the host loads | `/embed/sc_…` in an iframe or WebView | `mote-embed.js` in its own page |
| Needs Mote service running | Yes | **No** |
| Needs a port or HTTP API | Yes — `127.0.0.1:4317` | No |
| Where scenes are saved | Mote `data/` + scene library | The host program (save JSON yourself) |
| Workbench / image upload | Yes, via service | No UI; host passes settings and image sources |
| Best for | Sharing one scene across apps, non-web hosts using a WebView | Web apps and web-based desktop apps that want Mote built in |

Both use the same sampling, colour and particle engine, so the animation looks the same.

## Quick start: no server, no iframe

Copy the single file [`sdk/embed/mote-embed.js`](../sdk/embed/mote-embed.js) into the host program’s web assets, then:

```html
<div id="art"></div>
<script src="./mote-embed.js"></script>
<script>
  const view = MoteEmbed.mount("#art", {
    source: { kind: "text", text: "Make it move.", font: "serif" },
    effect: { type: "particles", motion: "wave", count: 3200, speed: 0.45, chaos: 0.55 },
    colors: { mode: "gradient", from: "#c6ff5e", to: "#ff8066" },
    canvas: { width: 1200, height: 600, background: "#080b11" }
  }, {
    aspectRatio: "2 / 1",
    borderRadius: "18px"
  });

  view.ready.catch(function (error) {
    console.error("Mote embed failed:", error.message);
  });
</script>
```

That is the entire integration. `MoteEmbed.mount` creates a sized wrapper and a `<canvas>`, embeds the renderer, samples the text, and starts animating. There is no fetch to a server, no iframe, no port, and no installation.

The script is about 28 KB minified and has no runtime dependencies. You can also load it from a running Mote service at:

```text
http://127.0.0.1:4317/sdk/embed/mote-embed.js
```

For a self-contained app, copy the file rather than relying on that URL.

## Live demo

Open the offline demo in a browser by double-clicking:

```text
sdk/examples/embedded-web.html
```

It loads `../embed/mote-embed.js` directly from disk and keeps running with no Mote server. When Mote is running you can also open:

```text
http://127.0.0.1:4317/sdk/examples/embedded-web.html
```

The hosted demo loads a relative image (`assets/heart.png`). The local-file demo switches to a data URL for the image so it works under the stricter security rules browsers apply to `file://` pages.

The offline demo ships with six complete samples behind the chip buttons: **Neon Tide**, **Paper Breath**, **Orbit Me**, **Still Water**, **Hello, light.**, and **Slow Mint**. Each chip calls `setScene` with a full editable scene, so the effect, colours, canvas, and words can be changed. They cover the five motion modes listed in the table below without contacting a server.

## Motion modes

Set `effect.motion` to one of these strings. The default is `drift`, so scenes written for the earlier embed keep working.

| `effect.motion` | Label in the studio | What it does |
| --- | --- | --- |
| `drift` | 漂浮 / Drift | Slow, irregular particle wander around the sampled outline |
| `wave` | 波浪 / Wave | A wave travelling across the text or image |
| `orbit` | 环绕 / Orbit | Particles circle around their sampled positions |
| `pulse` | 呼吸 / Pulse | The whole outline gently grows and shrinks |
| `ripple` | 涟漪 / Ripple | Concentric ripples spread out from the centre |
| `spiral` | 螺旋 / Spiral | The whole silhouette slowly rotates around the canvas centre |
| `rain` | 雨落 / Rain | Particles fall like rain and wrap back to their starting position |
| `bloom` | 绽放 / Bloom | Particles open outwards along their radius, then draw back in |

## Particle shapes

Set `effect.shape` to change how each particle is drawn. The default is `dot`, so scenes written for the earlier embed keep working.

| `effect.shape` | Label in the studio | What it draws |
| --- | --- | --- |
| `dot` | 圆点 / Dot | A soft circular core with a halo |
| `square` | 方块 / Square | A square core |
| `diamond` | 菱形 / Diamond | A diamond core |
| `star` | 星形 / Star | An eight-pointed star core |

`effect.speed`, `effect.chaos`, `effect.size`, and `effect.glow` remain editable alongside the mode and shape. `chaos` is the motion range: at `0` the particles stay still. A complete example:

```javascript
await view.setScene({
  title: "Orbiting words",
  source: { kind: "text", text: "ORBIT\nME", font: "mono" },
  effect: {
    type: "particles",
    motion: "orbit",
    count: 4600,
    speed: 0.8,
    chaos: 1.05,
    size: 1.5,
    glow: 0.62
  },
  colors: { mode: "gradient", from: "#8be9fd", to: "#bd93f9", angle: 60 },
  canvas: { width: 1200, height: 600, background: "#07090f" },
  seed: 41003
});
```

The studio's **示例动画 / Sample animations** gallery uses sixteen such complete scenes covering all eight modes. Load one, change any control, and save it as a new scene; the original sample stays unchanged.

## Custom fonts

For the embedded renderer, keep your font file in your web assets and point `source.fontSrc` at it:

```javascript
await view.setScene({
  source: {
    kind: "text",
    text: "Set in my own typeface",
    fontSrc: "fonts/my-typeface.woff2"
  },
  effect: { motion: "wave", count: 3600 },
  colors: { mode: "gradient", from: "#c6ff5e", to: "#4ed7ff" },
  canvas: { width: 1200, height: 600, background: "#080b11" }
});
```

`fontSrc` can be a relative path, same-origin URL, or a cross-origin URL **only if the font host permits it with CORS headers** (`Access-Control-Allow-Origin`), because the browser loads it with the Font Loading API (`FontFace`). Use a TTF, OTF, WOFF, or WOFF2 file the browser supports. No font upload to Mote is involved in the server-free embed; `view.ready` / `setScene` reject if the file cannot be loaded.

If the host needs to map font identifiers itself, pass `resolveFontUrl(fontId)` in the mount options. This is useful when loading a scene exported from a running Mote service that has `source: { font: "custom", fontId: "ft_…" }`:

```javascript
const view = MoteEmbed.mount("#art", serverScene, {
  resolveFontUrl: (fontId) => `https://my-host/mote-fonts/${fontId}.woff2`
});
```

Inside the Mote studio/service the same feature works differently: upload the font file once, pick it from the font list, and save the scene. The service stores the original font and returns its URL in the scene response.

## Images

For a self-contained scene, give an image as `source.src` instead of an `assetId`:

```javascript
await view.setScene({
  title: "My image",
  source: { kind: "image", src: "images/logo.png" },
  effect: { count: 3600, speed: 0.45, chaos: 0.55, size: 1.8, glow: 0.55 },
  colors: { mode: "original" },
  canvas: { width: 1200, height: 600, background: "transparent" },
  seed: 20261220
});
```

`src` can be:

- a relative path such as `images/logo.png`, resolved relative to the host page;
- a same-origin absolute path or URL;
- a `data:` URL (the easiest option inside a `file://` page);
- a cross-origin URL **only if that server sends CORS headers** (`Access-Control-Allow-Origin`), because the engine must read pixels to build the particles.

Transparent PNGs make the clearest silhouettes. An opaque photo fills its whole rectangle. The embedded renderer supports PNG, JPEG, WebP, and GIF through the browser’s own image decoder.

If the scene uses `source: { kind: "image", assetId: "as_…" }` (the server scene format), pass `resolveAssetUrl` to map ids to URLs:

```javascript
const view = MoteEmbed.mount("#art", serverScene, {
  resolveAssetUrl: (assetId) => `https://my-host/mote-assets/${assetId}.png`
});
```

You can also pass a server scene with an image `assetId` and let the default resolver call the local Mote service. For a fully server-free app, use `src`.

## Updating and controlling a scene

`setScene` replaces the displayed scene; it does **not** merge with the old one. It resolves after the new scene has been built and drawn. Missing fields receive the same defaults as the HTTP API. Recommended: send a complete scene.

```javascript
// Replace the scene without a server or reload.
await view.setScene({
  source: { kind: "text", text: "New words", font: "serif" },
  effect: { count: 4200 },
  colors: { mode: "gradient", from: "#57efd0", to: "#7a84ff" }
});

view.pause();        // stop time
view.play();         // resume time
view.replay();       // restart the 1.25 s entrance animation

const pngBlob = await view.exportPng(); // current frame at scene resolution

view.destroy();      // cancel animation, remove listeners and DOM
```

If `setScene` fails (invalid settings, image blocked by CORS, missing image), it rejects. By default a small error message is also shown over the canvas. Call `setScene` again with valid settings to clear it; the previous scene is kept by the engine until a new one succeeds.

Keep your own scene JSON if you want to save presets — the embedded renderer does not provide a scene store or workbench UI.

## `MoteEmbed.mount(target, scene, options)`

`target` is a CSS selector, an `Element`, or a `DocumentFragment`. The renderer appends a `div.mote-embed-root` containing a `<canvas>`.

| Option | Default | Meaning |
| --- | --- | --- |
| `width` | `"100%"` | Wrapper width; a number is treated as pixels |
| `height` | none | Wrapper height; if omitted, `aspectRatio` is used |
| `aspectRatio` | scene’s `canvas.width / canvas.height` | Any CSS `aspect-ratio` value; auto-updates when a new scene has different dimensions |
| `maxWidth` | none | Optional CSS max-width for the wrapper |
| `borderRadius` | `0` | Clips the canvas to rounded corners; a number is pixels |
| `className` | none | Extra class added to the wrapper |
| `showErrors` | `true` | Set `false` to hide the built-in error overlay (use `onError` / `ready` instead) |
| `respectReducedMotion` | `true` | Slow animation when the OS “reduce motion” setting is on |
| `resolveAssetUrl(assetId)` | local Mote asset URL | Map server-format image `assetId`s to URLs |
| `resolveFontUrl(fontId)` | local Mote font URL | Map server-format custom `fontId`s to font file URLs |
| `onReady(controller)` | none | Called once when the first scene becomes ready |
| `onError(error, controller)` | none | Called for scene/update errors; does not replace the rejected Promise/`ready` |

The returned controller has:

| Member | Meaning |
| --- | --- |
| `ready` | Promise resolving to the controller after the first scene is ready; rejects on first failure |
| `element` | Wrapper DOM element (`div.mote-embed-root`) |
| `canvas` | The `<canvas>` used by the renderer |
| `setScene(scene)` | Promise; replace the displayed scene |
| `pause()` / `play()` / `replay()` | Animation controls; return the controller |
| `exportPng(scaleFactor?)` | Promise of a PNG `Blob`; scale factor defaults to 1 |
| `getScene()` | Copy of the normalized scene currently displayed, or `null` |
| `destroy()` | Stops the animation, removes the wrapper, and rejects `ready` if it is still pending |
| `version` | Renderer version string |

Global `MoteEmbed` also exposes `version`, `createDefaultScene`, and `normalizeScene`.

### Scene format

It is the same scene format documented in [api.md](api.md), with one embedded convenience:

- `source.kind: "text"` → `text`, `font` (`serif`, `sans`, `mono`, or `custom` with `fontId`); embedded convenience: `fontSrc` loads a host-supplied font file as `custom`
- `source.kind: "image"` → `src` in the embedded API; or `assetId` + resolver / local Mote asset
- `effect.motion` → `drift` (default), `wave`, `orbit`, `pulse`, `ripple`, `spiral`, `rain`, `bloom`; `effect.shape` → `dot` (default), `square`, `diamond`, `star`; with `count`, `speed`, `chaos`, `size`, `glow`

All other fields (`title`, `effect`, `colors`, `canvas`, `seed`, `schemaVersion`) and limits are identical. Unknown fields are rejected. Missing fields get defaults. When `colors.mode` is `original` on text, the engine falls back to the gradient.

## Use from a bundler / framework

`mote-embed.esm.js` is the ES-module build for Vite, webpack, Rollup, TypeScript projects, and similar:

```javascript
import { mount } from "./vendor/mote-embed.esm.js";

export function createMoteCanvas(container) {
  return mount(container, {
    source: { kind: "text", text: "Hello from a component" },
    colors: { from: "#57efd0", to: "#7a84ff" }
  });
}
```

Remember to call `destroy()` when the component unmounts, in React `useEffect` cleanup, in Vue `onBeforeUnmount`, etc.

## Embedding inside desktop programs

`mote-embed.js` is browser JavaScript. A desktop program can embed it inside a WebView/webview-style page:

- Electron: put the script and an HTML page into the renderer resources; import it there.
- Tauri: include it in the web frontend assets.
- WinForms/WPF with WebView2, Qt WebEngine, PySide6/PyQt `QWebEngineView`, Android/iOS WebView: load a local HTML file (or app-served page) that includes `mote-embed.js`.
- A native program with **no browser/WebView component** cannot run this JavaScript directly. For that case use the server-backed `/embed/sc_…` URL in a WebView, or keep using the PNG export / API until a native renderer exists.

If you are already embedding via the server URL and want to switch to a server-free canvas, copy the `sdk/embed` folder into your application and replace `<iframe src="http://127.0.0.1:4317/embed/…">` with the `MoteEmbed.mount` call above.

## How it works

`sdk/embed/src/index.js` imports the same modules as the Mote studio: `MoteRunner`, `scene`, `samplers`, `palettes`, and `effects/particles`. esbuild bundles them into one browser script:

- `sdk/embed/mote-embed.js` — IIFE build that defines global `MoteEmbed` (load with a classic `<script>`).
- `sdk/embed/mote-embed.esm.js` — ESM build for bundlers.

The embedded renderer never opens a network connection by itself. Text scenes with built-in fonts are rendered fully locally. Images are fetched by the browser from the `src` you provide; remote image hosts must allow CORS so `getImageData` can read pixels. If you supply `source.fontSrc` (or a server-format custom `fontId` with a resolver), the browser fetches that font file from the address you provide; built-in fonts need no request.

## Rebuild after engine changes

`esbuild` is a development-only dependency. Runtime use of Mote still needs **no** `npm install`.

```powershell
npm install
npm run build:embed
```

Then copy the rebuilt files from `sdk/embed/`. The Windows packaging script copies the whole `sdk` folder, so the next `scripts/build-windows.ps1` run includes them automatically.

## Common problems

| Symptom | Cause / fix |
| --- | --- |
| `MoteEmbed is not defined` | The `<script src="…/mote-embed.js">` path is wrong or CSP blocks it. Use the correct relative path or allow that script origin. |
| `MoteEmbed.mount 找不到容器` | The selector was evaluated before the target existed. Put the script after the target element or wait for the DOM. |
| Image scene fails with “图片无法读取” | Wrong `src`, blocked CORS, or a local-file page trying to read another local file. Use a data URL for `file://`, or serve both page and image from the same HTTP origin/WebView-served content. |
| Canvas is 0 height | Give the wrapper/target a width and either set `aspectRatio`, `height`, or a canvas size in the scene. |
| Font looks different | Built-in fonts use the browser/system stacks (Georgia/Segoe UI/Chinese system serif, etc.). For an exact typeface, supply a TTF/OTF/WOFF/WOFF2 file with `source.fontSrc` (or `resolveFontUrl`). |
| Custom font fails to load | Check that `fontSrc` is reachable, the file is a valid browser-supported font, and a cross-origin font host sends CORS headers. Built-in text needs no network. |
| Want to save the scene | Save your own scene JSON in the host app. The embedded engine does not write to Mote’s `data/`. |
| Need particle status | `view.ready` tells you when the first scene is ready; call `exportPng()` if you need a static image. |
