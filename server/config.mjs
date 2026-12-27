import path from "node:path";
import { fileURLToPath } from "node:url";

export const SERVICE_NAME = "Mote Render Service";
export const SERVICE_VERSION = "0.2.0";
export const ROOT_DIR = path.resolve(fileURLToPath(new URL("..", import.meta.url)));

function positiveInteger(value, fallback, name, { allowZero = false } = {}) {
  if (value === undefined || value === null || value === "") return fallback;
  const number = Number(value);
  if (
    !Number.isInteger(number) ||
    number < (allowZero ? 0 : 1) ||
    !Number.isSafeInteger(number)
  ) {
    throw new Error(`${name} 必须是一个${allowZero ? "非负" : "正"}整数。`);
  }
  return number;
}

function trimTrailingSlash(value) {
  return typeof value === "string" ? value.replace(/\/+$/, "") : value;
}

export function loadConfig(overrides = {}, env = process.env) {
  const rootDir = overrides.rootDir ?? ROOT_DIR;
  const port = positiveInteger(
    overrides.port ?? env.MOTE_PORT ?? env.PORT,
    4317,
    "MOTE_PORT",
    { allowZero: true },
  );
  const host = overrides.host ?? env.MOTE_HOST ?? "127.0.0.1";
  const maxImageMb = positiveInteger(
    overrides.maxImageMb ?? env.MOTE_MAX_IMAGE_MB,
    8,
    "MOTE_MAX_IMAGE_MB",
  );
  const maxFontMb = positiveInteger(
    overrides.maxFontMb ?? env.MOTE_MAX_FONT_MB,
    5,
    "MOTE_MAX_FONT_MB",
  );
  const dataDir = path.resolve(
    rootDir,
    overrides.dataDir ?? env.MOTE_DATA_DIR ?? "data",
  );
  const maxImageBytes =
    overrides.maxImageBytes ?? Math.min(maxImageMb, 100) * 1024 * 1024;
  const maxFontBytes =
    overrides.maxFontBytes ?? Math.min(maxFontMb, 20) * 1024 * 1024;
  const maxJsonBytes = overrides.maxJsonBytes ?? 64 * 1024;
  const maxScenes = overrides.maxScenes ?? 1000;
  const publicBaseUrl = trimTrailingSlash(
    overrides.publicBaseUrl ?? env.MOTE_PUBLIC_BASE_URL ?? null,
  );
  const corsOrigin = overrides.corsOrigin ?? env.MOTE_CORS_ORIGIN ?? "*";
  const shutdownToken = overrides.shutdownToken ?? env.MOTE_SHUTDOWN_TOKEN ?? null;

  return {
    serviceName: SERVICE_NAME,
    version: SERVICE_VERSION,
    apiVersion: "v1",
    rootDir,
    publicDir: path.join(rootDir, "public"),
    sdkDir: path.join(rootDir, "sdk"),
    port,
    host,
    dataDir,
    maxImageBytes,
    maxFontBytes,
    maxJsonBytes,
    maxScenes,
    publicBaseUrl: publicBaseUrl || null,
    corsOrigin,
    shutdownToken: shutdownToken || null,
  };
}
