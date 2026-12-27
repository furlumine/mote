import http from "node:http";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { assetRoutes } from "./routes/assets.mjs";
import { fontRoutes } from "./routes/fonts.mjs";
import { sceneRoutes } from "./routes/scenes.mjs";
import { systemRoutes } from "./routes/system.mjs";
import { loadConfig } from "./config.mjs";
import {
  HttpError,
  sendError,
  sendFileBuffer,
  sendStaticFile,
} from "./http-utils.mjs";
import { Store } from "./storage.mjs";
import { requestBaseUrl } from "./urls.mjs";

const HTML_CSP = [
  "default-src 'self'",
  "base-uri 'none'",
  "object-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-src 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const EMBED_CSP = HTML_CSP.replace(
  "frame-ancestors 'none'",
  "frame-ancestors * file:",
).replace(
  "form-action 'self'",
  "form-action 'none'",
);

function applyCommonHeaders(res, config) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (config.corsOrigin) {
    res.setHeader("Access-Control-Allow-Origin", config.corsOrigin);
    if (config.corsOrigin !== "*") res.setHeader("Vary", "Origin");
  }
}

async function sendHtmlFile(res, filePath, csp) {
  let buffer;
  try {
    buffer = await readFile(filePath);
  } catch (error) {
    if (error.code === "ENOENT") throw new HttpError(404, "NOT_FOUND", "找不到页面文件。");
    throw error;
  }
  sendFileBuffer(res, filePath, buffer, {
    "Cache-Control": "no-store",
    "Content-Security-Policy": csp,
  });
}

function safeEnginePath(publicDir, pathname) {
  let relative;
  try {
    relative = decodeURIComponent(pathname.slice("/engine/".length));
  } catch {
    throw new HttpError(400, "INVALID_PATH", "文件路径无法解析。");
  }
  if (!relative || relative.includes("\0")) {
    throw new HttpError(404, "NOT_FOUND", "找不到请求的文件。");
  }
  const engineDir = path.resolve(publicDir, "engine");
  const target = path.resolve(engineDir, relative);
  if (!target.startsWith(`${engineDir}${path.sep}`)) {
    throw new HttpError(404, "NOT_FOUND", "找不到请求的文件。");
  }
  return target;
}

async function tryStatic(req, res, url, config) {
  if (req.method !== "GET") return false;
  const pathname = url.pathname.replace(/\/+$/, "") || "/";

  if (pathname === "/") {
    res.writeHead(302, { Location: "/studio", "Cache-Control": "no-store" });
    res.end();
    return true;
  }
  if (pathname === "/studio") {
    await sendHtmlFile(res, path.join(config.publicDir, "studio", "index.html"), HTML_CSP);
    return true;
  }
  if (pathname === "/studio/studio.css" || pathname === "/studio/studio.js") {
    await sendStaticFile(res, path.join(config.publicDir, pathname), {
      "Cache-Control": "no-cache",
    });
    return true;
  }
  if (/^\/embed\/sc_[a-f0-9]{12}$/.test(pathname)) {
    await sendHtmlFile(res, path.join(config.publicDir, "embed", "index.html"), EMBED_CSP);
    return true;
  }
  if (pathname === "/embed/embed.css" || pathname === "/embed/embed.js") {
    await sendStaticFile(res, path.join(config.publicDir, pathname), {
      "Cache-Control": "no-cache",
    });
    return true;
  }
  if (pathname === "/favicon.svg") {
    await sendStaticFile(res, path.join(config.publicDir, "favicon.svg"), {
      "Cache-Control": "public, max-age=3600",
    });
    return true;
  }
  if (pathname === "/favicon.ico") {
    await sendStaticFile(res, path.join(config.publicDir, "favicon.ico"), {
      "Cache-Control": "public, max-age=3600",
    });
    return true;
  }
  if (pathname === "/sdk/mote.js") {
    await sendStaticFile(res, path.join(config.sdkDir, "browser", "mote.js"), {
      "Cache-Control": "no-cache",
    });
    return true;
  }
  if (
    pathname === "/sdk/embed/mote-embed.js" ||
    pathname === "/sdk/embed/mote-embed.esm.js"
  ) {
    const file = pathname.endsWith(".esm.js") ? "mote-embed.esm.js" : "mote-embed.js";
    await sendStaticFile(res, path.join(config.sdkDir, "embed", file), {
      "Cache-Control": "no-cache",
    });
    return true;
  }
  if (pathname === "/examples/minimal-web.html") {
    await sendStaticFile(res, path.join(config.sdkDir, "examples", "minimal-web.html"), {
      "Cache-Control": "no-store",
    });
    return true;
  }
  if (pathname === "/sdk/examples/embedded-web.html") {
    await sendStaticFile(res, path.join(config.sdkDir, "examples", "embedded-web.html"), {
      "Cache-Control": "no-store",
    });
    return true;
  }
  if (pathname === "/sdk/examples/assets/heart.png") {
    await sendStaticFile(res, path.join(config.sdkDir, "examples", "assets", "heart.png"), {
      "Cache-Control": "public, max-age=3600",
    });
    return true;
  }
  if (pathname.startsWith("/engine/")) {
    const target = safeEnginePath(config.publicDir, pathname);
    if (!target.endsWith(".js")) throw new HttpError(404, "NOT_FOUND", "找不到请求的文件。");
    await sendStaticFile(res, target, { "Cache-Control": "no-cache" });
    return true;
  }
  return false;
}

