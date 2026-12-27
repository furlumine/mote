/**
 * The scene is the contract shared by the API, the studio, and the embed player.
 * Keep this module free of DOM and Node-only APIs so both sides can import it.
 */

export const SCHEMA_VERSION = 1;
export const FONTS = Object.freeze(["serif", "sans", "mono", "custom"]);
export const MOTIONS = Object.freeze([
  "drift",
  "wave",
  "orbit",
  "pulse",
  "ripple",
  "spiral",
  "rain",
  "bloom",
]);
export const SHAPES = Object.freeze(["dot", "square", "diamond", "star"]);
export const COLOR_MODES = Object.freeze(["original", "gradient", "solid"]);

export const LIMITS = Object.freeze({
  count: [200, 8000],
  speed: [0.05, 2],
  chaos: [0, 2],
  size: [0.5, 5],
  glow: [0, 1],
  angle: [-180, 180],
  canvasWidth: [320, 1920],
  canvasHeight: [240, 1200],
  textLength: 240,
  titleLength: 60,
});

export const DEFAULTS = Object.freeze({
  title: "未命名场景",
  source: Object.freeze({ kind: "text", text: "MOTE", font: "serif" }),
  effect: Object.freeze({
    type: "particles",
    motion: "drift",
    shape: "dot",
    count: 3600,
    speed: 0.45,
    chaos: 0.55,
    size: 1.8,
    glow: 0.55,
  }),
  colors: Object.freeze({
    mode: "gradient",
    from: "#c6ff5e",
    to: "#ff8066",
    color: "#c6ff5e",
    angle: 35,
  }),
  canvas: Object.freeze({
    width: 1200,
    height: 600,
    background: "#080b11",
  }),
  seed: 20261220,
});

const TOP_LEVEL_KEYS = [
  "schemaVersion",
  "title",
  "source",
  "effect",
  "colors",
  "canvas",
  "seed",
];
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const ASSET_ID = /^as_[a-f0-9]{12}$/;
const FONT_ID = /^ft_[a-f0-9]{12}$/;

export class SceneValidationError extends Error {
  constructor(message, path = "scene", code = "INVALID_SCENE") {
    super(message);
    this.name = "SceneValidationError";
    this.code = code;
    this.path = path;
    this.status = 400;
  }
}

function fail(path, message, code = "INVALID_SCENE") {
  throw new SceneValidationError(message, path, code);
}

function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function assertObject(value, path) {
  if (!isPlainObject(value)) fail(path, `${path} 必须是一个对象。`);
  return value;
}

function rejectUnknown(object, allowed, path) {
  for (const key of Object.keys(object)) {
    if (!allowed.includes(key)) {
      fail(`${path}.${key}`, `无法识别设置项 ${path}.${key}。请检查拼写。`);
    }
  }
}

function clone(value) {
  return structuredClone(value);
}

function readString(value, fallback, path, { min = 0, max = Infinity, trim = true } = {}) {
  if (value === undefined) return fallback;
  if (typeof value !== "string") fail(path, `${path} 必须是文字。`);
  const result = trim ? value.trim() : value;
  const length = Array.from(result).length;
  if (length < min) fail(path, `${path} 不能为空。`);
  if (length > max) fail(path, `${path} 最多允许 ${max} 个字符。`);
  return result;
}

function readNumber(value, fallback, path, { min, max, integer = false }) {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    fail(path, `${path} 必须是数字。`);
  }
  if (integer && !Number.isInteger(value)) fail(path, `${path} 必须是整数。`);
  if (value < min || value > max) {
    fail(path, `${path} 必须在 ${min} 到 ${max} 之间。`);
  }
  return value;
}

function readColor(value, fallback, path) {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !HEX_COLOR.test(value)) {
    fail(path, `${path} 必须是 #rrggbb 格式的颜色。`);
  }
  return value.toLowerCase();
}

function readCanvasBackground(value, fallback, path) {
  if (value === undefined) return fallback;
  if (typeof value !== "string") fail(path, `${path} 必须是颜色或 "transparent"。`);
  if (value === "transparent") return value;
  if (!HEX_COLOR.test(value)) {
    fail(path, `${path} 必须是 #rrggbb 格式的颜色，或 "transparent"。`);
  }
  return value.toLowerCase();
}

