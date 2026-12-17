// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * reliefField — the density of memory under the constellation, as a
 * topographic map: faint bands and contour lines, peaks where the human wrote
 * the most on one subject.
 *
 * Computed in WORLD coordinates, once per arrangement (the layout, not the
 * camera): the frame then stamps it with one `drawImage` under the nodes,
 * placed by the same pan and zoom. Nothing here runs per frame.
 *
 * The field is a Gaussian blur of the point counts on a grid; bands are its square root
 * cut into BANDS levels (a raw density is all peak and no slope); the contour
 * lines are traced by marching squares at each band's threshold, as vectors.
 */
import type { OwnedClampedBytes } from '../../../../shared/lib/ownedBuffer';

export const RELIEF_BANDS = 9;

/** One contour level: flat pairs of world points (x1, y1, x2, y2, …). */
export interface ReliefContour {
  level: number;
  segments: Float32Array;
}

export interface ReliefImage {
  /** RGBA pixels, `width × height`. */
  data: OwnedClampedBytes;
  width: number;
  height: number;
  /** The world rectangle the image covers. */
  x: number;
  y: number;
  w: number;
  h: number;
  /**
   * The contour lines, in WORLD coordinates. Drawn as vectors they stay sharp
   * at any zoom; the image above is only the soft tint of the bands (a
   * one-pixel contour in a 360-pixel image read as a staircase once zoomed).
   */
  contours: ReliefContour[];
}

/**
 * Marching squares on `field` at `threshold`: the segments where the field
 * crosses it, each end placed on its cell edge by linear interpolation, in
 * grid units.
 */
export function marchingSquares(field: Float32Array, width: number, height: number, threshold: number): number[] {
  const out: number[] = [];
  const at = (x: number, y: number): number => field[y * width + x] ?? 0;
  const lerp = (a: number, b: number): number => (a === b ? 0.5 : (threshold - a) / (b - a));
  for (let y = 0; y < height - 1; y++) {
    for (let x = 0; x < width - 1; x++) {
      const tl = at(x, y), tr = at(x + 1, y), br = at(x + 1, y + 1), bl = at(x, y + 1);
      const c = (tl >= threshold ? 8 : 0) | (tr >= threshold ? 4 : 0) | (br >= threshold ? 2 : 0) | (bl >= threshold ? 1 : 0);
      if (c === 0 || c === 15) continue;
      const top: [number, number] = [x + lerp(tl, tr), y];
      const right: [number, number] = [x + 1, y + lerp(tr, br)];
      const bottom: [number, number] = [x + lerp(bl, br), y + 1];
      const left: [number, number] = [x, y + lerp(tl, bl)];
      const seg = (a: [number, number], b: [number, number]): void => { out.push(a[0], a[1], b[0], b[1]); };
      switch (c) {
        case 1: case 14: seg(left, bottom); break;
        case 2: case 13: seg(bottom, right); break;
        case 3: case 12: seg(left, right); break;
        case 4: case 11: seg(top, right); break;
        case 6: case 9: seg(top, bottom); break;
        case 7: case 8: seg(left, top); break;
        // Saddles: two segments; which pairing is a convention, both are contours.
        case 5: seg(left, top); seg(bottom, right); break;
        case 10: seg(top, right); seg(left, bottom); break;
      }
    }
  }
  return out;
}

