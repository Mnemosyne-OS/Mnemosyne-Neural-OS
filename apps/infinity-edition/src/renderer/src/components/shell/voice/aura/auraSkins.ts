// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * auraSkins — the looks the light behind the orb can take, and the one
 * factory that hands them out.
 *
 *  - neural    her neural map firing outward (auraNeural.ts)
 *  - spectrum  « Résonance »: a circular equaliser of her real spectrum, a
 *              shockwave on every syllable, a ring of dots that answers it
 *  - vortex    a galaxy pouring into the orb, thrown outward by her voice
 *  - warp      « Hyperespace »: star streaks that jump to light speed when
 *              she talks, and rush INTO her while she listens
 *  - corona    a solar corona: flames that rise with her voice, and a flare
 *              arching off the surface on stressed syllables
 *  - particles a cloud of points around her: pushed out by her voice, a wave
 *              on each syllable, flowing into her while she listens
 *
 * Each painter owns fixed-size pools (nothing grows with what she says) and
 * clears its own canvas — except the vortex, which FADES it to leave trails.
 *
 * @module shell/voice/aura/auraSkins
 */
import type { OrbAuraId } from '../orbFaceConfig';
import {
  CORE, CYAN, PINK, VIOLET, TWO_PI, bandAt, clamp01, clearScene, drawGlow, ease, mix, paintCoreGlow, rgba, seeded,
  type AuraPainter, type AuraScene,
} from './auraKit';
import { createNeuralAura } from './auraNeural';
import type { ShapeConfig } from '../../../canvas/neuralShapeCloud';

// ── Résonance — circular spectrum ───────────────────────────────────────────

const BARS = 96;
const RING_DOTS = 64;

interface Ring { alive: boolean; rad: number; str: number }

