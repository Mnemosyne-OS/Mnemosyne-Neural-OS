// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * floatingOrbModel — the orb out of Mnemosyne, the pure half (doc 156).
 * Pinned: a stored place that is garbage or half a centre is NO place; the
 * window keeps the orb's centre still when it grows and shrinks; it never
 * leaves the work area; the relay list is one list.
 */
import { describe, it, expect } from 'vitest';
import {
  FLOATING_ORB_PX, ORB_BARE_SIZE, ORB_LIVE_CENTRE_Y, ORB_LIVE_SIZE, ORB_REST_SIZE, ORB_RELAY_EVENTS, ORB_RELAY_RAISES,
  coerceOrbDrag, coerceOrbPlace, defaultOrbCentre, isOrbRelayEvent, isOrbShape, orbCentreOf, orbHitsAt, orbWindowBounds, toOrbShape, type Rect,
} from './floatingOrbModel';

const WORK: Rect = { x: 0, y: 0, width: 1920, height: 1040 };

describe('coerceOrbPlace', () => {
  it('reads garbage as closed with no place, never as (0, 0)', () => {
    for (const raw of [null, undefined, 'x', 42, [], {}]) {
      expect(coerceOrbPlace(raw)).toEqual({ open: false, cx: null, cy: null });
    }
  });

  it('refuses half a centre', () => {
    expect(coerceOrbPlace({ open: true, cx: 300 })).toEqual({ open: true, cx: null, cy: null });
    expect(coerceOrbPlace({ cx: Number.NaN, cy: 4 })).toEqual({ open: false, cx: null, cy: null });
  });

  it('keeps a real place, and only a true `open` opens', () => {
    expect(coerceOrbPlace({ open: true, cx: 300, cy: 200 })).toEqual({ open: true, cx: 300, cy: 200 });
    expect(coerceOrbPlace({ open: 'yes', cx: 300, cy: 200 }).open).toBe(false);
  });
});

describe('orbWindowBounds', () => {
  it('keeps the orb centre where it was, at rest and live', () => {
    for (const expanded of [false, true]) {
      const b = orbWindowBounds(900, 500, expanded, WORK);
      expect(orbCentreOf(b, expanded)).toEqual({ cx: 900, cy: 500 });
    }
  });

  it('grows around the orb, not from its corner', () => {
    const rest = orbWindowBounds(900, 500, false, WORK);
    const live = orbWindowBounds(900, 500, true, WORK);
    expect(rest.width).toBe(ORB_REST_SIZE);
    expect(live.width).toBe(ORB_LIVE_SIZE.width);
    expect(live.height).toBe(ORB_LIVE_SIZE.height);
    expect(orbCentreOf(live, true)).toEqual(orbCentreOf(rest, false));
  });

  it('never leaves the work area (the orb moves instead)', () => {
    const work: Rect = { x: 100, y: 50, width: 800, height: 600 };
    for (const [cx, cy] of [[-500, -500], [5000, 5000], [100, 640], [890, 60]]) {
      for (const expanded of [false, true]) {
        const b = orbWindowBounds(cx as number, cy as number, expanded, work);
        expect(b.x).toBeGreaterThanOrEqual(work.x);
        expect(b.y).toBeGreaterThanOrEqual(work.y);
        expect(b.x + b.width).toBeLessThanOrEqual(work.x + work.width);
        expect(b.y + b.height).toBeLessThanOrEqual(work.y + work.height);
      }
    }
  });

  it('puts the live centre where the inline session draws the orb', () => {
    expect(ORB_LIVE_CENTRE_Y).toBe(12 + (FLOATING_ORB_PX + 8) / 2);
  });
});

