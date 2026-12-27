import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  FONTS,
  MOTIONS,
  SHAPES,
  SceneValidationError,
  createDefaultScene,
  extractSceneDefinition,
  mergeScene,
  normalizeScene,
} from "../public/engine/scene.js";
import { SAMPLE_ANIMATIONS } from "../public/engine/presets.js";
import { createRng, hashSeed, shuffleInPlace } from "../public/engine/random.js";
import { selectCandidates, getSampleDimensions } from "../public/engine/samplers.js";
import {
  buildParticlePalette,
  gradientPosition,
  hexToRgb,
  mixRgb,
} from "../public/engine/palettes.js";
import { createEffect } from "../public/engine/effects/index.js";

const ASSET_ID = "as_0123456789ab";

function expectInvalid(action, code = "INVALID_SCENE") {
  assert.throws(action, (error) => {
    assert.ok(error instanceof SceneValidationError);
    assert.equal(error.code, code);
    return true;
  });
}

describe("scene contract", () => {
  it("creates an independent, complete default scene", () => {
    const first = createDefaultScene();
    const second = createDefaultScene();
    assert.equal(first.schemaVersion, 1);
    assert.equal(first.source.kind, "text");
    assert.equal(first.effect.type, "particles");
    assert.equal(first.effect.motion, "drift");
    assert.equal(first.colors.mode, "gradient");
    first.effect.count = 10;
    assert.notEqual(second.effect.count, 10);
  });

  it("fills defaults and canonicalises harmless input differences", () => {
    const scene = normalizeScene({
      title: "  A small title  ",
      source: { kind: "image", assetId: ASSET_ID },
      colors: { from: "#ABCDEF" },
      effect: { speed: 0.8 },
    });
    assert.equal(scene.title, "A small title");
    assert.deepEqual(scene.source, { kind: "image", assetId: ASSET_ID });
    assert.equal(scene.colors.from, "#abcdef");
    assert.equal(scene.colors.to, "#ff8066");
    assert.equal(scene.effect.count, 3600);
    assert.equal(scene.effect.speed, 0.8);
    assert.equal(scene.canvas.width, 1200);
  });

  it("rejects invalid values and unknown fields with specific error codes", () => {
    expectInvalid(() => normalizeScene({ source: { kind: "text", text: "   " } }));
    expectInvalid(() => normalizeScene({ source: { kind: "text", text: "Hi", font: "comic" } }));
    expectInvalid(() => normalizeScene({ source: { kind: "image" } }));
    expectInvalid(() => normalizeScene({ effect: { count: 99999 } }));
    expectInvalid(() => normalizeScene({ effect: { count: 10.5 } }));
    expectInvalid(() => normalizeScene({ effect: { type: "waves" } }), "UNSUPPORTED_EFFECT");
    expectInvalid(() => normalizeScene({ colors: { from: "red" } }));
    expectInvalid(() => normalizeScene({ canvas: { width: 100 } }));
    expectInvalid(() => normalizeScene({ canvas: { background: "#fff" } }));
    expectInvalid(() => normalizeScene({ seed: -1 }));
    expectInvalid(() => normalizeScene({ nope: true }));
    expectInvalid(() => normalizeScene({ schemaVersion: 2 }), "UNSUPPORTED_SCHEMA");
    expectInvalid(() => normalizeScene([]));
  });

  it("merges patches without mutating the original scene", () => {
    const base = createDefaultScene();
    const snapshot = JSON.stringify(base);
    const next = mergeScene(base, {
      effect: { speed: 1.1, glow: 0 },
      colors: { mode: "solid", color: "#112233" },
    });
    assert.equal(JSON.stringify(base), snapshot);
    assert.equal(next.effect.speed, 1.1);
    assert.equal(next.effect.count, base.effect.count);
    assert.equal(next.colors.color, "#112233");
    assert.equal(next.colors.mode, "solid");
  });

  it("replaces the whole source when kind changes", () => {
    const base = createDefaultScene();
    const image = mergeScene(base, { source: { kind: "image", assetId: ASSET_ID } });
    assert.deepEqual(image.source, { kind: "image", assetId: ASSET_ID });
    const text = mergeScene(image, { source: { kind: "text", text: "Back again" } });
    assert.deepEqual(text.source, { kind: "text", text: "Back again", font: "serif" });
  });

  it("rejects polluted keys instead of merging them", () => {
    const pollution = JSON.parse('{"__proto__":{"polluted":true}}');
    expectInvalid(() => mergeScene(createDefaultScene(), pollution));
    assert.equal({}.polluted, undefined);
  });

  it("validates motion modes and preserves the default for older scenes", () => {
    assert.deepEqual(MOTIONS, [
      "drift",
      "wave",
      "orbit",
      "pulse",
      "ripple",
      "spiral",
      "rain",
      "bloom",
    ]);
    for (const motion of MOTIONS) {
      const scene = normalizeScene({ effect: { motion } });
      assert.equal(scene.effect.motion, motion);
    }
    expectInvalid(() => normalizeScene({ effect: { motion: "spin" } }));
    // Scenes saved before motion modes existed simply default to drift.
    const legacy = normalizeScene({ effect: { count: 1200 } });
    assert.equal(legacy.effect.motion, "drift");
    assert.equal(legacy.effect.shape, "dot");
  });

  it("validates particle shapes and defaults older scenes to dots", () => {
    assert.deepEqual(SHAPES, ["dot", "square", "diamond", "star"]);
    for (const shape of SHAPES) {
      const scene = normalizeScene({ effect: { shape } });
      assert.equal(scene.effect.shape, shape);
    }
    expectInvalid(() => normalizeScene({ effect: { shape: "triangle" } }));
    const legacy = normalizeScene({ effect: { motion: "wave" } });
    assert.equal(legacy.effect.shape, "dot");
  });

  it("accepts a custom font only when it carries a valid font id", () => {
    assert.deepEqual(FONTS, ["serif", "sans", "mono", "custom"]);
    const custom = normalizeScene({
      source: { kind: "text", text: "Custom", font: "custom", fontId: "ft_0123456789ab" },
    });
    assert.deepEqual(custom.source, {
      kind: "text",
      text: "Custom",
      font: "custom",
      fontId: "ft_0123456789ab",
    });
    expectInvalid(() => normalizeScene({ source: { kind: "text", text: "x", font: "custom" } }));
    expectInvalid(() =>
      normalizeScene({ source: { kind: "text", text: "x", font: "custom", fontId: "ft_bad" } }),
    );
    expectInvalid(() =>
      normalizeScene({
        source: { kind: "text", text: "x", font: "serif", fontId: "ft_0123456789ab" },
      }),
    );

    const customScene = mergeScene(createDefaultScene(), {
      source: { kind: "text", text: "Custom", font: "custom", fontId: "ft_0123456789ab" },
    });
    // Switching back to a built-in font drops the stale custom id.
    const builtinScene = mergeScene(customScene, { source: { font: "mono", text: "Mono" } });
    assert.deepEqual(builtinScene.source, { kind: "text", text: "Mono", font: "mono" });
    // Editing only the words keeps the selected custom font.
    const wordsOnly = mergeScene(customScene, { source: { text: "New words" } });
    assert.equal(wordsOnly.source.font, "custom");
    assert.equal(wordsOnly.source.fontId, "ft_0123456789ab");
  });

  it("extracts only scene fields from a decorated API record", () => {
    const base = createDefaultScene();
    const record = {
      ...base,
      id: "sc_0123456789ab",
      createdAt: "2026-01-01T00:00:00.000Z",
      embedUrl: "http://127.0.0.1:4317/embed/sc_0123456789ab",
    };
    assert.deepEqual(extractSceneDefinition(record), base);
  });
});

