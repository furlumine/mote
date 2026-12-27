import { readFile } from "node:fs/promises";
import {
  HttpError,
  readBody,
  sendBuffer,
  sendJson,
} from "../http-utils.mjs";

export const FONT_TYPES = Object.freeze({
  "font/ttf": "ttf",
  "font/otf": "otf",
  "font/woff": "woff",
  "font/woff2": "woff2",
});

export function detectFontMime(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 4) return null;
  if (bytes[0] === 0x00 && bytes[1] === 0x01 && bytes[2] === 0x00 && bytes[3] === 0x00) {
    return "font/ttf";
  }
  const tag = bytes.subarray(0, 4).toString("ascii");
  if (tag === "true") return "font/ttf";
  if (tag === "OTTO") return "font/otf";
  if (tag === "wOFF") return "font/woff";
  if (tag === "wOF2") return "font/woff2";
  return null;
}

function cleanFontName(value) {
  const name = String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return name || "自定义字体";
}

function decorateFont(font, baseUrl) {
  return {
    id: font.id,
    name: font.name,
    mime: font.mime,
    extension: font.extension,
    bytes: font.bytes,
    url: `${baseUrl}/api/v1/fonts/${font.id}/content`,
    createdAt: font.createdAt,
  };
}

function fontNotFound() {
  return new HttpError(404, "FONT_NOT_FOUND", "找不到这个字体，它可能已被删除。");
}

export function fontRoutes({ config, store }) {
  return [
    {
      method: "GET",
      pattern: /^\/api\/v1\/fonts$/,
      handler: ({ res, baseUrl }) => {
        const fonts = store.listFonts().map((font) => decorateFont(font, baseUrl));
        sendJson(res, 200, { fonts, total: store.fontCount });
      },
    },
    {
      method: "POST",
      pattern: /^\/api\/v1\/fonts$/,
      handler: async ({ req, res, url, baseUrl }) => {
        const declaredMime = String(req.headers["content-type"] || "")
          .split(";")[0]
          .trim()
          .toLowerCase();
        if (!FONT_TYPES[declaredMime]) {
          throw new HttpError(
            415,
            "UNSUPPORTED_MEDIA_TYPE",
            "请用 font/ttf、font/otf、font/woff 或 font/woff2 作为 Content-Type 上传字体。",
          );
        }
        const bytes = await readBody(req, config.maxFontBytes);
        if (bytes.length === 0) {
          throw new HttpError(400, "EMPTY_FONT", "没有收到字体内容。");
        }
        const detected = detectFontMime(bytes);
        if (!detected) {
          throw new HttpError(
            415,
            "UNSUPPORTED_FONT",
            "文件内容不是受支持的 TTF、OTF、WOFF 或 WOFF2 字体。",
          );
        }
        if (detected !== declaredMime) {
          throw new HttpError(
            415,
            "MIME_MISMATCH",
            "Content-Type 与字体文件的实际格式不一致。",
          );
        }
        const font = await store.createFont({
          name: cleanFontName(url.searchParams.get("name")),
          mime: detected,
          extension: FONT_TYPES[detected],
          bytes,
        });
        sendJson(res, 201, { font: decorateFont(font, baseUrl) });
      },
    },
    {
      method: "GET",
      pattern: /^\/api\/v1\/fonts\/(?<id>ft_[a-f0-9]{12})\/content$/,
      handler: async ({ res, params }) => {
        const font = store.getFont(params.id);
        if (!font) throw fontNotFound();
        const filePath = store.getFontFilePath(params.id);
        let bytes;
        try {
          bytes = await readFile(filePath);
        } catch (error) {
          if (error.code === "ENOENT") throw fontNotFound();
          throw error;
        }
        sendBuffer(res, 200, bytes, {
          "Content-Type": font.mime,
          "Cache-Control": "private, max-age=31536000, immutable",
        });
      },
    },
    {
      method: "GET",
      pattern: /^\/api\/v1\/fonts\/(?<id>ft_[a-f0-9]{12})$/,
      handler: ({ res, params, baseUrl }) => {
        const font = store.getFont(params.id);
        if (!font) throw fontNotFound();
        sendJson(res, 200, { font: decorateFont(font, baseUrl) });
      },
    },
  ];
}