function createSpectrumAura(): AuraPainter {
  const heights = new Float32Array(BARS);
  const rings: Ring[] = Array.from({ length: 8 }, () => ({ alive: false, rad: 0, str: 0 }));
  let spin = 0;

  const targetOf = (s: AuraScene, k: number): number => {
    const pos = k / BARS;
    const side = pos <= 0.5 ? pos : 1 - pos;
    switch (s.phase) {
      case 'speaking':
        return bandAt(s.bands, pos) * 1.05 + s.level * 0.22 * (0.5 + 0.5 * Math.sin(s.t * 9 + k * 0.7)) + s.onset * 0.12;
      case 'listening':
        return 0.1 + 0.1 * (0.5 + 0.5 * Math.sin(s.t * 5 - side * 22));
      case 'thinking': {
        const a = -Math.PI / 2 + pos * TWO_PI;
        const head = s.t * 2.6;
        return 0.05 + 0.6 * Math.max(0, Math.cos(a - head)) ** 10 + 0.6 * Math.max(0, Math.cos(a - head - Math.PI)) ** 10;
      }
      case 'loading':
        return 0.04 + 0.03 * Math.sin(s.t * 1.2 + k * 0.2);
      default:
        return 0.05 + 0.04 * (0.5 + 0.5 * Math.sin(s.t * 1.4 + k * 0.33));
    }
  };

  /** Each bar eases toward its target: fast on the way up, slow on the way down. */
  const easeBars = (s: AuraScene) => {
    for (let k = 0; k < BARS; k++) {
      const cur = heights[k] ?? 0;
      const tgt = clamp01(targetOf(s, k));
      heights[k] = cur + (tgt - cur) * ease(tgt > cur ? 26 : 8, s.dt);
    }
  };

  // The envelope through the tips, filled with light that fades outward.
  const paintEnvelope = (ctx: CanvasRenderingContext2D, s: AuraScene, r0: number, span: number) => {
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createRadialGradient(s.cx, s.cy, r0 * 0.96, s.cx, s.cy, r0 + span * 1.05);
    grad.addColorStop(0, rgba(s.color, 0.32 + s.level * 0.4));
    grad.addColorStop(0.45, rgba(s.color, 0.12 + s.level * 0.12));
    grad.addColorStop(1, rgba(s.color, 0));
    ctx.fillStyle = grad;
    ctx.globalAlpha = 1;
    ctx.beginPath();
    for (let k = 0; k <= BARS; k++) {
      const kk = k % BARS, kn = (k + 1) % BARS;
      const a1 = -Math.PI / 2 + (kk / BARS) * TWO_PI, a2 = -Math.PI / 2 + (kn / BARS) * TWO_PI;
      const r1 = r0 + (heights[kk] ?? 0) * span, r2 = r0 + (heights[kn] ?? 0) * span;
      const x1 = s.cx + Math.cos(a1) * r1, y1 = s.cy + Math.sin(a1) * r1;
      const mx = (x1 + s.cx + Math.cos(a2) * r2) / 2, my = (y1 + s.cy + Math.sin(a2) * r2) / 2;
      if (k === 0) ctx.moveTo(mx, my); else ctx.quadraticCurveTo(x1, y1, mx, my);
    }
    ctx.closePath();
    ctx.fill();
  };

  // The bars themselves: two brightness buckets, one stroke each.
  const paintBars = (ctx: CanvasRenderingContext2D, s: AuraScene, r0: number, span: number) => {
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(1, ((TWO_PI * r0) / BARS) * 0.42);
    for (let b = 0; b < 2; b++) {
      ctx.strokeStyle = b === 0 ? s.color : mix(s.color, CORE, 0.45);
      ctx.globalAlpha = b === 0 ? 0.55 : 0.92;
      ctx.beginPath();
      for (let k = 0; k < BARS; k++) {
        const h = heights[k] ?? 0;
        if ((h >= 0.3 ? 1 : 0) !== b) continue;
        const a = -Math.PI / 2 + (k / BARS) * TWO_PI;
        const c = Math.cos(a), sn = Math.sin(a);
        ctx.moveTo(s.cx + c * r0, s.cy + sn * r0);
        ctx.lineTo(s.cx + c * (r0 + h * span), s.cy + sn * (r0 + h * span));
      }
      ctx.stroke();
    }
    for (let k = 0; k < BARS; k++) {
      const h = heights[k] ?? 0;
      if (h < 0.28) continue;
      const a = -Math.PI / 2 + (k / BARS) * TWO_PI;
      const tip = r0 + h * span;
      drawGlow(ctx, k % 3 === 0 ? CYAN : CORE, s.cx + Math.cos(a) * tip, s.cy + Math.sin(a) * tip, 6 + 26 * h, h * 0.8);
    }
  };

  // Shockwaves: one per syllable attack, two hues offset.
  const paintShockwaves = (ctx: CanvasRenderingContext2D, s: AuraScene, r0: number, span: number) => {
    if (s.onsetFired && s.phase === 'speaking') {
      const w = rings.find(x => !x.alive) ?? rings[0];
      if (w) { w.alive = true; w.rad = r0 + span * 0.25; w.str = 0.6 + 0.4 * s.level; }
    }
    for (const w of rings) {
      if (!w.alive) continue;
      w.rad += s.dt * s.r * 3.4;
      w.str *= Math.exp(-s.dt * 2.2);
      if (w.str < 0.03) { w.alive = false; continue; }
      ctx.globalAlpha = w.str * 0.55;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 1 + 3 * w.str;
      ctx.beginPath(); ctx.arc(s.cx, s.cy, w.rad, 0, TWO_PI); ctx.stroke();
      ctx.globalAlpha = w.str * 0.3;
      ctx.strokeStyle = CYAN;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(s.cx, s.cy, w.rad * 1.06, 0, TWO_PI); ctx.stroke();
    }
  };

  // The orbit: a ring of dots that brightens where the spectrum is loud.
  const paintOrbit = (ctx: CanvasRenderingContext2D, s: AuraScene) => {
    spin += s.dt * (s.phase === 'thinking' ? 0.9 : 0.12 + s.level * 0.5);
    const ringR = s.r * 2.85 * (1 + s.level * 0.06);
    ctx.fillStyle = s.color;
    for (let b = 0; b < 2; b++) {
      ctx.globalAlpha = b === 0 ? 0.25 : 0.7;
      ctx.beginPath();
      for (let i = 0; i < RING_DOTS; i++) {
        const pos = i / RING_DOTS;
        const h = heights[Math.floor(pos * BARS)] ?? 0;
        if ((h > 0.25 ? 1 : 0) !== b) continue;
        const a = -Math.PI / 2 + pos * TWO_PI + spin;
        const x = s.cx + Math.cos(a) * ringR, y = s.cy + Math.sin(a) * ringR;
        const rad = 1.1 + h * 2.4;
        ctx.moveTo(x + rad, y);
        ctx.arc(x, y, rad, 0, TWO_PI);
      }
      ctx.fill();
    }
  };

  return {
    paint(ctx, s) {
      clearScene(ctx, s);
      paintCoreGlow(ctx, s);
      const r0 = s.r * 1.14;
      const span = s.r * 1.4;
      easeBars(s);
      paintEnvelope(ctx, s, r0, span);
      paintBars(ctx, s, r0, span);
      paintShockwaves(ctx, s, r0, span);
      paintOrbit(ctx, s);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    },
  };
}

