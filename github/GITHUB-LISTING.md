# Mote — GitHub publishing sheet

Use these fields when creating the GitHub repository.

## Repository name

`mote` — or `mote-renderer` if `mote` is taken.

## About / short description

Copy this into the **About** field (132 characters):

```text
Turn words and pictures into moving particle art — local studio, HTTP API, Windows tray app, and a ~28 KB server-free browser embed.
```

Tagline to use alongside it:

> Text, turned to light.

## Topics

```text
particles
particle-system
text-animation
image-animation
canvas
creative-coding
generative-art
renderer
embeddable
javascript
nodejs
windows
```

## Website

Leave empty for now. The project is local-first; there is no hosted demo URL yet.

## Social preview image

Upload [`social-preview.png`](social-preview.png) under **Settings → General → Social preview**.

- Size: 1280 × 640
- Format: PNG
- The same image is used at the top of the README draft.

## README

Copy [`../GITHUB_README.md`](../GITHUB_README.md) to the repository root as `README.md`, keeping these files in the repo so its images and links resolve:

```text
github/social-preview.png
docs/screenshots/studio.png
docs/screenshots/embedded.png
docs/embedding.md
docs/integrating.md
docs/api.md
docs/architecture.md
docs/packaging.md
sdk/embed/mote-embed.js
sdk/examples/embedded-web.html
```

The root README is in English and matches the current v0.2.0 feature set. The repository also contains the longer Chinese [README](../README.zh-CN.md) and docs.

## Before publishing

- `.gitignore` excludes `data/` (personal scenes and uploads), `dist/` (builds), `node_modules/` and `.artifacts/`. Do not force-add `data/`.
- Attach the built `dist/Mote-Windows-x64.zip` (or `dist/Mote-0.2.0.zip`) to a **GitHub Release** instead of committing large binaries.
- Add a `LICENSE` file before distributing publicly. No license has been selected yet.
- If you make a release, you can add a download badge/link to the README later.

## Suggested repository Settings

- Enable **Issues** if you want feedback.
- Enable **Discussions** only if you plan to answer usage questions.
- Do not enable a public Pages demo unless you have a hosted version; the local `127.0.0.1:4317` app is not a public website.