/** `#rrggbb` → [r, g, b]; anything else is a cool blue. */
function rgb(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m?.[1]) return [70, 140, 230];
  const v = parseInt(m[1], 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/**
 * The relief of `points` (world x, y), or null when there are too few to have
 * a relief. `longSide` is the image's longer side in pixels; `color` tints it.
 */
export function buildRelief(
  points: ReadonlyArray<{ x: number; y: number }>,
  color: string,
  longSide = 360,
): ReliefImage | null {
  if (points.length < 3) return null;
  const g = gridOf(points, longSide);
  if (!g) return null;
  const { width, height, minX, minY, ww, wh } = g;

  // Each point is counted in its cell, then the counts are blurred by a
  // Gaussian in two 1-D passes (separable): a direct 2-D splat costs
  // points × kernel², ~22 million steps at 10 000 points.
  const counts = countCells(points, g);
  const field = blurField(counts, width, height, longSide);

  let max = 0;
  for (let k = 0; k < field.length; k++) if ((field[k] ?? 0) > max) max = (field[k] ?? 0);
  if (max <= 0) return null;
  const band = new Uint8Array(field.length);
  for (let k = 0; k < field.length; k++) band[k] = Math.min(RELIEF_BANDS, Math.floor(Math.sqrt((field[k] ?? 0) / max) * RELIEF_BANDS));

  const data = tintBands(band, width, height, color);
  const contours = contoursOf(field, g, max);
  return { data, width, height, x: minX, y: minY, w: ww, h: wh, contours };
}

/** The grid laid over the points: its world origin and extent, its scale, its size in cells. */
interface ReliefGrid { minX: number; minY: number; ww: number; wh: number; scale: number; width: number; height: number }

/** The bounds of the finite points, padded, and the grid that covers them; null when no point is finite. */
function gridOf(points: ReadonlyArray<{ x: number; y: number }>, longSide: number): ReliefGrid | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
  }
  if (!Number.isFinite(minX)) return null;
  // A margin so the outer contours close instead of running off the edge.
  const pad = Math.max(maxX - minX, maxY - minY) * 0.12 + 20;
  minX -= pad; minY -= pad; maxX += pad; maxY += pad;
  const ww = maxX - minX, wh = maxY - minY;
  const scale = longSide / Math.max(ww, wh);
  const width = Math.max(8, Math.round(ww * scale));
  const height = Math.max(8, Math.round(wh * scale));
  return { minX, minY, ww, wh, scale, width, height };
}

/** How many finite points fall in each cell of the grid. */
function countCells(points: ReadonlyArray<{ x: number; y: number }>, grid: ReliefGrid): Float32Array {
  const { minX, minY, scale, width, height } = grid;
  const counts = new Float32Array(width * height);
  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const gx = Math.min(width - 1, Math.max(0, Math.round((p.x - minX) * scale)));
    const gy = Math.min(height - 1, Math.max(0, Math.round((p.y - minY) * scale)));
    counts[gy * width + gx] = (counts[gy * width + gx] ?? 0) + 1;
  }
  return counts;
}

/** The counts blurred by a Gaussian, across the rows then down the columns. */
function blurField(counts: Float32Array, width: number, height: number, longSide: number): Float32Array {
  // The kernel is ~2.5 % of the long side, so it scales with the map.
  const sigma = Math.max(2, longSide * 0.025);
  const rad = Math.ceil(sigma * 2.5);
  const kernel = new Float32Array(2 * rad + 1);
  for (let i = -rad; i <= rad; i++) kernel[i + rad] = Math.exp(-(i * i) / (2 * sigma * sigma));
  const tmp = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let acc = 0;
      for (let i = -rad; i <= rad; i++) {
        const xx = x + i;
        if (xx >= 0 && xx < width) acc += (counts[y * width + xx] ?? 0) * (kernel[i + rad] ?? 0);
      }
      tmp[y * width + x] = acc;
    }
  }
  const field = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let acc = 0;
      for (let j = -rad; j <= rad; j++) {
        const yy = y + j;
        if (yy >= 0 && yy < height) acc += (tmp[yy * width + x] ?? 0) * (kernel[j + rad] ?? 0);
      }
      field[y * width + x] = acc;
    }
  }
  return field;
}

/** The RGBA tint of the bands: `color`, more opaque with each band up. */
function tintBands(band: Uint8Array, width: number, height: number, color: string): OwnedClampedBytes {
  const [r, g, b] = rgb(color);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let k = 0; k < band.length; k++) {
    const bk = band[k] ?? 0;
    if (bk === 0) continue;
    const o = k * 4;
    data[o] = r; data[o + 1] = g; data[o + 2] = b;
    // A band is a tint that deepens with height; the lines are the contours.
    data[o + 3] = 6 + bk * 5;
  }
  return data;
}

/**
 * A band's edge is where sqrt(field / max) crosses level / BANDS, i.e. where
 * the field crosses max · (level / BANDS)². Grid → world: / scale, + min.
 */
function contoursOf(field: Float32Array, cells: ReliefGrid, max: number): ReliefContour[] {
  const { minX, minY, scale, width, height } = cells;
  const contours: ReliefContour[] = [];
  for (let level = 1; level <= RELIEF_BANDS; level++) {
    const grid = marchingSquares(field, width, height, max * (level / RELIEF_BANDS) ** 2);
    if (grid.length === 0) continue;
    const segments = new Float32Array(grid.length);
    for (let i = 0; i < grid.length; i += 2) {
      segments[i] = minX + (grid[i] ?? 0) / scale;
      segments[i + 1] = minY + (grid[i + 1] ?? 0) / scale;
    }
    contours.push({ level, segments });
  }
  return contours;
}