// ── Vortex — a galaxy pouring into the orb ──────────────────────────────────

const VORTEX_PARTICLES = 820;
const ARMS = 3;
const TWIST = 2.3;

interface Star { u: number; jitter: number; spd: number; size: number; arm: number; big: boolean }

function createVortexAura(seed = 11): AuraPainter {
  const rnd = seeded(seed);
  const stars: Star[] = Array.from({ length: VORTEX_PARTICLES }, (_, i) => ({
    u: rnd(), jitter: (rnd() - 0.5) * 0.9, spd: 0.6 + rnd() * 0.8, size: rnd(), arm: i % ARMS, big: i % 26 === 0,
  }));
  let rot = 0;
  let primed = false;

  // Trails: fade what is there instead of clearing it. Static light drawn
  // each frame is scaled by the same fade, or it would pile up to white.
  const fadeTrails = (ctx: CanvasRenderingContext2D, s: AuraScene) => {
    const fade = primed ? ease(s.phase === 'speaking' ? 9 : 14, s.dt) : 1;
    primed = true;
    ctx.globalCompositeOperation = 'destination-out';
    ctx.globalAlpha = 1;
    ctx.fillStyle = `rgba(0,0,0,${fade.toFixed(3)})`;
    ctx.fillRect(0, 0, s.w, s.h);
    paintCoreGlow(ctx, s, Math.min(1, fade * 2.5));
  };

  /** How fast the stars pour into her, per phase. */
  const inflowOf = (s: AuraScene): number => s.phase === 'listening' ? 0.16
    : s.phase === 'thinking' ? 0.09
    : s.phase === 'speaking' ? 0.05 + s.level * 0.12
    : s.phase === 'loading' ? 0.02 : 0.035;

  const paintStars = (ctx: CanvasRenderingContext2D, s: AuraScene, blast: number, hues: string[]) => {
    for (let h = 0; h < 3; h++) {
      ctx.fillStyle = hues[h] ?? CORE;
      for (let band = 0; band < 2; band++) {
        ctx.globalAlpha = Math.min(1, (band === 0 ? 0.5 : 1) * (0.8 + 0.5 * s.level));
        for (const p of stars) {
          // Inner third glows white-hot, middle takes the state colour, the rim violet.
          const hue = p.u < 0.28 ? 0 : p.u < 0.68 ? 1 : 2;
          if (hue !== h || (p.size > 0.55 ? 1 : 0) !== band) continue;
          const rr = s.r * (1.12 + p.u * 2.5) * (1 + blast * 0.22 * (1 - p.u * 0.5) + s.level * 0.08);
          const a = p.arm * (TWO_PI / ARMS) + TWIST * Math.log(rr / s.r) + p.jitter + rot;
          const sz = 1.2 + p.size * 2 + s.level * 0.9;
          ctx.fillRect(s.cx + Math.cos(a) * rr - sz / 2, s.cy + Math.sin(a) * rr * 0.9 - sz / 2, sz, sz);
        }
      }
    }
  };

  const paintBigStars = (ctx: CanvasRenderingContext2D, s: AuraScene, blast: number) => {
    for (const p of stars) {
      if (!p.big) continue;
      const rr = s.r * (1.12 + p.u * 2.5) * (1 + blast * 0.22);
      const a = p.arm * (TWO_PI / ARMS) + TWIST * Math.log(rr / s.r) + p.jitter + rot;
      drawGlow(ctx, p.u < 0.4 ? CORE : PINK, s.cx + Math.cos(a) * rr, s.cy + Math.sin(a) * rr * 0.9, 10 + 10 * s.level, 0.55);
    }
  };

  /** Moves every star inward; one that reaches her is born again on the rim. */
  const pourStars = (s: AuraScene, inflow: number) => {
    for (const p of stars) {
      p.u -= s.dt * inflow * (0.6 + p.spd);
      if (p.u < 0) { p.u = 1 + rnd() * 0.05; p.jitter = (rnd() - 0.5) * 0.9; p.spd = 0.6 + rnd() * 0.8; }
    }
  };

  return {
    paint(ctx, s) {
      fadeTrails(ctx, s);
      const inflow = inflowOf(s);
      rot += s.dt * (s.phase === 'thinking' ? 1.3 : 0.25 + (s.phase === 'speaking' ? s.level * 0.7 : 0) + (s.phase === 'listening' ? 0.2 : 0));
      const blast = s.phase === 'speaking' ? s.onset * (0.4 + s.level) : 0;
      const hues = [CORE, s.color, VIOLET];

      ctx.globalCompositeOperation = 'lighter';
      paintStars(ctx, s, blast, hues);
      paintBigStars(ctx, s, blast);
      pourStars(s, inflow);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    },
  };
}