describe('« orb only » (doc 156 §6)', () => {
  it('gives a bare window the size of her light, around the same centre', () => {
    const b = orbWindowBounds(900, 500, 'bare', WORK);
    expect(b.width).toBe(ORB_BARE_SIZE);
    expect(b.height).toBe(ORB_BARE_SIZE);
    expect(orbCentreOf(b, 'bare')).toEqual({ cx: 900, cy: 500 });
  });

  it('holds her centre like at rest near an edge: only the invisible margin hangs over', () => {
    const c = defaultOrbCentre(WORK); // the bottom-right corner, where a rest window just fits
    const bare = orbWindowBounds(c.cx, c.cy, 'bare', WORK);
    expect(orbCentreOf(bare, 'bare')).toEqual(c);
    expect(bare.x + bare.width).toBeGreaterThan(WORK.x + WORK.width);
    // A centre off the screen is still brought back, like at rest.
    const far = orbWindowBounds(-500, -500, 'bare', WORK);
    expect(orbCentreOf(far, 'bare')).toEqual(orbCentreOf(orbWindowBounds(-500, -500, 'rest', WORK), 'rest'));
  });

  it('reads the first channel booleans as live / rest, and knows its three shapes', () => {
    expect(toOrbShape(true)).toBe('live');
    expect(toOrbShape(false)).toBe('rest');
    expect(['rest', 'bare', 'live'].every(isOrbShape)).toBe(true);
    expect(isOrbShape('huge')).toBe(false);
    expect(isOrbShape(true)).toBe(false);
  });

  it('hits on the orb and her ring only, and always while a button is held', () => {
    const S = ORB_BARE_SIZE;
    expect(orbHitsAt(S / 2, S / 2, S, S)).toBe(true);
    expect(orbHitsAt(S / 2 + ORB_REST_SIZE / 2 - 1, S / 2, S, S)).toBe(true);
    expect(orbHitsAt(S / 2 + ORB_REST_SIZE / 2 + 1, S / 2, S, S)).toBe(false);
    expect(orbHitsAt(5, 5, S, S)).toBe(false);
    expect(orbHitsAt(5, 5, S, S, 1)).toBe(true); // a drag in flight keeps its window
  });
});

describe('defaultOrbCentre', () => {
  it('lands the orb inside the work area, bottom right', () => {
    const c = defaultOrbCentre(WORK);
    const b = orbWindowBounds(c.cx, c.cy, false, WORK);
    expect(orbCentreOf(b, false)).toEqual(c); // not clamped: it fits as placed
    expect(c.cx).toBeGreaterThan(WORK.width / 2);
    expect(c.cy).toBeGreaterThan(WORK.height / 2);
  });
});

describe('the relay list', () => {
  it('lets the board events through and nothing else', () => {
    for (const e of ORB_RELAY_EVENTS) expect(isOrbRelayEvent(e)).toBe(true);
    for (const e of ['mnemo:window-op', 'click', '', null, 3]) expect(isOrbRelayEvent(e)).toBe(false);
  });

  it('raises Mnemosyne only for what the person asked to see', () => {
    for (const e of ORB_RELAY_RAISES) expect(ORB_RELAY_EVENTS).toContain(e);
    expect(ORB_RELAY_RAISES).not.toContain('mnemo:capture-items');
  });
});

describe('coerceOrbDrag', () => {
  it('takes the three steps, and a move only with two finite numbers', () => {
    expect(coerceOrbDrag({ phase: 'start', dx: 9 })).toEqual({ phase: 'start' });
    expect(coerceOrbDrag({ phase: 'end' })).toEqual({ phase: 'end' });
    expect(coerceOrbDrag({ phase: 'move', dx: -3.5, dy: 0 })).toEqual({ phase: 'move', dx: -3.5, dy: 0 });
  });

  it('refuses what is not a step', () => {
    for (const bad of [null, 'move', {}, { phase: 'jump' }, { phase: 'move', dx: 1 }, { phase: 'move', dx: '1', dy: 1 },
      { phase: 'move', dx: Number.POSITIVE_INFINITY, dy: 0 }, { phase: 'move', dx: 0, dy: Number.NaN }]) {
      expect(coerceOrbDrag(bad)).toBeNull();
    }
  });
});
