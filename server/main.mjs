import { existsSync } from "node:fs";
import path from "node:path";
import { ROOT_DIR, loadConfig } from "./config.mjs";
import { createMoteService } from "./app.mjs";

let service;
let config;
try {
  const envFile = path.join(ROOT_DIR, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  config = loadConfig();
  service = await createMoteService({ config });
  const address = await service.start();
  console.log("");
  console.log("  MOTE · 光尘渲染服务已启动");
  console.log("");
  console.log(`  工作台     ${address.url}/studio`);
  console.log(`  接口状态   ${address.url}/api/v1/health`);
  console.log(`  数据目录   ${config.dataDir}`);
  console.log("");
  console.log("  按 Ctrl+C 停止服务。");
  console.log("");
} catch (error) {
  if (error.code === "EADDRINUSE") {
    console.error(
      `无法启动：端口 ${config?.port ?? 4317} 已被占用。请关闭占用它的程序，或在 .env 中设置 MOTE_PORT。`,
    );
  } else if (error.code === "EACCES") {
    console.error("无法启动：没有权限监听这个地址，请尝试换一个端口或使用默认的本机地址。");
  } else {
    console.error(`无法启动 Mote：${error.message}`);
  }
  process.exitCode = 1;
}

if (service) {
  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    console.log("\n正在关闭 Mote…");
    try {
      await service.close();
    } finally {
      process.exit(0);
    }
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  process.once("mote:shutdown", shutdown);
}
