// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * railFoldDirection.test — one rule for every fold arrow of the rail.
 *
 * The arrow points the way the group will move: folded, where it grows;
 * open, back the way it folds. A group pinned to the rail's start grows toward
 * the end, one pinned to the end grows toward the start.
 */
import { describe, it, expect } from 'vitest';
import {
  railFoldDirection, railCollapseDirection, railEdgeAngle, foldDirectionAngle,
  type FoldAnchor, type FoldDirection,
} from './railFoldDirection';

describe('railFoldDirection', () => {
  const CASES: Array<[vertical: boolean, anchor: FoldAnchor, open: boolean, dir: FoldDirection]> = [
    // The desktop pager: pinned to the start, spreads toward the end.
    [false, 'start', false, 'right'],
    [false, 'start', true, 'left'],
    [true, 'start', false, 'down'],
    [true, 'start', true, 'up'],
    // The system tools: pinned to the end, open toward the start.
    [false, 'end', false, 'left'],
    [false, 'end', true, 'right'],
    [true, 'end', false, 'up'],
    [true, 'end', true, 'down'],
  ];

  it.each(CASES)('vertical=%s anchor=%s open=%s → %s', (vertical, anchor, open, dir) => {
    expect(railFoldDirection({ vertical, anchor, open })).toBe(dir);
  });

  it('on a row, both unfold arrows point at the dock between them', () => {
    expect(railFoldDirection({ vertical: false, anchor: 'start', open: false })).toBe('right');
    expect(railFoldDirection({ vertical: false, anchor: 'end', open: false })).toBe('left');
  });
});

describe('railCollapseDirection — the rail hides off its own edge', () => {
  it.each([
    ['left', false, 'left'], ['left', true, 'right'],
    ['right', false, 'right'], ['right', true, 'left'],
    ['top', false, 'up'], ['top', true, 'down'],
    ['bottom', false, 'down'], ['bottom', true, 'up'],
  ] as const)('rail on %s, collapsed=%s → %s', (side, collapsed, dir) => {
    expect(railCollapseDirection(side, collapsed)).toBe(dir);
  });
});

describe('railEdgeAngle — an icon drawn for a left rail, turned to the edge', () => {
  it('turns the left-pointing collapse arrow to the direction it must show', () => {
    // A left-pointing drawing sits at 180°; turned by the edge angle it must land
    // on the direction railCollapseDirection asks for, on every edge.
    for (const side of ['left', 'right', 'top', 'bottom'] as const) {
      const turned = (((foldDirectionAngle('left') + railEdgeAngle(side)) % 360) + 360) % 360;
      const wanted = ((foldDirectionAngle(railCollapseDirection(side, false)) % 360) + 360) % 360;
      expect(turned, side).toBe(wanted);
    }
  });

  it('leaves a left rail as drawn', () => {
    expect(railEdgeAngle('left')).toBe(0);
  });
});

describe('foldDirectionAngle', () => {
  it('turns a right-pointing drawing to each direction', () => {
    expect(foldDirectionAngle('right')).toBe(0);
    expect(foldDirectionAngle('down')).toBe(90);
    expect(foldDirectionAngle('left')).toBe(180);
    expect(foldDirectionAngle('up')).toBe(-90);
  });

  it('every fold is a half turn', () => {
    expect(Math.abs(foldDirectionAngle('left') - foldDirectionAngle('right'))).toBe(180);
    expect(Math.abs(foldDirectionAngle('down') - foldDirectionAngle('up'))).toBe(180);
  });
});
