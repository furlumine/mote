import { timingSafeEqual } from "node:crypto";
import { HttpError, sendJson } from "../http-utils.mjs";

export function systemRoutes({ config, store }) {
  const routes = [
    {
      method: "GET",
      pattern: /^\/api\/v1\/health$/,
      handler: ({ res }) => {
        sendJson(res, 200, {
          ok: true,
          status: "ok",
          service: config.serviceName,
          version: config.version,
          apiVersion: config.apiVersion,
          uptimeSeconds: Math.floor(process.uptime()),
          counts: {
            scenes: store.sceneCount,
            assets: store.assetCount,
            fonts: store.fontCount,
          },
          limits: {
            maxImageBytes: config.maxImageBytes,
            maxFontBytes: config.maxFontBytes,
            maxJsonBytes: config.maxJsonBytes,
            maxScenes: config.maxScenes,
          },
        });
      },
    },
  ];

  // The desktop launcher is the only caller of this optional shutdown channel.
  // It exists only when the launcher passes a per-launch secret to the server.
  if (config.shutdownToken) {
    routes.push({
      method: "POST",
      pattern: /^\/api\/v1\/shutdown$/,
      handler: ({ req, res }) => {
        const supplied = req.headers["x-mote-shutdown-token"];
        const expectedBytes = Buffer.from(config.shutdownToken, "utf8");
        const suppliedBytes = Buffer.from(typeof supplied === "string" ? supplied : "", "utf8");
        const valid =
          expectedBytes.length === suppliedBytes.length &&
          timingSafeEqual(expectedBytes, suppliedBytes);
        if (!valid) {
          throw new HttpError(403, "FORBIDDEN", "没有权限关闭这个服务。");
        }
        sendJson(res, 202, { ok: true, message: "正在关闭 Mote。" });
        setImmediate(() => process.emit("mote:shutdown"));
      },
    });
  }

  return routes;
}