function normalizeSource(raw) {
  if (raw === undefined) return clone(DEFAULTS.source);
  assertObject(raw, "source");
  const kind = raw.kind === undefined ? "text" : raw.kind;
  if (kind === "text") {
    rejectUnknown(raw, ["kind", "text", "font", "fontId"], "source");
    const text = readString(raw.text, DEFAULTS.source.text, "source.text", {
      min: 1,
      max: LIMITS.textLength,
    });
    const font = raw.font === undefined ? DEFAULTS.source.font : raw.font;
    if (!FONTS.includes(font)) {
      fail("source.font", `source.font 必须是这些值之一：${FONTS.join("、")}。`);
    }
    if (font === "custom") {
      if (typeof raw.fontId !== "string" || !FONT_ID.test(raw.fontId)) {
        fail("source.fontId", 'source.font 为 "custom" 时需要一个有效的 source.fontId。');
      }
      return { kind: "text", text, font, fontId: raw.fontId };
    }
    if (raw.fontId !== undefined) {
      fail("source.fontId", 'source.fontId 只能与 source.font = "custom" 一起使用。');
    }
    return { kind: "text", text, font };
  }
  if (kind === "image") {
    rejectUnknown(raw, ["kind", "assetId"], "source");
    if (typeof raw.assetId !== "string" || !ASSET_ID.test(raw.assetId)) {
      fail("source.assetId", "图片场景需要一个有效的 source.assetId。");
    }
    return { kind: "image", assetId: raw.assetId };
  }
  fail("source.kind", 'source.kind 只能是 "text" 或 "image"。');
}

function normalizeEffect(raw) {
  if (raw === undefined) return clone(DEFAULTS.effect);
  assertObject(raw, "effect");
  rejectUnknown(raw, ["type", "motion", "shape", "count", "speed", "chaos", "size", "glow"], "effect");
  const type = raw.type === undefined ? "particles" : raw.type;
  if (type !== "particles") {
    fail("effect.type", '当前版本只支持 effect.type 为 "particles"。', "UNSUPPORTED_EFFECT");
  }
  const motion = raw.motion === undefined ? DEFAULTS.effect.motion : raw.motion;
  if (!MOTIONS.includes(motion)) {
    fail("effect.motion", `effect.motion 必须是这些值之一：${MOTIONS.join("、")}。`);
  }
  const shape = raw.shape === undefined ? DEFAULTS.effect.shape : raw.shape;
  if (!SHAPES.includes(shape)) {
    fail("effect.shape", `effect.shape 必须是这些值之一：${SHAPES.join("、")}。`);
  }
  return {
    type,
    motion,
    shape,
    count: readNumber(raw.count, DEFAULTS.effect.count, "effect.count", {
      min: LIMITS.count[0],
      max: LIMITS.count[1],
      integer: true,
    }),
    speed: readNumber(raw.speed, DEFAULTS.effect.speed, "effect.speed", {
      min: LIMITS.speed[0],
      max: LIMITS.speed[1],
    }),
    chaos: readNumber(raw.chaos, DEFAULTS.effect.chaos, "effect.chaos", {
      min: LIMITS.chaos[0],
      max: LIMITS.chaos[1],
    }),
    size: readNumber(raw.size, DEFAULTS.effect.size, "effect.size", {
      min: LIMITS.size[0],
      max: LIMITS.size[1],
    }),
    glow: readNumber(raw.glow, DEFAULTS.effect.glow, "effect.glow", {
      min: LIMITS.glow[0],
      max: LIMITS.glow[1],
    }),
  };
}

