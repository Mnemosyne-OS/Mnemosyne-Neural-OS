// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * textScanModel — text found in a picture, and the two ways to change it
 * (doc 92 §20).
 *
 * The OCR answers in the picture's own PIXELS (a quadrilateral per line); the
 * studio works in FRACTIONS of the picture (zones, crops) and in board points
 * (planes). This module is the arithmetic between the three, kept pure so it
 * can be tested without a picture.
 *
 * @module studio/textScanModel
 */
import type { CropRect } from './cropGeometry';
import { makeText, TEXT_MAX_SIZE, TEXT_MIN_SIZE, type PlaneText } from './planeText';

/** One line of text as the studio holds it: the words, the OCR's quad, and its box in fractions. */
export interface ScanLine {
  text: string;
  score: number;
  /** The quadrilateral in the picture's pixels, as the OCR gave it (the eraser needs it). */
  quad: Array<[number, number]>;
  /** Its bounding box, in fractions of the picture. */
  box: CropRect;
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** The OCR's answer turned into lines the studio can draw, sorted top to bottom, left to right. */
export function toScanLines(
  lines: Array<{ text: string; score: number; box: Array<[number, number]> }>, w: number, h: number,
): ScanLine[] {
  if (!(w > 0) || !(h > 0)) return [];
  const out: ScanLine[] = [];
  for (const l of lines) {
    const text = l.text.trim();
    if (!text || l.box.length < 3) continue;
    const xs = l.box.map(q => q[0]);
    const ys = l.box.map(q => q[1]);
    const x = clamp01(Math.min(...xs) / w);
    const y = clamp01(Math.min(...ys) / h);
    const box = { x, y, w: clamp01(Math.max(...xs) / w) - x, h: clamp01(Math.max(...ys) / h) - y };
    if (box.w <= 0 || box.h <= 0) continue;
    out.push({ text, score: l.score, quad: l.box, box });
  }
  return out.sort((a, b) => (Math.abs(a.box.y - b.box.y) < a.box.h / 2 ? a.box.x - b.box.x : a.box.y - b.box.y));
}

/**
 * The zone a model redraws to change one line: the line's box with a margin of
 * half its height (the letters' descenders and glow live there), inside the picture.
 */
export function zoneForLine(line: ScanLine): CropRect {
  const m = line.box.h / 2;
  const x = clamp01(line.box.x - m);
  const y = clamp01(line.box.y - m);
  return { x, y, w: clamp01(line.box.x + line.box.w + m) - x, h: clamp01(line.box.y + line.box.h + m) - y };
}

/** #rrggbb from three channels. */
function hex(r: number, g: number, b: number): string {
  const c = (v: number): string => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

/**
 * The line's colours read off its pixels (RGBA, row after row, `w` wide):
 * the BACKGROUND is the median of the box's border, the TEXT is the average of
 * the pixels furthest from it (the strokes). A box with no pixel standing out
 * gives the colour that contrasts with the background, never a guess of the
 * same colour (invisible text).
 */
export function lineColors(pixels: ArrayLike<number>, w: number, h: number): { text: string; background: string } {
  if (w < 2 || h < 2 || pixels.length < w * h * 4) return { text: '#ffffff', background: '#000000' };
  const at = (x: number, y: number): [number, number, number] => {
    const i = (y * w + x) * 4;
    return [pixels[i] ?? 0, pixels[i + 1] ?? 0, pixels[i + 2] ?? 0];
  };
  const edge: Array<[number, number, number]> = [];
  for (let x = 0; x < w; x += 1) { edge.push(at(x, 0), at(x, h - 1)); }
  for (let y = 1; y < h - 1; y += 1) { edge.push(at(0, y), at(w - 1, y)); }
  const median = (k: 0 | 1 | 2): number => {
    const v = edge.map(p => p[k]).sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)] ?? 0;
  };
  const bg: [number, number, number] = [median(0), median(1), median(2)];
  const scored: Array<{ d: number; p: [number, number, number] }> = [];
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const p = at(x, y);
      scored.push({ d: Math.hypot(p[0] - bg[0], p[1] - bg[1], p[2] - bg[2]), p });
    }
  }
  scored.sort((a, b) => b.d - a.d);
  const top = scored.slice(0, Math.max(1, Math.floor(scored.length * 0.1))).filter(s => s.d > 40);
  const background = hex(...bg);
  if (top.length === 0) {
    const light = bg[0] * 0.299 + bg[1] * 0.587 + bg[2] * 0.114 > 140;
    return { text: light ? '#000000' : '#ffffff', background };
  }
  const avg = (k: 0 | 1 | 2): number => top.reduce((s, t) => s + t.p[k], 0) / top.length;
  return { text: hex(avg(0), avg(1), avg(2)), background };
}

/**
 * Where a text plane goes to stand in for an erased line: over the line, in
 * board points, its size taken from the line's height. The plane's box is the
 * one the board draws (`planeBox`), since a plane's height follows its picture.
 */
export function textPlaneFor(
  planeBox: { x: number; y: number; w: number; h: number }, line: ScanLine, value: string, color: string,
): { x: number; y: number; w: number; text: PlaneText } {
  const lineH = line.box.h * planeBox.h;
  // A line's box holds the cap height plus the descenders: the font size is a
  // little under it, or the new words come out taller than the old ones.
  const size = Math.round(Math.max(TEXT_MIN_SIZE, Math.min(TEXT_MAX_SIZE, lineH * 0.8)));
  return {
    x: Math.round(planeBox.x + line.box.x * planeBox.w),
    y: Math.round(planeBox.y + line.box.y * planeBox.h),
    // Room for a longer text than the old one: a line that wraps reads as broken.
    w: Math.max(40, Math.round(line.box.w * planeBox.w * 1.3)),
    text: { ...makeText(), value, size, color, weight: 700 },
  };
}
