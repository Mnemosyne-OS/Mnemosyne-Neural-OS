// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * sparkline — turning a series of samples into SVG polyline points.
 *
 * Pure and separate from the widget so the geometry is testable: an off-by-one
 * in the x-step or a silent divide-by-zero on a flat series produces a chart
 * that still LOOKS like a chart, which is the hardest kind of wrong to notice.
 *
 * @module lib/sparkline
 */

/** A fixed-length history of samples, oldest first. */
export function pushSample(history: number[], value: number, max: number): number[] {
  const next = [...history, value];
  return next.length > max ? next.slice(next.length - max) : next;
}

/**
 * Maps values to `x,y` pairs for an SVG `points` attribute.
 *
 * y is inverted (SVG grows downward) and clamped to the box, so a sample above
 * `maxValue` flattens against the top instead of drawing outside the viewport.
 * A single sample yields a single point — callers render that as a dot, not a
 * line, because one measurement is not a trend.
 */
export function toPolylinePoints(
  values: number[],
  width: number,
  height: number,
  maxValue = 100,
): string {
  if (values.length === 0 || width <= 0 || height <= 0) return '';
  const safeMax = maxValue > 0 ? maxValue : 1;
  // One sample sits at x=0; with n samples the last one lands exactly on `width`.
  const step = values.length > 1 ? width / (values.length - 1) : 0;

  return values
    .map((v, i) => {
      const clamped = Math.min(Math.max(v, 0), safeMax);
      const x = i * step;
      const y = height - (clamped / safeMax) * height;
      return `${Math.round(x * 10) / 10},${Math.round(y * 10) / 10}`;
    })
    .join(' ');
}
