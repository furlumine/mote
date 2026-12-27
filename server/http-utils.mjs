import { readFile } from "node:fs/promises";

export const MIME_TYPES = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
});

export class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function sendJson(res, status, payload, extraHeaders = {}) {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(body);
}

export function sendBuffer(res, status, buffer, headers = {}) {
  res.writeHead(status, {
    "Content-Length": buffer.length,
    ...headers,
  });
  res.end(buffer);
}

export function sendError(res, error) {
  const body = {
    error: {
      code: error.code || "INTERNAL_ERROR",
      message: error.message || "服务内部发生了错误。",
    },
  };
  if (error.details !== undefined) body.error.details = error.details;
  if (res.headersSent) {
    res.destroy();
    return;
  }
  sendJson(res, error.status || 500, body);
}

export async function readBody(req, limit) {
  const declaredLength = Number(req.headers["content-length"]);
  if (Number.isFinite(declaredLength) && declaredLength > limit) {
    req.resume();
    throw new HttpError(413, "PAYLOAD_TOO_LARGE", `请求内容超过 ${limit} 字节的限制。`);
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    const cleanup = () => {
      req.off("data", onData);
      req.off("end", onEnd);
      req.off("error", onError);
      req.off("aborted", onAborted);
    };
    const settle = (callback, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      callback(value);
    };
    const onData = (chunk) => {
      total += chunk.length;
      if (total > limit) {
        settle(reject, new HttpError(413, "PAYLOAD_TOO_LARGE", `请求内容超过 ${limit} 字节的限制。`));
        req.resume();
        return;
      }
      chunks.push(chunk);
    };
    const onEnd = () => settle(resolve, Buffer.concat(chunks, total));
    const onError = (error) => settle(reject, error);
    const onAborted = () =>
      settle(reject, new HttpError(400, "REQUEST_ABORTED", "请求在完成前被中断。"));

    req.on("data", onData);
    req.on("end", onEnd);
    req.on("error", onError);
    req.on("aborted", onAborted);
  });
}

export async function readJsonBody(req, limit) {
  const buffer = await readBody(req, limit);
  if (buffer.length === 0) {
    throw new HttpError(400, "EMPTY_BODY", "请求需要一个 JSON 正文。");
  }
  try {
    return JSON.parse(buffer.toString("utf8"));
  } catch {
    throw new HttpError(400, "INVALID_JSON", "请求正文不是有效的 JSON。");
  }
}

export function sendFileBuffer(res, filePath, buffer, extraHeaders = {}) {
  const extension = filePath.slice(filePath.lastIndexOf(".")).toLowerCase();
  sendBuffer(res, 200, buffer, {
    "Content-Type": MIME_TYPES[extension] || "application/octet-stream",
    ...extraHeaders,
  });
}

export async function sendStaticFile(res, filePath, extraHeaders = {}) {
  let buffer;
  try {
    buffer = await readFile(filePath);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "EISDIR") {
      throw new HttpError(404, "NOT_FOUND", "找不到请求的文件。");
    }
    throw error;
  }
  sendFileBuffer(res, filePath, buffer, extraHeaders);
}
