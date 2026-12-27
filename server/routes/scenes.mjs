import { HttpError, readJsonBody, sendJson } from "../http-utils.mjs";
import {
  toSceneDefinition,
  validateNewScene,
  validateScenePatch,
} from "../validation.mjs";

function notFound() {
  return new HttpError(404, "SCENE_NOT_FOUND", "找不到这个场景，它可能已被删除。");
}

function decorateScene(record, baseUrl) {
  return {
    ...toSceneDefinition(record),
    id: record.id,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    embedUrl: `${baseUrl}/embed/${record.id}`,
    studioUrl: `${baseUrl}/studio?scene=${record.id}`,
  };
}

function ensureImageExists(scene, store) {
  if (scene.source.kind === "image" && !store.getAsset(scene.source.assetId)) {
    throw new HttpError(
      400,
      "ASSET_NOT_FOUND",
      "source.assetId 对应的图片不存在。请先上传图片，再创建或修改场景。",
      { assetId: scene.source.assetId },
    );
  }
}

function ensureFontExists(scene, store) {
  if (scene.source.kind === "text" && scene.source.font === "custom" && !store.getFont(scene.source.fontId)) {
    throw new HttpError(
      400,
      "FONT_NOT_FOUND",
      "source.fontId 对应的字体不存在。请先上传字体，再创建或修改场景。",
      { fontId: scene.source.fontId },
    );
  }
}

export function sceneRoutes({ config, store }) {
  return [
    {
      method: "GET",
      pattern: /^\/api\/v1\/scenes$/,
      handler: ({ res, url, baseUrl }) => {
        const rawLimit = Number.parseInt(url.searchParams.get("limit") ?? "50", 10);
        const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 50;
        const scenes = store
          .listScenes()
          .slice(0, limit)
          .map((scene) => decorateScene(scene, baseUrl));
        sendJson(res, 200, { scenes, total: store.sceneCount, limit });
      },
    },
    {
      method: "POST",
      pattern: /^\/api\/v1\/scenes$/,
      handler: async ({ req, res, baseUrl }) => {
        const body = await readJsonBody(req, config.maxJsonBytes);
        const scene = validateNewScene(body);
        ensureImageExists(scene, store);
        ensureFontExists(scene, store);
        if (store.sceneCount >= config.maxScenes) {
          throw new HttpError(507, "SCENE_LIMIT_REACHED", "已保存的场景达到上限，请先删除旧场景。");
        }
        const record = await store.createScene(scene);
        sendJson(res, 201, { scene: decorateScene(record, baseUrl) });
      },
    },
    {
      method: "GET",
      pattern: /^\/api\/v1\/scenes\/(?<id>sc_[a-f0-9]{12})$/,
      handler: ({ res, params, baseUrl }) => {
        const record = store.getScene(params.id);
        if (!record) throw notFound();
        sendJson(res, 200, { scene: decorateScene(record, baseUrl) });
      },
    },
    {
      method: "PATCH",
      pattern: /^\/api\/v1\/scenes\/(?<id>sc_[a-f0-9]{12})$/,
      handler: async ({ req, res, params, baseUrl }) => {
        const existing = store.getScene(params.id);
        if (!existing) throw notFound();
        const patch = await readJsonBody(req, config.maxJsonBytes);
        const scene = validateScenePatch(toSceneDefinition(existing), patch);
        ensureImageExists(scene, store);
        ensureFontExists(scene, store);
        const record = await store.updateScene(params.id, scene);
        sendJson(res, 200, { scene: decorateScene(record, baseUrl) });
      },
    },
    {
      method: "DELETE",
      pattern: /^\/api\/v1\/scenes\/(?<id>sc_[a-f0-9]{12})$/,
      handler: async ({ res, params }) => {
        const removed = await store.deleteScene(params.id);
        if (!removed) throw notFound();
        res.writeHead(204, { "Cache-Control": "no-store" });
        res.end();
      },
    },
  ];
}
