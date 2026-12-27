/**
 * Effect registry. Adding an effect means adding a module here; neither the
 * server routes nor the studio need to know how that effect draws.
 */

import { createParticleEffect } from "./particles.js";

const EFFECT_FACTORIES = new Map([["particles", createParticleEffect]]);

export function createEffect(scene, sample) {
  const factory = EFFECT_FACTORIES.get(scene.effect.type);
  if (!factory) {
    const error = new Error(`未知效果：${scene.effect.type}`);
    error.code = "UNSUPPORTED_EFFECT";
    throw error;
  }
  return factory(scene, sample);
}

export function availableEffects() {
  return Array.from(EFFECT_FACTORIES.keys());
}
