/**
 * Turn a text or image source into a deterministic list of target points.
 * Everything in this module is browser-only because it uses the Canvas 2D API
 * to rasterise the source before choosing points.
 */

import { createRng, hashSeed, shuffleInPlace } from "./random.js";
import { ensureTextFont, FONT_STACKS } from "./fonts.js";

export { FONT_STACKS };

const SAMPLE_AREA = 220_000;
const SAMPLE_MAX_WIDTH = 640;
const ALPHA_THRESHOLD = 36;
const CJK_CHARACTER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

export function getSampleDimensions(width, height) {
  const scale = Math.min(1, SAMPLE_MAX_WIDTH / width, Math.sqrt(SAMPLE_AREA / (width * height)));
  return {
    width: Math.max(32, Math.round(width * scale)),
    height: Math.max(32, Math.round(height * scale)),
  };
}

/** Choose up to `count` distinct candidate points, deterministically. */
export function selectCandidates(candidates, count, rng) {
  if (!Array.isArray(candidates) || !Number.isInteger(count) || count < 0) {
    throw new Error("selectCandidates 需要候选数组与非负整数数量。");
  }
  if (candidates.length <= count) return candidates.slice();
  const pool = candidates.slice();
  shuffleInPlace(pool, rng);
  return pool.slice(0, count);
}

function tokenizeParagraph(paragraph) {
  const tokens = [];
  let buffer = "";
  for (const character of Array.from(paragraph)) {
    if (/\s/u.test(character)) {
      if (buffer) {
        tokens.push(buffer);
        buffer = "";
      }
      tokens.push(" ");
    } else if (CJK_CHARACTER.test(character)) {
      if (buffer) {
        tokens.push(buffer);
        buffer = "";
      }
      tokens.push(character);
    } else {
      buffer += character;
    }
  }
  if (buffer) tokens.push(buffer);
  return tokens;
}

function wrapParagraph(ctx, paragraph, maxWidth) {
  if (paragraph.length === 0) return [""];
  const tokens = tokenizeParagraph(paragraph);
  const lines = [];
  let current = "";

  const flush = () => {
    const line = current.trimEnd();
    if (line) lines.push(line);
    current = "";
  };

  const addGraphemes = (token) => {
    for (const character of Array.from(token)) {
      const candidate = current + character;
      if (current && ctx.measureText(candidate).width > maxWidth) flush();
      current += character;
    }
  };

  for (const token of tokens) {
    if (token === " ") {
      if (current) current += " ";
      continue;
    }
    const candidate = current + token;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      flush();
      if (ctx.measureText(token).width <= maxWidth) {
        current = token;
      } else {
        addGraphemes(token);
      }
    }
  }
  const last = current.trimEnd();
  if (last) lines.push(last);
  return lines.length > 0 ? lines : [""];
}

function buildTextLayout(ctx, text, width, height, fontSpec) {
  const maxWidth = width * 0.84;
  const maxHeight = height * 0.64;

  const atSize = (size) => {
    ctx.font = `${fontSpec.weight} ${size}px ${fontSpec.stack}`;
    const lines = [];
    for (const paragraph of text.split(/\r?\n/)) {
      lines.push(...wrapParagraph(ctx, paragraph, maxWidth));
    }
    const lineHeight = size * 1.04;
    const totalHeight = lines.length * lineHeight;
    return { size, lines, lineHeight, totalHeight, fits: totalHeight <= maxHeight };
  };

  let low = 6;
  let high = Math.min(height * 0.58, 1400);
  let best = atSize(low);
  for (let i = 0; i < 22; i += 1) {
    const middle = (low + high) / 2;
    const layout = atSize(middle);
    if (layout.fits) {
      best = layout;
      low = middle;
    } else {
      high = middle;
    }
  }
  return best;
}

function drawTextSource(ctx, text, width, height, fontSpec) {
  const layout = buildTextLayout(ctx, text, width, height, fontSpec);
  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `${fontSpec.weight} ${layout.size}px ${fontSpec.stack}`;
  const startY = (height - layout.totalHeight) / 2;
  for (let index = 0; index < layout.lines.length; index += 1) {
    const baseline = startY + layout.lineHeight * (index + 0.5);
    ctx.fillText(layout.lines[index], width / 2, baseline);
  }
  ctx.restore();
}

