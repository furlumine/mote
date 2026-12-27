import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createMoteService } from "../server/app.mjs";
import { loadConfig } from "../server/config.mjs";
import { Store } from "../server/storage.mjs";

const PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const ASSET_ID_PATTERN = /^as_[a-f0-9]{12}$/;
const SCENE_ID_PATTERN = /^sc_[a-f0-9]{12}$/;
const FONT_ID_PATTERN = /^ft_[a-f0-9]{12}$/;

// Only the four magic bytes matter to the upload validator; these are not
// renderable fonts, just byte fixtures for the storage and API contract.
const TTF_BYTES = Buffer.from([0x00, 0x01, 0x00, 0x00, 0x00, 0x0c, 0x00, 0x80]);
const OTF_BYTES = Buffer.from([0x4f, 0x54, 0x54, 0x4f, 0x00, 0x0c, 0x00, 0x80]);

let service;
let baseUrl;
let dataDir;

async function call(route, options = {}) {
  const response = await fetch(`${baseUrl}${route}`, options);
  let payload = null;
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) payload = await response.json();
  return { response, status: response.status, payload };
}

function postJson(route, body) {
  return call(route, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function patchJson(route, body) {
  return call(route, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function uploadImage(bytes = PNG_BYTES, mime = "image/png") {
  return call("/api/v1/assets", {
    method: "POST",
    headers: { "Content-Type": mime },
    body: bytes,
  });
}

async function uploadFont(bytes = TTF_BYTES, mime = "font/ttf", name = "Test Font.ttf") {
  return call(`/api/v1/fonts?name=${encodeURIComponent(name)}`, {
    method: "POST",
    headers: { "Content-Type": mime },
    body: bytes,
  });
}

before(async () => {
  dataDir = await mkdtemp(path.join(os.tmpdir(), "mote-api-test-"));
  const config = loadConfig({
    port: 0,
    host: "127.0.0.1",
    dataDir,
    maxImageBytes: 2048,
    maxJsonBytes: 16 * 1024,
    maxFontBytes: 4096,
    corsOrigin: "*",
    publicBaseUrl: null,
    shutdownToken: "test-shutdown-secret",
  });
  service = await createMoteService({ config });
  const address = await service.start(0, "127.0.0.1");
  baseUrl = address.url;
});

after(async () => {
  await service.close();
  await rm(dataDir, { recursive: true, force: true });
});

describe("service basics and static pages", () => {
  it("reports health and counts", async () => {
    const { status, payload, response } = await call("/api/v1/health");
    assert.equal(status, 200);
    assert.equal(payload.ok, true);
    assert.equal(payload.version, "0.2.0");
    assert.equal(payload.apiVersion, "v1");
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(typeof payload.counts.scenes, "number");
    assert.equal(payload.limits.maxImageBytes, 2048);
    assert.equal(payload.limits.maxJsonBytes, 16 * 1024);
    assert.equal(payload.limits.maxFontBytes, 4096);
    assert.equal(payload.counts.fonts, 0);
  });

  it("redirects root to the studio and serves its page", async () => {
    const root = await call("/", { redirect: "manual" });
    assert.equal(root.status, 302);
    assert.equal(root.response.headers.get("location"), "/studio");

    const studio = await call("/studio");
    assert.equal(studio.status, 200);
    assert.ok((await studio.response.text()).includes("Mote · 粒子工作台"));
    const csp = studio.response.headers.get("content-security-policy");
    assert.ok(csp.includes("frame-ancestors 'none'"));
    assert.ok(csp.includes("script-src 'self'"));
  });

  it("serves the approved Mote icon in vector and Windows ICO formats", async () => {
    const svg = await call("/favicon.svg");
    assert.equal(svg.status, 200);
    assert.equal(svg.response.headers.get("content-type"), "image/svg+xml; charset=utf-8");
    assert.equal(svg.response.headers.get("cache-control"), "public, max-age=3600");
    const svgText = await svg.response.text();
    assert.match(svgText, /<svg[^>]*viewBox="0 0 1024 1024"/);
    assert.ok(svgText.includes("A single mote with a short wake"));

    const ico = await call("/favicon.ico");
    assert.equal(ico.status, 200);
    assert.equal(ico.response.headers.get("content-type"), "image/x-icon");
    assert.equal(ico.response.headers.get("cache-control"), "public, max-age=3600");
    const icoBytes = Buffer.from(await ico.response.arrayBuffer());
    assert.deepEqual(icoBytes, await readFile(new URL("../public/favicon.ico", import.meta.url)));
    assert.equal(icoBytes.readUInt16LE(0), 0);
    assert.equal(icoBytes.readUInt16LE(2), 1);
    assert.equal(icoBytes.readUInt16LE(4), 6);
  });

  it("serves engine modules, the SDK, and the example", async () => {
    const runner = await call("/engine/runner.js");
    assert.equal(runner.status, 200);
    assert.ok(runner.response.headers.get("content-type").includes("text/javascript"));
    assert.ok((await runner.response.text()).includes("class MoteRunner"));

    const sdkResponse = await fetch(`${baseUrl}/sdk/mote.js`);
    assert.equal(sdkResponse.status, 200);
    assert.ok((await sdkResponse.text()).includes("global.Mote = api"));

    const example = await fetch(`${baseUrl}/examples/minimal-web.html`);
    assert.equal(example.status, 200);
    assert.ok((await example.text()).includes("MINIMAL WEB EXAMPLE"));

    const embedBundle = await fetch(`${baseUrl}/sdk/embed/mote-embed.js`);
    assert.equal(embedBundle.status, 200);
    assert.ok((await embedBundle.text()).includes("MoteEmbed"));

    const embedEsm = await fetch(`${baseUrl}/sdk/embed/mote-embed.esm.js`);
    assert.equal(embedEsm.status, 200);
    assert.ok((await embedEsm.text()).includes("mount"));

    const embedExample = await fetch(`${baseUrl}/sdk/examples/embedded-web.html`);
    assert.equal(embedExample.status, 200);
    assert.ok((await embedExample.text()).includes("Mote, <em>embedded.</em>"));

    const embedHeart = await fetch(`${baseUrl}/sdk/examples/assets/heart.png`);
    assert.equal(embedHeart.status, 200);
    assert.equal(embedHeart.headers.get("content-type"), "image/png");

    const traversal = await call("/engine/%2e%2e/%2e%2e/server/app.mjs");
    assert.equal(traversal.status, 404);
  });

  it("answers CORS preflight requests", async () => {
    const { status, response } = await call("/api/v1/scenes", {
      method: "OPTIONS",
      headers: {
        Origin: "http://localhost:3000",
        "Access-Control-Request-Method": "PATCH",
        "Access-Control-Request-Headers": "Content-Type",
      },
    });
    assert.equal(status, 204);
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    assert.ok(response.headers.get("access-control-allow-methods").includes("PATCH"));
    assert.ok(response.headers.get("access-control-allow-headers").includes("Content-Type"));
  });

  it("only accepts the launcher shutdown command with its secret", async () => {
    const denied = await call("/api/v1/shutdown", { method: "POST" });
    assert.equal(denied.status, 403);
    assert.equal(denied.payload.error.code, "FORBIDDEN");

    const wrong = await call("/api/v1/shutdown", {
      method: "POST",
      headers: { "X-Mote-Shutdown-Token": "wrong" },
    });
    assert.equal(wrong.status, 403);

    const accepted = await call("/api/v1/shutdown", {
      method: "POST",
      headers: { "X-Mote-Shutdown-Token": "test-shutdown-secret" },
    });
    assert.equal(accepted.status, 202);
    assert.equal(accepted.payload.ok, true);
  });
});

describe("custom fonts and animated scenes", () => {
  it("uploads a font, lists it, and serves its metadata and bytes", async () => {
    const uploaded = await uploadFont();
    assert.equal(uploaded.status, 201);
    const font = uploaded.payload.font;
    assert.match(font.id, FONT_ID_PATTERN);
    assert.equal(font.name, "Test Font.ttf");
    assert.equal(font.mime, "font/ttf");
    assert.equal(font.extension, "ttf");
    assert.equal(font.bytes, TTF_BYTES.length);
    assert.equal(font.url, `${baseUrl}/api/v1/fonts/${font.id}/content`);
    assert.ok(font.createdAt);

    const list = await call("/api/v1/fonts");
    assert.equal(list.status, 200);
    assert.equal(list.payload.total, 1);
    assert.equal(list.payload.fonts[0].id, font.id);

    const metadata = await call(`/api/v1/fonts/${font.id}`);
    assert.equal(metadata.status, 200);
    assert.deepEqual(metadata.payload.font, font);

    const content = await call(`/api/v1/fonts/${font.id}/content`);
    assert.equal(content.status, 200);
    assert.equal(content.response.headers.get("content-type"), "font/ttf");
    assert.ok(content.response.headers.get("cache-control").includes("immutable"));
    assert.deepEqual(Buffer.from(await content.response.arrayBuffer()), TTF_BYTES);

    const otf = await uploadFont(OTF_BYTES, "font/otf", "  My\tFont.otf  ");
    assert.equal(otf.status, 201);
    assert.equal(otf.payload.font.mime, "font/otf");
    assert.equal(otf.payload.font.extension, "otf");
    assert.equal(otf.payload.font.name, "My Font.otf");
    assert.notEqual(otf.payload.font.id, font.id);

    const health = await call("/api/v1/health");
    assert.equal(health.payload.counts.fonts, 2);

    const freshStore = new Store({ dataDir });
    await freshStore.init();
    assert.equal(freshStore.fontCount, 2);
    assert.equal(freshStore.getFont(font.id).name, "Test Font.ttf");
    assert.deepEqual(await readFile(freshStore.getFontFilePath(font.id)), TTF_BYTES);
  });

  it("rejects unsupported, mismatched, empty, and oversized font uploads", async () => {
    const wrongType = await uploadFont(TTF_BYTES, "image/png");
    assert.equal(wrongType.status, 415);
    assert.equal(wrongType.payload.error.code, "UNSUPPORTED_MEDIA_TYPE");

    const mismatched = await uploadFont(TTF_BYTES, "font/woff2");
    assert.equal(mismatched.status, 415);
    assert.equal(mismatched.payload.error.code, "MIME_MISMATCH");

    const unsupported = await uploadFont(Buffer.from("this is not a font"));
    assert.equal(unsupported.status, 415);
    assert.equal(unsupported.payload.error.code, "UNSUPPORTED_FONT");

    const empty = await uploadFont(Buffer.alloc(0));
    assert.equal(empty.status, 400);
    assert.equal(empty.payload.error.code, "EMPTY_FONT");

    const oversized = await uploadFont(Buffer.alloc(5000, 1));
    assert.equal(oversized.status, 413);
    assert.equal(oversized.payload.error.code, "PAYLOAD_TOO_LARGE");

    const missing = "ft_000000000000";
    assert.equal((await call(`/api/v1/fonts/${missing}`)).status, 404);
    const missingContent = await call(`/api/v1/fonts/${missing}/content`);
    assert.equal(missingContent.status, 404);
    assert.equal(missingContent.payload.error.code, "FONT_NOT_FOUND");
  });

  it("saves animated scenes that use an uploaded custom font and checks the reference", async () => {
    const font = (await uploadFont()).payload.font;
    const source = { kind: "text", text: "Custom motion", font: "custom", fontId: font.id };
    const created = await postJson("/api/v1/scenes", {
      title: "Custom font scene",
      source,
      effect: { motion: "orbit", speed: 0.9, chaos: 1.1 },
    });
    assert.equal(created.status, 201);
    assert.deepEqual(created.payload.scene.source, source);
    assert.equal(created.payload.scene.effect.motion, "orbit");

    const motionOnly = await patchJson(`/api/v1/scenes/${created.payload.scene.id}`, {
      effect: { motion: "ripple" },
    });
    assert.equal(motionOnly.status, 200);
    assert.equal(motionOnly.payload.scene.effect.motion, "ripple");
    assert.deepEqual(motionOnly.payload.scene.source, source);

    const builtin = await patchJson(`/api/v1/scenes/${created.payload.scene.id}`, {
      source: { kind: "text", text: "Built in", font: "mono" },
    });
    assert.equal(builtin.status, 200);
    assert.deepEqual(builtin.payload.scene.source, { kind: "text", text: "Built in", font: "mono" });

    const missingId = "ft_ffffffffffff";
    const rejected = await postJson("/api/v1/scenes", {
      source: { kind: "text", text: "Missing font", font: "custom", fontId: missingId },
    });
    assert.equal(rejected.status, 400);
    assert.equal(rejected.payload.error.code, "FONT_NOT_FOUND");
    assert.deepEqual(rejected.payload.error.details, { fontId: missingId });

    const badPatch = await patchJson(`/api/v1/scenes/${created.payload.scene.id}`, {
      source: { kind: "text", text: "Missing font", font: "custom", fontId: missingId },
    });
    assert.equal(badPatch.status, 400);
    assert.equal(badPatch.payload.error.code, "FONT_NOT_FOUND");

    const invalidMotion = await postJson("/api/v1/scenes", { effect: { motion: "spin" } });
    assert.equal(invalidMotion.status, 400);
    assert.equal(invalidMotion.payload.error.code, "INVALID_SCENE");
  });
});

describe("scene lifecycle", () => {
  it("creates, reads, patches, lists, and deletes a scene", async () => {
    const created = await postJson("/api/v1/scenes", {
      title: "API test scene",
      source: { kind: "text", text: "Hello, API", font: "sans" },
      effect: { count: 1200, speed: 0.7 },
      colors: { mode: "gradient", from: "#123456", to: "#abcdef", angle: 90 },
      seed: 42,
    });
    assert.equal(created.status, 201);
    const scene = created.payload.scene;
    assert.match(scene.id, SCENE_ID_PATTERN);
    assert.equal(scene.embedUrl, `${baseUrl}/embed/${scene.id}`);
    assert.equal(scene.studioUrl, `${baseUrl}/studio?scene=${scene.id}`);
    assert.equal(scene.effect.count, 1200);
    assert.equal(scene.effect.speed, 0.7);
    assert.equal(scene.effect.chaos, 0.55);
    assert.equal(scene.canvas.width, 1200);
    assert.ok(scene.createdAt);

    const fetched = await call(`/api/v1/scenes/${scene.id}`);
    assert.equal(fetched.status, 200);
    assert.deepEqual(fetched.payload.scene, scene);

    const patched = await patchJson(`/api/v1/scenes/${scene.id}`, {
      effect: { speed: 0.85 },
      colors: { mode: "solid", color: "#ff0000" },
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.payload.scene.effect.speed, 0.85);
    assert.equal(patched.payload.scene.effect.count, 1200);
    assert.equal(patched.payload.scene.colors.mode, "solid");
    assert.equal(patched.payload.scene.colors.color, "#ff0000");
    assert.equal(patched.payload.scene.createdAt, scene.createdAt);
    assert.equal(patched.payload.scene.id, scene.id);

    const list = await call("/api/v1/scenes?limit=10");
    assert.equal(list.status, 200);
    assert.ok(list.payload.total >= 1);
    assert.ok(list.payload.scenes.some((item) => item.id === scene.id));

    const embed = await call(`/embed/${scene.id}`);
    assert.equal(embed.status, 200);
    assert.ok((await embed.response.text()).includes("embedCanvas"));
    assert.ok(embed.response.headers.get("content-security-policy").includes("frame-ancestors *"));

    const removed = await call(`/api/v1/scenes/${scene.id}`, { method: "DELETE" });
    assert.equal(removed.status, 204);
    assert.equal((await call(`/api/v1/scenes/${scene.id}`)).status, 404);
    assert.equal((await call(`/api/v1/scenes/${scene.id}`)).payload.error.code, "SCENE_NOT_FOUND");
    assert.equal((await call(`/api/v1/scenes/${scene.id}`, { method: "DELETE" })).status, 404);
  });

  it("persists records to disk and reloads them through a fresh store", async () => {
    const created = await postJson("/api/v1/scenes", { title: "Persisted", seed: 7 });
    assert.equal(created.status, 201);
    const freshStore = new Store({ dataDir });
    await freshStore.init();
    const loaded = freshStore.getScene(created.payload.scene.id);
    assert.ok(loaded);
    assert.equal(loaded.title, "Persisted");
    assert.equal(loaded.seed, 7);
  });

  it("rejects invalid requests with structured errors", async () => {
    const cases = [
      [{ source: { kind: "text", text: "" } }, 400, "INVALID_SCENE"],
      [{ effect: { type: "waves" } }, 400, "UNSUPPORTED_EFFECT"],
      [{ colors: { from: "red" } }, 400, "INVALID_SCENE"],
      [{ source: { kind: "image", assetId: "as_000000000000" } }, 400, "ASSET_NOT_FOUND"],
      [{ schemaVersion: 2 }, 400, "UNSUPPORTED_SCHEMA"],
      [{ unknownField: true }, 400, "INVALID_SCENE"],
    ];
    for (const [body, status, code] of cases) {
      const result = await postJson("/api/v1/scenes", body);
      assert.equal(result.status, status, JSON.stringify(body));
      assert.equal(result.payload.error.code, code, JSON.stringify(body));
      assert.ok(result.payload.error.message);
    }

    const malformed = await call("/api/v1/scenes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not json",
    });
    assert.equal(malformed.status, 400);
    assert.equal(malformed.payload.error.code, "INVALID_JSON");

    const empty = await call("/api/v1/scenes", { method: "POST" });
    assert.equal(empty.status, 400);
    assert.equal(empty.payload.error.code, "EMPTY_BODY");

    const arrayBody = await postJson("/api/v1/scenes", []);
    assert.equal(arrayBody.status, 400);
    assert.equal(arrayBody.payload.error.code, "INVALID_SCENE");
  });

  it("returns 404 and 405 errors where expected", async () => {
    const missing = await call("/api/v1/scenes/sc_000000000000");
    assert.equal(missing.status, 404);
    assert.equal(missing.payload.error.code, "SCENE_NOT_FOUND");
    const wrongMethod = await call("/api/v1/scenes", { method: "PUT" });
    assert.equal(wrongMethod.status, 405);
    assert.equal(wrongMethod.payload.error.code, "METHOD_NOT_ALLOWED");
    const missingPage = await call("/not-a-real-path");
    assert.equal(missingPage.status, 404);
    assert.equal(missingPage.payload.error.code, "NOT_FOUND");
  });
});

describe("image assets and image scenes", () => {
  it("accepts a PNG, serves it back, and supports original colours", async () => {
    const uploaded = await uploadImage();
    assert.equal(uploaded.status, 201);
    const asset = uploaded.payload.asset;
    assert.match(asset.id, ASSET_ID_PATTERN);
    assert.equal(asset.mime, "image/png");
    assert.equal(asset.bytes, PNG_BYTES.length);
    assert.equal(asset.url, `${baseUrl}/api/v1/assets/${asset.id}/content`);

    const metadata = await call(`/api/v1/assets/${asset.id}`);
    assert.equal(metadata.status, 200);
    assert.equal(metadata.payload.asset.id, asset.id);

    const content = await call(`/api/v1/assets/${asset.id}/content`);
    assert.equal(content.status, 200);
    assert.equal(content.response.headers.get("content-type"), "image/png");
    assert.deepEqual(Buffer.from(await content.response.arrayBuffer()), PNG_BYTES);

    const created = await postJson("/api/v1/scenes", {
      title: "Image scene",
      source: { kind: "image", assetId: asset.id },
      colors: { mode: "original" },
    });
    assert.equal(created.status, 201);
    assert.deepEqual(created.payload.scene.source, { kind: "image", assetId: asset.id });
    assert.equal(created.payload.scene.colors.mode, "original");
  });

  it("rejects unsupported, mismatched, empty, and oversized uploads", async () => {
    const declaredWrong = await uploadImage(PNG_BYTES, "image/jpeg");
    assert.equal(declaredWrong.status, 415);
    assert.equal(declaredWrong.payload.error.code, "MIME_MISMATCH");

    const svg = await uploadImage(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), "image/svg+xml");
    assert.equal(svg.status, 415);
    assert.equal(svg.payload.error.code, "UNSUPPORTED_MEDIA_TYPE");

    const disguised = await uploadImage(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), "image/png");
    assert.equal(disguised.status, 415);
    assert.equal(disguised.payload.error.code, "UNSUPPORTED_IMAGE");

    const empty = await uploadImage(Buffer.alloc(0), "image/png");
    assert.equal(empty.status, 400);
    assert.equal(empty.payload.error.code, "EMPTY_IMAGE");

    const oversized = await uploadImage(Buffer.alloc(4000, 1), "image/png");
    assert.equal(oversized.status, 413);
    assert.equal(oversized.payload.error.code, "PAYLOAD_TOO_LARGE");
  });

  it("switches source kinds cleanly through PATCH and refuses missing assets", async () => {
    const uploaded = await uploadImage();
    const assetId = uploaded.payload.asset.id;
    const created = await postJson("/api/v1/scenes", { title: "Switch me", source: { kind: "text", text: "Text first" } });
    const sceneId = created.payload.scene.id;

    const toImage = await patchJson(`/api/v1/scenes/${sceneId}`, {
      source: { kind: "image", assetId },
      colors: { mode: "original" },
    });
    assert.equal(toImage.status, 200);
    assert.deepEqual(toImage.payload.scene.source, { kind: "image", assetId });
    assert.equal(toImage.payload.scene.colors.mode, "original");

    const backToText = await patchJson(`/api/v1/scenes/${sceneId}`, {
      source: { kind: "text", text: "Back to text" },
      colors: { mode: "gradient" },
    });
    assert.equal(backToText.status, 200);
    assert.deepEqual(backToText.payload.scene.source, {
      kind: "text",
      text: "Back to text",
      font: "serif",
    });

    const badAsset = await patchJson(`/api/v1/scenes/${sceneId}`, {
      source: { kind: "image", assetId: "as_ffffffffffff" },
    });
    assert.equal(badAsset.status, 400);
    assert.equal(badAsset.payload.error.code, "ASSET_NOT_FOUND");
  });
});
