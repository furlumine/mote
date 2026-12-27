/**
 * Particle effect.
 *
 * Each particle owns a fixed target point sampled from the source. Its visible
 * position is that target plus a motion chosen by `effect.motion` (slow drift,
 * travelling wave, orbit, radial pulse, concentric ripple, spiral, rain or
 * bloom), and its core is drawn with the shape chosen by `effect.shape`. The
 * silhouette stays readable while every particle still has its own path.
 */

import { createRng, hashSeed } from "../random.js";
import { buildParticlePalette } from "../palettes.js";

const TAU = Math.PI * 2;
const INTRO_SECONDS = 1.25;
const DIAMOND_POINTS = Object.freeze([
  [0, -1.25],
  [1, 0],
  [0, 1.25],
  [-1, 0],
]);
const STAR_POINTS = Object.freeze(
  Array.from({ length: 8 }, (_, index) => {
    const angle = -Math.PI / 2 + (index * Math.PI) / 4;
    const radius = index % 2 === 0 ? 1.65 : 0.5;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  }),
);

function drawPolygon(ctx, points, x, y, radius) {
  ctx.beginPath();
  for (let index = 0; index < points.length; index += 1) {
    const px = x + points[index][0] * radius;
    const py = y + points[index][1] * radius;
    if (index === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

export function createParticleEffect(scene, sample) {
  const width = scene.canvas.width;
  const height = scene.canvas.height;
  const points = sample.points;
  const rng = createRng(hashSeed(scene.seed, "motion"));
  const particleCount = points.length;

  let config = { ...scene.effect };
  let colorScene = scene;

  const particles = points.map((point) => {
    const phase = Array.from({ length: 6 }, () => rng() * TAU);
    const angle = rng() * TAU;
    const startDistance = (0.35 + rng() * 0.85) * Math.hypot(width, height) * 0.42;
    return {
      x: point.x,
      y: point.y,
      sourceAlpha: point.alpha,
      startX: width / 2 + Math.cos(angle) * startDistance,
      startY: height / 2 + Math.sin(angle) * startDistance * 0.72,
      phase,
      rate: 0.72 + rng() * 0.7,
      wander: 0.55 + rng() * 0.85,
      sizeJitter: 0.72 + rng() * 0.58,
      alphaJitter: 0.8 + rng() * 0.2,
      twinkleRate: 0.55 + rng() * 1.1,
      twinklePhase: rng() * TAU,
      css: "rgb(255,255,255)",
    };
  });

  const xs = new Float32Array(particleCount);
  const ys = new Float32Array(particleCount);
  const alphas = new Float32Array(particleCount);

  function recolour(nextScene) {
    colorScene = nextScene;
    const palette = buildParticlePalette(nextScene, sample, nextScene.colors);
    for (let i = 0; i < particleCount; i += 1) {
      const rgb = palette[i];
      particles[i].css = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
    }
  }

  recolour(scene);

  return {
    type: "particles",
    particleCount,

    update(nextScene) {
      config = { ...nextScene.effect };
      recolour(nextScene);
    },

    render(ctx, time) {
      if (particleCount === 0) return;
      const introProgress = clamp01(time / INTRO_SECONDS);
      if (introProgress <= 0) return;
      const intro = 1 - Math.pow(1 - introProgress, 3);
      const motionTime = time * config.speed;
      const amplitude = Math.min(width, height) * 0.026 * config.chaos;
      const glow = config.glow;
      const motion = config.motion || "drift";
      const shape = config.shape || "dot";
      const centerX = width / 2;
      const centerY = height / 2;
      const pulseAmount = config.chaos * 0.06;
      const rippleLength = Math.max(1, Math.min(width, height) * 0.085);

      for (let i = 0; i < particleCount; i += 1) {
        const particle = particles[i];
        const t = motionTime * particle.rate;
        const p = particle.phase;
        let offsetX;
        let offsetY;
        let alphaScale = 1;

        if (motion === "wave") {
          const wavePhase =
            (particle.x / width) * TAU * 1.25 - motionTime * 1.15 + p[0] * 0.12;
          offsetX = Math.cos(wavePhase * 0.5 + p[2]) * amplitude * 0.28 * particle.wander;
          offsetY = Math.sin(wavePhase) * amplitude * 1.3 * particle.wander;
        } else if (motion === "orbit") {
          const orbitAngle = p[0] + t * (0.62 + particle.rate * 0.28);
          const orbitRadius = amplitude * 1.45 * particle.wander;
          offsetX = Math.cos(orbitAngle) * orbitRadius;
          offsetY = Math.sin(orbitAngle) * orbitRadius * 0.72;
        } else if (motion === "pulse") {
          const breath = Math.sin(motionTime * 1.05) * pulseAmount;
          offsetX =
            (particle.x - centerX) * breath + Math.sin(t * 0.6 + p[0]) * amplitude * 0.16 * particle.wander;
          offsetY =
            (particle.y - centerY) * breath + Math.cos(t * 0.55 + p[1]) * amplitude * 0.16 * particle.wander;
        } else if (motion === "ripple") {
          const radialX = particle.x - centerX;
          const radialY = particle.y - centerY;
          const distance = Math.hypot(radialX, radialY) || 1;
          const ripple =
            Math.sin(distance / rippleLength - motionTime * 1.8 + p[0] * 0.08) *
            amplitude *
            1.25 *
            particle.wander;
          offsetX = (radialX / distance) * ripple;
          offsetY = (radialY / distance) * ripple;
        } else if (motion === "spiral") {
          // The whole silhouette turns around the canvas centre. The turn is
          // scaled by chaos so a calm scene (chaos 0) stays perfectly still.
          const swirlAmount = Math.min(1, config.chaos);
          const swirlAngle =
            motionTime * 0.62 * swirlAmount + p[0] * 0.02 * swirlAmount;
          const dx = particle.x - centerX;
          const dy = particle.y - centerY;
          const cos = Math.cos(swirlAngle);
          const sin = Math.sin(swirlAngle);
          offsetX = dx * cos - dy * sin - dx;
          offsetY = dx * sin + dy * cos - dy;
          offsetX += Math.sin(t * 0.7 + p[1]) * amplitude * 0.22 * particle.wander;
          offsetY += Math.cos(t * 0.65 + p[2]) * amplitude * 0.22 * particle.wander;
        } else if (motion === "rain") {
          // Particles fall down the canvas, fade, then re-enter at their source.
          const rainAmount = Math.min(1, config.chaos);
          const fallPhase = (((t * 0.42 + p[0] / TAU) % 1) + 1) % 1;
          offsetY = fallPhase * height * 0.55 * rainAmount;
          offsetX = Math.sin(t * 1.1 + p[1]) * amplitude * 0.35 * particle.wander;
          alphaScale = 1 - fallPhase * 0.7 * rainAmount;
        } else if (motion === "bloom") {
          // Petals open and close: particles push outward along their radius
          // with a small tangential twist.
          const radialX = particle.x - centerX;
          const radialY = particle.y - centerY;
          const distance = Math.hypot(radialX, radialY) || 1;
          const opening = 0.5 + 0.5 * Math.sin(t * 0.7 + p[0]);
          const push = amplitude * 2.2 * opening * particle.wander;
          const twist = Math.sin(t * 0.5 + p[1]) * amplitude * 0.35;
          offsetX = (radialX / distance) * push - (radialY / distance) * twist;
          offsetY = (radialY / distance) * push + (radialX / distance) * twist;
        } else {
          const wobbleX =
            Math.sin(t * 0.85 + p[0]) +
            Math.sin(t * 1.67 + p[1]) * 0.5 +
            Math.sin(t * 0.43 + p[2]) * 0.35;
          const wobbleY =
            Math.cos(t * 0.78 + p[3]) +
            Math.sin(t * 1.51 + p[4]) * 0.5 +
            Math.cos(t * 0.39 + p[5]) * 0.35;
          offsetX = wobbleX * amplitude * particle.wander;
          offsetY = wobbleY * amplitude * particle.wander;
        }

        let x = particle.x + offsetX;
        let y = particle.y + offsetY;
        if (introProgress < 1) {
          x = particle.startX + (x - particle.startX) * intro;
          y = particle.startY + (y - particle.startY) * intro;
        }
        const twinkle =
          0.78 +
          0.22 *
            Math.sin(time * (0.35 + particle.twinkleRate * 0.55) + particle.twinklePhase);
        xs[i] = x;
        ys[i] = y;
        alphas[i] = clamp01(
          intro * particle.sourceAlpha * particle.alphaJitter * twinkle * alphaScale,
        );
      }

      // Soft coloured halo. It is deliberately subtle so it does not blur the silhouette.
      if (glow > 0.005) {
        for (let i = 0; i < particleCount; i += 1) {
          const particle = particles[i];
          const radius = Math.max(0.55, config.size * particle.sizeJitter);
          ctx.globalAlpha = clamp01(alphas[i] * glow * 0.2);
          ctx.fillStyle = particle.css;
          ctx.beginPath();
          ctx.arc(xs[i], ys[i], radius * 3.25, 0, TAU);
          ctx.fill();
        }
      }

      // Crisp cores.
      for (let i = 0; i < particleCount; i += 1) {
        const particle = particles[i];
        const radius = Math.max(0.4, config.size * particle.sizeJitter);
        ctx.globalAlpha = clamp01(alphas[i]);
        ctx.fillStyle = particle.css;
        if (shape === "square") {
          ctx.fillRect(xs[i] - radius, ys[i] - radius, radius * 2, radius * 2);
        } else if (shape === "diamond") {
          drawPolygon(ctx, DIAMOND_POINTS, xs[i], ys[i], radius);
        } else if (shape === "star") {
          drawPolygon(ctx, STAR_POINTS, xs[i], ys[i], radius);
        } else {
          ctx.beginPath();
          ctx.arc(xs[i], ys[i], radius, 0, TAU);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    },

    dispose() {},
  };
}
