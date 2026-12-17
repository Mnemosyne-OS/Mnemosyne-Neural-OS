// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * tourGeometry — where the spotlight's hole, its four blocking bands and the
 * bubble go (doc 247 §3). Pure: jsdom has no layout, so the arithmetic is
 * tested here and the component only measures and draws.
 *
 * @module lib/tours/tourGeometry
 */

/** A box in viewport pixels. */
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The viewport's size. */
export interface Viewport {
  width: number;
  height: number;
}

/** Space left around the lit element, so its edge is not cut by the veil. */
export const HOLE_PAD = 8;

/** Gap between the hole and the bubble. */
export const BUBBLE_GAP = 14;

/** Distance the bubble keeps from the viewport's edges. */
export const EDGE_MARGIN = 12;

/**
 * The union of the given boxes, padded and clipped to the viewport. Empty
 * boxes (a node that is mounted but not laid out) are ignored. `null` when no
 * box is left: the caller then shows no hole and no veil (fail open).
 */
export function unionBox(boxes: readonly Box[], vp: Viewport, pad = HOLE_PAD): Box | null {
  const real = boxes.filter(b => b.width > 0 && b.height > 0);
  if (real.length === 0) return null;
  let l = Infinity, t = Infinity, r = -Infinity, btm = -Infinity;
  for (const b of real) {
    l = Math.min(l, b.left);
    t = Math.min(t, b.top);
    r = Math.max(r, b.left + b.width);
    btm = Math.max(btm, b.top + b.height);
  }
  l = Math.max(0, l - pad);
  t = Math.max(0, t - pad);
  r = Math.min(vp.width, r + pad);
  btm = Math.min(vp.height, btm + pad);
  if (r <= l || btm <= t) return null;
  return { left: l, top: t, width: r - l, height: btm - t };
}

/**
 * The four bands that cover everything but the hole: top, bottom, left, right.
 * Together they tile the viewport exactly, with the hole left open, so a real
 * click inside the hole reaches whatever is under it whatever its z-index.
 */
export function veilBands(hole: Box, vp: Viewport): Box[] {
  const bottomTop = hole.top + hole.height;
  const rightLeft = hole.left + hole.width;
  return [
    { left: 0, top: 0, width: vp.width, height: hole.top },
    { left: 0, top: bottomTop, width: vp.width, height: Math.max(0, vp.height - bottomTop) },
    { left: 0, top: hole.top, width: hole.left, height: hole.height },
    { left: rightLeft, top: hole.top, width: Math.max(0, vp.width - rightLeft), height: hole.height },
  ];
}

/** Which side of the hole the bubble sits on. */
export type BubbleSide = 'right' | 'left' | 'below' | 'above' | 'center';

/**
 * Where the bubble goes: the first side of the hole with room for it (right,
 * left, below, above), then clamped into the viewport. No hole, or no side
 * with room: centred.
 */
export function placeBubble(
  hole: Box | null,
  bubble: { width: number; height: number },
  vp: Viewport,
): { left: number; top: number; side: BubbleSide } {
  const clampX = (x: number) => Math.min(Math.max(EDGE_MARGIN, x), Math.max(EDGE_MARGIN, vp.width - bubble.width - EDGE_MARGIN));
  const clampY = (y: number) => Math.min(Math.max(EDGE_MARGIN, y), Math.max(EDGE_MARGIN, vp.height - bubble.height - EDGE_MARGIN));
  const centred = { left: clampX((vp.width - bubble.width) / 2), top: clampY((vp.height - bubble.height) / 2), side: 'center' as const };
  if (!hole) return centred;

  const midY = hole.top + hole.height / 2 - bubble.height / 2;
  const midX = hole.left + hole.width / 2 - bubble.width / 2;
  const roomRight = vp.width - (hole.left + hole.width) - BUBBLE_GAP - EDGE_MARGIN;
  const roomLeft = hole.left - BUBBLE_GAP - EDGE_MARGIN;
  const roomBelow = vp.height - (hole.top + hole.height) - BUBBLE_GAP - EDGE_MARGIN;
  const roomAbove = hole.top - BUBBLE_GAP - EDGE_MARGIN;

  if (roomRight >= bubble.width) return { left: hole.left + hole.width + BUBBLE_GAP, top: clampY(midY), side: 'right' };
  if (roomLeft >= bubble.width) return { left: hole.left - BUBBLE_GAP - bubble.width, top: clampY(midY), side: 'left' };
  if (roomBelow >= bubble.height) return { left: clampX(midX), top: hole.top + hole.height + BUBBLE_GAP, side: 'below' };
  if (roomAbove >= bubble.height) return { left: clampX(midX), top: hole.top - BUBBLE_GAP - bubble.height, side: 'above' };
  return centred;
}

/** The point the ghost cursor aims at inside a box: its centre. */
export function aimPoint(box: Box): { x: number; y: number } {
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

/** Room under (or after) the last button below which the gap is too thin to aim at. */
const MIN_GAP = 16;

/**
 * A point of `container` that is on none of its buttons, along the
 * container's long axis (a column on the side, a row on top or at the
 * bottom). Used where a REAL right-click must land on empty space to do what
 * the ghost shows: the dock opens its "add an app / new folder" menu only when
 * the press is not on a button (`NavBar.handleDockCtx`).
 *
 * After the last button when there is room for it; otherwise the widest
 * empty stretch of what is VISIBLE of the container.
 *
 * 🪤 The dock scrolls (`overflow: auto`): with sixteen apps in a short window
 * the buttons run past its end, and "the far edge" (the first version) was
 * the tenth icon. Buttons are clipped to the container before measuring.
 */
export function gapPoint(container: Box, buttons: readonly Box[]): { x: number; y: number } {
  const vertical = container.height >= container.width;
  const start = vertical ? container.top : container.left;
  const end = start + (vertical ? container.height : container.width);
  // Each button as a [from, to] span on the axis, clipped to what is visible.
  const spans = buttons
    .filter(b => b.width > 0 && b.height > 0)
    .map(b => (vertical ? [b.top, b.top + b.height] : [b.left, b.left + b.width]) as [number, number])
    .map(([a, z]) => [Math.max(start, a), Math.min(end, z)] as [number, number])
    .filter(([a, z]) => z > a)
    .sort((p, q) => p[0] - q[0]);

  let at: number;
  const last = spans.reduce((m, [, z]) => Math.max(m, z), start);
  if (end - last >= MIN_GAP) {
    at = (last + end) / 2;
  } else {
    // The widest stretch between visible buttons (or before the first one).
    let best: [number, number] = [start, start];
    let cursor = start;
    for (const [a, z] of spans) {
      if (a - cursor > best[1] - best[0]) best = [cursor, a];
      cursor = Math.max(cursor, z);
    }
    if (end - cursor > best[1] - best[0]) best = [cursor, end];
    at = (best[0] + best[1]) / 2;
  }
  return vertical
    ? { x: container.left + container.width / 2, y: at }
    : { x: at, y: container.top + container.height / 2 };
}

/** True when the box is laid out and wholly inside the viewport. */
export function onScreen(box: Box, vp: Viewport): boolean {
  return box.width > 0 && box.height > 0 && box.left >= 0 && box.top >= 0
    && box.left + box.width <= vp.width && box.top + box.height <= vp.height;
}
