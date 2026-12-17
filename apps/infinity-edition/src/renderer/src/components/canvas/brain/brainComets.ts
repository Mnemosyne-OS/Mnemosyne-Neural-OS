// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * brainComets — the comets that leave a region of the brain and land on a
 * window (doc 173 §8), after the site's comets (proto-cerveau/socle.js).
 *
 * The geometry, pure: where a comet lands, the curve it flies, when a volley is
 * over. The drawing is cometLayer's.
 *
 * The backdrop is UNDER the windows, and the window that just opened is
 * usually in the middle of the screen, in front of the brain. A comet aimed at
 * its centre would fly entirely behind it. So a comet lands on the window's
 * BORDER, on the side facing the region, and its curve bulges outward past
 * that border first: it leaves from behind the glass, comes out, and dives
 * back onto the edge, where it can be seen landing.
 *
 * @module components/canvas/brain/brainComets
 */
import { createRng } from '@mnemosyne_os/avatar/brainCloud';

export interface Point { x: number; y: number }
export interface Rect { left: number; top: number; width: number; height: number }

/** One comet of a volley. Times are seconds after the volley starts. */
export interface Comet {
  delay: number;
  dur: number;
  /** Angle added to the direction of the region, so the volley fans out. */
  spread: number;
  /** How far past the border the curve bulges (px). */
  lift: number;
  /** Sideways pull of the curve (px), either way. */
  bend: number;
}

/** A volley: comets from one region to one window. */
export interface Volley {
  region: number;
  /** The window's id (`data-widget-id`). */
  target: string;
  comets: Comet[];
  /** Life seconds it was asked for. */
  queuedAt: number;
  /** Life seconds it took off: when its window was first found, null before. */
  start: number | null;
}

/** A volley whose window never shows up within this many seconds is dropped. */
export const VOLLEY_WAIT_S = 2;
/** The landing flash, as a share of the flight: progress 1 to 1 + FLASH. */
export const FLASH = 0.25;
/** Seconds the halo around the window lasts, from the first landing. */
export const HALO_S = 0.7;
/** The trail behind the head, as a share of the flight. */
export const TRAIL = 0.28;

/** A volley of `count` comets, shaped by `seed` (the same seed, the same volley). */
export function makeVolley(region: number, target: string, count: number, now: number, seed: number): Volley {
  const r = createRng(seed >>> 0);
  const n = Math.max(0, Math.floor(count));
  const comets: Comet[] = [];
  for (let i = 0; i < n; i++) {
    comets.push({
      delay: i * 0.055 + r.rand() * 0.12,
      dur: 0.6 + r.rand() * 0.3,
      spread: (r.rand() - 0.5) * 1.6,
      lift: 70 + r.rand() * 150,
      bend: (r.rand() - 0.5) * 200,
    });
  }
  return { region, target, comets, queuedAt: now, start: null };
}

/**
 * Where a ray from the rectangle's centre, at `angle`, leaves it: the point on
 * the border, and the outward direction (unit) of that ray.
 */
export function borderPoint(rect: Rect, angle: number): { p: Point; out: Point } {
  const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
  const dx = Math.cos(angle), dy = Math.sin(angle);
  const tx = Math.abs(dx) > 1e-9 ? (rect.width / 2) / Math.abs(dx) : Infinity;
  const ty = Math.abs(dy) > 1e-9 ? (rect.height / 2) / Math.abs(dy) : Infinity;
  const t = Math.min(tx, ty);
  return { p: { x: cx + dx * t, y: cy + dy * t }, out: { x: dx, y: dy } };
}

/** The curve of one comet from `start` (the region on screen) to its window. */
export function cometPath(start: Point, rect: Rect, comet: Comet): { start: Point; ctrl: Point; end: Point } {
  const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
  // The side facing the region. A region exactly at the centre has no side:
  // the volley then lands all round, its spread alone choosing.
  const facing = Math.atan2(start.y - cy, start.x - cx);
  const { p, out } = borderPoint(rect, facing + comet.spread);
  const ctrl = { x: p.x + out.x * comet.lift - out.y * comet.bend, y: p.y + out.y * comet.lift + out.x * comet.bend };
  return { start, ctrl, end: p };
}

/**
 * The volleys still to draw at `now`. One waiting for its window takes off on
 * the frame the window is found (a window opened for the first time mounts
 * after its code loads); one whose window is gone stops there (closed, or a
 * board switched under it): a comet never lands on nothing.
 */
export function stepVolleys(volleys: readonly Volley[], now: number, hasTarget: (target: string) => boolean): Volley[] {
  const kept: Volley[] = [];
  for (const v of volleys) {
    const found = hasTarget(v.target);
    // `queuedAt` may be ahead: a volley sent behind a swing waits for it to land.
    const next = v.start === null && found && now >= v.queuedAt ? { ...v, start: now } : v;
    if (volleyOver(next, now)) continue;
    if (next.start !== null && !found) continue;
    kept.push(next);
  }
  return kept;
}

/** A point of a quadratic Bézier at `e` (0..1). */
export function bezier(a: Point, c: Point, b: Point, e: number): Point {
  const u = 1 - e;
  return { x: u * u * a.x + 2 * u * e * c.x + e * e * b.x, y: u * u * a.y + 2 * u * e * c.y + e * e * b.y };
}

/** How far a comet is: < 0 not left, 0..1 flying, 1..1+FLASH landed. null = volley not started. */
export function cometProgress(volley: Volley, comet: Comet, now: number): number | null {
  if (volley.start === null) return null;
  return (now - volley.start - comet.delay) / comet.dur;
}

/** When the first comet of a started volley lands (life seconds), or null. */
export function firstLanding(volley: Volley): number | null {
  if (volley.start === null || volley.comets.length === 0) return null;
  return volley.start + Math.min(...volley.comets.map(c => c.delay + c.dur));
}

/**
 * Whether a volley has nothing left to draw at `now`: every comet landed and
 * flashed, the halo gone — or it never found its window in time.
 */
export function volleyOver(volley: Volley, now: number): boolean {
  if (volley.start === null) return now - volley.queuedAt > VOLLEY_WAIT_S;
  if (volley.comets.length === 0) return true;
  const lastLanding = volley.start + Math.max(...volley.comets.map(c => c.delay + c.dur));
  const halo = firstLanding(volley);
  return now > lastLanding + FLASH * Math.max(...volley.comets.map(c => c.dur)) && (halo === null || now > halo + HALO_S);
}