// ── Hyperespace — star streaks ──────────────────────────────────────────────

const WARP_STARS = 230;
const RAYS = 14;

interface Streak { a: number; d: number; sp: number; hue: number }

function createWarpAura(seed = 23): AuraPainter {
  const rnd = seeded(seed);
  const streaks: Streak[] = Array.from({ length: WARP_STARS }, () => ({ a: rnd() * TWO_PI, d: 1.05 + rnd() * 6, sp: 0.35 + rnd() * 0.65, hue: Math.floor(rnd() * 3) }));
  const rings: Ring[] = Array.from({ length: 4 }, () => ({ alive: false, rad: 0, str: 0 }));

  /** The streaks' speed per phase, in orb radii per second (negative: into her). */
  const baseOf = (s: AuraScene): number => s.phase === 'speaking' ? 0.4 + s.level * 5.5 + s.onset * 2.5
    : s.phase === 'listening' ? -0.9
    : s.phase === 'thinking' ? 1.1
    : s.phase === 'loading' ? 0.1
    : s.phase === 'greeting' ? 0.35 : 0.25;

  // God rays first, under the streaks.
  const paintRays = (ctx: CanvasRenderingContext2D, s: AuraScene, far: number) => {
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = s.color;
    ctx.lineCap = 'round';
    for (let i = 0; i < RAYS; i++) {
      const a = (i / RAYS) * TWO_PI + s.t * 0.05;
      ctx.globalAlpha = 0.025 + 0.1 * s.level * (0.5 + 0.5 * Math.sin(s.t * 3 + i * 1.7));
      ctx.lineWidth = s.r * 0.09;
      ctx.beginPath();
      ctx.moveTo(s.cx + Math.cos(a) * s.r * 1.05, s.cy + Math.sin(a) * s.r * 1.05);
      ctx.lineTo(s.cx + Math.cos(a) * s.r * far, s.cy + Math.sin(a) * s.r * far);
      ctx.stroke();
    }
  };

  /** Moves every streak; one past the edge is born again near her, one that reached her far out. */
  const moveStreaks = (s: AuraScene, base: number, swirl: number, far: number) => {
    for (const st of streaks) {
      const v = base * st.sp;
      st.d += v * s.dt * (0.35 + 0.5 * st.d);
      st.a += swirl * s.dt / Math.max(1, st.d);
      if (v >= 0 && st.d > far) { st.d = 1.05 + rnd() * 0.4; st.a = rnd() * TWO_PI; }
      if (v < 0 && st.d < 1.02) { st.d = far * (0.6 + 0.4 * rnd()); st.a = rnd() * TWO_PI; }
    }
  };

  const paintStreaks = (ctx: CanvasRenderingContext2D, s: AuraScene, base: number) => {
    const hues = [CORE, CYAN, s.color];
    for (let h = 0; h < 3; h++) {
      ctx.strokeStyle = hues[h] ?? CORE;
      for (let band = 0; band < 3; band++) {
        ctx.globalAlpha = [0.3, 0.6, 0.95][band] ?? 0.5;
        ctx.lineWidth = ([0.8, 1.3, 1.9][band] ?? 1) * (1 + s.level * 0.6);
        ctx.beginPath();
        for (const st of streaks) {
          if (st.hue !== h) continue;
          const vis = clamp01((st.d - 1.05) * 0.7) * (0.35 + 0.65 * st.sp);
          if ((vis < 0.33 ? 0 : vis < 0.66 ? 1 : 2) !== band) continue;
          const v = base * st.sp;
          const len = Math.min(st.d - 1, 0.02 + Math.abs(v) * 0.06 * (1 + st.d * 0.5));
          const tail = st.d - Math.sign(v || 1) * len;
          const c = Math.cos(st.a), sn = Math.sin(st.a);
          ctx.moveTo(s.cx + c * tail * s.r, s.cy + sn * tail * s.r);
          ctx.lineTo(s.cx + c * st.d * s.r, s.cy + sn * st.d * s.r);
        }
        ctx.stroke();
      }
    }
  };

  const paintRings = (ctx: CanvasRenderingContext2D, s: AuraScene) => {
    if (s.onsetFired && s.phase === 'speaking') {
      const w = rings.find(x => !x.alive) ?? rings[0];
      if (w) { w.alive = true; w.rad = s.r * 1.1; w.str = 0.5 + 0.5 * s.level; }
    }
    for (const w of rings) {
      if (!w.alive) continue;
      w.rad += s.dt * s.r * 5;
      w.str *= Math.exp(-s.dt * 2.6);
      if (w.str < 0.03) { w.alive = false; continue; }
      ctx.globalAlpha = w.str * 0.4;
      ctx.strokeStyle = CORE;
      ctx.lineWidth = 1 + 2 * w.str;
      ctx.beginPath(); ctx.arc(s.cx, s.cy, w.rad, 0, TWO_PI); ctx.stroke();
    }
  };

  return {
    paint(ctx, s) {
      clearScene(ctx, s);
      paintCoreGlow(ctx, s, 1.1);
      const far = Math.hypot(Math.max(s.cx, s.w - s.cx), Math.max(s.cy, s.h - s.cy)) / Math.max(1, s.r) + 0.4;
      const base = baseOf(s);
      const swirl = s.phase === 'thinking' ? 0.9 : 0;
      paintRays(ctx, s, far);
      moveStreaks(s, base, swirl, far);
      paintStreaks(ctx, s, base);
      paintRings(ctx, s);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    },
  };
}

