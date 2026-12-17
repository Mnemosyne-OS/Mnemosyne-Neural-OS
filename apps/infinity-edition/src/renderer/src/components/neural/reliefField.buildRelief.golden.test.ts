// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * buildRelief, pinned before it is split (CONVENTIONS §4.3).
 *
 * Small images (a long side of 24 to 64 px) so every pixel and every contour
 * point is in the reference: the null answers (too few points, none finite),
 * points with NaN and infinite coordinates, one dense peak, several peaks, a
 * line, a tall board, every point on one spot, colours that are and are not
 * `#rrggbb`. Recorded: the image's size and world rectangle, its RGBA bytes,
 * and every contour's level and world segments.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { buildRelief } from './reliefField';
import { checkGolden, playTwice } from '../../testing/goldenKit';

type P = { x: number; y: number };
const ring = (cx: number, cy: number, r: number, n: number): P[] =>
  Array.from({ length: n }, (_, k) => ({ x: cx + Math.cos(k * 2.4) * r * Math.sqrt((k + 0.5) / n), y: cy + Math.sin(k * 2.4) * r * Math.sqrt((k + 0.5) / n) }));

interface Scenario { name: string; points: () => P[]; color?: string; longSide?: number }
const SCENARIOS: Scenario[] = [
  { name: 'two points: no relief', points: () => [{ x: 0, y: 0 }, { x: 1, y: 1 }] },
  { name: 'no finite point', points: () => [{ x: Number.NaN, y: 0 }, { x: 1, y: Number.POSITIVE_INFINITY }, { x: Number.NaN, y: Number.NaN }] },
  { name: 'one dense peak', points: () => ring(0, 0, 40, 60), longSide: 32 },
  {
    name: 'three peaks, unequal, and some unreadable points',
    points: () => [...ring(-200, 0, 30, 40), ...ring(150, 60, 60, 25), ...ring(20, -180, 10, 8), { x: Number.NaN, y: 3 }, { x: 4, y: Number.NEGATIVE_INFINITY }],
    color: '#E8BA5A', longSide: 48,
  },
  { name: 'a line of points', points: () => Array.from({ length: 30 }, (_, i) => ({ x: i * 20, y: i * 2 })), color: 'not a colour', longSide: 40 },
  { name: 'a tall board', points: () => Array.from({ length: 25 }, (_, i) => ({ x: (i % 3) * 5, y: i * 40 })), color: '#123', longSide: 36 },
  { name: 'every point on one spot', points: () => Array.from({ length: 5 }, () => ({ x: 7, y: -3 })), longSide: 24 },
  { name: 'a sparse field at the default size', points: () => [{ x: 0, y: 0 }, { x: 900, y: 0 }, { x: 450, y: 500 }], color: '#00ff80' },
  { name: 'a long side of 64, saddles between peaks', points: () => [...ring(0, 0, 20, 30), ...ring(90, 90, 20, 30), ...ring(0, 90, 15, 12), ...ring(90, 0, 15, 12)], longSide: 64 },
];

const r6 = (v: number): string => {
  const x = Math.round(v * 1e6) / 1e6;
  return Object.is(x, -0) ? '0' : String(x);
};

/** The bytes, run-length coded (`value*count`): the image is mostly empty. */
function rle(a: Uint8ClampedArray): string {
  const out: string[] = [];
  let i = 0;
  while (i < a.length) {
    let j = i;
    while (j < a.length && a[j] === a[i]) j++;
    out.push(j - i > 1 ? `${a[i]}*${j - i}` : String(a[i]));
    i = j;
  }
  return out.join(' ');
}

function play(s: Scenario): unknown {
  const img = buildRelief(s.points(), s.color ?? '#4a90e2', s.longSide);
  if (!img) return null;
  return {
    width: img.width, height: img.height,
    rect: [img.x, img.y, img.w, img.h].map(r6),
    data: rle(img.data),
    contours: img.contours.map((c) => ({ level: c.level, n: c.segments.length, segments: Array.from(c.segments, r6).join(' ') })),
  };
}

const GOLDEN = join(__dirname, 'reliefField.buildRelief.golden.json');

describe('buildRelief, pinned (golden)', () => {
  it('every population gives exactly the relief it gave before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
