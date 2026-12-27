# Mote 0.2.0 — Complete Package

Everything created for Mote is collected in this folder. Pick the part you need:

| Folder | What it is | Start with |
| --- | --- | --- |
| `App-Windows/` | Ready-to-use Windows app. No Node.js installation or terminal needed. | Double-click `App-Windows/Mote.exe` |
| `Embed/` | Server-free renderer that can be copied directly into web-based programs. | `Embed/embed/mote-embed.js` or open `Embed/examples/embedded-web.html` |
| `Source/` | Full source code, HTTP server, tests, build scripts, and documentation. | `Source/README.md` |

## Windows app

1. Keep the whole `App-Windows` folder together — `Mote.exe` needs the `runtime`, `resources`, and `assets` folders beside it.
2. Double-click `Mote.exe`; the workbench opens in your browser at `http://127.0.0.1:4317/studio`.
3. Right-click the tray icon for **Hide tray icon / Exit**. Add `--silent` to a shortcut for a completely silent background start (no browser, no tray icon, no notification).
4. Full instructions are in `App-Windows/使用说明.txt`.

The app stores your scenes and uploaded images and fonts in `%LOCALAPPDATA%\Mote\data`. Your current project `data/` was **not** copied into this package.

The workbench includes 16 editable sample animations, eight motion modes (drift, wave, orbit, pulse, ripple, spiral, rain, bloom), four particle shapes (dot, square, diamond, star), four canvas presets, custom font upload (TTF/OTF/WOFF/WOFF2; 5 MB default), undo / redo, PNG and WebM video export, and JSON scene import / export.

## Embed in a web-based program

Copy `Embed/embed/mote-embed.js` (about 28 KB, no dependencies) into the host program and use `MoteEmbed.mount(...)`. Set `effect.motion` to one of `drift`, `wave`, `orbit`, `pulse`, `ripple`, `spiral`, `rain`, or `bloom`, and `effect.shape` to `dot`, `square`, `diamond`, or `star`; use `source.fontSrc` to point to a font file supplied by your own web page.

You can also simply open `Embed/examples/embedded-web.html` by double-clicking it. It renders six built-in sample animations plus text and image particles directly from disk with no Mote server and no iframe; every field of the current scene is editable.

Full guide: `Source/docs/embedding.md`.

## Source

`Source/` contains the server, shared engine, studio, embed player, browser SDK, embeddable renderer, tests, packaging scripts, and docs. It intentionally excludes `data/` (your personal scenes/images), `node_modules/`, build artifacts, and test screenshots. Runtime commands are in `Source/README.md`.

## Handy paths

- Windows app: `App-Windows/Mote.exe`
- Embedded renderer (classic script): `Embed/embed/mote-embed.js`
- Embedded renderer (ES module): `Embed/embed/mote-embed.esm.js`
- Offline embedded demo: `Embed/examples/embedded-web.html`
- API / integration docs: `Source/docs/api.md`, `Source/docs/integrating.md`, `Source/docs/embedding.md`
- Architecture: `Source/docs/architecture.md`
- Packaging and silent startup: `Source/docs/packaging.md`
