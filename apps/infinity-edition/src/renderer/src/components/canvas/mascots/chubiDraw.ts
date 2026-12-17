// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chubiDraw — a chubi drawn on a 2D canvas: a ball of fur, two eyes, a mood (doc 265 §6).
 *
 * The look comes from the conversation's key and the person's band
 * (`lookFor`, lib/chubiBand): one of the named chubi they ticked, or a look
 * drawn from the key. The same conversation keeps its creature, and two
 * conversations rarely share one. The fur is painted once per look into an offscreen canvas
 * (`furSprite`); a frame only squashes that sprite and draws the eyes and the
 * mood mark on top, so twenty chubi cost twenty `drawImage` calls.
 *
 * 🎨 The fur, iris and lens colours are the CREATURE's, like a photo's
 * pixels: they do not follow the theme. Everything else the layer draws
 * (focus ring, nothing more) reads CSS variables.
 *
 * This is the light renderer. The live fur of the Mascottes cartridge (three.js
 * shell texturing) can take its place behind the same `drawChubi` call once
 * the bench says how many the machine carries at 60 frames per second.
 *
 * @module components/canvas/mascots/chubiDraw
 */
import type { ChubiMood } from './chubiSwarm';
import type { BandMember, ChubiPreset } from '../../../lib/chubiBand';

/** Fur colours of the chubi family (creature colours, not theme colours). */
const FUR = ['#c9a27a', '#8a5a3c', '#3a3644', '#e8d8c0', '#7fa86a', '#e0a3b8', '#6f8fc9', '#d98a4a', '#a68bd1', '#5c5c5c'] as const;
const IRIS = ['#6b8f3a', '#4f7fb8', '#8a5a2b', '#c9902f', '#3f8a7a', '#7a4fb8'] as const;
const LENS = ['#ff7a1a', '#2f8cff', '#b04cff', '#22d3a6', '#ffcf3a'] as const;

export type EyeStyle = 'round' | 'button' | 'visor';
export type Ears = 'none' | 'round' | 'pointy';

export interface ChubiLook {
  /** Which band member this is: a named chubi, or `random:<fur>` for a drawn look. */
  id: string;
  seed: number;
  fur: string;
  iris: string;
  lens: string;
  eyes: EyeStyle;
  ears: Ears;
  /** Body width and height, relative to a round ball. */
  sx: number;
  sy: number;
  /** Fur length, relative to the body radius. */
  shag: number;
}

