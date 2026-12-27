/**
 * Real-browser smoke test using Microsoft Edge/Chrome's DevTools Protocol.
 * It starts its own Mote service on a free port, uses a temporary data folder,
 * and never touches the normal data directory.
 *
 * Run: npm run test:browser
 */

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import zlib from "node:zlib";
import { createMoteService } from "../server/app.mjs";
import { loadConfig } from "../server/config.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const ARTIFACTS = path.join(ROOT, ".artifacts", "browser");
const TMP = path.join(ROOT, ".tmp");
const BROWSER_CANDIDATES = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
];

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuffer = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function makeHeartPng(width, height) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x += 1) {
      const nx = (x + 0.5 - width / 2) / (width * 0.3);
      const ny = (height / 2 - (y + 0.5)) / (height * 0.3);
      const inside =
        Math.pow(nx * nx + ny * ny - 1, 3) - nx * nx * Math.pow(ny, 3) <= 0;
      const offset = row + 1 + x * 4;
      if (inside) {
        const t = Math.min(1, Math.max(0, (x / width - 0.16) / 0.68));
        raw[offset] = 255;
        raw[offset + 1] = Math.round(80 + t * 145);
        raw[offset + 2] = Math.round(160 - t * 100);
        raw[offset + 3] = 255;
      }
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

async function findBrowser() {
  for (const candidate of BROWSER_CANDIDATES) {
    try {
      await access(candidate);
      return candidate;
    } catch {
      // Try the next known browser location.
    }
  }
  return null;
}

async function findTestFont() {
  const candidates = [
    process.env.MOTE_TEST_FONT,
    "C:\\Windows\\Fonts\\arial.ttf",
    "C:\\Windows\\Fonts\\segoeui.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    "/System/Library/Fonts/Supplemental/Arial.ttf",
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      await access(candidate);
      return candidate;
    } catch {
      // Try the next known system font.
    }
  }
  return null;
}

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function connectCdp(webSocketUrl) {
  const socket = new WebSocket(webSocketUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let nextId = 0;
  const pending = new Map();
  const errors = [];
  const listeners = new Map();

  socket.addEventListener("message", (event) => {
    const message = JSON.parse(String(event.data));
    if (message.id) {
      const entry = pending.get(message.id);
      if (!entry) return;
      pending.delete(message.id);
      if (message.error) entry.reject(new Error(`${entry.method}: ${message.error.message}`));
      else entry.resolve(message.result);
      return;
    }
    if (message.method === "Runtime.exceptionThrown") {
      const detail = message.params.exceptionDetails;
      errors.push(`EXCEPTION ${detail.text} ${detail.exception?.description || ""}`.trim());
    } else if (
      message.method === "Runtime.consoleAPICalled" &&
      message.params.type === "error"
    ) {
      errors.push(
        `CONSOLE ${message.params.args.map((item) => item.value ?? item.description ?? "").join(" ")}`,
      );
    } else if (message.method === "Log.entryAdded" && message.params.entry.level === "error") {
      errors.push(`LOG ${message.params.entry.text}`);
    }
    const callbacks = listeners.get(message.method);
    if (callbacks) for (const callback of callbacks) callback(message.params);
  });

  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject, method });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }

  function on(method, callback) {
    if (!listeners.has(method)) listeners.set(method, []);
    listeners.get(method).push(callback);
  }

  async function evaluate(expression) {
    const result = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: true,
    });
    if (result.exceptionDetails) {
      throw new Error(
        `页面脚本执行失败：${result.exceptionDetails.text} ${result.exceptionDetails.exception?.description || ""}`,
      );
    }
    return result.result.value;
  }

  async function waitFor(expression, { timeout = 15000, label = expression, interval = 100 } = {}) {
    const started = Date.now();
    let lastError = null;
    while (Date.now() - started < timeout) {
      try {
        const value = await evaluate(expression);
        if (value) return value;
      } catch (error) {
        lastError = error;
      }
      await delay(interval);
    }
    throw new Error(
      `等待超时：${label}${lastError ? `（${lastError.message}）` : ""}${
        errors.length ? `；页面错误：${errors.join(" | ")}` : ""
      }`,
    );
  }

  return {
    socket,
    send,
    on,
    evaluate,
    waitFor,
    errors,
    clearErrors() {
      errors.length = 0;
    },
    close() {
      try {
        socket.close();
      } catch {
        // Already closed.
      }
    },
  };
}

