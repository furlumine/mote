#!/usr/bin/env node
/**
 * Create a scene from any Node.js program and print its embed address.
 * Start Mote first, then run: node sdk/examples/create-scene.mjs
 */

const origin = (process.env.MOTE_ORIGIN || "http://127.0.0.1:4317").replace(/\/+$/, "");

const scene = {
  title: "Created from Node",
  source: { kind: "text", text: "Hello from Node", font: "serif" },
  effect: {
    type: "particles",
    count: 3200,
    speed: 0.45,
    chaos: 0.55,
    size: 1.8,
    glow: 0.55,
  },
  colors: { mode: "gradient", from: "#57efd0", to: "#7a84ff", angle: 35 },
  canvas: { width: 1200, height: 600, background: "#080b11" },
  seed: 20261220,
};

try {
  const response = await fetch(`${origin}/api/v1/scenes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(scene),
  });
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload?.error?.message || `HTTP ${response.status}`);
  }
  console.log("场景已创建：");
  console.log(`  编号：${payload.scene.id}`);
  console.log(`  嵌入地址：${payload.scene.embedUrl}`);
  console.log("");
  console.log("把上面的嵌入地址用 iframe 或 WebView 打开，就能显示这个场景。");
} catch (error) {
  console.error(`创建失败：${error.message}`);
  console.error("请确认 Mote 正在运行，且 MOTE_ORIGIN 指向正确的地址。");
  process.exitCode = 1;
}
