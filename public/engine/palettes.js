/**
 * Colour helpers for the particle renderer.
 * Colours travel as plain [r, g, b] arrays so the effect can recolour
 * particles without sampling the source again.
 */

import { DEFAULTS } from "./scene.js";

export function hexToRgb(hex) {
  if (typeof hex !== "string" || !/^#[0-9a-fA-F]{6}$/.test(hex)) {
    throw new Error(`无效的颜色：${hex}`);
  }
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
}

export function mixRgb(from, to, amount) {
  const t = Math.min(1, Math.max(0, amount));
  return [
    Math.round(from[0] + (to[0] - from[0]) * t),
    Math.round(from[1] + (to[1] - from[1]) * t),
    Math.round(from[2] + (to[2] - from[2]) * t),
  ];
}

/**
 * Project a point onto a gradient direction. 0 degrees runs left to right,
 * 90 degrees runs top to bottom. The result is always within [0, 1].
 */
export function gradientPosition(x, y, width, height, angle = 0) {
  const radians = (angle * Math.PI) / 180;
  const dx = Math.cos(radians);
  const dy = Math.sin(radians);
  const nx = x / width - 0.5;
  const ny = y / height - 0.5;
  const denominator = Math.abs(dx) + Math.abs(dy) || 1;
  return Math.min(1, Math.max(0, 0.5 + (nx * dx + ny * dy) / denominator));
}

export function buildParticlePalette(scene, sample, fallbackColors = DEFAULTS.colors) {
  const colors = scene.colors;
  const width = scene.canvas.width;
  const height = scene.canvas.height;
  const points = sample.points;

  if (colors.mode === "original" && sample.hasOriginalColors) {
    return points.map((point) => point.color.slice(0, 3));
  }

  if (colors.mode === "solid") {
    return points.map(() => hexToRgb(colors.color));
  }

  // Gradient is also the fallback for "original" on text, since text has no
  // source pixels with meaningful colours until it is coloured.
  const from = colors.mode === "original" ? hexToRgb(fallbackColors.from) : hexToRgb(colors.from);
  const to = colors.mode === "original" ? hexToRgb(fallbackColors.to) : hexToRgb(colors.to);
  return points.map((point) =>
    mixRgb(from, to, gradientPosition(point.x, point.y, width, height, colors.angle)),
  );
}