function drawImageSource(ctx, image, width, height) {
  const naturalWidth = image.naturalWidth || image.width;
  const naturalHeight = image.naturalHeight || image.height;
  if (!naturalWidth || !naturalHeight) throw new Error("图片为空，无法读取尺寸。");
  const scale = Math.min((width * 0.86) / naturalWidth, (height * 0.86) / naturalHeight);
  const drawWidth = naturalWidth * scale;
  const drawHeight = naturalHeight * scale;
  ctx.drawImage(image, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    // Same-origin images (including local files in a WebView) can be read
    // without CORS. Only remote cross-origin images need anonymous CORS mode.
    try {
      const target = new URL(url, document.baseURI);
      const remoteHttp =
        (target.protocol === "http:" || target.protocol === "https:") &&
        target.origin !== window.location.origin;
      if (remoteHttp) image.crossOrigin = "anonymous";
    } catch {
      // Let the Image element report invalid URLs through its error event.
    }
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("图片无法读取。请确认它仍然存在，并重试上传。"));
    image.src = url;
  });
}

function collectCandidates(canvas, sceneWidth, sceneHeight) {
  const sampleWidth = canvas.width;
  const sampleHeight = canvas.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const pixels = context.getImageData(0, 0, sampleWidth, sampleHeight).data;
  const candidates = [];

  for (let y = 0; y < sampleHeight; y += 1) {
    for (let x = 0; x < sampleWidth; x += 1) {
      const offset = (y * sampleWidth + x) * 4;
      const alpha = pixels[offset + 3];
      if (alpha < ALPHA_THRESHOLD) continue;
      candidates.push({
        x: ((x + 0.5) / sampleWidth) * sceneWidth,
        y: ((y + 0.5) / sampleHeight) * sceneHeight,
        color: [pixels[offset], pixels[offset + 1], pixels[offset + 2]],
        alpha: alpha / 255,
      });
    }
  }
  return candidates;
}

function createSampleCanvas(scene) {
  const dimensions = getSampleDimensions(scene.canvas.width, scene.canvas.height);
  const canvas = document.createElement("canvas");
  canvas.width = dimensions.width;
  canvas.height = dimensions.height;
  return canvas;
}

function finishSample(scene, canvas, hasOriginalColors) {
  const candidates = collectCandidates(canvas, scene.canvas.width, scene.canvas.height);
  if (candidates.length === 0) {
    throw new Error("没有找到可以取样的像素。请尝试换一段文字或另一张图片。");
  }
  const rng = createRng(hashSeed(scene.seed, "sample"));
  const points = selectCandidates(candidates, scene.effect.count, rng);
  return {
    points,
    hasOriginalColors,
    width: scene.canvas.width,
    height: scene.canvas.height,
  };
}

async function sampleText(scene, resolveFontUrl) {
  const fontSpec = await ensureTextFont(scene.source, resolveFontUrl);
  if (globalThis.document?.fonts?.ready) await globalThis.document.fonts.ready;
  const canvas = createSampleCanvas(scene);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.setTransform(
    canvas.width / scene.canvas.width,
    0,
    0,
    canvas.height / scene.canvas.height,
    0,
    0,
  );
  context.clearRect(0, 0, scene.canvas.width, scene.canvas.height);
  drawTextSource(context, scene.source.text, scene.canvas.width, scene.canvas.height, fontSpec);
  return finishSample(scene, canvas, false);
}

async function sampleImage(scene, resolveAssetUrl) {
  const url = resolveAssetUrl(scene.source.assetId);
  if (typeof url !== "string" || !url) throw new Error("无法确定图片地址。");
  const image = await loadImage(url);
  const canvas = createSampleCanvas(scene);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.setTransform(
    canvas.width / scene.canvas.width,
    0,
    0,
    canvas.height / scene.canvas.height,
    0,
    0,
  );
  context.clearRect(0, 0, scene.canvas.width, scene.canvas.height);
  drawImageSource(context, image, scene.canvas.width, scene.canvas.height);
  return finishSample(scene, canvas, true);
}

export async function sampleSource(scene, { resolveAssetUrl, resolveFontUrl }) {
  if (scene.source.kind === "text") return sampleText(scene, resolveFontUrl);
  if (scene.source.kind === "image") return sampleImage(scene, resolveAssetUrl);
  throw new Error(`无法取样未知的内容类型：${scene.source.kind}`);
}
