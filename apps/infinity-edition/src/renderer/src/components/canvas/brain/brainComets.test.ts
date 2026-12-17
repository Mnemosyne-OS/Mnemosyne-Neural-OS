// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * brainComets.test.ts — where a comet lands, the curve it flies, and when a
 * volley takes off and ends.
 */
import { describe, it, expect } from 'vitest';
import {
  makeVolley, borderPoint, cometPath, bezier, cometProgress, firstLanding, volleyOver, stepVolleys,
  VOLLEY_WAIT_S, HALO_S, type Rect,
} from './brainComets';

const RECT: Rect = { left: 400, top: 200, width: 400, height: 300 };
const onBorder = (p: { x: number; y: number }, r: Rect) => {
  const eps = 1e-6;
  const inX = p.x >= r.left - eps && p.x <= r.left + r.width + eps;
  const inY = p.y >= r.top - eps && p.y <= r.top + r.height + eps;
  const onV = Math.abs(p.x - r.left) < eps || Math.abs(p.x - r.left - r.width) < eps;
  const onH = Math.abs(p.y - r.top) < eps || Math.abs(p.y - r.top - r.height) < eps;
  return inX && inY && (onV || onH);
};

describe('makeVolley', () => {
  it('the same seed makes the same volley, another seed another one', () => {
    expect(makeVolley(1, 'chat', 5, 0, 7)).toEqual(makeVolley(1, 'chat', 5, 0, 7));
    expect(makeVolley(1, 'chat', 5, 0, 7).comets).not.toEqual(makeVolley(1, 'chat', 5, 0, 8).comets);
  });

  it('as many comets as asked, none for a count that is not one, and not started', () => {
    expect(makeVolley(0, 'w', 7, 3, 1).comets).toHaveLength(7);
    expect(makeVolley(0, 'w', -2, 3, 1).comets).toHaveLength(0);
    expect(makeVolley(0, 'w', 7, 3, 1).start).toBeNull();
  });
});

describe('where a comet lands', () => {
  it('a ray from the centre leaves the box on its border, outward', () => {
    for (let a = -Math.PI; a < Math.PI; a += 0.37) {
      const { p, out } = borderPoint(RECT, a);
      expect(onBorder(p, RECT)).toBe(true);
      expect(Math.hypot(out.x, out.y)).toBeCloseTo(1, 9);
    }
  });

  it('lands on the side facing the region, and bulges out before landing', () => {
    // The region to the left of the window: an unspread comet lands on its left edge.
    const comet = { delay: 0, dur: 1, spread: 0, lift: 120, bend: 0 };
    const start = { x: 100, y: 350 };
    const { ctrl, end } = cometPath(start, RECT, comet);
    expect(end.x).toBeCloseTo(RECT.left, 9);
    expect(end.y).toBeCloseTo(350, 9);
    // The curve's control point is outside the window, past that edge.
    expect(ctrl.x).toBeLessThan(RECT.left);
  });

  it('a region hidden behind the window still sends comets out and back onto its edge', () => {
    const comet = { delay: 0, dur: 1, spread: 0.4, lift: 150, bend: 30 };
    const start = { x: 590, y: 360 }; // behind the window, a little left of its centre
    const { ctrl, end } = cometPath(start, RECT, comet);
    expect(onBorder(end, RECT)).toBe(true);
    const inside = ctrl.x > RECT.left && ctrl.x < RECT.left + RECT.width && ctrl.y > RECT.top && ctrl.y < RECT.top + RECT.height;
    expect(inside).toBe(false);
    // Somewhere on the way it is outside the window, so it is seen.
    const seen = [0.6, 0.7, 0.8, 0.9].some(e => {
      const q = bezier(start, ctrl, end, e);
      return q.x < RECT.left || q.x > RECT.left + RECT.width || q.y < RECT.top || q.y > RECT.top + RECT.height;
    });
    expect(seen).toBe(true);
  });

  it('the curve starts at the region and ends where it lands', () => {
    const a = { x: 0, y: 0 }, c = { x: 50, y: -80 }, b = { x: 100, y: 10 };
    expect(bezier(a, c, b, 0)).toEqual(a);
    expect(bezier(a, c, b, 1)).toEqual(b);
  });
});

describe('a volley in time', () => {
  const v = { ...makeVolley(0, 'chat', 4, 10, 3), start: 10 };

  it('a comet has not left before its delay, flies, then lands', () => {
    const c = v.comets[0]!;
    expect(cometProgress(v, c, 10 + c.delay - 0.01)).toBeLessThan(0);
    expect(cometProgress(v, c, 10 + c.delay + c.dur / 2)).toBeCloseTo(0.5, 6);
    expect(cometProgress(v, c, 10 + c.delay + c.dur)).toBeCloseTo(1, 6);
    expect(cometProgress({ ...v, start: null }, c, 99)).toBeNull();
  });

  it('the halo starts with the first landing', () => {
    const first = Math.min(...v.comets.map(c => c.delay + c.dur));
    expect(firstLanding(v)).toBeCloseTo(10 + first, 9);
  });

  it('is over once every comet landed and the halo is gone, not before', () => {
    const last = Math.max(...v.comets.map(c => c.delay + c.dur));
    expect(volleyOver(v, 10 + last - 0.01)).toBe(false);
    expect(volleyOver(v, 10 + last + 2 * HALO_S + 1)).toBe(true);
  });

  it('a volley that never found its window is dropped after the wait', () => {
    const waiting = makeVolley(0, 'nowhere', 4, 10, 3);
    expect(volleyOver(waiting, 10 + VOLLEY_WAIT_S - 0.1)).toBe(false);
    expect(volleyOver(waiting, 10 + VOLLEY_WAIT_S + 0.1)).toBe(true);
  });
});

describe('stepVolleys', () => {
  it('takes off on the frame its window is found, not before', () => {
    const waiting = [makeVolley(0, 'chat', 3, 10, 1)];
    expect(stepVolleys(waiting, 10.5, () => false)[0]!.start).toBeNull();
    expect(stepVolleys(waiting, 10.8, () => true)[0]!.start).toBe(10.8);
  });

  it('stops a volley whose window went away, keeps one still flying', () => {
    const flying = [{ ...makeVolley(0, 'chat', 3, 10, 1), start: 10 }];
    expect(stepVolleys(flying, 10.2, () => false)).toEqual([]);
    expect(stepVolleys(flying, 10.2, () => true)).toHaveLength(1);
  });
});