// ── Couronne — solar corona ─────────────────────────────────────────────────

const CORONA_POINTS = 140;
const STREAMERS = 28;

interface Flare { alive: boolean; a: number; width: number; life: number; height: number }

/** Layered sines folded to 0..1 and sharpened: the flame's height at an angle. */
function flame(theta: number, t: number, layer: number): number {
  // Integer frequencies only: the curve must close on itself at 2π.
  const n = 0.45 * Math.sin(3 * theta + 0.9 * t + layer * 1.7)
    + 0.3 * Math.sin(5 * theta - 1.4 * t + 1 + layer)
    + 0.2 * Math.sin(8 * theta + 2.2 * t + 2)
    + 0.12 * Math.sin(13 * theta - 3.1 * t + layer * 2);
  return ((n + 1.07) / 2.14) ** 1.6;
}

function createCoronaAura(seed = 31): AuraPainter {
  const rnd = seeded(seed);
  const flares: Flare[] = Array.from({ length: 10 }, () => ({ alive: false, a: 0, width: 0, life: 0, height: 0 }));
  let rot = 0;
  let idleFlare = 1.2;

  // Five soft layers instead of three hard ones: stacked translucent fills read
  // as a blurred flame without paying for a blur filter.
  const layers = [
    { base: 0.3, amp: 1.35, voice: 2.2, alpha: 0.14, tone: 0 },
    { base: 0.22, amp: 1.0, voice: 1.8, alpha: 0.2, tone: 0.15 },
    { base: 0.15, amp: 0.7, voice: 1.4, alpha: 0.28, tone: 0.3 },
    { base: 0.08, amp: 0.42, voice: 1.0, alpha: 0.4, tone: 0.5 },
    { base: 0.03, amp: 0.2, voice: 0.6, alpha: 0.6, tone: 0.75 },
  ];

  const spawnFlare = (s: AuraScene) => {
    const f = flares.find(x => !x.alive);
    if (!f) return;
    f.alive = true; f.a = rnd() * TWO_PI; f.width = 0.25 + rnd() * 0.3; f.life = 0;
    f.height = s.r * (0.45 + 0.8 * s.level + rnd() * 0.3);
  };

  return {
    paint(ctx, s) {
      clearScene(ctx, s);
      paintCoreGlow(ctx, s, 1.2);
      rot += s.dt * (s.phase === 'thinking' ? 2.4 : 0.6 + s.level * 0.8);
      const quiet = s.phase === 'speaking' ? 1 : s.phase === 'thinking' ? 0.85 : 0.7;
      ctx.globalCompositeOperation = 'lighter';

      // Streamers: long faint rays, the eclipse look.
      ctx.strokeStyle = s.color;
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1, s.r * 0.035);
      for (let b = 0; b < 2; b++) {
        ctx.globalAlpha = b === 0 ? 0.07 + 0.08 * s.level : 0.16 + 0.22 * s.level;
        ctx.beginPath();
        for (let i = 0; i < STREAMERS; i++) {
          const a = (i / STREAMERS) * TWO_PI + rot * 0.15;
          const f = flame(a, rot, 3);
          if ((f > 0.45 ? 1 : 0) !== b) continue;
          const len = s.r * (1.8 + 1.8 * f + 1.6 * s.level);
          ctx.moveTo(s.cx + Math.cos(a) * s.r * 1.05, s.cy + Math.sin(a) * s.r * 1.05);
          ctx.lineTo(s.cx + Math.cos(a) * len, s.cy + Math.sin(a) * len);
        }
        ctx.stroke();
      }

      // The flame layers, outer to inner.
      for (let L = 0; L < layers.length; L++) {
        const ly = layers[L];
        if (!ly) continue;
        const outer = s.r * (1 + ly.base + ly.amp * (0.45 + ly.voice * s.level + 1.4) * 1.05);
        const tone = mix(s.color, CORE, ly.tone);
        const grad = ctx.createRadialGradient(s.cx, s.cy, s.r * 0.95, s.cx, s.cy, outer);
        grad.addColorStop(0, tone);
        grad.addColorStop(0.5, mix(s.color, PINK, 0.2 * (1 - ly.tone)));
        grad.addColorStop(1, rgba(s.color, 0));
        ctx.fillStyle = grad;
        ctx.globalAlpha = ly.alpha * (0.7 + 0.6 * s.level);
        // Smooth closed curve: quadratic segments through the midpoints.
        ctx.beginPath();
        let px = 0, py = 0, fx = 0, fy = 0;
        for (let j = 0; j <= CORONA_POINTS; j++) {
          const pos = (j % CORONA_POINTS) / CORONA_POINTS;
          const theta = pos * TWO_PI - Math.PI / 2;
          const band = bandAt(s.bands, pos);
          const amp = ly.amp * quiet * (0.45 + ly.voice * s.level + 1.4 * band);
          const rad = s.r * (1 + ly.base + amp * flame(theta, rot, L));
          const x = s.cx + Math.cos(theta) * rad, y = s.cy + Math.sin(theta) * rad;
          if (j === 0) { fx = x; fy = y; ctx.moveTo(x, y); } else ctx.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2);
          px = x; py = y;
        }
        ctx.quadraticCurveTo(px, py, fx, fy);
        ctx.closePath();
        ctx.fill();
      }

      // Flares: on stressed syllables, and now and then at rest.
      if (s.onsetFired && s.phase === 'speaking' && s.level > 0.25) spawnFlare(s);
      idleFlare -= s.dt;
      if (idleFlare <= 0) { spawnFlare(s); idleFlare = 2 + rnd() * 2.5; }
      ctx.lineCap = 'round';
      for (const f of flares) {
        if (!f.alive) continue;
        f.life += s.dt / 1.4;
        if (f.life >= 1) { f.alive = false; continue; }
        const grow = Math.sin(Math.min(1, f.life * 1.6) * Math.PI / 2);
        const fadeOut = 1 - f.life;
        const a0 = f.a - f.width / 2, a1 = f.a + f.width / 2;
        const top = s.r * 1.02 + f.height * 2 * grow;
        const x0 = s.cx + Math.cos(a0) * s.r * 1.02, y0 = s.cy + Math.sin(a0) * s.r * 1.02;
        const x1 = s.cx + Math.cos(a1) * s.r * 1.02, y1 = s.cy + Math.sin(a1) * s.r * 1.02;
        const qx = s.cx + Math.cos(f.a) * top, qy = s.cy + Math.sin(f.a) * top;
        ctx.strokeStyle = mix(s.color, CORE, 0.4);
        ctx.globalAlpha = fadeOut * 0.9;
        ctx.lineWidth = 0.6 + 2.6 * fadeOut;
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(qx, qy, x1, y1); ctx.stroke();
        drawGlow(ctx, CORE, (x0 + 2 * qx + x1) / 4, (y0 + 2 * qy + y1) / 4, s.r * 0.35 * grow, fadeOut * 0.7);
      }

      // Listening: thin rings converging INTO her.
      if (s.phase === 'listening') {
        ctx.strokeStyle = CYAN;
        ctx.lineWidth = 1.2;
        for (let k = 0; k < 3; k++) {
          const prog = (s.t * 0.8 + k / 3) % 1;
          ctx.globalAlpha = 0.35 * prog;
          ctx.beginPath(); ctx.arc(s.cx, s.cy, s.r * (2.7 - prog * 1.6), 0, TWO_PI); ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    },
  };
}

