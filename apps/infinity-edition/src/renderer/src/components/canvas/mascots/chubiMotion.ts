// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chubiMotion — how a chubi walks on the screen (doc 265 §6). Pure: numbers in, numbers out.
 *
 * A chubi lives on the lower part of the screen. It walks to a spot, waits
 * there a moment, picks another. A waiting chubi heads for the middle and hops
 * where it stands; the bigger its band, the faster it runs. A finished one
 * bounces like on a trampoline. A chubi sent away runs off the nearest edge.
 *
 * @module components/canvas/mascots/chubiMotion
 */
import type { ChubiMood } from './chubiSwarm';

export interface Bounds { w: number; h: number }

export interface Walker {
  id: string;
  /** The conversation it belongs to. */
  key: string;
  mood: ChubiMood;
  size: number;
  /** Top-left corner of its box, in screen pixels. */
  x: number;
  y: number;
  tx: number;
  ty: number;
  /** Seconds left to stand still before the next walk. */
  rest: number;
  /** Walk cycle, radians. */
  phase: number;
  /** Seconds since it arrived. */
  age: number;
  /** -1 left, 1 right. */
  facing: number;
  leaving: boolean;
  /** Jump height of this frame, 0..1. */
  hop: number;
}

/** Box side by mood, CSS pixels: a working chubi stays small. */
export const SIZE: Record<ChubiMood, number> = { working: 44, waiting: 64, done: 56 };

/** Walking speed by mood, pixels per second. */
const SPEED: Record<ChubiMood, number> = { working: 28, waiting: 70, done: 60 };
const RUN_AWAY = 320;

/** The strip a chubi walks on: the lower third of the screen. */
export function walkArea(b: Bounds, size: number): { x0: number; x1: number; y0: number; y1: number } {
  const x0 = 12;
  const x1 = Math.max(x0, b.w - size - 12);
  const y1 = Math.max(0, b.h - size - 10);
  const y0 = Math.max(0, Math.min(y1, b.h * 0.66 - size));
  return { x0, x1, y0, y1 };
}

/** A new spot to walk to. A waiting chubi prefers the middle of the screen. */
export function pickTarget(w: Walker, b: Bounds, rand: () => number): void {
  const a = walkArea(b, w.size);
  if (w.mood === 'waiting') {
    const mid = (a.x0 + a.x1) / 2;
    const half = (a.x1 - a.x0) * 0.28;
    w.tx = Math.min(a.x1, Math.max(a.x0, mid + (rand() * 2 - 1) * half));
    w.ty = a.y0 + (a.y1 - a.y0) * (0.5 + rand() * 0.5);
  } else {
    w.tx = a.x0 + rand() * (a.x1 - a.x0);
    w.ty = a.y0 + rand() * (a.y1 - a.y0);
  }
}

/** A chubi entering from the left or right edge. */
export function spawnWalker(id: string, key: string, mood: ChubiMood, b: Bounds, rand: () => number): Walker {
  const size = SIZE[mood];
  const a = walkArea(b, size);
  const fromLeft = rand() < 0.5;
  const w: Walker = {
    id, key, mood, size,
    x: fromLeft ? -size : b.w,
    y: a.y0 + rand() * (a.y1 - a.y0),
    tx: 0, ty: 0, rest: 0, phase: rand() * Math.PI, age: 0,
    facing: fromLeft ? 1 : -1, leaving: false, hop: 0,
  };
  pickTarget(w, b, rand);
  return w;
}

/** Sends a chubi off the nearest edge. */
export function sendAway(w: Walker, b: Bounds): void {
  w.leaving = true;
  w.tx = w.x + w.size / 2 < b.w / 2 ? -w.size * 2 : b.w + w.size;
  w.ty = w.y;
  w.rest = 0;
}

/**
 * Moves one chubi by `dt` seconds. `crowd` is the size of its band: a big band
 * is an agitated one. Returns false once a leaving chubi is off screen.
 */
export function stepWalker(w: Walker, dt: number, b: Bounds, rand: () => number, crowd = 1): boolean {
  w.age += dt;
  const dx = w.tx - w.x;
  const dy = w.ty - w.y;
  const dist = Math.hypot(dx, dy);
  if (w.leaving) {
    const step = RUN_AWAY * dt;
    if (dist <= step) return false;
    w.x += (dx / dist) * step;
    w.y += (dy / dist) * step;
    w.facing = dx < 0 ? -1 : 1;
    w.phase += dt * 16;
    w.hop = Math.abs(Math.sin(w.phase)) * 0.5;
    return true;
  }
  if (w.rest > 0) {
    w.rest -= dt;
    if (w.mood === 'waiting') w.hop = Math.max(0, Math.sin(w.age * 7)) * 0.45;
    else if (w.mood === 'done') w.hop = Math.abs(Math.sin(w.age * 4.5));
    else w.hop = 0;
    if (w.rest <= 0) pickTarget(w, b, rand);
    return true;
  }
  const speed = SPEED[w.mood] * (1 + 0.15 * Math.max(0, crowd - 1));
  const step = speed * dt;
  if (dist <= step) {
    w.x = w.tx;
    w.y = w.ty;
    // A waiting chubi rests less: it cannot keep still.
    w.rest = w.mood === 'waiting' ? 0.8 + rand() * 1.6 : 1.5 + rand() * 3.5;
    w.hop = 0;
    return true;
  }
  w.x += (dx / dist) * step;
  w.y += (dy / dist) * step;
  if (Math.abs(dx) > 1) w.facing = dx < 0 ? -1 : 1;
  w.phase += dt * (speed / 9);
  w.hop = Math.abs(Math.sin(w.phase)) * (w.mood === 'working' ? 0.2 : 0.4);
  return true;
}

/** Keeps a chubi inside a screen that shrank. */
export function clampWalker(w: Walker, b: Bounds): void {
  if (w.leaving) return;
  const a = walkArea(b, w.size);
  w.x = Math.min(Math.max(w.x, -w.size), b.w);
  w.y = Math.min(Math.max(w.y, a.y0), a.y1);
  w.tx = Math.min(Math.max(w.tx, a.x0), a.x1);
  w.ty = Math.min(Math.max(w.ty, a.y0), a.y1);
}