function normalizeColors(raw) {
  if (raw === undefined) return clone(DEFAULTS.colors);
  assertObject(raw, "colors");
  rejectUnknown(raw, ["mode", "from", "to", "color", "angle"], "colors");
  const mode = raw.mode === undefined ? DEFAULTS.colors.mode : raw.mode;
  if (!COLOR_MODES.includes(mode)) {
    fail("colors.mode", `colors.mode 必须是这些值之一：${COLOR_MODES.join("、")}。`);
  }
  return {
    mode,
    from: readColor(raw.from, DEFAULTS.colors.from, "colors.from"),
    to: readColor(raw.to, DEFAULTS.colors.to, "colors.to"),
    color: readColor(raw.color, DEFAULTS.colors.color, "colors.color"),
    angle: readNumber(raw.angle, DEFAULTS.colors.angle, "colors.angle", {
      min: LIMITS.angle[0],
      max: LIMITS.angle[1],
    }),
  };
}

function normalizeCanvas(raw) {
  if (raw === undefined) return clone(DEFAULTS.canvas);
  assertObject(raw, "canvas");
  rejectUnknown(raw, ["width", "height", "background"], "canvas");
  return {
    width: readNumber(raw.width, DEFAULTS.canvas.width, "canvas.width", {
      min: LIMITS.canvasWidth[0],
      max: LIMITS.canvasWidth[1],
      integer: true,
    }),
    height: readNumber(raw.height, DEFAULTS.canvas.height, "canvas.height", {
      min: LIMITS.canvasHeight[0],
      max: LIMITS.canvasHeight[1],
      integer: true,
    }),
    background: readCanvasBackground(raw.background, DEFAULTS.canvas.background, "canvas.background"),
  };
}

/**
 * Return a complete, validated, canonical scene. Missing fields receive defaults.
 * Unknown fields and out-of-range numbers are rejected instead of silently ignored.
 */
export function normalizeScene(input) {
  if (input === undefined) input = {};
  assertObject(input, "scene");
  rejectUnknown(input, TOP_LEVEL_KEYS, "scene");

  const schemaVersion = input.schemaVersion === undefined ? SCHEMA_VERSION : input.schemaVersion;
  if (schemaVersion !== SCHEMA_VERSION) {
    fail("schemaVersion", `只支持 schemaVersion ${SCHEMA_VERSION}。`, "UNSUPPORTED_SCHEMA");
  }

  const title = readString(input.title, DEFAULTS.title, "title", {
    min: 1,
    max: LIMITS.titleLength,
  });
  const seed = readNumber(input.seed, DEFAULTS.seed, "seed", {
    min: 0,
    max: 4294967295,
    integer: true,
  });

  return {
    schemaVersion: SCHEMA_VERSION,
    title,
    source: normalizeSource(input.source),
    effect: normalizeEffect(input.effect),
    colors: normalizeColors(input.colors),
    canvas: normalizeCanvas(input.canvas),
    seed,
  };
}

export function createDefaultScene() {
  return normalizeScene({});
}

function deepMerge(base, patch) {
  const result = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      fail(`scene.${key}`, "不安全的设置项名称。");
    }
    if (isPlainObject(value) && isPlainObject(base[key])) {
      result[key] = deepMerge(base[key], value);
    } else {
      result[key] = clone(value);
    }
  }
  return result;
}

/**
 * Apply a partial update to an existing complete scene, then normalize the result.
 * Changing source.kind or source.font replaces the whole source so stale fields
 * (an asset id, or a custom font id) cannot leak across.
 */
export function mergeScene(base, patch) {
  assertObject(base, "scene");
  assertObject(patch, "patch");
  rejectUnknown(patch, TOP_LEVEL_KEYS, "patch");
  const normalizedBase = normalizeScene(base);
  let merged = deepMerge(normalizedBase, patch);
  if (
    isPlainObject(patch.source) &&
    ((patch.source.kind !== undefined && patch.source.kind !== normalizedBase.source.kind) ||
      (patch.source.font !== undefined && patch.source.font !== normalizedBase.source.font))
  ) {
    merged = { ...merged, source: clone(patch.source) };
  }
  return normalizeScene(merged);
}

/** Take only the scene-definition fields from an API record. */
export function extractSceneDefinition(record) {
  assertObject(record, "scene");
  return normalizeScene({
    schemaVersion: record.schemaVersion,
    title: record.title,
    source: record.source,
    effect: record.effect,
    colors: record.colors,
    canvas: record.canvas,
    seed: record.seed,
  });
}
