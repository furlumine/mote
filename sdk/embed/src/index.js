/* global __MOTE_VERSION__ */
/**
 * Mote Embed — a self-contained, server-free particle renderer for web-based apps.
 *
 * The public entry point is MoteEmbed.mount(target, scene, options). The bundled
 * output includes the same sampling, palette, and particle code used by the Mote
 * studio and embed page; no HTTP server or iframe is required.
 */

import { MoteRunner } from "../../../public/engine/runner.js";
import {
  createDefaultScene,
  normalizeScene,
} from "../../../public/engine/scene.js";

const VERSION = typeof __MOTE_VERSION__ !== "undefined" ? __MOTE_VERSION__ : "0.2.0";

function cssSize(value) {
  return typeof value === "number" ? `${value}px` : String(value);
}

function cloneJson(value) {
  if (value === undefined) return {};
  return JSON.parse(JSON.stringify(value));
}

function callSafely(callback, ...args) {
  if (typeof callback !== "function") return;
  try {
    callback(...args);
  } catch (error) {
    console.error("[MoteEmbed] callback error:", error);
  }
}

function errorText(error) {
  if (error && typeof error.message === "string" && error.message) return error.message;
  return String(error || "Unknown rendering error.");
}

/**
 * Mount a particle scene directly inside a host element.
 *
 * @param {string|Element|DocumentFragment} target CSS selector or host element.
 * @param {object} [initialScene] Scene settings. Missing fields receive defaults.
 *   For images, use `source: { kind: "image", src: "relative/or/absolute.png" }`.
 *   For custom fonts, use `source: { kind: "text", text, fontSrc: "path/to/font.woff2" }`.
 * @param {object} [options] Layout and lifecycle options.
 * @returns {object} Controller with ready, setScene, pause, play, replay, exportPng, destroy.
 */
