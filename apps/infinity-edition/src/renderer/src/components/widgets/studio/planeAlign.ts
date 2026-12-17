// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * planeAlign — lining several planes up, and spacing them evenly (doc 92 §17.6).
 *
 * Works on BOXES, not planes: a plane stores its width and its height follows
 * the picture, so the caller measures the boxes (what the board draws) and
 * this only does the arithmetic. It returns where each box's top-left corner
 * goes; unchanged boxes are left out, so "already aligned" moves nothing.
 *
 * @module studio/planeAlign
 */

export interface AlignBox { id: string; x: number; y: number; w: number; h: number }

export type AlignHow = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';
export type DistributeHow = 'horizontal' | 'vertical';

export const ALIGN_HOWS: ReadonlyArray<AlignHow> = ['left', 'hcenter', 'right', 'top', 'vcenter', 'bottom'];

/** Each box moved onto the group's shared edge or centre line. Fewer than two = nothing. */
export function alignBoxes(boxes: AlignBox[], how: AlignHow): Array<{ id: string; x: number; y: number }> {
  if (boxes.length < 2) return [];
  const left = Math.min(...boxes.map(b => b.x));
  const right = Math.max(...boxes.map(b => b.x + b.w));
  const top = Math.min(...boxes.map(b => b.y));
  const bottom = Math.max(...boxes.map(b => b.y + b.h));
  const out: Array<{ id: string; x: number; y: number }> = [];
  for (const b of boxes) {
    let { x, y } = b;
    if (how === 'left') x = left;
    else if (how === 'right') x = right - b.w;
    else if (how === 'hcenter') x = (left + right) / 2 - b.w / 2;
    else if (how === 'top') y = top;
    else if (how === 'bottom') y = bottom - b.h;
    else y = (top + bottom) / 2 - b.h / 2;
    x = Math.round(x);
    y = Math.round(y);
    if (x !== b.x || y !== b.y) out.push({ id: b.id, x, y });
  }
  return out;
}

/**
 * Equal GAPS between neighbours along one axis, the two outer boxes staying
 * where they are. Gaps, not centres: planes of different sizes spaced by their
 * centres look uneven, which is the thing this exists to fix. Fewer than three
 * boxes = nothing to space.
 */
export function distributeBoxes(boxes: AlignBox[], how: DistributeHow): Array<{ id: string; x: number; y: number }> {
  if (boxes.length < 3) return [];
  const horizontal = how === 'horizontal';
  const start = (b: AlignBox): number => (horizontal ? b.x : b.y);
  const size = (b: AlignBox): number => (horizontal ? b.w : b.h);
  const sorted = [...boxes].sort((a, b) => start(a) - start(b) || a.id.localeCompare(b.id));
  const first = sorted[0] as AlignBox;
  const last = sorted[sorted.length - 1] as AlignBox;
  const span = start(last) + size(last) - start(first);
  const filled = sorted.reduce((sum, b) => sum + size(b), 0);
  const gap = (span - filled) / (sorted.length - 1);
  const out: Array<{ id: string; x: number; y: number }> = [];
  let at = start(first);
  for (const b of sorted) {
    const next = Math.round(at);
    if (next !== start(b)) out.push({ id: b.id, x: horizontal ? next : b.x, y: horizontal ? b.y : next });
    at += size(b) + gap;
  }
  return out;
}
