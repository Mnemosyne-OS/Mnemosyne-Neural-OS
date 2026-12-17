// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { alignBoxes, distributeBoxes, type AlignBox } from './planeAlign';

const B = (id: string, x: number, y: number, w: number, h: number): AlignBox => ({ id, x, y, w, h });
const at = (moves: Array<{ id: string; x: number; y: number }>) => Object.fromEntries(moves.map(m => [m.id, [m.x, m.y]]));

describe('planeAlign — lining up (doc 92 §17.6)', () => {
  const boxes = [B('a', 0, 0, 100, 50), B('b', 200, 100, 50, 100)];

  it('edges and centres, on both axes', () => {
    expect(at(alignBoxes(boxes, 'left'))).toEqual({ b: [0, 100] });
    expect(at(alignBoxes(boxes, 'right'))).toEqual({ a: [150, 0] });
    expect(at(alignBoxes(boxes, 'hcenter'))).toEqual({ a: [75, 0], b: [100, 100] });
    expect(at(alignBoxes(boxes, 'top'))).toEqual({ b: [200, 0] });
    expect(at(alignBoxes(boxes, 'bottom'))).toEqual({ a: [0, 150] });
    expect(at(alignBoxes(boxes, 'vcenter'))).toEqual({ a: [0, 75], b: [200, 50] });
  });

  it('one box, or boxes already aligned, move nothing', () => {
    expect(alignBoxes([B('a', 5, 5, 10, 10)], 'left')).toEqual([]);
    expect(alignBoxes([B('a', 0, 0, 10, 10), B('b', 0, 50, 20, 10)], 'left')).toEqual([]);
  });
});

describe('planeAlign — spacing evenly', () => {
  it('equal GAPS between neighbours, the two ends staying put, whatever the sizes', () => {
    const boxes = [B('a', 0, 0, 100, 10), B('b', 110, 0, 20, 10), B('c', 300, 0, 50, 10)];
    // Span 0..350, filled 170, two gaps of 90: b starts at 190.
    expect(at(distributeBoxes(boxes, 'horizontal'))).toEqual({ b: [190, 0] });
    const down = [B('a', 0, 0, 10, 100), B('b', 0, 110, 10, 20), B('c', 0, 300, 10, 50)];
    expect(at(distributeBoxes(down, 'vertical'))).toEqual({ b: [0, 190] });
  });

  it('reads the order from where the boxes are, not from the list', () => {
    const boxes = [B('c', 300, 0, 50, 10), B('a', 0, 0, 100, 10), B('b', 110, 0, 20, 10)];
    expect(at(distributeBoxes(boxes, 'horizontal'))).toEqual({ b: [190, 0] });
  });

  it('fewer than three boxes: nothing to space', () => {
    expect(distributeBoxes([B('a', 0, 0, 1, 1), B('b', 9, 0, 1, 1)], 'horizontal')).toEqual([]);
  });
});
