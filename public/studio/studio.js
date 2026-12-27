import {
  createDefaultScene,
  extractSceneDefinition,
  normalizeScene,
} from "/engine/scene.js";
import { MoteRunner } from "/engine/runner.js";
import { MOTION_LABELS, SAMPLE_ANIMATIONS } from "/engine/presets.js";

const ORIGIN = window.location.origin;
const DEFAULT_MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const DEFAULT_MAX_FONT_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES = new Map([
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/webp", "webp"],
  ["image/gif", "gif"],
]);
const EXTENSION_TYPES = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};
const FONT_TYPES = {
  ttf: "font/ttf",
  otf: "font/otf",
  woff: "font/woff",
  woff2: "font/woff2",
};
const MOTION_HINTS = {
  drift: "每一个粒子缓慢游走，保留清晰的轮廓。",
  wave: "一道波浪横穿画面，字形随之起伏。",
  orbit: "每个粒子绕着自己的位置打转，轮廓像在发光旋转。",
  pulse: "整个字形围绕中心缓慢放大、收缩，像在呼吸。",
  ripple: "一圈圈同心波纹从中心向外扩散。",
  spiral: "整段画面围绕中心缓缓旋转。",
  rain: "粒子像雨点一样下落，再回到原位。",
  bloom: "粒子沿半径向外绽放，再慢慢收回。",
};
const SHAPE_LABELS = {
  dot: "圆点",
  square: "方块",
  diamond: "菱形",
  star: "星形",
};
const CANVAS_PRESETS = [
  { id: "wide", width: 1200, height: 600 },
  { id: "classic", width: 1000, height: 750 },
  { id: "square", width: 900, height: 900 },
  { id: "portrait", width: 540, height: 960 },
];
const IMPORT_MAX_BYTES = 512 * 1024;
const HISTORY_LIMIT = 80;
const HISTORY_DELAY = 320;
const PRESETS = {
  lime: { from: "#c6ff5e", to: "#ff8066" },
  aurora: { from: "#57efd0", to: "#7a84ff" },
  rose: { from: "#ff5f9f", to: "#ffc65b" },
  ice: { from: "#b9e7ff", to: "#7c8cff" },
  moon: { from: "#ffffff", to: "#8d9ab0" },
};
const RANGE_CONTROLS = [
  {
    input: "countRange",
    output: "countOutput",
    section: "effect",
    key: "count",
    format: (value) => Number(value).toLocaleString("en-US"),
  },
  {
    input: "speedRange",
    output: "speedOutput",
    section: "effect",
    key: "speed",
    format: (value) => `${Number(value).toFixed(2)}×`,
  },
  {
    input: "chaosRange",
    output: "chaosOutput",
    section: "effect",
    key: "chaos",
    format: (value) => Number(value).toFixed(2),
  },
  {
    input: "sizeRange",
    output: "sizeOutput",
    section: "effect",
    key: "size",
    format: (value) => `${Number(value).toFixed(1)} px`,
  },
  {
    input: "glowRange",
    output: "glowOutput",
    section: "effect",
    key: "glow",
    format: (value) => `${Math.round(Number(value) * 100)}%`,
  },
  {
    input: "angleRange",
    output: "angleOutput",
    section: "colors",
    key: "angle",
    format: (value) => `${Math.round(Number(value))}°`,
  },
];

const el = {};
const initialScene = createDefaultScene();
function draftFromSource(source) {
  const draft = {
    text: source.kind === "text" ? source.text : initialScene.source.text,
    font: source.kind === "text" ? source.font : "serif",
  };
  if (source.kind === "text" && source.font === "custom" && source.fontId) {
    draft.fontId = source.fontId;
  }
  return draft;
}

function buildTextSource(draft) {
  const source = {
    kind: "text",
    text: draft.text,
    font: draft.font || "serif",
  };
  if (source.font === "custom") {
    if (draft.fontId) source.fontId = draft.fontId;
    else source.font = "serif";
  }
  return source;
}

const state = {
  scene: initialScene,
  textDraft: draftFromSource(initialScene.source),
  imageAsset: null,
  sourceTab: "text",
  savedSceneId: null,
  savedSnapshot: null,
  embedUrl: null,
  dirty: true,
  touched: false,
  saving: false,
  uploading: false,
  uploadingFont: false,
  maxImageBytes: DEFAULT_MAX_IMAGE_BYTES,
  maxFontBytes: DEFAULT_MAX_FONT_BYTES,
  customFonts: [],
  paused: false,
  hasRendered: false,
  applyTimer: null,
  syncVersion: 0,
  toastTimer: null,
  runner: null,
  libraryRequestId: 0,
  history: [],
  historyIndex: -1,
  historyTimer: null,
  historyRestoring: false,
  videoSeconds: 5,
  videoBusy: false,
};

class ApiError extends Error {
  constructor(message, status = 0, code = "", cause) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.cause = cause;
  }
}

function cacheElements() {
  const ids = [
    "statusDot",
    "serviceStatus",
    "libraryOpen",
    "libraryCount",
    "helpOpen",
    "samplesOpen",
    "sceneTitle",
    "textPanel",
    "imagePanel",
    "sceneText",
    "textCount",
    "customFontSelect",
    "fontUploadButton",
    "fontInput",
    "fontHint",
    "fontError",
    "imageInput",
    "dropzone",
    "dropzoneTitle",
    "dropzoneNote",
    "imageLoaded",
    "imagePreview",
    "imageName",
    "imageMeta",
    "imageError",
    "replaceImage",
    "motionSelect",
    "motionHint",
    "shapeSelect",
    "canvasPreset",
    "chaosLabel",
    "countRange",
    "countOutput",
    "speedRange",
    "speedOutput",
    "chaosRange",
    "chaosOutput",
    "sizeRange",
    "sizeOutput",
    "glowRange",
    "glowOutput",
    "originalHint",
    "gradientControls",
    "colorFrom",
    "colorFromHex",
    "colorTo",
    "colorToHex",
    "angleRange",
    "angleOutput",
    "solidControls",
    "solidColor",
    "solidColorHex",
    "bgColor",
    "stageTitle",
    "dirtyBadge",
    "undoButton",
    "redoButton",
    "embedButton",
    "saveButton",
    "saveLabel",
    "stageFrame",
    "stageCanvas",
    "stageLoader",
    "loaderOrbit",
    "loaderText",
    "stageError",
    "stageErrorText",
    "retryButton",
    "playButton",
    "scatterButton",
    "particleStat",
    "resolutionStat",
    "videoButton",
    "exportButton",
    "embedUrlText",
    "copyUrlButton",
    "connectNote",
    "embedDialog",
    "embedDialogUrl",
    "iframeSnippet",
    "sdkSnippet",
    "openEmbedLink",
    "helpDialog",
    "helpCurl",
    "libraryDialog",
    "libraryHint",
    "libraryList",
    "importSceneButton",
    "importSceneInput",
    "exportSceneButton",
    "videoDialog",
    "videoSecondsGroup",
    "videoProgressText",
    "startVideoButton",
    "videoError",
    "samplesDialog",
    "sampleGrid",
    "toast",
    "versionLabel",
  ];
  for (const id of ids) {
    const node = document.getElementById(id);
    if (!node) throw new Error(`页面缺少元素 #${id}`);
    el[id] = node;
  }
}

function showToast(message, kind = "info") {
  window.clearTimeout(state.toastTimer);
  el.toast.textContent = message;
  el.toast.classList.toggle("is-error", kind === "error");
  el.toast.classList.add("is-visible");
  state.toastTimer = window.setTimeout(() => {
    el.toast.classList.remove("is-visible");
  }, kind === "error" ? 4600 : 3200);
}

