// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * tutorialPlaneModel — the tutorial's practice board, as numbers.
 *
 * The real board is cut while the studio is open, so « the plane should
 * follow » showed nothing (Tony, 2026-10-01: « je veux quelque chose de
 * visuel, un widget qui se déplace sur le plan »). The engine sends the
 * studio what the board would have done (sendToStudioPlane), and this model
 * turns it into a view: an offset, a scale, which of three desktops is in
 * front, how far the front note is scrolled, whether the pad is open, and
 * how many windows each desktop has closed. Pure.
 *
 * @module components/canvas/gesture/tutorialPlaneModel
 */
import type { StudioPlaneOp } from './gestureStudioStatus';

/** How many desktops the practice board has. */
export const PLANE_DESKS = 3;
/** How many mock windows each desktop starts with. */
export const PLANE_CARDS = 3;
export const PLANE_SCALE_MIN = 0.4;
export const PLANE_SCALE_MAX = 2.5;
/** Numbered lines in the note the V scrolls. */
export const NOTE_LINE_COUNT = 40;
/** Height of one of those lines, in px. */
export const NOTE_LINE_H = 34;
/** Visible height of the big note, in px. */
export const NOTE_VIEW_H = 360;
/** How far the note scrolls, in px, before its last line. */
export const PLANE_SCROLL_MAX = NOTE_LINE_COUNT * NOTE_LINE_H - NOTE_VIEW_H;

export interface PlaneView {
  /** Offset of the board, in screen px. */
  x: number;
  y: number;
  scale: number;
  /** The desktop in front, 0..PLANE_DESKS-1. */
  desk: number;
  /** True when the change should glide (recentre, desktop), false when it
   *  follows the hand frame by frame (pan, zoom). */
  glide: boolean;
  /** How far the note's text is scrolled, 0..PLANE_SCROLL_MAX. */
  scroll: number;
  /** The mock app pad is open. */
  padOpen: boolean;
  /** Windows closed on each desktop, front first. */
  closed: number[];
  /** The front window is full screen. */
  full: boolean;
}

export const INITIAL_PLANE: PlaneView = {
  x: 0, y: 0, scale: 1, desk: 0, glide: false, scroll: 0, padOpen: false,
  closed: new Array<number>(PLANE_DESKS).fill(0),
  full: false,
};

/**
 * The view after one operation.
 *
 * Zoom keeps the screen centre still (the offset scales with the board), as
 * the real board zooms around the view. Desktops wrap around: on a practice
 * board, a swipe that does nothing would read as a gesture not recognised.
 * A snap closes the front window of the desktop in front; once all are
 * closed, the recentre pose puts them back. A non-finite number leaves the
 * view as it was.
 */
export function stepPlane(v: PlaneView, op: StudioPlaneOp): PlaneView {
  switch (op.kind) {
    case 'pan':
      if (!Number.isFinite(op.dx) || !Number.isFinite(op.dy)) return v;
      return { ...v, x: v.x + op.dx, y: v.y + op.dy, glide: false };
    case 'zoom': {
      if (!Number.isFinite(op.factor) || op.factor <= 0) return v;
      const scale = Math.min(PLANE_SCALE_MAX, Math.max(PLANE_SCALE_MIN, v.scale * op.factor));
      const k = scale / v.scale;
      return { ...v, scale, x: v.x * k, y: v.y * k, glide: false };
    }
    case 'recenter':
      return { ...v, x: 0, y: 0, scale: 1, glide: true, closed: new Array<number>(PLANE_DESKS).fill(0), full: false };
    case 'fullscreen':
      return { ...v, full: !v.full };
    case 'desktop':
      return { ...v, desk: (v.desk + op.direction + PLANE_DESKS) % PLANE_DESKS, glide: true };
    case 'scroll':
      if (!Number.isFinite(op.dy)) return v;
      return { ...v, scroll: Math.min(PLANE_SCROLL_MAX, Math.max(0, v.scroll + op.dy)) };
    case 'pad':
      return { ...v, padOpen: !v.padOpen };
    case 'close': {
      if (v.padOpen) return { ...v, padOpen: false };
      if (v.full) return { ...v, full: false };
      const closed = v.closed.slice();
      closed[v.desk] = Math.min(PLANE_CARDS, (closed[v.desk] ?? 0) + 1);
      return { ...v, closed };
    }
  }
}