describe("deterministic randomness and sampling helpers", () => {
  it("produces the same random sequence for the same seed", () => {
    const first = createRng(12345);
    const second = createRng(12345);
    const third = createRng(54321);
    const left = Array.from({ length: 12 }, first);
    const right = Array.from({ length: 12 }, second);
    const other = Array.from({ length: 12 }, third);
    assert.deepEqual(left, right);
    assert.notDeepEqual(left, other);
    assert.notEqual(hashSeed(123, "sample"), hashSeed(123, "motion"));
  });

  it("shuffles in place deterministically", () => {
    const one = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const two = one.slice();
    shuffleInPlace(one, createRng("same"));
    shuffleInPlace(two, createRng("same"));
    assert.deepEqual(one, two);
    assert.deepEqual(one.slice().sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("selects distinct candidates deterministically and caps at candidates.length", () => {
    const candidates = Array.from({ length: 30 }, (_, index) => ({ id: index }));
    const first = selectCandidates(candidates, 12, createRng("pick"));
    const second = selectCandidates(candidates, 12, createRng("pick"));
    assert.deepEqual(first, second);
    assert.equal(first.length, 12);
    assert.equal(new Set(first.map((item) => item.id)).size, 12);
    assert.ok(first.every((item) => item.id >= 0 && item.id < 30));
    assert.equal(selectCandidates(candidates, 100, createRng("pick")).length, 30);
    assert.equal(selectCandidates(candidates, 0, createRng("pick")).length, 0);
    assert.throws(() => selectCandidates(candidates, -1, createRng(1)));
  });

  it("keeps the sample canvas within a sane work budget", () => {
    const standard = getSampleDimensions(1200, 600);
    assert.equal(standard.width, 640);
    assert.equal(standard.height, 320);
    const large = getSampleDimensions(1920, 1080);
    assert.ok(large.width <= 640);
    assert.ok(large.height <= 640);
    assert.ok(large.width * large.height <= 220_000);
    const small = getSampleDimensions(320, 240);
    assert.deepEqual(small, { width: 320, height: 240 });
  });
});

describe("colour palettes", () => {
  it("parses, mixes, and projects gradient colours", () => {
    assert.deepEqual(hexToRgb("#c6ff5e"), [198, 255, 94]);
    assert.deepEqual(mixRgb([0, 0, 0], [255, 100, 50], 0.5), [128, 50, 25]);
    assert.equal(gradientPosition(0, 50, 100, 100, 0), 0);
    assert.equal(gradientPosition(100, 50, 100, 100, 0), 1);
    assert.equal(gradientPosition(50, 0, 100, 100, 90), 0);
    assert.equal(gradientPosition(50, 100, 100, 100, 90), 1);
    assert.throws(() => hexToRgb("red"));
  });

  it("supports gradient, solid, and original-image colour modes", () => {
    const sample = {
      hasOriginalColors: true,
      points: [
        { x: 0, y: 300, color: [10, 20, 30] },
        { x: 1200, y: 300, color: [200, 100, 50] },
      ],
    };
    const gradientScene = mergeScene(createDefaultScene(), { colors: { angle: 0 } });
    const gradient = buildParticlePalette(gradientScene, sample);
    assert.deepEqual(gradient[0], hexToRgb(gradientScene.colors.from));
    assert.deepEqual(gradient[1], hexToRgb(gradientScene.colors.to));

    const solidScene = mergeScene(gradientScene, { colors: { mode: "solid", color: "#ff0000" } });
    assert.deepEqual(buildParticlePalette(solidScene, sample), [
      [255, 0, 0],
      [255, 0, 0],
    ]);

    const originalScene = mergeScene(gradientScene, { colors: { mode: "original" } });
    assert.deepEqual(buildParticlePalette(originalScene, sample), [
      [10, 20, 30],
      [200, 100, 50],
    ]);

    const textSample = { ...sample, hasOriginalColors: false };
    assert.deepEqual(buildParticlePalette(originalScene, textSample), gradient);
  });
});

describe("particle effect", () => {
  const sample = {
    hasOriginalColors: false,
    points: [
      { x: 100, y: 100, color: [255, 255, 255], alpha: 1 },
      { x: 200, y: 100, color: [255, 255, 255], alpha: 1 },
      { x: 100, y: 200, color: [255, 255, 255], alpha: 0.5 },
      { x: 200, y: 200, color: [255, 255, 255], alpha: 0.8 },
    ],
  };

  function recordingContext() {
    const arcs = [];
    return {
      arcs,
      fillStyle: "",
      globalAlpha: 1,
      beginPath() {},
      fill() {},
      arc(x, y, radius, start, end) {
        arcs.push({
          x,
          y,
          radius,
          fillStyle: this.fillStyle,
          alpha: this.globalAlpha,
          start,
          end,
        });
      },
    };
  }

  it("draws nothing at time zero, then draws halos and cores for every particle", () => {
    const effect = createEffect(createDefaultScene(), sample);
    assert.equal(effect.particleCount, 4);
    const context = recordingContext();
    effect.render(context, 0);
    assert.equal(context.arcs.length, 0);
    effect.render(context, 2);
    assert.equal(context.arcs.length, 8);
    assert.ok(context.arcs.every((arc) => Number.isFinite(arc.x) && Number.isFinite(arc.y)));
    assert.ok(context.arcs.every((arc) => arc.radius > 0));
    assert.ok(context.arcs.every((arc) => arc.alpha > 0 && arc.alpha <= 1));
  });

  it("is deterministic across repeated renders and respects glow and colour updates", () => {
    const scene = createDefaultScene();
    const effect = createEffect(scene, sample);
    const first = recordingContext();
    const second = recordingContext();
    effect.render(first, 2.5);
    effect.render(second, 2.5);
    assert.deepEqual(first.arcs, second.arcs);

    effect.update(
      mergeScene(scene, {
        effect: { glow: 0, chaos: 0 },
        colors: { mode: "solid", color: "#ff0000" },
      }),
    );
    const updated = recordingContext();
    effect.render(updated, 2.5);
    assert.equal(updated.arcs.length, 4);
    assert.ok(updated.arcs.every((arc) => arc.fillStyle === "rgb(255,0,0)"));
  });

  it("animates every motion mode with finite, distinct movement", () => {
    const snapshots = new Map();
    for (const motion of MOTIONS) {
      const scene = normalizeScene({ effect: { motion, chaos: 0.8 } });
      const effect = createEffect(scene, sample);
      const context = recordingContext();
      effect.render(context, 2.5);
      assert.equal(context.arcs.length, 8, motion);
      assert.ok(
        context.arcs.every((arc) => Number.isFinite(arc.x) && Number.isFinite(arc.y)),
        motion,
      );
      snapshots.set(motion, context.arcs.map((arc) => [arc.x, arc.y]));
    }
    for (const [index, motion] of MOTIONS.entries()) {
      for (const other of MOTIONS.slice(index + 1)) {
        assert.notDeepEqual(snapshots.get(motion), snapshots.get(other), `${motion} vs ${other}`);
      }
    }
    // The same scene and time always produce the same positions.
    const repeat = createEffect(normalizeScene({ effect: { motion: "ripple", chaos: 0.8 } }), sample);
    const repeatContext = recordingContext();
    repeat.render(repeatContext, 2.5);
    assert.deepEqual(
      repeatContext.arcs.map((arc) => [arc.x, arc.y]),
      snapshots.get("ripple"),
    );
  });

  it("keeps motion still when chaos is zero", () => {
    for (const motion of MOTIONS) {
      const effect = createEffect(normalizeScene({ effect: { motion, chaos: 0 } }), sample);
      const first = recordingContext();
      const second = recordingContext();
      effect.render(first, 2);
      effect.render(second, 3.2);
      assert.deepEqual(
        first.arcs.map((arc) => [arc.x, arc.y]),
        second.arcs.map((arc) => [arc.x, arc.y]),
        motion,
      );
    }
  });
});

describe("sample animation gallery", () => {
  it("offers sixteen valid, editable scenes covering every motion", () => {
    assert.equal(SAMPLE_ANIMATIONS.length, 16);
    assert.equal(new Set(SAMPLE_ANIMATIONS.map((sample) => sample.id)).size, 16);
    assert.equal(new Set(SAMPLE_ANIMATIONS.map((sample) => sample.scene.title)).size, 16);
    for (const motion of MOTIONS) {
      assert.ok(
        SAMPLE_ANIMATIONS.some((sample) => sample.scene.effect.motion === motion),
        motion,
      );
    }
    for (const sample of SAMPLE_ANIMATIONS) {
      assert.ok(sample.name && sample.description);
      const scene = normalizeScene(sample.scene);
      assert.equal(scene.source.kind, "text");
      assert.equal(scene.canvas.width, 1200);
      assert.equal(scene.canvas.height, 600);
      assert.ok(scene.effect.count >= 3000);
      // Loading a sample produces a fresh object; edits never touch the gallery copy.
      const edited = mergeScene(scene, {
        source: { kind: "text", text: "我的动画", font: "serif" },
        effect: { motion: "wave", speed: 1.1 },
        colors: { from: "#112233" },
      });
      assert.equal(edited.source.text, "我的动画");
      assert.equal(edited.effect.motion, "wave");
      assert.notEqual(edited.colors.from, scene.colors.from);
      assert.notEqual(sample.scene.source.text, "我的动画");
    }
  });
});

describe("embedded browser bundle", () => {
  it("exposes the server-free mount API from the built ES module", async () => {
    const embedded = await import("../sdk/embed/mote-embed.esm.js");
    assert.equal(embedded.version, "0.2.0");
    assert.equal(typeof embedded.mount, "function");
    assert.equal(typeof embedded.createDefaultScene, "function");
    assert.equal(typeof embedded.normalizeScene, "function");
    const scene = embedded.createDefaultScene();
    assert.equal(scene.effect.type, "particles");
    assert.equal(scene.effect.motion, "drift");
    const custom = embedded.normalizeScene({
      effect: { motion: "orbit" },
      source: { kind: "text", text: "Orbit", font: "custom", fontId: "ft_0123456789ab" },
    });
    assert.equal(custom.effect.motion, "orbit");
    assert.equal(custom.source.fontId, "ft_0123456789ab");
  });
});
