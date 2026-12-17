// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * neuralHull — the convex hull of a set of screen points (Andrew's monotone
 * chain), for the group and vault outlines of the 2D graph.
 *
 * The outlines used to be CIRCLES around each group's bounding box: with two
 * groups side by side the circles overlapped each other and half the graph,
 * and a long flat group got a circle as tall as it was wide. A hull follows
 * the group's real shape; padded and rounded at draw time it reads as a blob
 * around exactly those nodes and nothing else.
 *
 * Pure, so the geometry can be tested without a canvas.
 */

export interface Pt { x: number; y: number }

/**
 * Hull vertices in counter-clockwise order, duplicates removed. Zero points
 * give an empty hull; one point gives itself; two give the segment; collinear
 * points give their two extremes.
 */
export function convexHull(points: ReadonlyArray<Pt>): Pt[] {
  const pts = [...points]
    .sort((a, b) => a.x - b.x || a.y - b.y)
    .filter((p, i, arr) => {
      const prev = arr[i - 1];
      return !prev || p.x !== prev.x || p.y !== prev.y;
    });
  if (pts.length < 3) return pts;

  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  /** The turn the chain's last two points make toward `p`; a left turn keeps them. */
  const turn = (chain: Pt[], p: Pt): number => {
    const a = chain[chain.length - 2];
    const b = chain[chain.length - 1];
    return a && b ? cross(a, b, p) : 1;
  };
  const extend = (chain: Pt[], p: Pt): void => {
    while (chain.length >= 2 && turn(chain, p) <= 0) chain.pop();
    chain.push(p);
  };

  const lower: Pt[] = [];
  for (const p of pts) extend(lower, p);
  const upper: Pt[] = [];
  for (const p of [...pts].reverse()) extend(upper, p);
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/** Arithmetic centre of the hull's vertices — where a group label sits. */
export function hullCentroid(hull: ReadonlyArray<Pt>): Pt {
  if (hull.length === 0) return { x: 0, y: 0 };
  let x = 0, y = 0;
  for (const p of hull) { x += p.x; y += p.y; }
  return { x: x / hull.length, y: y / hull.length };
}

/** The topmost y of the hull — the label goes just above it. */
export function hullTop(hull: ReadonlyArray<Pt>): number {
  let top = Infinity;
  for (const p of hull) if (p.y < top) top = p.y;
  return top;
}