export async function createMoteService({ config: providedConfig, configOverrides = {} } = {}) {
  const config = providedConfig ?? loadConfig(configOverrides);
  const store = new Store(config);
  await store.init();
  const routes = [
    ...systemRoutes({ config, store }),
    ...sceneRoutes({ config, store }),
    ...assetRoutes({ config, store }),
    ...fontRoutes({ config, store }),
  ];

  const server = http.createServer(async (req, res) => {
    applyCommonHeaders(res, config);
    try {
      const url = new URL(req.url || "/", "http://localhost");
      if (req.method === "OPTIONS") {
        res.writeHead(204, {
          "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Accept",
          "Access-Control-Max-Age": "600",
        });
        res.end();
        return;
      }

      const pathname = url.pathname.replace(/\/+$/, "") || "/";
      for (const route of routes) {
        if (route.method !== req.method) continue;
        const match = route.pattern.exec(pathname);
        if (!match) continue;
        await route.handler({
          req,
          res,
          url,
          params: match.groups ?? {},
          config,
          store,
          baseUrl: requestBaseUrl(req, config),
        });
        return;
      }

      if (await tryStatic(req, res, url, config)) return;

      const pathMatchedRoute = routes.some((route) => route.pattern.test(pathname));
      if (pathMatchedRoute) {
        throw new HttpError(405, "METHOD_NOT_ALLOWED", "这个地址不支持当前的请求方法。");
      }
      throw new HttpError(404, "NOT_FOUND", "找不到请求的地址。");
    } catch (error) {
      if (error instanceof HttpError) {
        sendError(res, error);
      } else {
        console.error("[Mote] 未处理的请求错误：", error);
        sendError(res, new HttpError(500, "INTERNAL_ERROR", "服务内部发生了错误，请查看启动服务的终端。"));
      }
    }
  });

  return {
    server,
    config,
    store,
    async start(port = config.port, host = config.host) {
      await new Promise((resolve, reject) => {
        const onError = (error) => {
          server.off("listening", onListening);
          reject(error);
        };
        const onListening = () => {
          server.off("error", onError);
          resolve();
        };
        server.once("error", onError);
        server.once("listening", onListening);
        server.listen(port, host);
      });
      const address = server.address();
      const actualPort = typeof address === "object" && address ? address.port : port;
      const displayHost = host === "0.0.0.0" || host === "::" ? "127.0.0.1" : host;
      return {
        host,
        port: actualPort,
        url: config.publicBaseUrl ?? `http://${displayHost}:${actualPort}`,
      };
    },
    async close() {
      await new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
    },
  };
}
