// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * auraKit — what every aura painter shares: the scene it is handed each frame,
 * the colours, and a pre-rendered glow.
 *
 * The aura is the light BEHIND the voice orb (the orb itself is DOM, drawn on
 * top). A painter is a plain object with its own particles and a `paint(ctx,
 * scene)` method; it never touches React, never allocates per frame beyond a
 * few strings, and clears its own canvas (a painter with trails fades instead).
 *
 * Why a pre-rendered glow and not `shadowBlur`: a blurred shadow is recomputed
 * per draw call and is the expensive path in Chromium's 2D canvas; a 64 px
 * radial sprite drawn with `drawImage` under additive blending looks the same
 * and costs a texture copy.
 *
 * @module shell/voice/aura/auraKit
 */

/** The assistant's state as the aura sees it (VoiceAssistant folds `listening` in). */
export type AuraPhase = 'greeting' | 'listening' | 'thinking' | 'speaking' | 'idle' | 'loading';

/** Number of spectrum bands the voice is folded into (low → high frequency). */
export const BAND_COUNT = 16;

/** Everything a painter needs for one frame, in CSS pixels of the canvas. */
export interface AuraScene {
  w: number;
  h: number;
  /** Orb centre and radius (the visible sphere, not its button). */
  cx: number;
  cy: number;
  r: number;
  /** Phase-scaled time in seconds: it only integrates, so a speed change never jumps. */
  t: number;
  /** Real seconds since the previous frame, clamped. */
  dt: number;
  /** Smoothed loudness of her voice, 0..1 (0 whenever she is not speaking). */
  level: number;
  /** Decaying 0..1 envelope that jumps to 1 on each syllable attack. */
  onset: number;
  /** True on the one frame an attack is detected. */
  onsetFired: boolean;
  /** BAND_COUNT smoothed spectrum bands, 0..1. All zero when no spectrum is read. */
  bands: Float32Array;
  phase: AuraPhase;
  /** The state colour VoiceAssistant gives the orb (#rrggbb). */
  color: string;
}

export interface AuraPainter {
  paint(ctx: CanvasRenderingContext2D, scene: AuraScene): void;
  /** Rebuild whatever depends on outside state (the neural figure). Optional. */
  reshape?(): void;
}

// Fixed secondary hues shared with OrbSkin (the primary hue is the state colour).
export const CYAN = '#4ee1ff';
export const VIOLET = '#a78bff';
export const PINK = '#ff8bd0';
export const CORE = '#eaf6ff';

export const TWO_PI = Math.PI * 2;

const rgbCache = new Map<string, [number, number, number]>();

/** `#rgb` / `#rrggbb` → channels. Anything unreadable is a neutral violet, never black. */
export function hexToRgb(hex: string): [number, number, number] {
  const hit = rgbCache.get(hex);
  if (hit) return hit;
  let h = hex.trim().replace(/^#/, '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const n = /^[0-9a-f]{6}$/i.test(h.slice(0, 6)) ? parseInt(h.slice(0, 6), 16) : 0x8b7bff;
  const rgb: [number, number, number] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  if (rgbCache.size > 64) rgbCache.clear();
  rgbCache.set(hex, rgb);
  return rgb;
}

/** `rgba()` string for a hex colour at `alpha` (clamped). */
export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  const a = alpha > 1 ? 1 : alpha < 0 ? 0 : alpha;
  return `rgba(${r},${g},${b},${a.toFixed(3)})`;
}

/** Linear mix of two hex colours, as an `rgb()` string. */
export function mix(a: string, b: string, k: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  const u = k > 1 ? 1 : k < 0 ? 0 : k;
  return `rgb(${Math.round(r1 + (r2 - r1) * u)},${Math.round(g1 + (g2 - g1) * u)},${Math.round(b1 + (b2 - b1) * u)})`;
}

export function clamp01(v: number): number {
  return v > 1 ? 1 : v < 0 ? 0 : v;
}