async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(path, { cache: "no-store", ...options });
  } catch (error) {
    throw new ApiError(
      "无法连接 Mote 服务。请确认启动服务的终端仍然开着。",
      0,
      "NETWORK_ERROR",
      { cause: error },
    );
  }

  let payload = null;
  if ((response.headers.get("content-type") || "").includes("application/json")) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  }
  if (!response.ok) {
    const detail = payload?.error;
    throw new ApiError(
      detail?.message || `请求失败（HTTP ${response.status}）。`,
      response.status,
      detail?.code || "",
    );
  }
  if (response.status === 204) return null;
  return payload;
}

function hasCompleteSource() {
  if (state.sourceTab === "text") {
    return state.scene.source.kind === "text" && state.scene.source.text.trim().length > 0;
  }
  return Boolean(state.imageAsset);
}

function placeholderMessage() {
  if (state.sourceTab === "text") return "输入文字，开始生成粒子。";
  return "选择一张图片，开始生成粒子。";
}

function setRangeFill(input) {
  const min = Number(input.min);
  const max = Number(input.max);
  const value = Number(input.value);
  const percent = max === min ? 0 : ((value - min) / (max - min)) * 100;
  input.style.setProperty("--fill", `${Math.max(0, Math.min(100, percent))}%`);
}