async function main() {
  const browserExecutable = await findBrowser();
  if (!browserExecutable) {
    console.log("未找到 Edge 或 Chrome，跳过浏览器烟雾测试。");
    return;
  }

  await mkdir(ARTIFACTS, { recursive: true });
  await mkdir(TMP, { recursive: true });
  const dataDir = await mkdtemp(path.join(TMP, "browser-data-"));
  const profileDir = await mkdtemp(path.join(os.tmpdir(), "mote-browser-profile-"));
  const downloadsDir = await mkdtemp(path.join(TMP, "downloads-"));
  const heartPath = path.join(TMP, "heart-shape.png");
  const heartBytes = makeHeartPng(440, 380);
  await writeFile(heartPath, heartBytes);

  const service = await createMoteService({
    config: loadConfig({
      host: "127.0.0.1",
      port: 0,
      dataDir,
      maxImageBytes: 8 * 1024 * 1024,
    }),
  });
  const address = await service.start(0, "127.0.0.1");
  const baseUrl = address.url;
  const debugPort = await getFreePort();
  const browser = spawn(
    browserExecutable,
    [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--force-device-scale-factor=1",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-sync",
      "--metrics-recording-only",
      `--remote-debugging-port=${debugPort}`,
      "--remote-allow-origins=*",
      `--user-data-dir=${profileDir}`,
      "--window-size=1440,1000",
      "about:blank",
    ],
    { stdio: "ignore" },
  );

  let client = null;
  try {
    let targets = null;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      try {
        const response = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
        targets = await response.json();
        if (targets.some((target) => target.type === "page")) break;
      } catch {
        // Browser still starting.
      }
      await delay(150);
    }
    assert.ok(targets, "浏览器调试端口没有启动");
    const pageTarget = targets.find((target) => target.type === "page");
    client = await connectCdp(pageTarget.webSocketDebuggerUrl);
    await client.send("Page.enable");
    await client.send("Runtime.enable");
    await client.send("Log.enable");
    await client.send("DOM.enable");
    await client.send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    try {
      await client.send("Browser.setDownloadBehavior", {
        behavior: "allow",
        downloadPath: downloadsDir,
        eventsEnabled: true,
      });
    } catch {
      // Newer Chromium may reject Browser domain on a page session; export is optional.
    }

    async function screenshot(name, { fullPage = false } = {}) {
      await client.evaluate(
        "document.fonts && document.fonts.ready ? document.fonts.ready.then(() => true) : true",
      );
      const params = { format: "png", fromSurface: true, captureBeyondViewport: fullPage };
      if (fullPage) {
        const metrics = await client.send("Page.getLayoutMetrics");
        const size = metrics.cssContentSize || metrics.contentSize;
        params.clip = { x: 0, y: 0, width: Math.ceil(size.width), height: Math.ceil(size.height), scale: 1 };
      }
      const result = await client.send("Page.captureScreenshot", params);
      const filePath = path.join(ARTIFACTS, `${name}.png`);
      await writeFile(filePath, Buffer.from(result.data, "base64"));
      return filePath;
    }

    async function navigate(url) {
      const result = await client.send("Page.navigate", { url });
      if (result.errorText) throw new Error(`导航失败 ${url}: ${result.errorText}`);
      await client.waitFor("document.readyState === 'complete'", { label: `页面加载 ${url}` });
    }

    const canvasInfoExpression = `(() => {
      const c = document.getElementById('stageCanvas') || document.getElementById('embedCanvas') || document.getElementById('embeddedCanvas');
      if (!c || !c.width || !c.height) return null;
      const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let bright = 0;
      let hash = 2166136261;
      const step = Math.max(4, Math.floor(data.length / 64000 / 4) * 4);
      for (let i = 0; i < data.length; i += step) {
        if (data[i] + data[i + 1] + data[i + 2] > 90) bright += 1;
        hash = Math.imul(hash ^ data[i], 16777619);
      }
      return { width: c.width, height: c.height, bright, hash: hash >>> 0 };
    })()`;
    const studioReadyExpression =
      "document.getElementById('stageLoader').hidden === true && document.getElementById('particleStat').textContent.includes('个粒子')";

    console.log("1/8 打开工作台并检查初始画面…");
    await navigate(`${baseUrl}/studio`);
    try {
      await client.waitFor(studioReadyExpression, { label: "工作台初始粒子渲染" });
    } catch (error) {
      await screenshot("00-studio-failure");
      console.error("页面错误：", client.errors);
      console.error("页面状态：", await client.evaluate("({text: document.body.innerText.slice(0, 800), loader: document.getElementById('stageLoader')?.outerHTML})"));
      throw error;
    }
    await delay(1500);
    const initialInfo = await client.evaluate(canvasInfoExpression);
    assert.ok(initialInfo && initialInfo.bright > 300, "工作台画布上应当出现可见粒子");
    const initialShape = await client.evaluate(`(() => {
      const q = (selector) => document.querySelector(selector);
      const rect = (selector) => { const r = q(selector).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
      return {
        viewport: [innerWidth, innerHeight],
        scrollWidth: document.documentElement.scrollWidth,
        service: document.getElementById('serviceStatus').textContent,
        title: document.getElementById('stageTitle').textContent,
        saveDisabled: document.getElementById('saveButton').disabled,
        stage: rect('#stageFrame'),
        sidebar: rect('.sidebar'),
        canvas: [q('#stageCanvas').width, q('#stageCanvas').height],
      };
    })()`);
    assert.equal(initialShape.scrollWidth, initialShape.viewport[0], "页面不应横向溢出");
    assert.ok(initialShape.service.includes("运行中"), "顶部应显示本地服务在线");
    assert.equal(initialShape.saveDisabled, false);
    assert.ok(initialShape.stage.width > 700, "桌面宽度下预览应占据主要空间");
    await screenshot("01-studio-initial", { fullPage: true });
    assert.deepEqual(client.errors, [], "初始页面不应出现控制台错误");

    // Chinese text uses a different font fallback and per-character line wrapping.
    await client.evaluate(`(() => {
      const input = document.getElementById('sceneText');
      input.value = '光，会动。';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await delay(700);
    const chineseInfo = await client.evaluate(canvasInfoExpression);
    assert.ok(chineseInfo.bright > 200, "中文文字也应当能渲染成粒子");
    assert.deepEqual(client.errors, [], "中文渲染不应出现控制台错误");
    await client.evaluate(`(() => {
      const input = document.getElementById('sceneText');
      input.value = 'Hello, light.';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await delay(350);

    await client.evaluate("document.getElementById('helpOpen').click(); true");
    await client.waitFor("document.getElementById('helpDialog').open === true");
    const helpSnippet = await client.evaluate("document.getElementById('helpCurl').textContent");
    assert.ok(helpSnippet.includes("async function createMoteScene"));
    assert.ok(helpSnippet.includes("/api/v1/scenes"));
    await screenshot("01b-help-dialog");
    await client.evaluate("document.querySelector('#helpDialog [data-close-dialog]').click(); true");

    console.log("2/8 修改文字、配色和标题并保存…");
    const beforeTextHash = (await client.evaluate(canvasInfoExpression)).hash;
    await client.evaluate(`(() => {
      const setValue = (id, value) => { const input = document.getElementById(id); input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); };
      setValue('sceneTitle', 'Hello, light.');
      setValue('sceneText', 'Hello, light.');
      document.querySelector('.preset[data-preset="aurora"]').click();
      return true;
    })()`);
    await delay(900);
    const changedInfo = await client.evaluate(canvasInfoExpression);
    assert.notEqual(changedInfo.hash, beforeTextHash, "更改文字与配色后画布应当更新");
    assert.ok(changedInfo.bright > 300);

    await client.evaluate("document.getElementById('saveButton').click(); true");
    await client.waitFor(
      "location.search.includes('scene=sc_') && document.getElementById('saveLabel').textContent === '已保存' && document.getElementById('saveButton').disabled === true",
      { label: "场景保存完成" },
    );
    await delay(250);
    const textSceneId = await client.evaluate("new URLSearchParams(location.search).get('scene')");
    const textSceneRecord = await fetch(`${baseUrl}/api/v1/scenes/${textSceneId}`).then((response) => response.json());
    assert.equal(textSceneRecord.scene.title, "Hello, light.");
    assert.equal(textSceneRecord.scene.source.text, "Hello, light.");
    assert.equal(textSceneRecord.scene.colors.from, "#57efd0");
    assert.equal(textSceneRecord.scene.colors.to, "#7a84ff");
    assert.equal(textSceneRecord.scene.effect.count, 3600);
    assert.equal(await client.evaluate("document.getElementById('embedButton').disabled"), false);
    assert.equal(await client.evaluate("document.getElementById('dirtyBadge').hidden"), true);
    await screenshot("02-studio-saved");

    console.log("3/8 验证暂停、继续与 PNG 导出…");
    await client.evaluate("document.getElementById('playButton').click(); true");
    await delay(150);
    assert.equal(await client.evaluate("document.getElementById('playButton').getAttribute('aria-pressed')"), "true");
    const pausedOne = await client.evaluate(canvasInfoExpression);
    await delay(450);
    const pausedTwo = await client.evaluate(canvasInfoExpression);
    assert.equal(pausedOne.hash, pausedTwo.hash, "暂停时画面应完全静止");
    await client.evaluate("document.getElementById('playButton').click(); true");
    await delay(450);
    const resumed = await client.evaluate(canvasInfoExpression);
    assert.notEqual(resumed.hash, pausedTwo.hash, "继续播放后画面应再次变化");

    await client.evaluate("document.getElementById('exportButton').click(); true");
    let downloaded = null;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const files = await readdir(downloadsDir);
      downloaded = files.find((file) => file.endsWith(".png"));
      if (downloaded) break;
      await delay(150);
    }
    if (downloaded) {
      const exported = await readFile(path.join(downloadsDir, downloaded));
      assert.deepEqual([...exported.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
      assert.ok(exported.length > 5000, "导出的 PNG 应包含实际画面");
      console.log(`   PNG 导出正常：${downloaded}（${exported.length} 字节）`);
    } else {
      console.log("   本次无头浏览器没有落盘下载，跳过 PNG 文件落盘检查（按钮点击不报错）。");
    }

    console.log("4/8 打开嵌入代码窗口并检查嵌入页…");
    await client.evaluate("document.getElementById('embedButton').click(); true");
    await client.waitFor("document.getElementById('embedDialog').open === true");
    const snippetCheck = await client.evaluate(`(() => ({
      url: document.getElementById('embedDialogUrl').textContent,
      iframe: document.getElementById('iframeSnippet').textContent,
      sdk: document.getElementById('sdkSnippet').textContent,
    }))()`);
    assert.ok(snippetCheck.url.endsWith(`/embed/${textSceneId}`));
    assert.ok(snippetCheck.iframe.includes("<iframe"));
    assert.ok(snippetCheck.sdk.includes("Mote.mount"));
    await screenshot("03-embed-dialog");
    await client.evaluate("document.querySelector('#embedDialog [data-close-dialog]').click(); true");

    await navigate(textSceneRecord.scene.embedUrl);
    await client.waitFor("document.getElementById('embedStatus').hidden === true", { label: "嵌入页就绪" });
    await delay(1600);
    const embedInfo = await client.evaluate(canvasInfoExpression);
    assert.ok(embedInfo && embedInfo.bright > 300, "嵌入页应显示可见粒子");
    assert.equal(await client.evaluate("document.title"), "Hello, light. · Mote");
    await screenshot("04-embed");
    assert.deepEqual(client.errors, [], "嵌入页不应出现控制台错误");

    console.log("5/8 验证浏览器 SDK 与实时更新示例…");
    await navigate(`${baseUrl}/examples/minimal-web.html`);
    await client.waitFor("document.getElementById('status').textContent.includes('嵌入画布已就绪')", {
      timeout: 20000,
      label: "SDK 示例就绪",
    });
    await client.waitFor(
      "(() => { const f = document.querySelector('#render iframe'); return Boolean(f && f.contentDocument && f.contentDocument.getElementById('embedStatus')?.hidden === true); })()",
      { label: "示例 iframe 渲染就绪" },
    );
    await delay(1100);
    assert.equal(
      await client.evaluate("document.querySelector('#render iframe').contentDocument.title"),
      "波浪 · Neon Tide · Mote",
    );
    await screenshot("05-sdk-example", { fullPage: true });
    await client.evaluate("document.getElementById('changeButton').click(); true");
    await client.waitFor("document.getElementById('status').textContent.includes('已实时更新为：呼吸 · Paper Breath')", {
      label: "iframe 实时更新反馈",
    });
    await client.waitFor(
      "document.querySelector('#render iframe').contentDocument.title === '呼吸 · Paper Breath · Mote'",
      { label: "iframe 场景已实时切换" },
    );
    await delay(500);
    await screenshot("06-sdk-example-updated", { fullPage: true });
    assert.deepEqual(client.errors, [], "SDK 示例不应出现控制台错误");

    console.log("6/8 上传透明 PNG 并验证原图取色…");
    await navigate(`${baseUrl}/studio`);
    await client.waitFor(studioReadyExpression, { label: "工作台重新加载" });
    await client.evaluate("document.querySelector('[data-source-tab=\"image\"]').click(); true");
    await client.waitFor("document.getElementById('stageLoader').classList.contains('is-placeholder') === true");
    const documentNode = await client.send("DOM.getDocument", { depth: 1 });
    const fileInput = await client.send("DOM.querySelector", {
      nodeId: documentNode.root.nodeId,
      selector: "#imageInput",
    });
    await client.send("DOM.setFileInputFiles", { nodeId: fileInput.nodeId, files: [heartPath] });
    await client.waitFor(
      "document.getElementById('imageLoaded').hidden === false && document.getElementById('imageName').textContent === 'heart-shape.png'",
      { timeout: 15000, label: "图片上传并出现在面板" },
    );
    await client.waitFor(studioReadyExpression, { timeout: 15000, label: "图片粒子渲染完成" });
    await delay(1500);
    assert.equal(await client.evaluate("document.getElementById('imageMeta').textContent.includes('PNG')"), true);
    assert.equal(await client.evaluate("document.querySelector('[data-color-mode=\"original\"]').classList.contains('is-active')"), true);
    assert.equal(await client.evaluate("document.querySelector('[data-color-mode=\"original\"]').disabled"), false);
    const imageCanvasInfo = await client.evaluate(canvasInfoExpression);
    assert.ok(imageCanvasInfo && imageCanvasInfo.bright > 300, "上传图片后应出现粒子");
    await screenshot("07-studio-image", { fullPage: true });

    await client.evaluate("document.getElementById('saveButton').click(); true");
    await client.waitFor(
      "document.getElementById('saveLabel').textContent === '已保存' && location.search.includes('scene=sc_')",
      { label: "图片场景已保存" },
    );
    const imageSceneId = await client.evaluate("new URLSearchParams(location.search).get('scene')");
    const imageRecord = await fetch(`${baseUrl}/api/v1/scenes/${imageSceneId}`).then((response) => response.json());
    assert.notEqual(imageSceneId, textSceneId);
    assert.equal(imageRecord.scene.source.kind, "image");
    assert.equal(imageRecord.scene.colors.mode, "original");
    await navigate(imageRecord.scene.embedUrl);
    await client.waitFor("document.getElementById('embedStatus').hidden === true", { label: "图片嵌入页就绪" });
    await delay(1500);
    const imageEmbedInfo = await client.evaluate(canvasInfoExpression);
    assert.ok(imageEmbedInfo && imageEmbedInfo.bright > 300, "图片嵌入页应显示可见粒子");
    await screenshot("08-embed-image");
    assert.deepEqual(client.errors, [], "图片上传与嵌入流程不应出现控制台错误");

    console.log("7/8 检查场景库与已保存场景的重新打开…");
    await navigate(`${baseUrl}/studio?scene=${textSceneId}`);
    await client.waitFor(studioReadyExpression, { label: "通过地址重新打开场景" });
    assert.equal(await client.evaluate("document.getElementById('sceneText').value"), "Hello, light.");
    assert.equal(await client.evaluate("document.getElementById('saveLabel').textContent"), "已保存");
    await client.evaluate("document.getElementById('libraryOpen').click(); true");
    await client.waitFor(
      "document.getElementById('libraryDialog').open === true && document.querySelectorAll('#libraryList .library-item').length >= 3",
      { label: "场景库读取完成" },
    );
    const libraryTitles = await client.evaluate(
      "Array.from(document.querySelectorAll('#libraryList .library-title')).map((node) => node.textContent)",
    );
    assert.ok(libraryTitles.includes("Hello, light."));
    assert.ok(libraryTitles.includes("Created from Node") === false);
    assert.ok(libraryTitles.includes("未命名场景"));
    await screenshot("09-library");
    await client.evaluate("document.querySelector('#libraryDialog [data-close-dialog]').click(); true");
    assert.deepEqual(client.errors, [], "重新打开场景与场景库不应出现控制台错误");

    console.log("补充：检查示例画廊、可编辑运动与自定义字体…");
    client.clearErrors();
    await navigate(`${baseUrl}/studio`);
    await client.waitFor(studioReadyExpression, { label: "示例检查工作台就绪" });
    const newControls = await client.evaluate(`(() => ({
      sideIntro: document.querySelectorAll('.side-intro').length,
      slogan: document.body.innerText.includes('让灵感成为光'),
      motions: Array.from(document.querySelectorAll('#motionSelect option')).map((option) => option.value),
      motion: document.getElementById('motionSelect').value,
      chaosLabel: document.getElementById('chaosLabel').textContent,
      hasSamplesButton: Boolean(document.getElementById('samplesOpen')),
      hasFontUpload: Boolean(document.getElementById('fontUploadButton')),
      titleDisabled: document.getElementById('sceneTitle').disabled,
      textDisabled: document.getElementById('sceneText').disabled,
      motionDisabled: document.getElementById('motionSelect').disabled,
    }))()`);
    assert.equal(newControls.sideIntro, 0, "侧栏不应再保留旧的宣传区域");
    assert.equal(newControls.slogan, false, "旧宣传语不应出现在页面里");
    assert.deepEqual(newControls.motions, ["drift", "wave", "orbit", "pulse", "ripple", "spiral", "rain", "bloom"]);
    assert.equal(newControls.motion, "drift");
    assert.equal(newControls.chaosLabel, "混乱程度");
    assert.equal(newControls.hasSamplesButton, true);
    assert.equal(newControls.hasFontUpload, true);
    assert.equal(newControls.titleDisabled, false);
    assert.equal(newControls.textDisabled, false);
    assert.equal(newControls.motionDisabled, false);

    await client.evaluate("document.getElementById('samplesOpen').click(); true");
    await client.waitFor(
      "document.getElementById('samplesDialog').open === true && document.querySelectorAll('#sampleGrid .sample-card').length === 16",
      { label: "示例画廊打开并列出 16 个示例" },
    );
    const gallery = await client.evaluate(`(() => {
      const cards = Array.from(document.querySelectorAll('#sampleGrid .sample-card'));
      return {
        titles: cards.map((card) => card.querySelector('.sample-title').textContent),
        motions: cards.map((card) => card.querySelector('.sample-motion').textContent),
        ids: cards.map((card) => card.dataset.sampleId),
      };
    })()`);
    assert.equal(new Set(gallery.ids).size, 16);
    assert.ok(gallery.titles.includes("霓虹潮汐"));
    assert.ok(gallery.titles.includes("纸上呼吸"));
    assert.ok(gallery.titles.includes("漩涡来信"));
    assert.ok(gallery.titles.includes("夜雨窗格"));
    assert.ok(gallery.titles.includes("花火绽放"));
    assert.ok(gallery.titles.includes("钻石微尘"));
    assert.equal(gallery.motions.filter((label) => label.includes("波浪")).length > 0, true);
    assert.equal(gallery.motions.filter((label) => label.includes("环绕")).length > 0, true);
    assert.equal(gallery.motions.filter((label) => label.includes("螺旋")).length > 0, true);
    assert.equal(gallery.motions.filter((label) => label.includes("雨落")).length > 0, true);
    assert.equal(gallery.motions.filter((label) => label.includes("绽放")).length > 0, true);
    await screenshot("14-samples-gallery");

    await client.evaluate(
      "document.querySelector('#sampleGrid .sample-card[data-sample-id=\"neon-tide\"]').click(); true",
    );
    await client.waitFor(
      "document.getElementById('samplesDialog').open === false && document.getElementById('motionSelect').value === 'wave' && document.getElementById('sceneText').value.includes('NEON')",
      { label: "载入霓虹潮汐示例" },
    );
    await client.waitFor(studioReadyExpression, { label: "示例加载后的粒子渲染" });
    await delay(1000);
    const sampleState = await client.evaluate(`(() => ({
      title: document.getElementById('sceneTitle').value,
      text: document.getElementById('sceneText').value,
      motion: document.getElementById('motionSelect').value,
      colorFrom: document.getElementById('colorFrom').value,
      colorTo: document.getElementById('colorTo').value,
      chaosLabel: document.getElementById('chaosLabel').textContent,
      saveLabel: document.getElementById('saveLabel').textContent,
      dirtyHidden: document.getElementById('dirtyBadge').hidden,
      search: location.search,
      sansActive: document.querySelector('.font-btn[data-font="sans"]').classList.contains('is-active'),
    }))()`);
    assert.equal(sampleState.title, "霓虹潮汐");
    assert.equal(sampleState.text, "NEON\nTIDE");
    assert.equal(sampleState.motion, "wave");
    assert.equal(sampleState.colorFrom, "#c6ff5e");
    assert.equal(sampleState.colorTo, "#4ed7ff");
    assert.equal(sampleState.chaosLabel, "运动幅度");
    assert.equal(sampleState.saveLabel, "保存场景");
    assert.equal(sampleState.dirtyHidden, false);
    assert.equal(sampleState.search, "", "示例应先作为未保存的新场景打开");
    assert.equal(sampleState.sansActive, true);
    const sampleCanvas = await client.evaluate(canvasInfoExpression);
    assert.ok(sampleCanvas && sampleCanvas.bright > 300, "载入示例后应显示可见粒子");
    await screenshot("14b-sample-loaded", { fullPage: true });

    // Edit the sample's words, title, motion, sliders, and colours before saving.
    const beforeEditHash = (await client.evaluate(canvasInfoExpression)).hash;
    await client.evaluate(`(() => {
      const setValue = (id, value, eventName) => {
        const input = document.getElementById(id);
        input.value = value;
        input.dispatchEvent(new Event(eventName, { bubbles: true }));
      };
      setValue('sceneTitle', 'My Custom Orbit', 'input');
      setValue('sceneText', 'CUSTOM\\nORBIT', 'input');
      setValue('motionSelect', 'orbit', 'change');
      setValue('speedRange', '1.05', 'input');
      setValue('chaosRange', '1.1', 'input');
      setValue('colorFrom', '#ff3366', 'input');
      setValue('colorTo', '#33ddff', 'input');
      return true;
    })()`);
    await client.waitFor(studioReadyExpression, { label: "修改示例变量后的渲染" });
    await delay(1000);
    const editedState = await client.evaluate(`(() => ({
      title: document.getElementById('sceneTitle').value,
      text: document.getElementById('sceneText').value,
      motion: document.getElementById('motionSelect').value,
      speed: document.getElementById('speedOutput').textContent,
      chaos: document.getElementById('chaosOutput').textContent,
      saveDisabled: document.getElementById('saveButton').disabled,
      saveLabel: document.getElementById('saveLabel').textContent,
      motionHint: document.getElementById('motionHint').textContent,
    }))()`);
    assert.equal(editedState.title, "My Custom Orbit");
    assert.equal(editedState.text, "CUSTOM\nORBIT");
    assert.equal(editedState.motion, "orbit");
    assert.equal(editedState.speed, "1.05×");
    assert.equal(editedState.chaos, "1.10");
    assert.equal(editedState.saveDisabled, false);
    assert.equal(editedState.saveLabel, "保存场景");
    assert.ok(editedState.motionHint.length > 0);
    const editedCanvas = await client.evaluate(canvasInfoExpression);
    assert.ok(editedCanvas && editedCanvas.bright > 300);
    assert.notEqual(editedCanvas.hash, beforeEditHash, "修改运动与配色后画面应当更新");

    await client.evaluate("document.getElementById('saveButton').click(); true");
    await client.waitFor(
      "location.search.includes('scene=sc_') && document.getElementById('saveLabel').textContent === '已保存' && document.getElementById('saveButton').disabled === true",
      { label: "编辑后的示例保存为新场景" },
    );
    const customSceneId = await client.evaluate("new URLSearchParams(location.search).get('scene')");
    assert.notEqual(customSceneId, textSceneId);
    assert.notEqual(customSceneId, imageSceneId);
    let customRecord = await fetch(`${baseUrl}/api/v1/scenes/${customSceneId}`).then((response) => response.json());
    assert.equal(customRecord.scene.title, "My Custom Orbit");
    assert.equal(customRecord.scene.source.text, "CUSTOM\nORBIT");
    assert.equal(customRecord.scene.source.font, "sans");
    assert.equal(customRecord.scene.effect.motion, "orbit");
    assert.equal(customRecord.scene.effect.speed, 1.05);
    assert.equal(customRecord.scene.effect.chaos, 1.1);
    assert.equal(customRecord.scene.colors.from, "#ff3366");
    assert.equal(customRecord.scene.colors.to, "#33ddff");

    const testFontPath = await findTestFont();
    if (testFontPath) {
      const fontDocument = await client.send("DOM.getDocument", { depth: 1 });
      const fontInput = await client.send("DOM.querySelector", {
        nodeId: fontDocument.root.nodeId,
        selector: "#fontInput",
      });
      await client.send("DOM.setFileInputFiles", { nodeId: fontInput.nodeId, files: [testFontPath] });
      await client.waitFor(
        "(() => { const s = document.getElementById('customFontSelect'); return s.value.startsWith('ft_') && document.getElementById('fontUploadButton').textContent === '上传字体' && document.getElementById('fontError').hidden === true && document.getElementById('stageLoader').hidden === true && Array.from(document.fonts).some((face) => face.family.replace(/[\"']/g, '').startsWith('MoteFont_')); })()",
        { timeout: 20000, label: "上传自定义字体并应用" },
      );
      const customFontId = await client.evaluate("document.getElementById('customFontSelect').value");
      assert.match(customFontId, /^ft_[a-f0-9]{12}$/);
      const fontState = await client.evaluate(`(() => {
        const select = document.getElementById('customFontSelect');
        const family = 'MoteFont_${customFontId}';
        return {
          selected: select.value,
          active: select.classList.contains('is-active'),
          optionCount: select.options.length,
          text: document.getElementById('sceneText').value,
          motion: document.getElementById('motionSelect').value,
          saveLabel: document.getElementById('saveLabel').textContent,
          faceLoaded: Array.from(document.fonts).some((face) => face.family.replace(/[\"']/g, '') === family),
          faceUsable: document.fonts.check('400 20px "' + family + '"'),
        };
      })()`);
      assert.equal(fontState.selected, customFontId);
      assert.equal(fontState.active, true, "自定义字体应显示为当前选中的字体");
      assert.ok(fontState.optionCount >= 2);
      assert.equal(fontState.text, "CUSTOM\nORBIT");
      assert.equal(fontState.motion, "orbit");
      assert.equal(fontState.saveLabel, "保存场景");
      assert.equal(fontState.faceLoaded, true, "自定义 FontFace 应已载入");
      assert.equal(fontState.faceUsable, true, "浏览器应能使用上传的自定义字体");
      const fontsAfterUpload = await fetch(`${baseUrl}/api/v1/fonts`).then((response) => response.json());
      assert.ok(fontsAfterUpload.fonts.some((font) => font.id === customFontId));
      const customCanvas = await client.evaluate(canvasInfoExpression);
      assert.ok(customCanvas && customCanvas.bright > 300, "使用自定义字体后仍应显示粒子");
      await screenshot("15-studio-custom-font", { fullPage: true });

      await client.evaluate("document.getElementById('saveButton').click(); true");
      await client.waitFor(
        "document.getElementById('saveLabel').textContent === '已保存' && document.getElementById('saveButton').disabled === true",
        { label: "保存自定义字体场景" },
      );
      customRecord = await fetch(`${baseUrl}/api/v1/scenes/${customSceneId}`).then((response) => response.json());
      assert.equal(customRecord.scene.id, customSceneId, "再次保存应更新同一场景");
      assert.equal(customRecord.scene.effect.motion, "orbit");
      assert.equal(customRecord.scene.source.kind, "text");
      assert.equal(customRecord.scene.source.font, "custom");
      assert.equal(customRecord.scene.source.fontId, customFontId);
      assert.equal(customRecord.scene.source.text, "CUSTOM\nORBIT");

      await navigate(customRecord.scene.embedUrl);
      await client.waitFor("document.getElementById('embedStatus').hidden === true", {
        timeout: 20000,
        label: "自定义字体的嵌入页就绪",
      });
      await delay(1600);
      const customEmbedInfo = await client.evaluate(canvasInfoExpression);
      assert.ok(customEmbedInfo && customEmbedInfo.bright > 300, "嵌入页应使用自定义字体渲染");
      assert.equal(await client.evaluate("document.title"), "My Custom Orbit · Mote");
      assert.equal(
        await client.evaluate(
          `Array.from(document.fonts).some((face) => face.family.replace(/[\"']/g, '') === 'MoteFont_${customFontId}')`,
        ),
        true,
        "嵌入页应加载已保存的自定义字体",
      );
      await screenshot("15b-embed-custom-font");

      await navigate(`${baseUrl}/studio?scene=${customSceneId}`);
      await client.waitFor(studioReadyExpression, { label: "重新打开自定义字体场景" });
      await client.waitFor(
        `document.getElementById('customFontSelect').value === '${customFontId}' && document.getElementById('customFontSelect').classList.contains('is-active')`,
        { label: "重新打开后恢复自定义字体选择" },
      );
      const reopened = await client.evaluate(`(() => ({
        title: document.getElementById('sceneTitle').value,
        text: document.getElementById('sceneText').value,
        motion: document.getElementById('motionSelect').value,
        saveLabel: document.getElementById('saveLabel').textContent,
      }))()`);
      assert.equal(reopened.title, "My Custom Orbit");
      assert.equal(reopened.text, "CUSTOM\nORBIT");
      assert.equal(reopened.motion, "orbit");
      assert.equal(reopened.saveLabel, "已保存");
      await screenshot("15c-reopen-custom-font", { fullPage: true });
    } else {
      console.log("   未找到可上传的系统字体，跳过自定义字体的浏览器检查。");
    }
    assert.deepEqual(client.errors, [], "示例、运动变量与自定义字体流程不应出现控制台错误");
    console.log(`   示例场景：${customSceneId}`);

    console.log("8/8 检查不存在的嵌入场景的友好错误…");
    await navigate(`${baseUrl}/embed/sc_000000000000`);
    await client.waitFor(
      "document.getElementById('embedStatus').hidden === false && document.getElementById('embedTitle').textContent.includes('无法显示')",
      { label: "嵌入页错误状态" },
    );
    assert.ok(
      (await client.evaluate("document.getElementById('embedDetail').textContent")).includes("找不到"),
    );
    await screenshot("10-embed-missing");
    const expected404 = client.errors.filter(
      (message) => message.includes("404") || message.includes("Failed to load resource"),
    );
    const unexpectedErrors = client.errors.filter((message) => !expected404.includes(message));
    assert.deepEqual(unexpectedErrors, [], "除预期的 404 外不应出现控制台错误");

    console.log("补充：检查完全嵌入版本（直接打开本地 HTML，不依赖 Mote 服务）…");
    client.clearErrors();
    await client.send("Network.enable");
    const apiRequestsDuringEmbed = [];
    client.on("Network.requestWillBeSent", (params) => {
      if (params.request.url.includes("/api/")) apiRequestsDuringEmbed.push(params.request.url);
    });
    await client.send("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await navigate(pathToFileURL(path.join(ROOT, "sdk", "examples", "embedded-web.html")).href);
    await client.waitFor(
      "Boolean(window.MoteEmbed) && Boolean(document.getElementById('embeddedCanvas')) && document.getElementById('status').textContent.includes('Ready — pick a sample')",
      { timeout: 15000, label: "本地嵌入式示例就绪" },
    );
    await delay(1600);
    let embeddedInfo = await client.evaluate(canvasInfoExpression);
    assert.ok(embeddedInfo && embeddedInfo.bright > 300, "嵌入式版本应直接绘制出粒子");
    assert.equal(apiRequestsDuringEmbed.length, 0, "嵌入式版本不应请求 Mote API");
    const embeddedSamples = await client.evaluate(
      "Array.from(document.querySelectorAll('#sampleList button')).map((button) => button.textContent)",
    );
    assert.deepEqual(embeddedSamples, [
      "Neon Tide",
      "Paper Breath",
      "Orbit Me",
      "Still Water",
      "Hello, light.",
      "Slow Mint",
    ]);
    await screenshot("12-embedded-offline");

    await client.evaluate("document.getElementById('cycleButton').click(); true");
    await client.waitFor(
      "document.getElementById('status').textContent.includes('Sample: Paper Breath · motion: pulse · font: serif. Every field is editable.')",
      { label: "嵌入式 setScene 更新完成" },
    );
    assert.equal(
      await client.evaluate(
        "Array.from(document.querySelectorAll('#sampleList button')).filter((button) => button.getAttribute('aria-pressed') === 'true').map((button) => button.textContent).join(',')",
      ),
      "Paper Breath",
      "切换示例后对应的示例按钮应高亮",
    );
    await client.evaluate("document.getElementById('imageButton').click(); true");
    await client.waitFor(
      "document.getElementById('status').textContent.includes('Embedded image sample')",
      { timeout: 15000, label: "嵌入式图片场景完成" },
    );
    await delay(1600);
    embeddedInfo = await client.evaluate(canvasInfoExpression);
    assert.ok(embeddedInfo && embeddedInfo.bright > 300, "嵌入式版本应能直接显示图片粒子");
    assert.equal(apiRequestsDuringEmbed.length, 0, "嵌入式图片场景不应请求 Mote API");
    await screenshot("13-embedded-image");
    assert.deepEqual(client.errors, [], "嵌入式版本不应出现控制台错误");

    console.log("补充：检查通过网页提供的嵌入式示例和相对图片路径…");
    client.clearErrors();
    await navigate(`${baseUrl}/sdk/examples/embedded-web.html`);
    await client.waitFor(
      "Boolean(window.MoteEmbed) && Boolean(document.getElementById('embeddedCanvas')) && document.getElementById('status').textContent.includes('Ready — pick a sample')",
      { timeout: 15000, label: "托管版嵌入式示例就绪" },
    );
    await client.evaluate("document.getElementById('imageButton').click(); true");
    await client.waitFor(
      "document.getElementById('status').textContent.includes('Embedded image sample')",
      { timeout: 15000, label: "相对路径图片场景完成" },
    );
    await delay(1600);
    embeddedInfo = await client.evaluate(canvasInfoExpression);
    assert.ok(embeddedInfo && embeddedInfo.bright > 300, "嵌入式图片（相对路径）应显示粒子");
    assert.equal(apiRequestsDuringEmbed.length, 0, "嵌入式相对图片不应请求 Mote API");
    await screenshot("13b-embedded-relative");
    assert.deepEqual(client.errors, [], "托管版嵌入式示例不应出现控制台错误");

    console.log("补充：检查窄屏手机尺寸…");
    client.clearErrors();
    await client.send("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await navigate(`${baseUrl}/studio`);
    await client.waitFor(studioReadyExpression, { label: "手机尺寸工作台渲染" });
    await delay(1000);
    const mobileShape = await client.evaluate(`(() => {
      const stage = document.getElementById('stageFrame').getBoundingClientRect();
      const sidebar = document.querySelector('.sidebar').getBoundingClientRect();
      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth,
        stageWidth: stage.width,
        stageBeforeSidebar: stage.top < sidebar.top,
      };
    })()`);
    assert.equal(mobileShape.scrollWidth, mobileShape.innerWidth, "手机尺寸下不应横向溢出");
    assert.ok(mobileShape.stageWidth > 300);
    assert.equal(mobileShape.stageBeforeSidebar, true, "窄屏下应先看到预览");
    await screenshot("11-studio-mobile");
    assert.deepEqual(client.errors, [], "手机尺寸工作台不应出现控制台错误");

    console.log("补充：检查粒子形状、画幅预设、撤销重做、场景 JSON 与 WebM…");
    client.clearErrors();
    await client.send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await navigate(`${baseUrl}/studio`);
    await client.waitFor(studioReadyExpression, { label: "桌面工作台就绪（新增功能检查）" });
    await delay(600);
    const beforeExtra = await client.evaluate(`(() => {
      const [width, height] = document.getElementById('resolutionStat').textContent.split('×').map((part) => Number(part.trim()));
      return {
        width,
        height,
        resolution: document.getElementById('resolutionStat').textContent,
        aspectRatio: document.getElementById('stageFrame').style.aspectRatio,
        shape: document.getElementById('shapeSelect').value,
        preset: document.getElementById('canvasPreset').value,
        title: document.getElementById('sceneTitle').value,
      };
    })()`);
    assert.equal(beforeExtra.shape, "dot");
    assert.equal(beforeExtra.preset, "wide");
    assert.equal(beforeExtra.width, 1200);
    assert.equal(beforeExtra.height, 600);
    const portraitResolution = "540 × 960";
    const portraitRatio = "540 / 960";
    const setControl = (id, value, eventName) => client.evaluate(`(() => {
      const node = document.getElementById('${id}');
      node.value = ${JSON.stringify(value)};
      node.dispatchEvent(new Event('${eventName}', { bubbles: true }));
      return true;
    })()`);
    await setControl("shapeSelect", "star", "change");
    await delay(700);
    await setControl("canvasPreset", "portrait", "change");
    await client.waitFor(
      `document.getElementById('canvasPreset').value === 'portrait' && document.getElementById('resolutionStat').textContent === ${JSON.stringify(portraitResolution)} && document.getElementById('stageFrame').style.aspectRatio === ${JSON.stringify(portraitRatio)}`,
      { label: "画幅预设切换到竖版 540×960" },
    );
    await delay(700);
    const shaped = await client.evaluate(`(() => ({
      shape: document.getElementById('shapeSelect').value,
      preset: document.getElementById('canvasPreset').value,
      resolution: document.getElementById('resolutionStat').textContent,
      aspectRatio: document.getElementById('stageFrame').style.aspectRatio,
      undoDisabled: document.getElementById('undoButton').disabled,
      redoDisabled: document.getElementById('redoButton').disabled,
    }))()`);
    assert.equal(shaped.shape, "star");
    assert.equal(shaped.preset, "portrait");
    assert.equal(shaped.resolution, portraitResolution);
    assert.equal(shaped.aspectRatio, portraitRatio);
    assert.equal(shaped.undoDisabled, false);
    assert.equal(shaped.redoDisabled, true);
    await screenshot("15-shape-preset");

    await client.evaluate("document.getElementById('undoButton').click(); true");
    await client.waitFor(
      `document.getElementById('canvasPreset').value === ${JSON.stringify(beforeExtra.preset)} && document.getElementById('resolutionStat').textContent === ${JSON.stringify(beforeExtra.resolution)}`,
      { label: "撤销回到原画幅" },
    );
    assert.equal(await client.evaluate("document.getElementById('shapeSelect').value"), "star");
    assert.equal(await client.evaluate("document.getElementById('redoButton').disabled"), false);
    await delay(300);
    await client.evaluate("document.getElementById('redoButton').click(); true");
    await client.waitFor(
      `document.getElementById('canvasPreset').value === 'portrait' && document.getElementById('resolutionStat').textContent === ${JSON.stringify(portraitResolution)}`,
      { label: "重做回到竖版画幅" },
    );
    await delay(700);
    await client.evaluate("document.getElementById('undoButton').click(); true");
    await client.waitFor(
      `document.getElementById('canvasPreset').value === ${JSON.stringify(beforeExtra.preset)} && document.getElementById('resolutionStat').textContent === ${JSON.stringify(beforeExtra.resolution)}`,
      { label: "撤销画幅" },
    );
    await delay(700);
    await client.evaluate("document.getElementById('undoButton').click(); true");
    await client.waitFor(
      `document.getElementById('shapeSelect').value === 'dot' && document.getElementById('resolutionStat').textContent === ${JSON.stringify(beforeExtra.resolution)}`,
      { label: "撤销形状回到圆点" },
    );
    await delay(400);

    await client.evaluate("document.getElementById('libraryOpen').click(); true");
    await client.waitFor("document.getElementById('libraryDialog').open === true", { label: "场景库打开" });
    await client.evaluate("document.getElementById('exportSceneButton').click(); true");
    let jsonFile = null;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const files = await readdir(downloadsDir);
      jsonFile = files.find((file) => file.endsWith(".json"));
      if (jsonFile) break;
      await delay(150);
    }
    assert.ok(jsonFile, "导出当前场景应生成 JSON 下载");
    const exportedScene = JSON.parse(await readFile(path.join(downloadsDir, jsonFile), "utf8"));
    assert.equal(exportedScene.title, beforeExtra.title);
    assert.equal(exportedScene.source.kind, "text");
    assert.equal(exportedScene.effect.motion, "drift");
    assert.equal(exportedScene.effect.shape, "dot");
    console.log(`   场景 JSON 导出正常：${jsonFile}`);

    // 先保存当前场景清除“未保存修改”，避免导入时的确认弹窗阻塞无头浏览器。
    await client.evaluate("document.querySelector('#libraryDialog [data-close-dialog]').click(); true");
    await client.waitFor("document.getElementById('libraryDialog').open === false", { label: "关闭场景库" });
    await client.evaluate("document.getElementById('saveButton').click(); true");
    await client.waitFor(
      "document.getElementById('saveLabel').textContent === '已保存' && document.getElementById('saveButton').disabled === true",
      { label: "导入前保存当前场景" },
    );
    await client.evaluate("document.getElementById('libraryOpen').click(); true");
    await client.waitFor("document.getElementById('libraryDialog').open === true", { label: "再次打开场景库" });

    const importPath = path.join(TMP, "imported-scene.json");
    await writeFile(
      importPath,
      JSON.stringify({
        title: "Imported from JSON",
        source: { kind: "text", text: "IMPORT", font: "sans" },
        effect: { motion: "bloom", shape: "diamond", count: 1800, speed: 0.9, chaos: 0.8, size: 2.4, glow: 0.5 },
        colors: { mode: "gradient", from: "#c6ff5e", to: "#ff7a59" },
        canvas: { width: 900, height: 900, background: "#080b11" },
        seed: 7,
      }),
      "utf8",
    );
    const importDoc = await client.send("DOM.getDocument", { depth: 1 });
    const importNode = await client.send("DOM.querySelector", {
      nodeId: importDoc.root.nodeId,
      selector: "#importSceneInput",
    });
    await client.send("DOM.setFileInputFiles", { nodeId: importNode.nodeId, files: [importPath] });
    await client.waitFor(
      "document.getElementById('libraryDialog').open === false && document.getElementById('sceneTitle').value === 'Imported from JSON' && document.getElementById('motionSelect').value === 'bloom' && document.getElementById('shapeSelect').value === 'diamond'",
      { label: "导入场景 JSON" },
    );
    await client.waitFor(studioReadyExpression, { label: "导入后重新渲染" });
    const imported = await client.evaluate(`(() => ({
      resolution: document.getElementById('resolutionStat').textContent,
      aspectRatio: document.getElementById('stageFrame').style.aspectRatio,
      preset: document.getElementById('canvasPreset').value,
      text: document.getElementById('sceneText').value,
      dirtyHidden: document.getElementById('dirtyBadge').hidden,
    }))()`);
    assert.equal(imported.resolution, "900 × 900");
    assert.equal(imported.aspectRatio, "900 / 900");
    assert.equal(imported.preset, "square");
    assert.equal(imported.text, "IMPORT");
    assert.equal(imported.dirtyHidden, false);
    await screenshot("15b-imported-json");
    assert.deepEqual(client.errors, [], "形状、画幅、撤销重做与场景 JSON 不应出现控制台错误");

    await client.evaluate("document.getElementById('videoButton').click(); true");
    await client.waitFor("document.getElementById('videoDialog').open === true", { label: "视频对话框打开" });
    const videoOptions = await client.evaluate(
      "Array.from(document.querySelectorAll('#videoDialog [data-video-seconds]')).map((node) => node.dataset.videoSeconds)",
    );
    assert.deepEqual(videoOptions, ["3", "5", "8"]);
    await client.evaluate(
      "document.querySelector('#videoDialog [data-video-seconds=\"3\"]').click(); true",
    );
    await client.evaluate("document.getElementById('startVideoButton').click(); true");
    let webmFile = null;
    for (let attempt = 0; attempt < 140; attempt += 1) {
      const files = await readdir(downloadsDir);
      webmFile = files.find((file) => file.endsWith(".webm"));
      if (webmFile) break;
      const errorText = await client.evaluate(
        "document.getElementById('videoError').hidden ? '' : document.getElementById('videoError').textContent",
      );
      if (errorText) {
        console.log(`   视频导出在此无头浏览器中不可用：${errorText}`);
        break;
      }
      await delay(200);
    }
    if (webmFile) {
      const exportedVideo = await readFile(path.join(downloadsDir, webmFile));
      assert.deepEqual([...exportedVideo.subarray(0, 4)], [0x1a, 0x45, 0xdf, 0xa3], "WebM 应以 EBML 头开始");
      assert.ok(exportedVideo.length > 1000, "导出的 WebM 应包含实际画面");
      await client.waitFor("document.getElementById('videoDialog').open === false", {
        label: "录制完成后关闭视频对话框",
      });
      console.log(`   视频导出正常：${webmFile}（${exportedVideo.length} 字节）`);
    } else {
      const stillOpen = await client.evaluate("document.getElementById('videoDialog').open");
      if (stillOpen) {
        await client.evaluate("document.querySelector('#videoDialog [data-close-dialog]').click(); true");
      }
      console.log("   本次无头浏览器没有落盘 WebM，跳过视频文件落盘检查（对话框与录制流程不报错）。");
    }
    assert.deepEqual(client.errors, [], "视频导出流程不应出现控制台错误");

    console.log("");
    console.log("浏览器烟雾测试通过。");
    console.log(`截图目录：${ARTIFACTS}`);
    console.log(`文本场景：${textSceneId}`);
    console.log(`图片场景：${imageSceneId}`);
  } finally {
    client?.close();
    try {
      await service.close();
    } catch {
      // Ignore shutdown races.
    }
    try {
      spawnSync("taskkill", ["/PID", String(browser.pid), "/T", "/F"], { stdio: "ignore" });
    } catch {
      browser.kill();
    }
    await delay(300);
    await rm(profileDir, { recursive: true, force: true }).catch(() => {});
    await rm(dataDir, { recursive: true, force: true }).catch(() => {});
    await rm(downloadsDir, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((error) => {
  console.error("");
  console.error("浏览器烟雾测试失败：");
  console.error(error.stack || error);
  process.exitCode = 1;
});
