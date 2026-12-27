import { MoteRunner } from "/engine/runner.js";
import { extractSceneDefinition } from "/engine/scene.js";

const sceneIdFromPath = /^\/embed\/(sc_[a-f0-9]{12})$/.exec(window.location.pathname);
const sceneId = sceneIdFromPath?.[1] || new URLSearchParams(location.search).get("scene") || "";
const canvas = document.getElementById("embedCanvas");
const statusElement = document.getElementById("embedStatus");
const spinner = document.getElementById("embedSpinner");
const titleElement = document.getElementById("embedTitle");
const detailElement = document.getElementById("embedDetail");
const linkElement = document.getElementById("embedLink");

const runner = new MoteRunner(canvas, {
  resolveAssetUrl: (assetId) =>
    `/api/v1/assets/${encodeURIComponent(assetId)}/content`,
});

let currentScene = null;

function postToHost(message) {
  if (window.parent !== window) window.parent.postMessage(message, "*");
}

function showError(error, { notify = true } = {}) {
  const message = error?.message || "场景加载失败，请稍后重试。";
  statusElement.hidden = false;
  spinner.hidden = true;
  titleElement.textContent = "无法显示这个场景";
  detailElement.textContent = message;
  linkElement.hidden = false;
  if (notify) {
    postToHost({
      type: "mote:error",
      sceneId,
      code: error?.code || "RENDER_ERROR",
      message,
    });
  }
}

function setSceneTitle(scene) {
  document.title = `${scene.title} · Mote`;
  canvas.setAttribute(
    "aria-label",
    scene.source.kind === "text"
      ? `粒子动画：${scene.source.text.replace(/\s+/g, " ").slice(0, 80)}`
      : `粒子动画：${scene.title}`,
  );
}

function normalize(source) {
  const scene = extractSceneDefinition(source);
  if (scene.source.kind === "text" && scene.colors.mode === "original") {
    scene.colors.mode = "gradient";
  }
  return scene;
}

async function fetchScene(id) {
  if (!/^sc_[a-f0-9]{12}$/.test(id)) {
    throw new Error("嵌入地址里缺少有效的场景编号。");
  }
  let response;
  try {
    response = await fetch(`/api/v1/scenes/${encodeURIComponent(id)}`, {
      cache: "no-store",
    });
  } catch {
    throw new Error("无法连接 Mote 服务。请确认运行它的终端仍然开着。");
  }
  if (!response.ok) {
    let detail = "";
    try {
      detail = (await response.json())?.error?.message || "";
    } catch {
      // The fallback message below is enough for non-JSON failures.
    }
    if (response.status === 404) {
      throw new Error(detail || "找不到这个场景，它可能已被删除。");
    }
    throw new Error(detail || `读取场景失败（HTTP ${response.status}）。`);
  }
  return response.json();
}

async function loadInitialScene() {
  const payload = await fetchScene(sceneId);
  const scene = normalize(payload.scene);
  await runner.setScene(scene);
  currentScene = scene;
  setSceneTitle(scene);
  statusElement.hidden = true;
  postToHost({
    type: "mote:ready",
    sceneId,
    title: scene.title,
    width: scene.canvas.width,
    height: scene.canvas.height,
    particleCount: runner.particleCount,
  });
}

window.addEventListener("message", async (event) => {
  if (window.parent === window || event.source !== window.parent) return;
  const message = event.data;
  if (!message || typeof message !== "object") return;

  if (message.type === "mote:pause") {
    runner.setPaused(true);
    postToHost({ type: "mote:paused", sceneId });
    return;
  }
  if (message.type === "mote:play") {
    runner.setPaused(false);
    postToHost({ type: "mote:playing", sceneId });
    return;
  }
  if (message.type === "mote:replay") {
    runner.setPaused(false);
    runner.replay();
    postToHost({ type: "mote:replayed", sceneId });
    return;
  }
  if (message.type === "mote:setScene") {
    const requestId = message.requestId;
    try {
      let incoming = message.scene;
      if (typeof incoming === "string") incoming = JSON.parse(incoming);
      const scene = normalize(incoming);
      await runner.setScene(scene);
      currentScene = scene;
      setSceneTitle(scene);
      statusElement.hidden = true;
      postToHost({
        type: "mote:sceneChanged",
        sceneId,
        requestId,
        title: scene.title,
        particleCount: runner.particleCount,
      });
    } catch (error) {
      postToHost({
        type: "mote:error",
        sceneId,
        requestId,
        code: error?.code || "INVALID_SCENE",
        message: error?.message || "更新场景失败。",
      });
    }
  }
});

loadInitialScene().catch((error) => showError(error));