function renderRangeControl(control) {
  const input = el[control.input];
  const output = el[control.output];
  const value = state.scene[control.section][control.key];
  input.value = String(value);
  output.textContent = control.format(value);
  output.value = output.textContent;
  setRangeFill(input);
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatAssetMeta(asset) {
  if (!asset) return "已上传图片";
  const pieces = [];
  if (asset.mime) {
    const extension = IMAGE_TYPES.get(asset.mime) || asset.mime.split("/")[1] || asset.mime;
    pieces.push(extension.toUpperCase());
  }
  if (asset.bytes !== null && asset.bytes !== undefined) pieces.push(formatBytes(asset.bytes));
  return pieces.length > 0 ? pieces.join(" · ") : "已上传图片";
}

function renderImagePanel() {
  const hasImage = Boolean(state.imageAsset);
  el.dropzone.hidden = hasImage;
  el.imageLoaded.hidden = !hasImage;
  el.dropzone.disabled = state.uploading;
  el.replaceImage.disabled = state.uploading;
  el.dropzoneTitle.textContent = state.uploading
    ? "正在上传图片…"
    : "选择或拖入一张图片";
  el.dropzoneNote.textContent = `PNG · JPG · WebP · GIF，最大 ${formatBytes(state.maxImageBytes).replace(".0 MB", " MB")}`;
  el.replaceImage.textContent = state.uploading ? "上传中…" : "更换";

  if (hasImage) {
    const asset = state.imageAsset;
    if (!el.imagePreview.src.endsWith(asset.url)) el.imagePreview.src = asset.url;
    el.imagePreview.alt = `已上传图片：${asset.name}`;
    el.imageName.textContent = asset.name;
    el.imageMeta.textContent = formatAssetMeta(asset);
  } else {
    el.imagePreview.removeAttribute("src");
  }
}

function renderFontControls() {
  const activeFont = state.textDraft.font || "serif";
  document.querySelectorAll(".font-btn").forEach((button) => {
    const active = button.dataset.font === activeFont;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });

  const selectedId = activeFont === "custom" ? state.textDraft.fontId || "" : "";
  const fonts = state.customFonts;
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = fonts.length > 0 ? "选择自定义字体" : "还没有上传字体";
  const options = [placeholder];
  for (const font of fonts) {
    const option = document.createElement("option");
    option.value = font.id;
    option.textContent = font.name || "自定义字体";
    options.push(option);
  }
  if (selectedId && !fonts.some((font) => font.id === selectedId)) {
    const option = document.createElement("option");
    option.value = selectedId;
    option.textContent = "当前场景的自定义字体";
    options.push(option);
  }
  el.customFontSelect.replaceChildren(...options);
  el.customFontSelect.value = selectedId;
  el.customFontSelect.disabled =
    state.uploadingFont || (fonts.length === 0 && !selectedId);
  el.customFontSelect.classList.toggle(
    "is-active",
    activeFont === "custom" && Boolean(selectedId),
  );
  el.fontUploadButton.disabled = state.uploadingFont;
  el.fontUploadButton.textContent = state.uploadingFont ? "上传中…" : "上传字体";
  el.fontHint.textContent = `TTF · OTF · WOFF · WOFF2，最大 ${formatBytes(state.maxFontBytes).replace(".0 MB", " MB")}。字体只保存在这台电脑上。`;
}

function renderMotionControls() {
  const motion =
    MOTION_LABELS[state.scene.effect.motion] ? state.scene.effect.motion : "drift";
  el.motionSelect.value = motion;
  el.motionHint.textContent = MOTION_HINTS[motion];
  el.chaosLabel.textContent = motion === "drift" ? "混乱程度" : "运动幅度";
  const shape = SHAPE_LABELS[state.scene.effect.shape] ? state.scene.effect.shape : "dot";
  el.shapeSelect.value = shape;
}

function renderColorControls() {
  const colors = state.scene.colors;
  const originalAvailable = state.sourceTab === "image" && Boolean(state.imageAsset);
  document.querySelectorAll("[data-color-mode]").forEach((button) => {
    const mode = button.dataset.colorMode;
    if (mode === "original") button.disabled = !originalAvailable;
    const active = mode === colors.mode;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  el.gradientControls.hidden = colors.mode !== "gradient";
  el.solidControls.hidden = colors.mode !== "solid";
  el.originalHint.hidden = colors.mode !== "original";
  el.colorFrom.value = colors.from;
  el.colorFromHex.textContent = colors.from;
  el.colorTo.value = colors.to;
  el.colorToHex.textContent = colors.to;
  el.solidColor.value = colors.color;
  el.solidColorHex.textContent = colors.color;
  document.querySelectorAll(".preset").forEach((button) => {
    const preset = PRESETS[button.dataset.preset];
    const active =
      colors.mode === "gradient" &&
      preset &&
      preset.from === colors.from &&
      preset.to === colors.to;
    button.classList.toggle("is-active", Boolean(active));
  });
}

function renderBackgroundControls() {
  const background = state.scene.canvas.background;
  const presetButtons = Array.from(document.querySelectorAll(".bg-swatch[data-bg]"));
  for (const button of presetButtons) {
    const active = button.dataset.bg === background;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  }
  const isPreset = presetButtons.some((button) => button.dataset.bg === background);
  const isCustom = background !== "transparent" && !isPreset;
  el.bgColor.closest(".bg-swatch").classList.toggle("is-active", isCustom);
  if (background !== "transparent") {
    el.bgColor.value = background;
    if (isCustom) state.lastCustomBg = background;
  }
  el.stageFrame.classList.toggle("is-transparent", background === "transparent");
}

function renderCanvasControls() {
  const { width, height } = state.scene.canvas;
  const preset = CANVAS_PRESETS.find((item) => item.width === width && item.height === height);
  el.canvasPreset.value = preset ? preset.id : "custom";
  el.resolutionStat.textContent = `${width} × ${height}`;
  el.stageFrame.style.aspectRatio = `${width} / ${height}`;
}

function renderControls() {
  el.sceneTitle.value = state.scene.title;
  el.stageTitle.textContent = state.scene.title || "未命名场景";

  document.querySelectorAll("[data-source-tab]").forEach((button) => {
    const active = button.dataset.sourceTab === state.sourceTab;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-selected", String(active));
  });
  el.textPanel.hidden = state.sourceTab !== "text";
  el.imagePanel.hidden = state.sourceTab !== "image";

  el.sceneText.value = state.textDraft.text;
  el.sceneText.dataset.font = state.textDraft.font;
  el.textCount.textContent = `${Array.from(state.textDraft.text).length} / 240`;
  renderFontControls();

  renderImagePanel();
  renderMotionControls();
  for (const control of RANGE_CONTROLS) renderRangeControl(control);
  renderColorControls();
  renderBackgroundControls();
  renderCanvasControls();
}

function updateUiState() {
  const complete = hasCompleteSource();
  el.dirtyBadge.hidden = !state.dirty;
  el.saveButton.disabled = state.saving || !state.dirty || !complete;
  el.saveLabel.textContent = state.saving
    ? "保存中…"
    : !state.dirty
      ? "已保存"
      : "保存场景";
  el.embedButton.disabled =
    state.saving || !state.savedSceneId || state.dirty || !complete;
  el.exportButton.disabled = !complete || !state.hasRendered || state.videoBusy;
  el.videoButton.disabled = !complete || !state.hasRendered || state.videoBusy;
  el.copyUrlButton.disabled = !state.embedUrl;
  el.embedUrlText.textContent = state.embedUrl || "保存后生成嵌入地址";

  if (state.savedSceneId && state.dirty) {
    el.connectNote.textContent =
      "当前修改尚未保存。嵌入地址仍然有效，但显示的是上一次保存的版本；再次保存后会同步更新。";
  } else if (state.savedSceneId) {
    el.connectNote.textContent =
      "已保存。复制这个地址，放进网页或桌面程序的内置浏览器，就会显示同一张画布。";
  } else {
    el.connectNote.textContent =
      "保存场景后，会生成一个可嵌入的地址。其他网页或桌面应用不需要包含渲染代码。";
  }
  updateHistoryButtons();
}

function snapshotEditingState() {
  return JSON.stringify({
    scene: state.scene,
    textDraft: state.textDraft,
    imageAsset: state.imageAsset,
    sourceTab: state.sourceTab,
  });
}

function updateHistoryButtons() {
  const busy =
    state.saving || state.uploading || state.uploadingFont || state.videoBusy;
  el.undoButton.disabled = busy || state.historyIndex <= 0;
  el.redoButton.disabled = busy || state.historyIndex >= state.history.length - 1;
}

function commitHistory() {
  state.historyTimer = null;
  if (state.historyRestoring) return;
  const snapshot = snapshotEditingState();
  if (state.historyIndex >= 0 && state.history[state.historyIndex] === snapshot) {
    updateHistoryButtons();
    return;
  }
  state.history = state.history.slice(0, state.historyIndex + 1);
  state.history.push(snapshot);
  if (state.history.length > HISTORY_LIMIT) state.history.shift();
  state.historyIndex = state.history.length - 1;
  updateHistoryButtons();
}

function recordHistory() {
  if (state.historyRestoring) return;
  window.clearTimeout(state.historyTimer);
  state.historyTimer = window.setTimeout(commitHistory, HISTORY_DELAY);
}

function flushHistory() {
  if (!state.historyTimer) return;
  window.clearTimeout(state.historyTimer);
  commitHistory();
}

function resetHistory() {
  window.clearTimeout(state.historyTimer);
  state.historyTimer = null;
  state.history = [snapshotEditingState()];
  state.historyIndex = 0;
  updateHistoryButtons();
}

function restoreHistoryEntry(index) {
  if (index < 0 || index >= state.history.length) return;
  const entry = JSON.parse(state.history[index]);
  state.historyIndex = index;
  state.historyRestoring = true;
  try {
    window.clearTimeout(state.applyTimer);
    state.scene = entry.scene;
    state.textDraft = entry.textDraft;
    state.imageAsset = entry.imageAsset;
    state.sourceTab = entry.sourceTab;
    state.hasRendered = false;
    state.syncVersion += 1;
    state.dirty =
      state.savedSnapshot === null || JSON.stringify(state.scene) !== state.savedSnapshot;
    state.touched = true;
    renderControls();
    updateUiState();
  } finally {
    state.historyRestoring = false;
  }
  if (hasCompleteSource()) {
    showBusy("正在恢复这一步…");
    void applySceneToCanvas();
  } else {
    showPlaceholder(placeholderMessage());
  }
}

function undo() {
  flushHistory();
  if (state.historyIndex <= 0) return;
  restoreHistoryEntry(state.historyIndex - 1);
}

function redo() {
  flushHistory();
  if (state.historyIndex >= state.history.length - 1) return;
  restoreHistoryEntry(state.historyIndex + 1);
}

function markChanged() {
  state.touched = true;
  state.dirty =
    state.savedSnapshot === null || JSON.stringify(state.scene) !== state.savedSnapshot;
  updateUiState();
  recordHistory();
}

function showBusy(message) {
  el.stageError.hidden = true;
  el.stageLoader.hidden = false;
  el.stageLoader.classList.remove("is-placeholder");
  el.loaderOrbit.hidden = false;
  el.loaderText.textContent = message;
}

function showPlaceholder(message) {
  el.stageError.hidden = true;
  el.stageLoader.hidden = false;
  el.stageLoader.classList.add("is-placeholder");
  el.loaderOrbit.hidden = true;
  el.loaderText.textContent = message;
  el.particleStat.textContent = "等待内容";
  state.hasRendered = false;
}

function hideLoader() {
  el.stageLoader.hidden = true;
  el.stageLoader.classList.remove("is-placeholder");
  el.loaderOrbit.hidden = false;
}

function showStageError(message) {
  el.stageLoader.hidden = true;
  el.stageError.hidden = false;
  el.stageErrorText.textContent = message || "请稍后再试。";
  el.particleStat.textContent = "未渲染";
  state.hasRendered = false;
}

function hideStageError() {
  el.stageError.hidden = true;
}

function updateStats() {
  if (!state.runner) return;
  el.particleStat.textContent = `${state.runner.particleCount.toLocaleString("en-US")} 个粒子`;
}

async function applySceneToCanvas() {
  if (!hasCompleteSource()) {
    showPlaceholder(placeholderMessage());
    updateUiState();
    return false;
  }
  let snapshot;
  try {
    snapshot = normalizeScene(state.scene);
  } catch (error) {
    showStageError(error.message || "场景设置需要调整。");
    updateUiState();
    return false;
  }
  const sequence = ++state.syncVersion;
  hideStageError();
  try {
    const applied = await state.runner.setScene(snapshot);
    if (!applied || sequence !== state.syncVersion) return false;
    state.hasRendered = true;
    hideLoader();
    hideStageError();
    updateStats();
    updateUiState();
    return true;
  } catch (error) {
    if (sequence !== state.syncVersion) return false;
    showStageError(error.message || "渲染失败，请稍后再试。");
    updateUiState();
    return false;
  }
}

function scheduleApply(delay = 80) {
  window.clearTimeout(state.applyTimer);
  state.applyTimer = window.setTimeout(() => {
    state.applyTimer = null;
    void applySceneToCanvas();
  }, delay);
}

function updatePlayButton() {
  el.playButton.setAttribute("aria-pressed", String(state.paused));
  el.playButton.setAttribute("aria-label", state.paused ? "播放动画" : "暂停动画");
  el.playButton.title = state.paused ? "播放动画（空格）" : "暂停动画（空格）";
  el.playButton.querySelector(".icon-pause").hidden = state.paused;
  el.playButton.querySelector(".icon-play").hidden = !state.paused;
}

function setPaused(paused) {
  state.paused = Boolean(paused);
  state.runner.setPaused(state.paused);
  updatePlayButton();
}

function togglePause() {
  setPaused(!state.paused);
}

function syncImagePanelAfterUpload() {
  renderImagePanel();
  updateUiState();
}

function showImageError(message) {
  if (!message) {
    el.imageError.hidden = true;
    el.imageError.textContent = "";
    return;
  }
  el.imageError.textContent = message;
  el.imageError.hidden = false;
}

function setUploading(uploading) {
  state.uploading = uploading;
  renderImagePanel();
}

function inferImageMime(file) {
  if (IMAGE_TYPES.has(file.type)) return file.type;
  const extension = String(file.name || "").split(".").pop().toLowerCase();
  return EXTENSION_TYPES[extension] || file.type || "";
}

async function handleFile(file) {
  if (!file || state.uploading) return;
  showImageError("");
  const mime = inferImageMime(file);
  if (!IMAGE_TYPES.has(mime)) {
    showImageError("请选择 PNG、JPG、WebP 或 GIF 图片。");
    return;
  }
  if (file.size === 0) {
    showImageError("这张图片是空的，请换一张。");
    return;
  }
  if (file.size > state.maxImageBytes) {
    showImageError(
      `图片超过了 ${formatBytes(state.maxImageBytes).replace(".0 MB", " MB")}。请换一张更小的图片。`,
    );
    return;
  }

  setUploading(true);
  try {
    const bytes = await file.arrayBuffer();
    const payload = await api("/api/v1/assets", {
      method: "POST",
      headers: { "Content-Type": mime },
      body: bytes,
    });
    const asset = payload.asset;
    const wasText = state.scene.source.kind === "text";
    state.imageAsset = {
      id: asset.id,
      url: `/api/v1/assets/${asset.id}/content`,
      name: file.name || "上传的图片",
      mime: asset.mime,
      bytes: asset.bytes,
    };
    state.sourceTab = "image";
    state.scene.source = { kind: "image", assetId: asset.id };
    if (wasText) state.scene.colors.mode = "original";
    state.hasRendered = false;
    renderControls();
    markChanged();
    showBusy("正在把图片变成粒子…");
    const applied = await applySceneToCanvas();
    if (applied) showToast("图片已上传，画布已更新。");
  } catch (error) {
    const message = error.message || "图片上传失败，请重试。";
    showImageError(message);
    showToast(message, "error");
  } finally {
    state.uploading = false;
    el.imageInput.value = "";
    renderImagePanel();
    updateUiState();
  }
}

function showFontError(message) {
  if (!message) {
    el.fontError.hidden = true;
    el.fontError.textContent = "";
    return;
  }
  el.fontError.textContent = message;
  el.fontError.hidden = false;
}

function applyTextDraft(delay = 40, busy = false) {
  if (state.sourceTab !== "text") return;
  state.scene.source = buildTextSource(state.textDraft);
  window.clearTimeout(state.applyTimer);
  renderControls();
  markChanged();
  if (state.textDraft.text.trim().length > 0) {
    if (busy) showBusy("正在加载自定义字体…");
    else if (!state.hasRendered) showBusy("正在生成粒子…");
    scheduleApply(delay);
  } else {
    state.syncVersion += 1;
    state.hasRendered = false;
    showPlaceholder(placeholderMessage());
    updateUiState();
  }
}

async function refreshFonts() {
  try {
    const payload = await api("/api/v1/fonts");
    state.customFonts = Array.isArray(payload.fonts) ? payload.fonts : [];
  } catch {
    // Keep any fonts already listed; the status pill reports a disconnected service.
  }
  renderFontControls();
}

async function handleFontFile(file) {
  if (!file || state.uploadingFont) return;
  showFontError("");
  const extension = String(file.name || "").split(".").pop().toLowerCase();
  const mime = FONT_TYPES[extension] || "";
  if (!mime) {
    showFontError("请选择 TTF、OTF、WOFF 或 WOFF2 字体文件。");
    return;
  }
  if (file.size === 0) {
    showFontError("这个字体文件是空的，请换一个。");
    return;
  }
  if (file.size > state.maxFontBytes) {
    showFontError(
      `字体超过了 ${formatBytes(state.maxFontBytes).replace(".0 MB", " MB")}。请换一个更小的字体。`,
    );
    return;
  }

  state.uploadingFont = true;
  renderFontControls();
  try {
    const bytes = await file.arrayBuffer();
    const name = file.name || "自定义字体";
    const payload = await api(`/api/v1/fonts?name=${encodeURIComponent(name)}`, {
      method: "POST",
      headers: { "Content-Type": mime },
      body: bytes,
    });
    const font = payload.font;
    state.customFonts = [
      font,
      ...state.customFonts.filter((candidate) => candidate.id !== font.id),
    ];
    state.textDraft = { ...state.textDraft, font: "custom", fontId: font.id };
    applyTextDraft(0, true);
    showToast(`字体「${font.name}」已上传并应用。`);
  } catch (error) {
    const message = error.message || "字体上传失败，请重试。";
    showFontError(message);
    showToast(message, "error");
  } finally {
    state.uploadingFont = false;
    el.fontInput.value = "";
    renderFontControls();
    renderControls();
    updateUiState();
  }
}

function applyBuiltinFont(font) {
  state.textDraft = { text: state.textDraft.text, font };
  applyTextDraft(40);
}

function applyCustomFont(fontId) {
  if (!fontId) {
    if (state.textDraft.font === "custom") {
      state.textDraft = { text: state.textDraft.text, font: "serif" };
      applyTextDraft(40);
    }
    return;
  }
  state.textDraft = { ...state.textDraft, font: "custom", fontId };
  applyTextDraft(40, true);
}

const FONT_LABELS = {
  serif: "衬线",
  sans: "现代",
  mono: "等宽",
  custom: "自定义",
};

function renderSampleGallery() {
  const cards = [];
  for (const sample of SAMPLE_ANIMATIONS) {
    const scene = sample.scene;
    const background =
      scene.canvas.background === "transparent" ? "#0b1017" : scene.canvas.background;
    const card = document.createElement("button");
    card.type = "button";
    card.className = "sample-card";
    card.dataset.sampleId = sample.id;
    card.dataset.font = scene.source.font;
    card.setAttribute("aria-label", `使用示例：${sample.name}。${sample.description}`);
    card.style.setProperty("--sample-bg", background);
    card.style.setProperty("--sample-from", scene.colors.from);
    card.style.setProperty("--sample-to", scene.colors.to);

    const art = document.createElement("span");
    art.className = "sample-art";
    const artText = document.createElement("span");
    artText.className = "sample-art-text";
    artText.textContent = scene.source.text;
    art.append(artText);

    const meta = document.createElement("span");
    meta.className = "sample-meta";
    const titleRow = document.createElement("span");
    titleRow.className = "sample-title-row";
    const title = document.createElement("span");
    title.className = "sample-title";
    title.textContent = sample.name;
    const motion = document.createElement("span");
    motion.className = "sample-motion";
    motion.textContent = `● ${MOTION_LABELS[scene.effect.motion] || scene.effect.motion}`;
    titleRow.append(title, motion);
    const description = document.createElement("span");
    description.className = "sample-desc";
    description.textContent = sample.description;
    const tags = document.createElement("span");
    tags.className = "sample-tags";
    for (const text of [
      FONT_LABELS[scene.source.font] || scene.source.font,
      `${Number(scene.effect.count).toLocaleString("en-US")} 粒子`,
      `速度 ${Number(scene.effect.speed).toFixed(2)}×`,
    ]) {
      const tag = document.createElement("span");
      tag.textContent = text;
      tags.append(tag);
    }
    meta.append(titleRow, description, tags);
    card.append(art, meta);
    cards.push(card);
  }
  el.sampleGrid.replaceChildren(...cards);
}

function openSamples() {
  renderSampleGallery();
  el.samplesDialog.showModal();
}

async function loadSample(sampleId) {
  const sample = SAMPLE_ANIMATIONS.find((candidate) => candidate.id === sampleId);
  if (!sample) return;
  if (
    state.touched &&
    state.dirty &&
    !window.confirm("当前有尚未保存的修改。载入示例会替换画布上的内容，继续吗？")
  ) {
    return;
  }
  let scene;
  try {
    scene = normalizeScene(sample.scene);
  } catch (error) {
    showToast(error.message || "这个示例暂时无法载入。", "error");
    return;
  }

  window.clearTimeout(state.applyTimer);
  state.scene = scene;
  state.textDraft = draftFromSource(scene.source);
  state.imageAsset = null;
  state.sourceTab = "text";
  state.savedSceneId = null;
  state.savedSnapshot = null;
  state.embedUrl = null;
  state.dirty = true;
  state.touched = false;
  state.saving = false;
  state.paused = false;
  state.hasRendered = false;
  state.syncVersion += 1;
  if (location.search) history.replaceState(null, "", "/studio");
  state.runner.setPaused(false);
  el.samplesDialog.close();
  renderControls();
  updatePlayButton();
  updateUiState();
  resetHistory();
  showBusy("正在准备示例…");
  const applied = await applySceneToCanvas();
  if (applied) {
    state.runner.replay();
    updateUiState();
    showToast(`已载入「${scene.title}」，所有参数都可以继续调整。`);
  }
}

async function hydrateAssetInfo(assetId) {
  try {
    const payload = await api(`/api/v1/assets/${encodeURIComponent(assetId)}`);
    if (state.imageAsset?.id !== assetId) return;
    state.imageAsset.mime = payload.asset.mime;
    state.imageAsset.bytes = payload.asset.bytes;
    renderImagePanel();
  } catch {
    // The image itself already loaded or will report its own error.
  }
}

function switchSourceTab(tab) {
  if (tab === state.sourceTab) return;
  state.sourceTab = tab;
  state.hasRendered = false;
  window.clearTimeout(state.applyTimer);

  if (tab === "text") {
    state.scene.source = buildTextSource(state.textDraft);
    if (state.scene.colors.mode === "original") state.scene.colors.mode = "gradient";
    renderControls();
    markChanged();
    if (hasCompleteSource()) {
      showBusy("正在生成粒子…");
      scheduleApply(0);
    } else {
      showPlaceholder(placeholderMessage());
      updateUiState();
    }
    return;
  }

  if (state.imageAsset) {
    state.scene.source = { kind: "image", assetId: state.imageAsset.id };
    renderControls();
    markChanged();
    showBusy("正在把图片变成粒子…");
    scheduleApply(0);
  } else {
    renderControls();
    updateUiState();
    showPlaceholder(placeholderMessage());
  }
}

function randomSeed() {
  const buffer = new Uint32Array(1);
  window.crypto.getRandomValues(buffer);
  return buffer[0];
}

async function scatterScene() {
  if (!hasCompleteSource()) {
    showToast("请先输入文字或选择一张图片。", "error");
    return;
  }
  window.clearTimeout(state.applyTimer);
  if (state.paused) setPaused(false);
  state.scene.seed = randomSeed();
  markChanged();
  const applied = await applySceneToCanvas();
  if (applied) {
    state.hasRendered = true;
    state.runner.replay();
    updateUiState();
    showToast("粒子已经重新播散。");
  }
}

function safeFilename(name) {
  const cleaned = String(name || "mote-scene")
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, " ")
    .slice(0, 48);
  return cleaned || "mote-scene";
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

async function exportPng() {
  if (!hasCompleteSource() || !state.hasRendered) {
    showToast("画布还没有准备好。", "error");
    return;
  }
  el.exportButton.disabled = true;
  try {
    const blob = await state.runner.exportPng();
    downloadBlob(blob, `${safeFilename(state.scene.title)}-mote.png`);
    showToast("PNG 已导出到下载文件夹。");
  } catch (error) {
    showToast(error.message || "导出失败，请重试。", "error");
  } finally {
    updateUiState();
  }
}

function openVideoDialog() {
  if (!hasCompleteSource() || !state.hasRendered) {
    showToast("画布还没有准备好。", "error");
    return;
  }
  el.videoError.hidden = true;
  el.videoProgressText.hidden = true;
  setVideoSeconds(state.videoSeconds);
  el.videoDialog.showModal();
}

function setVideoSeconds(seconds) {
  const value = [3, 5, 8].includes(Number(seconds)) ? Number(seconds) : 5;
  state.videoSeconds = value;
  el.videoSecondsGroup.querySelectorAll("[data-video-seconds]").forEach((button) => {
    const active = Number(button.dataset.videoSeconds) === value;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

async function exportWebM() {
  if (state.videoBusy) return;
  if (!hasCompleteSource() || !state.hasRendered) {
    showToast("画布还没有准备好。", "error");
    return;
  }
  state.videoBusy = true;
  el.startVideoButton.disabled = true;
  el.videoError.hidden = true;
  el.videoProgressText.hidden = false;
  el.videoProgressText.textContent = "正在准备录制…";
  updateUiState();
  try {
    const blob = await state.runner.exportWebM({
      seconds: state.videoSeconds,
      fps: 30,
      onProgress: (elapsed, total) => {
        el.videoProgressText.textContent = `正在录制… ${Number(elapsed).toFixed(1)} / ${total} 秒`;
      },
    });
    downloadBlob(blob, `${safeFilename(state.scene.title)}-mote.webm`);
    el.videoDialog.close();
    showToast("视频已导出到下载文件夹。");
  } catch (error) {
    el.videoError.textContent = error.message || "视频导出失败，请重试。";
    el.videoError.hidden = false;
  } finally {
    state.videoBusy = false;
    el.startVideoButton.disabled = false;
    el.videoProgressText.hidden = true;
    updateUiState();
  }
}

function exportSceneJson() {
  let scene;
  try {
    scene = normalizeScene(state.scene);
  } catch (error) {
    showToast(error.message || "场景设置需要调整。", "error");
    return;
  }
  const blob = new Blob([`${JSON.stringify(scene, null, 2)}\n`], {
    type: "application/json",
  });
  downloadBlob(blob, `${safeFilename(scene.title)}-mote-scene.json`);
  showToast("场景 JSON 已导出到下载文件夹。");
}

async function importSceneJson(file) {
  if (!file) return;
  try {
    if (file.size > IMPORT_MAX_BYTES) {
      showToast("场景文件不能超过 512 KB。", "error");
      return;
    }
    let parsed;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      showToast("这个文件不是有效的 JSON。", "error");
      return;
    }
    let scene;
    try {
      scene = normalizeScene(parsed);
    } catch (error) {
      showToast(`场景内容无法导入：${error.message}`, "error");
      return;
    }
    if (scene.source.kind === "text" && scene.colors.mode === "original") {
      scene.colors.mode = "gradient";
    }
    if (scene.source.kind === "image") {
      try {
        await api(`/api/v1/assets/${encodeURIComponent(scene.source.assetId)}`);
      } catch {
        showToast("这个场景引用的图片不在这台电脑上，无法导入。", "error");
        return;
      }
    }
    if (scene.source.kind === "text" && scene.source.font === "custom") {
      await refreshFonts();
      if (!state.customFonts.some((font) => font.id === scene.source.fontId)) {
        showToast("这个场景引用的自定义字体不在这台电脑上，无法导入。", "error");
        return;
      }
    }
    if (
      state.touched &&
      state.dirty &&
      !window.confirm("当前有尚未保存的修改。导入场景会替换画布上的内容，继续吗？")
    ) {
      return;
    }
    window.clearTimeout(state.applyTimer);
    state.scene = scene;
    state.textDraft = draftFromSource(scene.source);
    state.sourceTab = scene.source.kind;
    if (scene.source.kind === "image") {
      const assetId = scene.source.assetId;
      state.imageAsset = {
        id: assetId,
        url: `/api/v1/assets/${assetId}/content`,
        name: `图片 ${assetId.slice(-6)}`,
        mime: null,
        bytes: null,
      };
      void hydrateAssetInfo(assetId);
    } else {
      state.imageAsset = null;
    }
    state.savedSceneId = null;
    state.savedSnapshot = null;
    state.embedUrl = null;
    state.dirty = true;
    state.touched = true;
    state.saving = false;
    state.paused = false;
    state.hasRendered = false;
    state.syncVersion += 1;
    if (location.search) history.replaceState(null, "", "/studio");
    state.runner.setPaused(false);
    el.libraryDialog.close();
    renderControls();
    updatePlayButton();
    updateUiState();
    resetHistory();
    showBusy("正在导入场景…");
    const applied = await applySceneToCanvas();
    if (applied) {
      state.runner.replay();
      updateUiState();
      showToast(`已导入「${scene.title}」，参数都可以继续调整。`);
    }
  } finally {
    el.importSceneInput.value = "";
  }
}

function normalizeTitleField() {
  const title = el.sceneTitle.value.trim();
  state.scene.title = title || "未命名场景";
  el.sceneTitle.value = state.scene.title;
  el.stageTitle.textContent = state.scene.title;
  markChanged();
}

async function saveScene() {
  if (state.saving) return;
  if (!hasCompleteSource()) {
    showToast("请先输入文字或选择一张图片。", "error");
    return;
  }
  if (!state.scene.title.trim()) normalizeTitleField();
  window.clearTimeout(state.applyTimer);

  let payload;
  try {
    payload = normalizeScene(state.scene);
  } catch (error) {
    showToast(error.message || "场景设置需要调整。", "error");
    return;
  }
  state.scene = payload;
  state.saving = true;
  updateUiState();

  try {
    let response;
    if (state.savedSceneId) {
      try {
        response = await api(`/api/v1/scenes/${state.savedSceneId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
      } catch (error) {
        if (error.status !== 404) throw error;
        state.savedSceneId = null;
        response = await api("/api/v1/scenes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
      }
    } else {
      response = await api("/api/v1/scenes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    }
    const record = response.scene;
    state.savedSceneId = record.id;
    state.embedUrl = record.embedUrl;
    state.savedSnapshot = JSON.stringify(payload);
    state.dirty = false;
    state.touched = false;
    history.replaceState(null, "", `/studio?scene=${encodeURIComponent(record.id)}`);
    el.sceneTitle.value = payload.title;
    el.stageTitle.textContent = payload.title;
    showToast("场景已保存，嵌入地址已经准备好。");
    void refreshLibraryCount();
  } catch (error) {
    showToast(error.message || "保存失败，请重试。", "error");
  } finally {
    state.saving = false;
    updateUiState();
  }
}

async function loadSceneById(id) {
  try {
    const payload = await api(`/api/v1/scenes/${encodeURIComponent(id)}`);
    await applyRecord(payload.scene);
    return true;
  } catch (error) {
    showToast(`无法打开场景：${error.message}`, "error");
    return false;
  }
}

async function applyRecord(record) {
  const definition = extractSceneDefinition(record);
  if (definition.source.kind === "text" && definition.colors.mode === "original") {
    definition.colors.mode = "gradient";
  }
  state.scene = definition;
  state.savedSceneId = record.id;
  state.savedSnapshot = JSON.stringify(definition);
  state.embedUrl = record.embedUrl || `${ORIGIN}/embed/${record.id}`;
  state.dirty = false;
  state.touched = false;
  state.saving = false;
  state.paused = false;
  state.hasRendered = false;
  state.sourceTab = definition.source.kind;

  if (definition.source.kind === "text") {
    state.textDraft = draftFromSource(definition.source);
    state.imageAsset = null;
  } else {
    const assetId = definition.source.assetId;
    state.imageAsset = {
      id: assetId,
      url: `/api/v1/assets/${assetId}/content`,
      name: `图片 ${assetId.slice(-6)}`,
      mime: null,
      bytes: null,
    };
    void hydrateAssetInfo(assetId);
  }

  state.runner.setPaused(false);
  renderControls();
  updatePlayButton();
  updateUiState();
  resetHistory();
  showBusy("正在准备画布…");
  await applySceneToCanvas();
  return hasCompleteSource();
}

async function resetToDefault() {
  const fresh = createDefaultScene();
  state.scene = fresh;
  state.textDraft = draftFromSource(fresh.source);
  state.imageAsset = null;
  state.sourceTab = "text";
  state.savedSceneId = null;
  state.savedSnapshot = null;
  state.embedUrl = null;
  state.dirty = true;
  state.touched = false;
  state.saving = false;
  state.paused = false;
  state.hasRendered = false;
  state.syncVersion += 1;
  window.clearTimeout(state.applyTimer);
  if (location.search) history.replaceState(null, "", "/studio");
  state.runner.setPaused(false);
  renderControls();
  updatePlayButton();
  updateUiState();
  resetHistory();
  showBusy("正在准备画布…");
  const applied = await applySceneToCanvas();
  if (applied) state.runner.replay();
}

function buildEmbedSnippets() {
  const url = state.embedUrl;
  if (!url) return;
  const width = state.scene.canvas.width;
  const height = state.scene.canvas.height;
  el.embedDialogUrl.textContent = url;
  el.iframeSnippet.textContent = [
    "<iframe",
    `  src="${url}"`,
    '  title="Mote 粒子动画"',
    '  loading="lazy"',
    `  style="width: 100%; aspect-ratio: ${width} / ${height}; border: 0; border-radius: 18px"`,
    "></iframe>",
  ].join("\n");
  el.sdkSnippet.textContent = [
    `<script src="${ORIGIN}/sdk/mote.js"><\/script>`,
    '<div id="mote-render"></div>',
    "<script>",
    '  Mote.mount("#mote-render", ' + JSON.stringify(url) + ", {",
    `    origin: ${JSON.stringify(ORIGIN)},`,
    `    aspectRatio: "${width} / ${height}",`,
    '    borderRadius: "18px"',
    "  });",
    "<\/script>",
  ].join("\n");
  el.openEmbedLink.href = url;
}

function openEmbedDialog() {
  if (!state.embedUrl || !state.savedSceneId || state.dirty) {
    showToast("请先保存当前场景，再取得嵌入代码。", "error");
    return;
  }
  buildEmbedSnippets();
  el.embedDialog.showModal();
}

async function copyText(text, message = "已复制到剪贴板。") {
  if (!text) return;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      throw new Error("Clipboard API unavailable");
    }
    showToast(message);
  } catch {
    try {
      const helper = document.createElement("textarea");
      helper.value = text;
      helper.setAttribute("readonly", "");
      helper.style.position = "fixed";
      helper.style.opacity = "0";
      document.body.appendChild(helper);
      helper.select();
      const copied = document.execCommand("copy");
      helper.remove();
      if (!copied) throw new Error("Copy command failed");
      showToast(message);
    } catch {
      showToast("浏览器不允许自动复制，请手动选择文字复制。", "error");
    }
  }
}

function formatRelativeTime(iso) {
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) return "";
  const difference = Date.now() - timestamp;
  if (difference < 60_000) return "刚刚";
  if (difference < 3_600_000) return `${Math.floor(difference / 60_000)} 分钟前`;
  if (difference < 86_400_000) return `${Math.floor(difference / 3_600_000)} 小时前`;
  return new Date(timestamp).toLocaleDateString("zh-CN", {
    month: "short",
    day: "numeric",
  });
}

function makeEmptyState(message) {
  const node = document.createElement("div");
  node.className = "empty-state";
  node.textContent = message;
  return node;
}

function renderLibrary(payload) {
  el.libraryList.replaceChildren();
  const { scenes, total } = payload;
  el.libraryCount.textContent = String(total);
  el.libraryHint.textContent =
    total > 0
      ? `已保存 ${total} 个场景。打开一个继续编辑，或删除不再需要的场景。`
      : "这里保存着你创建过的场景。";

  if (scenes.length === 0) {
    el.libraryList.append(makeEmptyState("还没有保存的场景。回到工作台，调好效果后点击「保存场景」。"));
    return;
  }

  for (const scene of scenes) {
    const item = document.createElement("article");
    item.className = "library-item";
    const isCurrent = scene.id === state.savedSceneId;
    if (isCurrent) item.classList.add("is-current");

    const main = document.createElement("div");
    main.className = "library-main";
    const titleRow = document.createElement("div");
    titleRow.className = "library-title-row";
    const title = document.createElement("span");
    title.className = "library-title";
    title.textContent = scene.title;
    titleRow.append(title);
    if (isCurrent) {
      const badge = document.createElement("span");
      badge.className = "library-current";
      badge.textContent = state.dirty ? "当前 · 已修改" : "当前";
      titleRow.append(badge);
    }
    const meta = document.createElement("div");
    meta.className = "library-meta";
    const sourceLabel = scene.source.kind === "text" ? "文字" : "图片";
    meta.textContent = `${sourceLabel} · ${Number(scene.effect.count).toLocaleString("en-US")} 粒子目标 · ${formatRelativeTime(scene.updatedAt)}`;
    main.append(titleRow, meta);

    const actions = document.createElement("div");
    actions.className = "library-actions";
    const openButton = document.createElement("button");
    openButton.type = "button";
    openButton.className = "btn btn-secondary";
    openButton.textContent = "打开";
    openButton.addEventListener("click", () => {
      if (
        state.touched &&
        state.dirty &&
        !window.confirm("当前有尚未保存的修改。打开其他场景会丢失这些修改，继续吗？")
      ) {
        return;
      }
      window.location.href = `/studio?scene=${encodeURIComponent(scene.id)}`;
    });

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "btn btn-quiet danger";
    deleteButton.textContent = "删除";
    deleteButton.addEventListener("click", async () => {
      if (!window.confirm(`删除场景「${scene.title}」？此操作无法撤销。`)) return;
      deleteButton.disabled = true;
      try {
        await api(`/api/v1/scenes/${encodeURIComponent(scene.id)}`, { method: "DELETE" });
        if (state.savedSceneId === scene.id) {
          state.savedSceneId = null;
          state.embedUrl = null;
          state.savedSnapshot = null;
          state.dirty = true;
          state.touched = true;
          history.replaceState(null, "", "/studio");
          updateUiState();
        }
        showToast("场景已删除。");
        await refreshLibrary();
      } catch (error) {
        deleteButton.disabled = false;
        showToast(error.message || "删除失败，请重试。", "error");
      }
    });
    actions.append(openButton, deleteButton);
    item.append(main, actions);
    el.libraryList.append(item);
  }
}

async function refreshLibrary() {
  const requestId = ++state.libraryRequestId;
  el.libraryList.replaceChildren(makeEmptyState("正在读取场景…"));
  try {
    const payload = await api("/api/v1/scenes?limit=50");
    if (requestId !== state.libraryRequestId) return;
    renderLibrary(payload);
  } catch (error) {
    if (requestId !== state.libraryRequestId) return;
    el.libraryList.replaceChildren(makeEmptyState(`无法读取场景：${error.message}`));
  }
}

function openLibrary() {
  el.libraryDialog.showModal();
  void refreshLibrary();
}

async function refreshLibraryCount() {
  try {
    const payload = await api("/api/v1/scenes?limit=1");
    el.libraryCount.textContent = String(payload.total);
  } catch {
    // The status pill already reports a disconnected service.
  }
}

async function refreshHealth() {
  try {
    const response = await fetch("/api/v1/health", { cache: "no-store" });
    if (!response.ok) throw new Error("Health check failed");
    const payload = await response.json();
    el.statusDot.classList.add("is-online");
    el.statusDot.classList.remove("is-offline");
    el.serviceStatus.textContent = `本地服务运行中 · 端口 ${location.port || "80"}`;
    el.versionLabel.textContent = payload.version || "0.2.0";
    if (Number.isFinite(payload.limits?.maxImageBytes) && payload.limits.maxImageBytes > 0) {
      state.maxImageBytes = payload.limits.maxImageBytes;
      el.dropzoneNote.textContent = `PNG · JPG · WebP · GIF，最大 ${formatBytes(state.maxImageBytes).replace(".0 MB", " MB")}`;
    }
    if (Number.isFinite(payload.limits?.maxFontBytes) && payload.limits.maxFontBytes > 0) {
      state.maxFontBytes = payload.limits.maxFontBytes;
      renderFontControls();
    }
  } catch {
    el.statusDot.classList.add("is-offline");
    el.statusDot.classList.remove("is-online");
    el.serviceStatus.textContent = "本地服务未连接";
  }
}

function buildHelpSnippet() {
  const example = {
    title: "Hello, light",
    source: { kind: "text", text: "Hello, light", font: "serif" },
    effect: { motion: "wave", count: 3000, speed: 0.45, chaos: 0.55 },
    colors: { mode: "gradient", from: "#57efd0", to: "#7a84ff" },
    canvas: { width: 1200, height: 600, background: "#080b11" },
  };
  el.helpCurl.textContent = [
    "async function createMoteScene() {",
    `  const response = await fetch(${JSON.stringify(ORIGIN + "/api/v1/scenes")}, {`,
    '    method: "POST",',
    '    headers: { "Content-Type": "application/json" },',
    `    body: JSON.stringify(${JSON.stringify(example)}),`,
    "  });",
    "  const { scene } = await response.json();",
    "  console.log(scene.embedUrl); // 交给 iframe 或 WebView",
    "}",
    "createMoteScene();",
  ].join("\n");
}

function bindControls() {
  document.querySelectorAll("[data-source-tab]").forEach((button) => {
    button.addEventListener("click", () => switchSourceTab(button.dataset.sourceTab));
  });

  el.sceneTitle.addEventListener("input", () => {
    state.scene.title = el.sceneTitle.value.trim();
    el.stageTitle.textContent = state.scene.title || "未命名场景";
    markChanged();
  });
  el.sceneTitle.addEventListener("blur", normalizeTitleField);

  el.sceneText.addEventListener("input", () => {
    state.textDraft.text = el.sceneText.value;
    state.textDraft.font = state.textDraft.font || "serif";
    el.textCount.textContent = `${Array.from(state.textDraft.text).length} / 240`;
    if (state.sourceTab !== "text") return;
    state.scene.source = buildTextSource(state.textDraft);
    markChanged();
    if (state.textDraft.text.trim().length > 0) {
      if (!state.hasRendered) showBusy("正在生成粒子…");
      scheduleApply(180);
    } else {
      window.clearTimeout(state.applyTimer);
      state.syncVersion += 1;
      state.hasRendered = false;
      showPlaceholder(placeholderMessage());
      updateUiState();
    }
  });

  document.querySelectorAll(".font-btn").forEach((button) => {
    button.addEventListener("click", () => {
      applyBuiltinFont(button.dataset.font);
    });
  });

  el.customFontSelect.addEventListener("change", () => {
    applyCustomFont(el.customFontSelect.value);
  });
  el.fontUploadButton.addEventListener("click", () => {
    if (!state.uploadingFont) el.fontInput.click();
  });
  el.fontInput.addEventListener("change", () => {
    const file = el.fontInput.files?.[0];
    if (file) void handleFontFile(file);
  });

  el.motionSelect.addEventListener("change", () => {
    const motion = el.motionSelect.value;
    if (!MOTION_LABELS[motion] || state.scene.effect.motion === motion) return;
    state.scene.effect.motion = motion;
    renderMotionControls();
    markChanged();
    scheduleApply(30);
  });

  el.shapeSelect.addEventListener("change", () => {
    const shape = el.shapeSelect.value;
    if (!SHAPE_LABELS[shape] || state.scene.effect.shape === shape) return;
    state.scene.effect.shape = shape;
    renderMotionControls();
    markChanged();
    scheduleApply(30);
  });

  el.canvasPreset.addEventListener("change", () => {
    const preset = CANVAS_PRESETS.find((item) => item.id === el.canvasPreset.value);
    if (!preset) return;
    const { width, height } = state.scene.canvas;
    if (width === preset.width && height === preset.height) return;
    state.scene.canvas.width = preset.width;
    state.scene.canvas.height = preset.height;
    state.hasRendered = false;
    renderCanvasControls();
    markChanged();
    if (hasCompleteSource()) {
      showBusy("正在调整画幅…");
      scheduleApply(20);
    }
  });

  el.undoButton.addEventListener("click", undo);
  el.redoButton.addEventListener("click", redo);

  el.imageInput.addEventListener("change", () => {
    const file = el.imageInput.files?.[0];
    if (file) void handleFile(file);
  });
  el.dropzone.addEventListener("click", () => {
    if (!state.uploading) el.imageInput.click();
  });
  el.replaceImage.addEventListener("click", () => {
    if (!state.uploading) el.imageInput.click();
  });
  for (const eventName of ["dragenter", "dragover"]) {
    el.imagePanel.addEventListener(eventName, (event) => {
      if (state.uploading) return;
      event.preventDefault();
      el.dropzone.classList.add("is-dragging");
    });
  }
  for (const eventName of ["dragleave", "dragend", "drop"]) {
    el.imagePanel.addEventListener(eventName, (event) => {
      event.preventDefault();
      el.dropzone.classList.remove("is-dragging");
    });
  }
  el.imagePanel.addEventListener("drop", (event) => {
    if (state.uploading) return;
    const file = event.dataTransfer?.files?.[0];
    if (file) void handleFile(file);
  });

  for (const control of RANGE_CONTROLS) {
    const input = el[control.input];
    input.addEventListener("input", () => {
      const value = Number(input.value);
      state.scene[control.section][control.key] = value;
      renderRangeControl(control);
      markChanged();
      scheduleApply(control.input === "countRange" ? 110 : 35);
    });
  }

  document.querySelectorAll("[data-color-mode]").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.disabled) return;
      const mode = button.dataset.colorMode;
      if (state.scene.colors.mode === mode) return;
      state.scene.colors.mode = mode;
      renderColorControls();
      markChanged();
      scheduleApply(20);
    });
  });

  el.colorFrom.addEventListener("input", () => {
    state.scene.colors.from = el.colorFrom.value.toLowerCase();
    renderColorControls();
    markChanged();
    scheduleApply(30);
  });
  el.colorTo.addEventListener("input", () => {
    state.scene.colors.to = el.colorTo.value.toLowerCase();
    renderColorControls();
    markChanged();
    scheduleApply(30);
  });
  el.solidColor.addEventListener("input", () => {
    state.scene.colors.color = el.solidColor.value.toLowerCase();
    renderColorControls();
    markChanged();
    scheduleApply(30);
  });
  document.querySelectorAll(".preset").forEach((button) => {
    button.addEventListener("click", () => {
      const preset = PRESETS[button.dataset.preset];
      if (!preset) return;
      state.scene.colors.mode = "gradient";
      state.scene.colors.from = preset.from;
      state.scene.colors.to = preset.to;
      renderColorControls();
      markChanged();
      scheduleApply(20);
    });
  });

  document.querySelectorAll(".bg-swatch[data-bg]").forEach((button) => {
    button.addEventListener("click", () => {
      const background = button.dataset.bg;
      if (state.scene.canvas.background === background) return;
      state.scene.canvas.background = background;
      renderBackgroundControls();
      markChanged();
      scheduleApply(0);
    });
  });
  el.bgColor.addEventListener("input", () => {
    state.scene.canvas.background = el.bgColor.value.toLowerCase();
    state.lastCustomBg = state.scene.canvas.background;
    renderBackgroundControls();
    markChanged();
    scheduleApply(20);
  });

  el.playButton.addEventListener("click", togglePause);
  el.scatterButton.addEventListener("click", () => void scatterScene());
  el.saveButton.addEventListener("click", () => void saveScene());
  el.exportButton.addEventListener("click", () => void exportPng());
  el.videoButton.addEventListener("click", openVideoDialog);
  el.videoSecondsGroup.addEventListener("click", (event) => {
    const button =
      event.target instanceof Element
        ? event.target.closest("[data-video-seconds]")
        : null;
    if (button) setVideoSeconds(button.dataset.videoSeconds);
  });
  el.startVideoButton.addEventListener("click", () => void exportWebM());
  el.importSceneButton.addEventListener("click", () => el.importSceneInput.click());
  el.importSceneInput.addEventListener("change", () => {
    const file = el.importSceneInput.files?.[0];
    if (file) void importSceneJson(file);
  });
  el.exportSceneButton.addEventListener("click", exportSceneJson);
  el.retryButton.addEventListener("click", () => {
    hideStageError();
    if (!hasCompleteSource()) {
      showPlaceholder(placeholderMessage());
      updateUiState();
      return;
    }
    showBusy("正在重试…");
    void applySceneToCanvas();
  });

  el.embedButton.addEventListener("click", openEmbedDialog);
  el.copyUrlButton.addEventListener("click", () => {
    if (state.embedUrl) void copyText(state.embedUrl, "嵌入地址已复制。");
  });
  document.querySelectorAll("[data-copy-target]").forEach((button) => {
    button.addEventListener("click", () => {
      const target = document.getElementById(button.dataset.copyTarget);
      if (target) void copyText(target.textContent, "代码已复制。");
    });
  });

  el.helpOpen.addEventListener("click", () => el.helpDialog.showModal());
  el.libraryOpen.addEventListener("click", openLibrary);
  el.samplesOpen.addEventListener("click", openSamples);
  el.sampleGrid.addEventListener("click", (event) => {
    const card =
      event.target instanceof Element
        ? event.target.closest(".sample-card[data-sample-id]")
        : null;
    if (card) void loadSample(card.dataset.sampleId);
  });
  document.querySelectorAll("[data-close-dialog]").forEach((button) => {
    button.addEventListener("click", () => {
      const dialog = button.closest("dialog");
      if (dialog === el.videoDialog && state.videoBusy) return;
      dialog?.close();
    });
  });
  document.querySelectorAll("dialog.dialog").forEach((dialog) => {
    dialog.addEventListener("click", (event) => {
      if (event.target !== dialog) return;
      if (dialog === el.videoDialog && state.videoBusy) return;
      dialog.close();
    });
  });
  el.videoDialog.addEventListener("cancel", (event) => {
    if (state.videoBusy) event.preventDefault();
  });

  window.addEventListener("keydown", (event) => {
    const modifier = event.ctrlKey || event.metaKey;
    if (modifier && event.key.toLowerCase() === "s") {
      event.preventDefault();
      if (!el.saveButton.disabled) void saveScene();
      return;
    }
    if (modifier && !event.altKey && event.key.toLowerCase() === "z") {
      if (document.querySelector("dialog[open]")) return;
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest("input, textarea, select, [contenteditable]")
      ) {
        return;
      }
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
      return;
    }
    if (modifier && !event.altKey && event.key.toLowerCase() === "y") {
      if (document.querySelector("dialog[open]")) return;
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest("input, textarea, select, [contenteditable]")
      ) {
        return;
      }
      event.preventDefault();
      redo();
      return;
    }
    if (event.code === "Space" && !modifier && !event.altKey) {
      if (document.querySelector("dialog[open]")) return;
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest("input, textarea, button, select, a, [contenteditable]")
      ) {
        return;
      }
      event.preventDefault();
      togglePause();
    }
  });

  window.addEventListener("beforeunload", (event) => {
    if (state.touched && state.dirty) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
}

async function init() {
  cacheElements();
  state.runner = new MoteRunner(el.stageCanvas, {
    resolveAssetUrl: (assetId) =>
      `/api/v1/assets/${encodeURIComponent(assetId)}/content`,
  });
  bindControls();
  buildHelpSnippet();
  renderControls();
  updatePlayButton();
  updateUiState();

  const requestedScene = new URLSearchParams(location.search).get("scene");
  if (requestedScene) {
    const loaded = await loadSceneById(requestedScene);
    if (!loaded) await resetToDefault();
  } else {
    await resetToDefault();
  }

  void refreshHealth();
  void refreshFonts();
  void refreshLibraryCount();
  window.setInterval(() => void refreshHealth(), 15_000);
}

void init().catch((error) => {
  console.error(error);
  const status = document.getElementById("serviceStatus");
  if (status) status.textContent = "工作台初始化失败";
  showToast(error.message || "工作台初始化失败，请刷新页面重试。", "error");
});