export function mount(target, initialScene, options = {}) {
  if (typeof document === "undefined") {
    throw new Error("MoteEmbed.mount 需要在浏览器页面中运行。");
  }
  const container =
    typeof target === "string" ? document.querySelector(target) : target;
  if (!container || typeof container.appendChild !== "function") {
    throw new Error(`MoteEmbed.mount 找不到容器：${String(target)}`);
  }

  const root = document.createElement("div");
  root.setAttribute("data-mote-embed", "");
  root.className =
    "mote-embed-root" +
    (typeof options.className === "string" && options.className.trim()
      ? ` ${options.className.trim()}`
      : "");
  Object.assign(root.style, {
    position: "relative",
    display: "block",
    width: cssSize(options.width === undefined ? "100%" : options.width),
    overflow: "hidden",
    isolation: "isolate",
    borderRadius: cssSize(options.borderRadius === undefined ? 0 : options.borderRadius),
  });
  if (options.maxWidth !== undefined) root.style.maxWidth = cssSize(options.maxWidth);
  if (options.height !== undefined) {
    root.style.height = cssSize(options.height);
  } else if (options.aspectRatio !== undefined) {
    root.style.aspectRatio = String(options.aspectRatio);
  }

  const autoAspect = options.aspectRatio === undefined && options.height === undefined;

  const canvas = document.createElement("canvas");
  Object.assign(canvas.style, {
    display: "block",
    position: "absolute",
    inset: "0",
    width: "100%",
    height: "100%",
  });
  root.appendChild(canvas);

  let errorElement = null;
  function clearError() {
    if (errorElement) errorElement.hidden = true;
  }
  function showError(error) {
    if (options.showErrors === false) return;
    if (!errorElement) {
      errorElement = document.createElement("div");
      errorElement.setAttribute("role", "alert");
      Object.assign(errorElement.style, {
        position: "absolute",
        inset: "0",
        zIndex: "2",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "18px",
        background: "rgba(8, 11, 17, 0.9)",
        color: "#ffaaa2",
        font: '12px/1.65 "Segoe UI", "Microsoft YaHei", sans-serif',
        textAlign: "center",
        whiteSpace: "pre-wrap",
      });
      root.appendChild(errorElement);
    }
    errorElement.hidden = false;
    errorElement.textContent = `Mote could not render this scene.\n${errorText(error)}`;
  }

  container.appendChild(root);

  // In an embedded scene an image can be given as `source.src`. The engine's
  // established scene contract uses assetId, so map each src to a private
  // synthetic id understood by this instance's asset resolver only.
  const imageIdsByUrl = new Map();
  const imageUrlsById = new Map();
  let imageCounter = 0;
  // Custom fonts use the same pattern: the host supplies a font file URL as
  // `source.fontSrc`; the scene contract receives a private synthetic fontId.
  const fontIdsByUrl = new Map();
  const fontUrlsById = new Map();
  let fontCounter = 0;
  const userResolver =
    typeof options.resolveAssetUrl === "function" ? options.resolveAssetUrl : null;
  const userFontResolver =
    typeof options.resolveFontUrl === "function" ? options.resolveFontUrl : null;

  function resolveAssetUrl(assetId) {
    if (imageUrlsById.has(assetId)) return imageUrlsById.get(assetId);
    if (userResolver) return userResolver(assetId);
    return `/api/v1/assets/${encodeURIComponent(assetId)}/content`;
  }

  function resolveFontUrl(fontId) {
    if (fontUrlsById.has(fontId)) return fontUrlsById.get(fontId);
    if (userFontResolver) return userFontResolver(fontId);
    return `/api/v1/fonts/${encodeURIComponent(fontId)}/content`;
  }

  function prepareScene(input) {
    const candidate = cloneJson(input === undefined ? {} : input);
    if (
      candidate &&
      typeof candidate === "object" &&
      !Array.isArray(candidate) &&
      candidate.source &&
      typeof candidate.source === "object" &&
      !Array.isArray(candidate.source) &&
      candidate.source.kind === "image" &&
      typeof candidate.source.src === "string" &&
      candidate.source.src.trim().length > 0
    ) {
      const src = candidate.source.src.trim();
      let assetId = imageIdsByUrl.get(src);
      if (!assetId) {
        imageCounter += 1;
        assetId = `as_${imageCounter.toString(16).padStart(12, "0")}`;
        imageIdsByUrl.set(src, assetId);
        imageUrlsById.set(assetId, src);
      }
      candidate.source = { kind: "image", assetId };
    }
    if (
      candidate &&
      typeof candidate === "object" &&
      !Array.isArray(candidate) &&
      candidate.source &&
      typeof candidate.source === "object" &&
      !Array.isArray(candidate.source) &&
      (candidate.source.kind ?? "text") === "text" &&
      typeof candidate.source.fontSrc === "string" &&
      candidate.source.fontSrc.trim().length > 0
    ) {
      const src = candidate.source.fontSrc.trim();
      let fontId = fontIdsByUrl.get(src);
      if (!fontId) {
        fontCounter += 1;
        fontId = `ft_${fontCounter.toString(16).padStart(12, "0")}`;
        fontIdsByUrl.set(src, fontId);
        fontUrlsById.set(fontId, src);
      }
      candidate.source = {
        kind: "text",
        ...(candidate.source.text === undefined ? {} : { text: candidate.source.text }),
        font: "custom",
        fontId,
      };
    }
    return normalizeScene(candidate);
  }

  let runner;
  try {
    runner = new MoteRunner(canvas, {
      resolveAssetUrl,
      resolveFontUrl,
      respectReducedMotion: options.respectReducedMotion !== false,
    });
  } catch (error) {
    root.remove();
    throw error;
  }

  let controller = null;
  let currentScene = null;
  let loadSequence = 0;
  let destroyed = false;
  let readySettled = false;
  let resolveReady;
  let rejectReady;
  const ready = new Promise((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  // The caller may use the controller solely via setScene()/destroy() without
  // awaiting ready. Awaiting the original promise still observes rejection.
  ready.catch(() => {});

  function settleReady(error, value) {
    if (readySettled) return;
    readySettled = true;
    if (error) {
      rejectReady(error);
    } else {
      callSafely(options.onReady, value);
      resolveReady(value);
    }
  }

  async function load(nextScene) {
    if (destroyed) throw new Error("This Mote embed has been destroyed.");
    const normalized = prepareScene(nextScene);
    const sequence = ++loadSequence;

    if (autoAspect) {
      root.style.aspectRatio = `${normalized.canvas.width} / ${normalized.canvas.height}`;
    }
    clearError();

    let applied;
    try {
      applied = await runner.setScene(normalized);
    } catch (error) {
      if (sequence === loadSequence) {
        showError(error);
        callSafely(options.onError, error, controller);
        if (!readySettled) settleReady(error);
      }
      throw error;
    }

    if (!applied || sequence !== loadSequence) return false;
    currentScene = normalized;
    if (!readySettled) settleReady(null, controller);
    return true;
  }

  controller = {
    version: VERSION,
    element: root,
    canvas,
    ready,

    /** Replace the current scene. Resolves to the controller once displayed. */
    async setScene(nextScene) {
      await load(nextScene);
      return controller;
    },

    pause() {
      runner.setPaused(true);
      return controller;
    },

    play() {
      runner.setPaused(false);
      return controller;
    },

    replay() {
      runner.setPaused(false);
      runner.replay();
      return controller;
    },

    /** Return a PNG Blob of the current frame. */
    exportPng(scaleFactor = 1) {
      return runner.exportPng(scaleFactor);
    },

    /** A copy of the normalized scene currently displayed, or null. */
    getScene() {
      return currentScene ? cloneJson(currentScene) : null;
    },

    destroy() {
      if (destroyed) return;
      destroyed = true;
      loadSequence += 1;
      runner.destroy();
      root.remove();
      if (!readySettled) {
        settleReady(new Error("This Mote embed was destroyed before it was ready."));
      }
    },
  };

  load(initialScene).catch(() => {});
  return controller;
}

export { VERSION as version, createDefaultScene, normalizeScene };
