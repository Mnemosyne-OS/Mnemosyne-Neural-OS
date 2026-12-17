// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * viewHistory.test.ts — the way back has to actually go back.
 *
 * The canvas moves the camera on its own now (a window unfolded, opened, rolled
 * up or closed). A "back" that needs four presses to undo one visible move, or
 * that grows without end while you explore, is worse than none: it teaches the
 * user the gesture cannot be trusted, and then the automatic moves cannot be
 * either.
 */
import { describe, it, expect } from 'vitest';
import { rememberView, sameView, VIEW_HISTORY_MAX, type CanvasView } from './viewHistory';

const view = (x: number, y: number, zoom = 1): CanvasView => ({ x, y, zoom });

describe('sameView', () => {
  it('reads a sub-pixel difference as the same place', () => {
    expect(sameView(view(100, 50), view(100.4, 50.2))).toBe(true);
  });

  it('reads a float-tail zoom as the same zoom', () => {
    // The double-click gesture settles on exactly 0.8 and comes back as
    // 0.7999999996 — the value that already broke the threshold test once.
    expect(sameView(view(0, 0, 0.8), view(0, 0, 0.7999999996))).toBe(true);
  });

  it('tells a real move apart, on either axis or on the zoom', () => {
    expect(sameView(view(0, 0), view(40, 0))).toBe(false);
    expect(sameView(view(0, 0), view(0, 40))).toBe(false);
    expect(sameView(view(0, 0, 1), view(0, 0, 0.5))).toBe(false);
  });
});

describe('rememberView', () => {
  it('remembers where a trip started', () => {
    expect(rememberView([], view(0, 0, 1), view(500, 300, 0.4))).toEqual([view(0, 0, 1)]);
  });

  it('records nothing for a trip that lands where it began', () => {
    // Framing everything when everything is already framed, focusing the window
    // already centred: real cases, and each one would cost a press of "back"
    // that visibly does nothing.
    expect(rememberView([], view(120, 80, 0.5), view(120.2, 80, 0.5))).toEqual([]);
  });

  it('stacks trips in order, so back walks them one at a time', () => {
    let stack = rememberView([], view(0, 0), view(10, 0));
    stack = rememberView(stack, view(10, 0), view(20, 0));
    expect(stack).toEqual([view(0, 0), view(10, 0)]);
    // Popping returns the most recent origin first.
    expect(stack[stack.length - 1]).toEqual(view(10, 0));
  });

  it('drops the oldest instead of growing forever', () => {
    let stack: CanvasView[] = [];
    for (let i = 0; i < VIEW_HISTORY_MAX + 5; i++) stack = rememberView(stack, view(i, 0), view(i + 1, 0));
    expect(stack).toHaveLength(VIEW_HISTORY_MAX);
    // The five oldest fell off the bottom, the newest is still on top.
    expect(stack[0]).toEqual(view(5, 0));
    expect(stack[stack.length - 1]).toEqual(view(VIEW_HISTORY_MAX + 4, 0));
  });

  it('never mutates the stack it was handed', () => {
    const stack = [view(1, 1)];
    rememberView(stack, view(2, 2), view(3, 3));
    expect(stack).toEqual([view(1, 1)]);
  });

  it('refuses to promise a return to a view it cannot read', () => {
    // A NaN pan or a zero zoom would be restored as a place the plane cannot
    // render — the trap this codebase keeps meeting: a fabricated value that
    // travels instead of being refused.
    for (const bad of [view(Number.NaN, 0), view(0, Number.NaN), view(0, 0, 0), view(0, 0, Number.NaN)]) {
      expect(rememberView([], bad, view(9, 9)), JSON.stringify(bad)).toEqual([]);
    }
  });
});