/** Frame-rate independent smoothing factor: 1 − e^(−rate·dt). */
export function ease(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

/** Small deterministic PRNG (mulberry32): the same seed paints the same figure. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = s;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const SPRITE_PX = 64;
const spriteCache = new Map<string, CanvasImageSource>();

/**
 * A soft round glow of `color`, rendered once and reused. Drawn centred with
 * {@link drawGlow}. Bounded cache: the state colours are a handful.
 */
export function glowSprite(color: string): CanvasImageSource | null {
  const hit = spriteCache.get(color);
  if (hit) return hit;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = SPRITE_PX; c.height = SPRITE_PX;
  const g = c.getContext('2d');
  if (!g || typeof g.createRadialGradient !== 'function') return null;
  const half = SPRITE_PX / 2;
  const grad = g.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, rgba(color, 1));
  grad.addColorStop(0.18, rgba(color, 0.62));
  grad.addColorStop(0.45, rgba(color, 0.16));
  grad.addColorStop(1, rgba(color, 0));
  g.fillStyle = grad;
  g.fillRect(0, 0, SPRITE_PX, SPRITE_PX);
  if (spriteCache.size > 24) spriteCache.clear();
  spriteCache.set(color, c);
  return c;
}

/** Draws the glow of `color` centred on (x, y) with diameter `size`. */
export function drawGlow(ctx: CanvasRenderingContext2D, color: string, x: number, y: number, size: number, alpha: number): void {
  if (!(size > 0.5) || !(alpha > 0.004)) return;
  const sprite = glowSprite(color);
  if (!sprite) return;
  ctx.globalAlpha = alpha > 1 ? 1 : alpha;
  ctx.drawImage(sprite, x - size / 2, y - size / 2, size, size);
}

/**
 * A jagged electric arc from (x0, y0) to (x1, y1): `kinks` bends re-rolled at
 * every call, so drawn each frame it flickers like a spark, thinner at both
 * ends. A halo stroke of `color`, a pale core, a glow at the head; `fade` is
 * its light, 0..1.
 */
export function strokeJaggedArc(
  ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number,
  kinks: number, rnd: () => number, color: string, fade: number,
): void {
  const len = Math.hypot(x1 - x0, y1 - y0);
  if (len < 2) return;
  const nx = -(y1 - y0) / len, ny = (x1 - x0) / len;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  for (let i = 1; i < kinks; i++) {
    const f = i / kinks;
    const off = (rnd() - 0.5) * len * 0.22 * Math.sin(Math.PI * f);
    ctx.lineTo(x0 + (x1 - x0) * f + nx * off, y0 + (y1 - y0) * f + ny * off);
  }
  ctx.lineTo(x1, y1);
  ctx.strokeStyle = color; ctx.globalAlpha = 0.4 * fade; ctx.lineWidth = 3.4; ctx.stroke();
  ctx.strokeStyle = CORE; ctx.globalAlpha = 0.95 * fade; ctx.lineWidth = 1.1; ctx.stroke();
  drawGlow(ctx, CORE, x1, y1, 12, 0.85 * fade);
}

/** Clears the whole canvas (CSS-pixel coordinates; the transform carries the DPR). */
export function clearScene(ctx: CanvasRenderingContext2D, s: AuraScene): void {
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, s.w, s.h);
}

/**
 * The light that bleeds out of the orb: brighter and wider with her voice.
 * Every skin starts from it so the orb never looks pasted onto the effect.
 */
export function paintCoreGlow(ctx: CanvasRenderingContext2D, s: AuraScene, strength = 1): void {
  ctx.globalCompositeOperation = 'lighter';
  const breathe = 1 + 0.05 * Math.sin(s.t * 1.1);
  drawGlow(ctx, s.color, s.cx, s.cy, s.r * (4.2 + s.level * 2.6) * breathe, (0.22 + s.level * 0.38 + s.onset * 0.12) * strength);
  drawGlow(ctx, CORE, s.cx, s.cy, s.r * (2.5 + s.level * 1.2), (0.05 + s.level * 0.16) * strength);
}

/**
 * The band value at a position 0..1 around a circle, mirrored left/right so a
 * spectrum reads as symmetric around the orb (low frequencies at the top).
 */
export function bandAt(bands: Float32Array, pos01: number): number {
  const m = pos01 <= 0.5 ? pos01 * 2 : (1 - pos01) * 2; // 0 at top, 1 at bottom
  const f = m * (BAND_COUNT - 1);
  const i = Math.floor(f);
  const a = bands[i] ?? 0;
  const b = bands[Math.min(BAND_COUNT - 1, i + 1)] ?? a;
  return a + (b - a) * (f - i);
}