/** FNV-1a: a stable 32-bit hash of a string. */
export function hashKey(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: a small seeded random generator, so a look is the same on every machine. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The named chubi of « My band » (doc 265 §6): fixed looks, the same for every conversation that gets one. */
export const PRESET_LOOKS: Record<ChubiPreset, Omit<ChubiLook, 'id' | 'seed'>> = {
  // The tan teddy: round eyes, round ears.
  chubi: { fur: '#c9a27a', iris: '#8a5a2b', lens: '#ff7a1a', eyes: 'round', ears: 'round', sx: 1, sy: 0.95, shag: 0.22 },
  // The dark one with the visor: white LEDs.
  one: { fur: '#3a3644', iris: '#4f7fb8', lens: '#f2f2f2', eyes: 'visor', ears: 'round', sx: 1, sy: 0.92, shag: 0.18 },
  // The shaggy egg: no ears, green eyes.
  chuba: { fur: '#8a5a3c', iris: '#6b8f3a', lens: '#22d3a6', eyes: 'round', ears: 'none', sx: 0.9, sy: 1.08, shag: 0.3 },
};

/** The look of a named chubi. */
export function presetLook(preset: ChubiPreset, seed = 0): ChubiLook {
  return { id: preset, seed, ...PRESET_LOOKS[preset] };
}

/**
 * The creature a conversation gets. Same key and same band, same creature.
 *
 * `band` = the members the person ticked (lib/chubiBand); the key picks where
 * to start in it. `taken` = the ids AND fur colours of the conversations
 * already on screen: two bands that look alike read as one, so a newcomer
 * skips a named chubi already out, and a drawn look skips a colour already
 * out (seen in the demo, 2026-12-08: two waiting bands both tan). When every
 * ticked chubi is out and `random` is not ticked, the named one is shared.
 */
export function lookFor(key: string, taken: ReadonlySet<string> = new Set(), band: readonly BandMember[] = ['random']): ChubiLook {
  const seed = hashKey(key);
  const pool: readonly BandMember[] = band.length > 0 ? band : ['random'];
  const start = seed % pool.length;
  for (let i = 0; i < pool.length; i++) {
    const member = pool[(start + i) % pool.length] ?? 'random';
    if (member === 'random') return drawnLook(seed, taken);
    if (!taken.has(member)) return presetLook(member, seed);
  }
  const first = pool[start] ?? 'random';
  return first === 'random' ? drawnLook(seed, taken) : presetLook(first, seed);
}

/** A look drawn from the seed, in the first fur colour not already on screen. */
function drawnLook(seed: number, taken: ReadonlySet<string>): ChubiLook {
  const r = seededRandom(seed);
  const pick = <T,>(xs: readonly [T, ...T[]]): T => xs[Math.floor(r() * xs.length) % xs.length] ?? xs[0];
  const first = Math.floor(r() * FUR.length) % FUR.length;
  let furIndex = first;
  for (let i = 0; i < FUR.length; i++) {
    const at = (first + i) % FUR.length;
    if (!taken.has(FUR[at] ?? '')) { furIndex = at; break; }
  }
  const fur = FUR[furIndex] ?? FUR[0];
  return {
    id: `random:${fur}`,
    seed,
    fur,
    iris: pick(IRIS),
    lens: pick(LENS),
    eyes: pick(['round', 'round', 'button', 'visor'] as const),
    ears: pick(['none', 'round', 'pointy'] as const),
    sx: 0.92 + r() * 0.2,
    sy: 0.86 + r() * 0.18,
    shag: 0.12 + r() * 0.14,
  };
}

/** Mixes a hex colour toward black (k < 0) or white (k > 0). */
function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const to = k < 0 ? 0 : 255;
  const f = Math.abs(k);
  const c = (v: number) => Math.round(v + (to - v) * f);
  return `rgb(${c((n >> 16) & 255)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

const sprites = new Map<string, HTMLCanvasElement>();

/** Side of the fur sprite, in device pixels. */
const SPRITE = 160;

/** The look's fur, painted once: strands from the centre out, darker inside, lighter tips. */
export function furSprite(look: ChubiLook): HTMLCanvasElement | null {
  const id = `${look.id}:${look.seed}`;
  const kept = sprites.get(id);
  if (kept) return kept;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = SPRITE;
  c.height = SPRITE;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const r = seededRandom(look.seed ^ 0x9e3779b9);
  const cx = SPRITE / 2;
  const cy = SPRITE / 2;
  const R = SPRITE * 0.33;
  ctx.fillStyle = shade(look.fur, -0.25);
  ctx.beginPath();
  ctx.ellipse(cx, cy, R, R, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineCap = 'round';
  const strands = 900;
  for (let i = 0; i < strands; i++) {
    const a = r() * Math.PI * 2;
    const from = R * Math.sqrt(r()) * 0.95;
    const len = R * (look.shag + r() * look.shag);
    const bend = (r() - 0.5) * 0.5;
    const x0 = cx + Math.cos(a) * from;
    const y0 = cy + Math.sin(a) * from;
    const x1 = cx + Math.cos(a + bend * 0.3) * (from + len);
    const y1 = cy + Math.sin(a + bend * 0.3) * (from + len);
    // Light from the top left: strands facing it are lighter.
    const lit = (Math.cos(a + 2.3) + 1) / 2;
    ctx.strokeStyle = shade(look.fur, -0.3 + lit * 0.45 + (r() - 0.5) * 0.15);
    ctx.lineWidth = 1 + r() * 1.4;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo((x0 + x1) / 2 + bend * 6, (y0 + y1) / 2 - bend * 6, x1, y1);
    ctx.stroke();
  }
  if (look.ears !== 'none') {
    for (const side of [-1, 1]) {
      const ex = cx + side * R * 0.62;
      const ey = cy - R * 0.78;
      ctx.fillStyle = look.fur;
      ctx.beginPath();
      if (look.ears === 'round') ctx.ellipse(ex, ey, R * 0.24, R * 0.24, 0, 0, Math.PI * 2);
      else {
        ctx.moveTo(ex - R * 0.22, ey + R * 0.16);
        ctx.lineTo(ex + side * R * 0.08, ey - R * 0.34);
        ctx.lineTo(ex + R * 0.22, ey + R * 0.16);
      }
      ctx.fill();
    }
  }
  sprites.set(id, c);
  return c;
}

/** One frame of a chubi's life. */
export interface ChubiPose {
  /** Seconds since the creature arrived. */
  t: number;
  mood: ChubiMood;
  /** Jump height, 0..1 of the body (the layer moves the box; this squashes on landing). */
  hop: number;
  /** Where it looks, -1 (left) to 1 (right). */
  gaze: number;
}

/**
 * Draws the creature centred in a `size`-pixel square (CSS pixels; `dpr` is
 * the canvas's device-pixel ratio). The canvas is cleared first.
 */
export function drawChubi(ctx: CanvasRenderingContext2D, look: ChubiLook, pose: ChubiPose, size: number, dpr = 1): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size, size);
  const cx = size / 2;
  const ground = size * 0.94;
  const body = size * 0.62;
  // Squash on the ground, stretch in the air; a slow breath the rest of the time.
  const breath = Math.sin(pose.t * 2.2) * 0.025;
  const stretch = pose.hop > 0.05 ? 0.08 * pose.hop : -0.06 * (1 - Math.min(1, pose.hop * 20)) * (pose.mood === 'done' ? 1 : 0.4);
  const w = body * look.sx * (1 - stretch + breath * 0.5);
  const h = body * look.sy * (1 + stretch + breath);

  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath();
  ctx.ellipse(cx, ground, w * 0.42 * (1 - pose.hop * 0.4), size * 0.035, 0, 0, Math.PI * 2);
  ctx.fill();

  const cy = ground - h / 2 - pose.hop * size * 0.02;
  const sprite = furSprite(look);
  if (sprite) {
    // The sprite's ball fills 2 × 0.33 of its side, plus the fur.
    const k = 1 / 0.66;
    ctx.drawImage(sprite, cx - (w * k) / 2, cy - (h * k) / 2, w * k, h * k);
  } else {
    ctx.fillStyle = look.fur;
    ctx.beginPath();
    ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  drawEyes(ctx, look, pose, cx, cy - h * 0.06, w);
  drawMark(ctx, pose, cx, cy - h / 2 - size * 0.02, size);
}

function blinking(t: number, seed: number): boolean {
  const period = 3.2 + (seed % 7) * 0.35;
  return (t + (seed % 11) * 0.3) % period < 0.12;
}

function drawEyes(ctx: CanvasRenderingContext2D, look: ChubiLook, pose: ChubiPose, cx: number, cy: number, w: number): void {
  const gap = w * 0.2;
  const r = w * 0.11;
  const gx = pose.gaze * r * 0.35;
  const closed = blinking(pose.t, look.seed);
  // Working = hyperfocus: half-closed lids. Waiting = wide open. Done = happy arcs.
  const lid = pose.mood === 'working' ? 0.45 : 0;
  if (look.eyes === 'visor') {
    const vw = w * 0.66;
    const vh = r * 2.1;
    ctx.fillStyle = '#16161c';
    roundRect(ctx, cx - vw / 2, cy - vh / 2, vw, vh, vh / 2);
    ctx.fill();
    ctx.strokeStyle = look.lens;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = look.lens;
    for (const s of [-1, 1]) {
      const ex = cx + s * gap + gx;
      if (closed || pose.mood === 'done') {
        ctx.fillRect(ex - r * 0.6, cy - r * 0.1, r * 1.2, r * 0.25);
      } else {
        const hgt = r * 1.1 * (1 - lid);
        ctx.fillRect(ex - r * 0.35, cy - hgt / 2, r * 0.7, hgt);
      }
    }
    return;
  }
  for (const s of [-1, 1]) {
    const ex = cx + s * gap;
    if (pose.mood === 'done' || closed) {
      ctx.strokeStyle = '#1b1b1b';
      ctx.lineWidth = Math.max(1.2, r * 0.32);
      ctx.beginPath();
      if (pose.mood === 'done') ctx.arc(ex, cy + r * 0.25, r * 0.7, Math.PI * 1.1, Math.PI * 1.9);
      else { ctx.moveTo(ex - r * 0.7, cy); ctx.lineTo(ex + r * 0.7, cy); }
      ctx.stroke();
      continue;
    }
    if (look.eyes === 'button') {
      ctx.fillStyle = '#141414';
      ctx.beginPath();
      ctx.ellipse(ex + gx, cy, r * 0.55, r * 0.55 * (1 - lid), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      ctx.arc(ex + gx - r * 0.18, cy - r * 0.18, r * 0.14, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(ex, cy, r, r * (1 - lid), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = look.iris;
    ctx.beginPath();
    ctx.arc(ex + gx, cy + r * 0.05, r * 0.58, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#101010';
    ctx.beginPath();
    ctx.arc(ex + gx, cy + r * 0.05, r * 0.3, 0, Math.PI * 2);
    ctx.fill();
    if (lid > 0) {
      ctx.fillStyle = shade(look.fur, -0.2);
      ctx.fillRect(ex - r * 1.05, cy - r * 1.05, r * 2.1, r * 1.05 * lid * 1.6);
    }
  }
}

/** Above the head: « ! » for a question, sparkles for a finished job, nothing at work. */
function drawMark(ctx: CanvasRenderingContext2D, pose: ChubiPose, cx: number, top: number, size: number): void {
  if (pose.mood === 'waiting') {
    const bob = Math.sin(pose.t * 6) * size * 0.015;
    const x = cx + size * 0.2;
    const y = top - size * 0.02 + bob;
    const r = size * 0.085;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e0453a';
    ctx.fillRect(x - r * 0.14, y - r * 0.62, r * 0.28, r * 0.78);
    ctx.beginPath();
    ctx.arc(x, y + r * 0.45, r * 0.16, 0, Math.PI * 2);
    ctx.fill();
  } else if (pose.mood === 'done') {
    ctx.fillStyle = '#ffcf3a';
    for (let i = 0; i < 3; i++) {
      const a = pose.t * 2 + (i * Math.PI * 2) / 3;
      star(ctx, cx + Math.cos(a) * size * 0.3, top + Math.sin(a) * size * 0.06, size * 0.045);
    }
  }
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const rr = i % 2 === 0 ? r : r * 0.4;
    const a = (i * Math.PI) / 4;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