// ── Particules — a cloud of points around her ───────────────────────────────
// To go with the particle orb. A sphere of points around the orb, denser near it, turning
// slowly: her voice pushes it outward, each syllable sends a wave through it,
// while she listens it draws in and the points flow INTO her, while she thinks
// they swirl.

const PARTICLES = 900;
/** The cloud's inner and outer radius, in orb radii. */
const P_INNER = 1.2, P_OUTER = 3.6;

interface PWave { alive: boolean; rad: number; str: number }

function createParticleAura(seed = 23): AuraPainter {
  const rnd = seeded(seed);
  const dir = new Float32Array(PARTICLES * 3);
  const rad = new Float32Array(PARTICLES);
  const speed = new Float32Array(PARTICLES);
  /** A radius from the inside out, denser near the orb. */
  const radius = () => P_INNER + (P_OUTER - P_INNER) * rnd() ** 1.6;
  for (let i = 0; i < PARTICLES; i++) {
    let x: number, y: number, z: number, l: number;
    do { x = rnd() * 2 - 1; y = rnd() * 2 - 1; z = rnd() * 2 - 1; l = x * x + y * y + z * z; } while (l > 1 || l < 1e-4);
    l = Math.sqrt(l);
    dir.set([x / l, y / l, z / l], i * 3);
    rad[i] = radius();
    speed[i] = 0.6 + rnd() * 0.8;
  }
  const waves: PWave[] = Array.from({ length: 6 }, () => ({ alive: false, rad: 0, str: 0 }));
  let rot = 0, push = 0, listen = 0;
  const buckets: Array<{ color: (s: AuraScene) => string; size: number; alpha: number }> = [
    { color: s => s.color, size: 1.1, alpha: 0.35 },
    { color: s => mix(s.color, CORE, 0.45), size: 1.6, alpha: 0.6 },
    { color: () => CORE, size: 2.2, alpha: 0.85 },
  ];
  const px = new Float32Array(PARTICLES), py = new Float32Array(PARTICLES), lit = new Float32Array(PARTICLES);

  /** A wave on each syllable attack; every live wave travels out and fades. */
  const stepWaves = (s: AuraScene) => {
    if (s.onsetFired && s.phase === 'speaking') {
      const w = waves.find(x => !x.alive) ?? waves[0];
      if (w) { w.alive = true; w.rad = P_INNER; w.str = 0.5 + 0.5 * s.level; }
    }
    for (const w of waves) {
      if (!w.alive) continue;
      w.rad += s.dt * 2.6;
      w.str *= Math.exp(-s.dt * 1.8);
      if (w.rad > P_OUTER + 0.5 || w.str < 0.03) w.alive = false;
    }
  };

  /** Places every point on screen (`px`, `py`) and sets how lit it is (`lit`). */
  const placePoints = (s: AuraScene) => {
    const cr = Math.cos(rot), sr = Math.sin(rot), tilt = 0.35, ct = Math.cos(tilt), st = Math.sin(tilt);
    for (let i = 0; i < PARTICLES; i++) {
      // While she listens, the points flow in, and one that reaches her is born again
      // somewhere in the cloud (reborn all on the rim, the dense inside moved out).
      if (s.phase === 'listening') {
        rad[i] = (rad[i] ?? P_OUTER) - s.dt * 0.9 * (speed[i] ?? 1);
        if ((rad[i] ?? 0) < P_INNER * 0.95) rad[i] = radius();
      }
      const ri = rad[i] ?? P_OUTER;
      let x = dir[i * 3] ?? 0, y = dir[i * 3 + 1] ?? 0, z = dir[i * 3 + 2] ?? 0;
      // The inner points turn faster, like a small galaxy.
      const a = rot * (P_OUTER / ri) * 0.5;
      const ca = Math.cos(a), sa = Math.sin(a);
      [x, z] = [x * ca + z * sa, -x * sa + z * ca];
      [x, z] = [x * cr + z * sr, -x * sr + z * cr];
      [y, z] = [y * ct - z * st, y * st + z * ct];
      let wave = 0;
      for (const w of waves) if (w.alive) wave += w.str * Math.exp(-(((ri - w.rad) / 0.3) ** 2));
      const ang = Math.atan2(y, x);
      const band = bandAt(s.bands, ((ang + Math.PI / 2) / TWO_PI + 1) % 1);
      const k = s.r * ri * (1 + push + band * 0.25 + wave * 0.3) * (1 - 0.2 * listen);
      px[i] = s.cx + x * k;
      py[i] = s.cy + y * k;
      const fade = Math.max(0, 1.25 - ri / P_OUTER);
      lit[i] = clamp01((0.3 + 0.7 * (z + 1) / 2) * fade * (0.6 + 0.8 * s.level + wave));
    }
  };

  /** The points, three brightness buckets, one fill colour each. */
  const paintPoints = (ctx: CanvasRenderingContext2D, s: AuraScene) => {
    const scale = s.r / 60;
    for (let b = 0; b < buckets.length; b++) {
      const bk = buckets[b];
      if (!bk) continue;
      ctx.fillStyle = bk.color(s);
      ctx.globalAlpha = bk.alpha;
      const size = bk.size * scale * (1 + s.level * 0.4);
      for (let i = 0; i < PARTICLES; i++) {
        const v = lit[i] ?? 0;
        if ((v < 0.35 ? 0 : v < 0.7 ? 1 : 2) !== b) continue;
        ctx.fillRect((px[i] ?? 0) - size / 2, (py[i] ?? 0) - size / 2, size, size);
      }
    }
  };

  return {
    paint(ctx, s) {
      clearScene(ctx, s);
      paintCoreGlow(ctx, s, 0.8);
      rot += s.dt * (s.phase === 'thinking' ? 1.8 : 0.2 + s.level * 1.1);
      push += (s.level * 0.35 - push) * ease(s.level > push ? 14 : 4, s.dt);
      // Listening draws the whole cloud in, as the particle orb does.
      listen += ((s.phase === 'listening' ? 1 : 0) - listen) * ease(3, s.dt);
      stepWaves(s);
      placePoints(s);
      ctx.globalCompositeOperation = 'lighter';
      paintPoints(ctx, s);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    },
  };
}

/**
 * A fresh painter for `id`, or null for 'none'. Painters carry state (pools,
 * rotation): one per mounted canvas, never shared.
 */
export function createAuraPainter(id: OrbAuraId, opts?: { figure?: ShapeConfig }): AuraPainter | null {
  switch (id) {
    case 'neural': return createNeuralAura(7, opts?.figure);
    case 'spectrum': return createSpectrumAura();
    case 'vortex': return createVortexAura();
    case 'warp': return createWarpAura();
    case 'corona': return createCoronaAura();
    case 'particles': return createParticleAura();
    default: return null;
  }
}
