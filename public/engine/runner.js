/**
 * Canvas lifecycle and animation loop. This is the only engine module that
 * touches DOM events, ResizeObserver, and the host window.
 */

import { createEffect } from "./effects/index.js";
import { sampleSource } from "./samplers.js";

const TAU = Math.PI * 2;
const DEFAULT_ASSET_RESOLVER = (assetId) =>
  `/api/v1/assets/${encodeURIComponent(assetId)}/content`;
const DEFAULT_FONT_RESOLVER = (fontId) =>
  `/api/v1/fonts/${encodeURIComponent(fontId)}/content`;

function defaultLabel(scene) {
  if (scene.source.kind === "text") return `粒子动画：${scene.source.text.replace(/\s+/g, " ").slice(0, 60)}`;
  return `粒子动画：${scene.title}`;
}

export class MoteRunner {
  constructor(canvas, options = {}) {
    if (!(canvas instanceof HTMLCanvasElement)) {
      throw new Error("MoteRunner 需要一个 canvas 元素。");
    }
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: true, desynchronized: true });
    if (!this.ctx) throw new Error("当前浏览器无法创建 2D 画布。");
    this.resolveAssetUrl = options.resolveAssetUrl ?? DEFAULT_ASSET_RESOLVER;
    this.resolveFontUrl = options.resolveFontUrl ?? DEFAULT_FONT_RESOLVER;

    this.scene = null;
    this.effect = null;
    this.sampleKey = null;
    this.loadToken = 0;
    this.effectTime = 0;
    this.paused = false;
    this.destroyed = false;
    this.cssWidth = 0;
    this.cssHeight = 0;
    this.lastTimestamp = null;
    this.motionScale = 1;

    this._tick = this._tick.bind(this);
    this._resize = this._resize.bind(this);
    this._reducedMotionQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    this._handleReducedMotion = (event) => {
      this.motionScale = options.respectReducedMotion !== false && event.matches ? 0.16 : 1;
    };
    if (options.respectReducedMotion !== false && this._reducedMotionQuery) {
      this.motionScale = this._reducedMotionQuery.matches ? 0.16 : 1;
      this._reducedMotionQuery.addEventListener?.("change", this._handleReducedMotion);
    }

    this._resizeObserver = new ResizeObserver(this._resize);
    this._resizeObserver.observe(canvas);
    window.addEventListener("resize", this._resize);
    this._resize();
    this._raf = requestAnimationFrame(this._tick);
  }

  get particleCount() {
    return this.effect?.particleCount ?? 0;
  }

  _resize() {
    if (this.destroyed) return;
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width || this.canvas.clientWidth || 1));
    const height = Math.max(1, Math.round(rect.height || this.canvas.clientHeight || 1));
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    const backingWidth = Math.round(width * dpr);
    const backingHeight = Math.round(height * dpr);
    this.cssWidth = width;
    this.cssHeight = height;
    if (this.canvas.width !== backingWidth || this.canvas.height !== backingHeight) {
      this.canvas.width = backingWidth;
      this.canvas.height = backingHeight;
    }
    if (this.paused) this._draw();
  }

  async setScene(scene) {
    if (this.destroyed) return false;
    const token = ++this.loadToken;
    const key = JSON.stringify({
      type: scene.effect.type,
      source: scene.source,
      count: scene.effect.count,
      seed: scene.seed,
      width: scene.canvas.width,
      height: scene.canvas.height,
    });
    try {
      if (key !== this.sampleKey || !this.effect) {
        const sample = await sampleSource(scene, {
          resolveAssetUrl: this.resolveAssetUrl,
          resolveFontUrl: this.resolveFontUrl,
        });
        if (token !== this.loadToken || this.destroyed) return false;
        const effect = createEffect(scene, sample);
        this.effect?.dispose?.();
        this.effect = effect;
        this.sampleKey = key;
      } else {
        this.effect.update(scene);
      }
      this.scene = scene;
      this._updateAccessibilityLabel();
      if (this.paused) this._draw();
      return true;
    } catch (error) {
      if (token !== this.loadToken) return false;
      throw error;
    }
  }

  _updateAccessibilityLabel() {
    this.canvas.setAttribute("aria-label", defaultLabel(this.scene));
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
    if (this.paused) this._draw();
  }

  replay() {
    this.effectTime = 0;
    this._draw();
  }

  setEffectTime(seconds) {
    this.effectTime = Math.max(0, Number(seconds) || 0);
    this._draw();
  }

  _tick(timestamp) {
    if (this.destroyed) return;
    this._raf = requestAnimationFrame(this._tick);
    if (this.lastTimestamp === null) this.lastTimestamp = timestamp;
    const delta = Math.min(0.05, Math.max(0, (timestamp - this.lastTimestamp) / 1000));
    this.lastTimestamp = timestamp;
    if (this.effect && !this.paused) {
      this.effectTime += delta * this.motionScale;
      this._draw();
    } else if (!this.effect) {
      this._clear();
    }
  }

  _clear() {
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  _draw() {
    if (!this.scene || !this.effect || this.cssWidth <= 0 || this.cssHeight <= 0) return;
    const ctx = this.ctx;
    const canvas = this.canvas;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(
      canvas.width / this.cssWidth,
      0,
      0,
      canvas.height / this.cssHeight,
      0,
      0,
    );
    if (this.scene.canvas.background !== "transparent") {
      ctx.fillStyle = this.scene.canvas.background;
      ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);
    }
    const logicalWidth = this.scene.canvas.width;
    const logicalHeight = this.scene.canvas.height;
    const scale = Math.min(this.cssWidth / logicalWidth, this.cssHeight / logicalHeight);
    const offsetX = (this.cssWidth - logicalWidth * scale) / 2;
    const offsetY = (this.cssHeight - logicalHeight * scale) / 2;
    ctx.save();
    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);
    this.effect.render(ctx, this.effectTime);
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  async exportPng(scaleFactor = 1) {
    if (!this.scene || !this.effect) throw new Error("画布还没有准备好，暂时无法导出。");
    const factor = Math.min(4, Math.max(0.25, Number(scaleFactor) || 1));
    const exportCanvas = document.createElement("canvas");
    exportCanvas.width = Math.round(this.scene.canvas.width * factor);
    exportCanvas.height = Math.round(this.scene.canvas.height * factor);
    const ctx = exportCanvas.getContext("2d");
    ctx.setTransform(
      exportCanvas.width / this.scene.canvas.width,
      0,
      0,
      exportCanvas.height / this.scene.canvas.height,
      0,
      0,
    );
    if (this.scene.canvas.background !== "transparent") {
      ctx.fillStyle = this.scene.canvas.background;
      ctx.fillRect(0, 0, this.scene.canvas.width, this.scene.canvas.height);
    }
    this.effect.render(ctx, this.effectTime);
    return new Promise((resolve, reject) => {
      exportCanvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("浏览器无法生成 PNG 文件。"));
      }, "image/png");
    });
  }

  /**
   * Record a short WebM clip of the scene in real time. The clip always starts
   * at t = 0 (including the intro); a transparent scene background is painted
   * with the studio's dark stage colour because most WebM players ignore alpha.
   */
  async exportWebM({ seconds = 5, fps = 30, onProgress } = {}) {
    if (!this.scene || !this.effect) throw new Error("画布还没有准备好，暂时无法导出。");
    if (
      typeof MediaRecorder === "undefined" ||
      typeof document === "undefined" ||
      typeof HTMLCanvasElement.prototype.captureStream !== "function"
    ) {
      throw new Error("当前浏览器不支持视频录制，请换用新版 Edge 或 Chrome。");
    }
    const duration = Math.min(15, Math.max(1, Number(seconds) || 5));
    const frameRate = Math.min(60, Math.max(10, Math.round(Number(fps) || 30)));
    const mimeCandidates = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
    const mimeType = mimeCandidates.find((candidate) => MediaRecorder.isTypeSupported?.(candidate));
    if (!mimeType) throw new Error("当前浏览器不支持 WebM 视频编码。");

    const scene = this.scene;
    const effect = this.effect;
    const exportCanvas = document.createElement("canvas");
    exportCanvas.width = scene.canvas.width;
    exportCanvas.height = scene.canvas.height;
    const ctx = exportCanvas.getContext("2d");
    if (!ctx) throw new Error("当前浏览器无法创建 2D 画布。");
    const background = scene.canvas.background === "transparent" ? "#080b11" : scene.canvas.background;

    const drawAt = (time) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, exportCanvas.width, exportCanvas.height);
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
      effect.render(ctx, time);
    };

    drawAt(0);
    const stream = exportCanvas.captureStream(frameRate);
    let recorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8_000_000 });
    } catch (error) {
      stream.getTracks().forEach((track) => track.stop());
      throw new Error(`浏览器无法开始视频录制：${error.message || error}`);
    }
    const chunks = [];

    return new Promise((resolve, reject) => {
      let rafId = 0;
      let settled = false;
      const cleanup = () => {
        cancelAnimationFrame(rafId);
        stream.getTracks().forEach((track) => track.stop());
      };
      const fail = (error) => {
        if (settled) return;
        settled = true;
        cleanup();
        try {
          if (recorder.state !== "inactive") recorder.stop();
        } catch {
          // Ignore stop errors while reporting the original failure.
        }
        reject(error);
      };
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunks.push(event.data);
      };
      recorder.onerror = () => fail(new Error("视频录制失败，请重试。"));
      recorder.onstop = () => {
        if (settled) return;
        settled = true;
        cleanup();
        const blob = new Blob(chunks, { type: mimeType.split(";")[0] });
        if (blob.size === 0) reject(new Error("浏览器没有生成视频数据，请重试。"));
        else resolve(blob);
      };

      try {
        recorder.start(100);
      } catch (error) {
        fail(error);
        return;
      }
      const startedAt = performance.now();
      const frame = () => {
        const elapsed = Math.min(duration, (performance.now() - startedAt) / 1000);
        drawAt(elapsed);
        onProgress?.(elapsed, duration);
        if (elapsed >= duration) {
          // Give the stream one last painted frame before stopping.
          setTimeout(() => {
            if (recorder.state !== "inactive") recorder.stop();
          }, Math.max(60, 1000 / frameRate));
          return;
        }
        rafId = requestAnimationFrame(frame);
      };
      rafId = requestAnimationFrame(frame);
    });
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.loadToken += 1;
    cancelAnimationFrame(this._raf);
    this._resizeObserver.disconnect();
    window.removeEventListener("resize", this._resize);
    this._reducedMotionQuery?.removeEventListener?.("change", this._handleReducedMotion);
    this.effect?.dispose?.();
    this.effect = null;
    this.scene = null;
  }
}
