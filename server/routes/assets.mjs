import { readFile } from "node:fs/promises";
import {
  HttpError,
  readBody,
  sendBuffer,
  sendJson,
} from "../http-utils.mjs";

export const IMAGE_TYPES = Object.freeze({
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
});

export function detectImageMime(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 12) return null;
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.subarray(0, 6).toString("ascii") === "GIF87a" || bytes.subarray(0, 6).toString("ascii") === "GIF89a") {
    return "image/gif";
  }
  if (bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP") {
    return "image/webp";
  }
  return null;
}

function decorateAsset(asset, baseUrl) {
  return {
    id: asset.id,
    mime: asset.mime,
    bytes: asset.bytes,
    url: `${baseUrl}/api/v1/assets/${asset.id}/content`,
    createdAt: asset.createdAt,
  };
}

function assetNotFound() {
  return new HttpError(404, "ASSET_NOT_FOUND", "找不到这张图片，它可能已被删除。");
}

export function assetRoutes({ config, store }) {
  return [
    {
      method: "GET",
      pattern: /^\/api\/v1\/assets\/(?<id>as_[a-f0-9]{12})\/content$/,
      handler: async ({ res, params }) => {
        const asset = store.getAsset(params.id);
        if (!asset) throw assetNotFound();
        const filePath = store.getAssetFilePath(params.id);
        let bytes;
        try {
          bytes = await readFile(filePath);
        } catch (error) {
          if (error.code === "ENOENT") throw assetNotFound();
          throw error;
        }
        sendBuffer(res, 200, bytes, {
          "Content-Type": asset.mime,
          "Cache-Control": "private, max-age=31536000, immutable",
        });
      },
    },
    {
      method: "GET",
      pattern: /^\/api\/v1\/assets\/(?<id>as_[a-f0-9]{12})$/,
      handler: ({ res, params, baseUrl }) => {
        const asset = store.getAsset(params.id);
        if (!asset) throw assetNotFound();
        sendJson(res, 200, { asset: decorateAsset(asset, baseUrl) });
      },
    },
    {
      method: "POST",
      pattern: /^\/api\/v1\/assets$/,
      handler: async ({ req, res, baseUrl }) => {
        const declaredMime = String(req.headers["content-type"] || "")
          .split(";")[0]
          .trim()
          .toLowerCase();
        if (!IMAGE_TYPES[declaredMime]) {
          throw new HttpError(
            415,
            "UNSUPPORTED_MEDIA_TYPE",
            "请用 image/png、image/jpeg、image/webp 或 image/gif 作为 Content-Type 上传图片。",
          );
        }
        const bytes = await readBody(req, config.maxImageBytes);
        if (bytes.length === 0) {
          throw new HttpError(400, "EMPTY_IMAGE", "没有收到图片内容。");
        }
        const detected = detectImageMime(bytes);
        if (!detected) {
          throw new HttpError(
            415,
            "UNSUPPORTED_IMAGE",
            "文件内容不是受支持的 PNG、JPEG、WebP 或 GIF 图片。",
          );
        }
        if (detected !== declaredMime) {
          throw new HttpError(
            415,
            "MIME_MISMATCH",
            "Content-Type 与图片文件的实际格式不一致。",
          );
        }
        const asset = await store.createAsset({
          mime: detected,
          extension: IMAGE_TYPES[detected],
          bytes,
        });
        sendJson(res, 201, { asset: decorateAsset(asset, baseUrl) });
      },
    },
  ];
}
