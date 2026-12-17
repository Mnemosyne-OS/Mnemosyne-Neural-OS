// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * gaugeGeometry — the trigonometry behind a racing-style dial gauge.
 *
 * Pure and separate from the widget for the same reason as sparkline.ts: an
 * off-by-one in the sweep or a flipped sweep-flag draws an SVG path that still
 * looks like a dial, which is the hardest kind of wrong to notice by eye.
 *
 * Angles are degrees measured clockwise from straight up (0° = 12 o'clock),
 * matching how a car speedometer opens: the 0% and 100% ends sit below the
 * horizontal center, the needle sweeps up and over the top between them.
 *
 * @module lib/gaugeGeometry
 */

/** Where the dial starts (0%) and ends (100%), in degrees from up. */
export const GAUGE_SWEEP_START = -120;
export const GAUGE_SWEEP_END = 120;

export interface Point {
  x: number;
  y: number;
}

/** Maps a percentage to its angle on the dial. Clamped: a needle cannot point past either end. */
export function angleForPct(pct: number): number {
  const clamped = Math.min(100, Math.max(0, pct));
  return GAUGE_SWEEP_START + (clamped / 100) * (GAUGE_SWEEP_END - GAUGE_SWEEP_START);
}

/** A point at `radius` from (cx, cy), at `angleDeg` clockwise from up. */
export function pointOnDial(cx: number, cy: number, radius: number, angleDeg: number): Point {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: Math.round((cx + radius * Math.sin(rad)) * 100) / 100,
    y: Math.round((cy - radius * Math.cos(rad)) * 100) / 100,
  };
}

/**
 * SVG arc path `d` for the ring between two percentages of the dial.
 *
 * The sweep never exceeds GAUGE_SWEEP_END - GAUGE_SWEEP_START (240°), so
 * large-arc only trips for a segment wider than half the dial's own span —
 * the full 0→100 track is the one case that needs it.
 */
export function dialArcPath(cx: number, cy: number, radius: number, fromPct: number, toPct: number): string {
  const startAngle = angleForPct(fromPct);
  const endAngle = angleForPct(toPct);
  const start = pointOnDial(cx, cy, radius, startAngle);
  const end = pointOnDial(cx, cy, radius, endAngle);
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;
  return `M ${start.x} ${start.y} A ${radius} ${radius} 0 ${largeArc} 1 ${end.x} ${end.y}`;
}

/** Tick marks at even `step`% intervals, as [inner, outer] point pairs — one line per tick. */
export function dialTicks(cx: number, cy: number, outerRadius: number, innerRadius: number, step = 10): Array<[Point, Point]> {
  const ticks: Array<[Point, Point]> = [];
  for (let pct = 0; pct <= 100; pct += step) {
    const angle = angleForPct(pct);
    ticks.push([pointOnDial(cx, cy, innerRadius, angle), pointOnDial(cx, cy, outerRadius, angle)]);
  }
  return ticks;
}
