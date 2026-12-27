![Mote — text turned to light](github/social-preview.png)

<div align="center">

**Text, turned to light.**

A local particle renderer for words and images — a visual studio, HTTP API, Windows tray app and a server-free browser embed.

[简体中文文档 →](README.zh-CN.md)

![Version](https://img.shields.io/badge/version-0.2.0-c8ff62?style=flat-square)
![Node.js](https://img.shields.io/badge/Node.js-22%2B-339933?style=flat-square&logo=node.js&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-x64-0078D6?style=flat-square&logo=windows&logoColor=white)
![Embed size](https://img.shields.io/badge/embed-~28%20KB-c8ff62?style=flat-square)

</div>

## What is Mote?

Mote turns text and pictures into moving silhouettes made of particles. Each particle follows its own slow, chaotic drift around a sampled point, keeping the original shape readable while the canvas comes alive. Colours can stay true to the source image or be replaced with a custom gradient or solid tint.

Everything uses the same browser-based rendering engine, in three forms:

| Form | Best for | Entry point |
| --- | --- | --- |
| **Embedded renderer** | Websites and web-based desktop apps that want Mote inside, with no server | [`sdk/embed/mote-embed.js`](sdk/embed/mote-embed.js) |
| **Local studio + HTTP API** | Designing scenes, saving a library, sharing one canvas across programs | `npm start` → `http://127.0.0.1:4317/studio` |
| **Windows portable app** | One-click use on Windows with no terminal, plus tray and silent modes | `scripts/build-windows.ps1` → `dist/Mote-Windows-x64.zip` |

## Highlights

- **Text & image particles** — multiline text, Chinese text, three font styles and custom fonts, transparent PNG silhouettes and original image colours.
- **8 motions and 4 particle shapes** — drift, wave, orbit, pulse, ripple, spiral, rain and bloom, with dot, square, diamond and star particles.
- **A proper studio** — live canvas, particle count, speed, chaos, size and glow, colour presets, transparent/ink/paper backgrounds, four canvas presets (wide, classic, square, portrait), 16 sample animations, undo/redo, pause, replay, PNG export, WebM video recording (3/5/8 s, 30 fps), scene JSON export/import and a saved-scene library.
- **Embed in a page with no server** — copy one ~28 KB file and call `MoteEmbed.mount(...)`. No iframe, port, account or runtime npm dependencies.
- **Use it as a local service** — a complete HTTP API for creating, updating and deleting scenes, a browser SDK for iframes, and WebView-ready embed pages.
- **Windows app included by build** — bundled Node runtime, a tray icon that can be hidden and restored, true `--silent` startup, and a Chinese quick-start guide.
- **Built to be extended** — deterministic seeds, a shared scene contract, an effect registry, and tests for the engine, API and real browser flows.

## Quick start

### 1 · Embed directly into a web app

Copy [`sdk/embed/mote-embed.js`](sdk/embed/mote-embed.js) next to your page and add:

```html
<div id="art"></div>
<script src="./mote-embed.js"></script>
<script>
  const view = MoteEmbed.mount("#art", {
    source: { kind: "text", text: "Make it move.", font: "serif" },
    effect: { count: 3200, speed: 0.45, chaos: 0.55 },
    colors: { mode: "gradient", from: "#c6ff5e", to: "#ff8066" },
    canvas: { width: 1200, height: 600, background: "#080b11" }
  }, {
    aspectRatio: "2 / 1",
    borderRadius: "18px"
  });

  view.ready.catch((error) => console.error(error));
</script>
```

That renders entirely inside the host page — no Mote server, no iframe and no network request. Change scenes later with `await view.setScene(nextScene)`, or use `pause()`, `play()`, `replay()`, `exportPng()` and `destroy()`.

For images, pass `source: { kind: "image", src: "images/my-image.png" }` with `colors: { mode: "original" }`. See the [embedding guide](docs/embedding.md) for the full API and options, or open the offline demo [`sdk/examples/embedded-web.html`](sdk/examples/embedded-web.html) directly from disk.

### 2 · Run the studio and service

Requires Node.js 22 or newer.

```bash
npm start
```

Open `http://127.0.0.1:4317/studio`. No `npm install` is needed just to run the service or tests.

Create a scene from any program:

```javascript
const response = await fetch("http://127.0.0.1:4317/api/v1/scenes", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    title: "Hello, light.",
    source: { kind: "text", text: "Hello, light." },
    colors: { mode: "gradient", from: "#57efd0", to: "#7a84ff" }
  })
});

const { scene } = await response.json();
// Put scene.embedUrl in an <iframe> or a desktop WebView.
```

### 3 · Build the Windows portable app

On Windows 10/11 x64, with Node.js 22+ installed:

```powershell
npm install
npm run build:embed
powershell -ExecutionPolicy Bypass -File .\scripts\build-windows.ps1
```

The result is a self-contained folder and ZIP in `dist/`. Double-click `Mote.exe` to open the studio; it runs a bundled Node runtime in the background. Right-click the tray icon to hide it or exit, or launch a shortcut with `--silent` for no browser, tray icon or notification. See the [packaging guide](docs/packaging.md).

## Screenshots

| Studio | Server-free embedded demo |
| :---: | :---: |
| ![Mote studio showing an image rendered as coloured particles](docs/screenshots/studio.png) | ![Mote running directly inside a local web page without a server](docs/screenshots/embedded.png) |

## How it fits together

```text
public/engine/                 shared browser renderer
       │
       ├─ studio/             visual workbench
       ├─ embed/ + server/    saved scenes, HTTP API, iframe player
       └─ sdk/embed/          single-file MoteEmbed for any web-based host
```

The core engine is dependency-free browser JavaScript: sampling, deterministic noise, palettes, particles, Canvas lifecycle and PNG export. The Node server only manages scenes, uploaded images, validation, static files and the embed page — it does not draw pixels. `MoteEmbed` bundles the same engine into one file with esbuild.

More detail: [architecture](docs/architecture.md) · [HTTP API](docs/api.md) · [integration guide](docs/integrating.md) · [embedding guide](docs/embedding.md) · [Windows packaging](docs/packaging.md).

## Tests

```bash
npm test                    # engine, scene contract, API and storage
npm run test:browser       # real Edge/Chrome flow; includes a zero-API embedded demo
```

On Windows, after building the portable app:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\test-packaged.ps1
powershell -ExecutionPolicy Bypass -File .\scripts\test-packaged.ps1 -Silent
```

The browser checks cover the studio, Chinese text, image upload and original colours, save/reopen, PNG export, iframe embedding, the live SDK example, the saved-scene library, an offline `file://` embedded demo with **zero `/api/` requests**, a relative-image embedded demo, a mobile-width layout, particle shapes, canvas presets, undo/redo, scene JSON export/import and WebM video recording. Engine and API tests run under `node:test`.

## Current scope

- v0.2.0 has one effect type: **particles**, with 8 motions, 4 particle shapes and 16 built-in sample animations. More motions can be added through the engine's motion/shape lists.
- Images with transparent backgrounds give the cleanest silhouettes; opaque photos become full rectangular particle fields. There is no automatic background removal.
- The embedded renderer needs a browser or WebView. Native programs with no web-view component should use the server/WebView route (or export a PNG for now).
- The local service has no accounts, auth or quotas and is intended for local, single-user use. Do not expose it directly to the internet.
- The studio records WebM video (3/5/8 s, 30 fps, transparent → ink black). The embedded controller exports PNG only; there is no GIF export and no matting/background removal.

The developer documentation in `docs/` is mainly in Chinese; the [embedding guide](docs/embedding.md) is in English.
