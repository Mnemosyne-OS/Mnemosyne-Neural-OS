// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * planeColumn.test.ts — the two moments a plane card gets a place, on a fake
 * DOM: the measure reads WORLD heights and never fabricates one, an arrival
 * stacks below what is measured and never moves it, a tidy lays everything
 * out again except what is frozen.
 */
import { describe, it, expect } from 'vitest';
import { measureCardHeights, placeArrivals, tidyBoard, cardOrnamentId, type MeasureRoot } from './planeColumn';
import { nextPlanePosition, HUD_STACK_H, PLANE_GAP, CARD_W } from './cockpitModel';
import type { PinnedCard } from './cockpitStore';

const vp = { w: 1200, h: 800 };
const pan = { x: 0, y: 0 };

/** A root holding one node per entry, each answering the attribute and a height. */
function root(entries: Array<{ id: string; height: number }>): MeasureRoot {
  return {
    querySelectorAll: () => entries.map(e => ({
      getAttribute: (name: string) => (name === 'data-ornament-id' ? e.id : null),
      getBoundingClientRect: () => ({ height: e.height }),
    })),
  };
}

function card(key: string, pin: Partial<PinnedCard['pin']> = {}): PinnedCard {
  return {
    key, sourceId: 'agent:x', publishedAt: 0,
    card: { id: key, title: key, lines: [] } as unknown as PinnedCard['card'],
    pin: { level: 'plane', x: 0, y: 0, scale: 1, rot: 0, locked: false, collapsed: false, auto: true, ...pin },
  };
}

describe('measureCardHeights', () => {
  it('reads the painted height in WORLD units, by key', () => {
    const m = measureCardHeights(root([{ id: cardOrnamentId('a'), height: 130 }]), 0.5);
    expect(m.get('a')).toBe(260);
  });

  it('🎭 leaves out what it could not measure: a zero rect, a stranger on the plane', () => {
    const m = measureCardHeights(root([
      { id: cardOrnamentId('flat'), height: 0 },
      { id: 'sticker-1', height: 90 },
      { id: cardOrnamentId('ok'), height: 44 },
    ]), 1);
    expect(m.has('flat')).toBe(false);
    expect(m.has('sticker-1')).toBe(false);
    expect(m.get('ok')).toBe(44);
  });

  it('treats a broken zoom as 1 rather than dividing by it', () => {
    const m = measureCardHeights(root([{ id: cardOrnamentId('a'), height: 50 }]), 0);
    expect(m.get('a')).toBe(50);
  });
});

describe('placeArrivals', () => {
  it('stacks the arrival below the placed card by the card\'s MEASURED height', () => {
    const top = nextPlanePosition([], pan, 1, vp);
    const placed = card('first', { x: top.x, y: top.y });
    const heights = new Map([['first', 240]]);
    const out = placeArrivals([card('new', { unplaced: true })], [placed], heights, pan, 1, vp);
    expect(out['new']).toEqual({ x: top.x, y: top.y + 240 + PLANE_GAP });
  });

  it('falls back to the estimate below a card that was not measured, and never moves it', () => {
    const top = nextPlanePosition([], pan, 1, vp);
    const placed = card('first', { x: top.x, y: top.y });
    const out = placeArrivals([card('new')], [placed], new Map(), pan, 1, vp);
    expect(out['new']).toEqual({ x: top.x, y: top.y + HUD_STACK_H + PLANE_GAP });
    expect(out['first']).toBeUndefined();
  });

  it('places two arrivals one below the other, in the order given', () => {
    const top = nextPlanePosition([], pan, 1, vp);
    const out = placeArrivals([card('a'), card('b')], [], new Map(), pan, 1, vp);
    expect(out['a']).toEqual(top);
    expect(out['b']).toEqual({ x: top.x, y: top.y + HUD_STACK_H + PLANE_GAP });
  });

  it('answers nothing for no arrivals', () => {
    expect(placeArrivals([], [card('x')], new Map(), pan, 1, vp)).toEqual({});
  });
});

describe('tidyBoard', () => {
  it('lays the loose cards out from the top of the current view, in order, by measured height', () => {
    const top = nextPlanePosition([], pan, 1, vp);
    const cards = [card('a', { x: -900, y: 4000 }), card('b', { x: 12, y: 8 })];
    const heights = new Map([['a', 150], ['b', 60]]);
    const out = tidyBoard(cards, heights, pan, 1, vp);
    expect(out['a']).toEqual(top);
    expect(out['b']).toEqual({ x: top.x, y: top.y + 150 + PLANE_GAP });
  });

  it('🚨 never moves a frozen card, and flows the column around it', () => {
    const top = nextPlanePosition([], pan, 1, vp);
    const frozen = card('ice', { x: top.x, y: top.y, locked: true });
    const loose = card('a', { x: 500, y: 500 });
    const out = tidyBoard([frozen, loose], new Map([['ice', 300]]), pan, 1, vp);
    expect(out['ice']).toBeUndefined();
    expect(out['a']).toEqual({ x: top.x, y: top.y + 300 + PLANE_GAP });
  });

  it('follows the camera it is given: a panned, zoomed board tidies inside its own view', () => {
    const out = tidyBoard([card('a')], new Map(), { x: -3000, y: -1000 }, 0.25, vp);
    // Right edge on screen at the card's SCREEN width, top at the margin — the
    // same spot an arrival takes.
    expect(out['a']).toEqual(nextPlanePosition([], { x: -3000, y: -1000 }, 0.25, vp));
    expect(out['a']!.x * 0.25 - 3000 + CARD_W * 0.25).toBe(vp.w - 16);
  });

  it('answers nothing when every card is frozen', () => {
    expect(tidyBoard([card('ice', { locked: true })], new Map(), pan, 1, vp)).toEqual({});
  });
});
