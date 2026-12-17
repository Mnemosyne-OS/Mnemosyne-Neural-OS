// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * cockpitModel.test.ts — what survives an untrusted snapshot, and the two
 * lines that must never be fabricated: "seen N ago" from an unreadable stamp,
 * and "muted" from a module that is still fresh.
 */
import { describe, it, expect } from 'vitest';
import {
  sanitizeCard, sanitizeCards, sanitizeStats, sessionSpan, cardKey, splitKey, mutedFor, elapsedSince,
  formatElapsed, nextHudPosition, nextPlanePosition, planeColumnLayout, clampHud, hudToPlane, planeToHud,
  PLANE_GAP,
  MAX_CARDS_PER_SOURCE, MAX_TITLE, MUTE_AFTER_MS, CARD_W, HUD_MARGIN, HUD_STACK_H, HUD_GAP,
  AGENT_STATES, TERMINAL_STATES, STATE_DOUBT_MS, stateIsDoubtful,
  sanitizeDocuments, MAX_CARD_DOCUMENTS,
} from './cockpitModel';

const NOW = 1_700_000_000_000;
const U = { s: 's', m: 'min', h: 'h', d: 'd' };

describe('sanitizeCard', () => {
  it('keeps a well-formed card and normalises the mark', () => {
    const c = sanitizeCard({
      id: 'p1', title: '  Fix the  tests ', mark: { label: 'cc', tint: '#e07a3f' },
      status: 'main', seenAt: '2026-09-05T20:00:00.000Z', lines: ['a', 'b'], tone: 'live',
    });
    expect(c).toEqual({
      id: 'p1', title: 'Fix the tests', mark: { label: 'CC', tint: '#e07a3f', svg: null },
      status: 'main', seenAt: '2026-09-05T20:00:00.000Z', lines: ['a', 'b'], tone: 'live',
      state: null, declaredBy: null, pendingMail: null, attention: false, tree: null, stats: null,
      subject: null, actions: [], deadlineAt: null,
    });
  });

  it('keeps a DECLARED subject, and never invents one', () => {
    // Two modules can be about the same session — the session itself and
    // Ariadne watching its transcript. The host collapses on this, so it is
    // declared by the module and never derived from an id.
    const c = sanitizeCard({ id: 'C:/t/abc.jsonl', title: 'A', subject: '  abc  ' });
    expect(c?.subject).toBe('abc');
    expect(sanitizeCard({ id: 'x', title: 'A' })?.subject).toBeNull();
    expect(sanitizeCard({ id: 'x', title: 'A', subject: 42 })?.subject).toBeNull();
  });

  it('reads the transcript stats field by field, and an all-absent block is null, not zeros', () => {
    expect(sanitizeStats(undefined)).toBeNull();
    expect(sanitizeStats({ startedAt: 'nope', files: -3, subagents: 'x', transcript: '' })).toBeNull();
    const s = sanitizeStats({
      startedAt: '2026-09-06T00:00:00.000Z', lastAt: '2026-09-06T02:15:00.000Z',
      files: 14, filesCapped: true, subagents: 2.9, transcript: ' C:/t/s.jsonl ',
    });
    expect(s).toEqual({
      startedAt: '2026-09-06T00:00:00.000Z', lastAt: '2026-09-06T02:15:00.000Z',
      files: 14, filesCapped: true, subagents: 2, transcript: 'C:/t/s.jsonl',
      // 🎭 No documents were published, so the field is ABSENT rather than an
      // empty list: an empty array would draw a heading over nothing.
      documents: null,
    });
    expect(sessionSpan(s)).toBe(2 * 3_600_000 + 15 * 60_000);
    // A span needs both ends, in order.
    expect(sessionSpan(sanitizeStats({ lastAt: '2026-09-06T02:15:00.000Z', files: 1 }))).toBeNull();
    expect(sessionSpan(sanitizeStats({ startedAt: '2026-09-06T03:00:00.000Z', lastAt: '2026-09-06T02:00:00.000Z' }))).toBeNull();
    expect(sessionSpan(null)).toBeNull();
  });

  it('reads an agent\'s declared state, mail count and tree, and refuses what it cannot vouch for', () => {
    const c = sanitizeCard({
      id: 'p', title: 'T', state: 'waiting', pendingMail: 2.7, attention: true, tree: ' C:/tree ',
    });
    expect(c).toMatchObject({ state: 'waiting', pendingMail: 2, attention: true, tree: 'C:/tree' });
    const bad = sanitizeCard({ id: 'p', title: 'T', state: 'thinking', pendingMail: -1, attention: 'yes', tree: '' });
    expect(bad).toMatchObject({ state: null, pendingMail: null, attention: false, tree: null });
  });

  it('refuses a card without an id or a title', () => {
    expect(sanitizeCard({ title: 'x' })).toBeNull();
    expect(sanitizeCard({ id: 'x', title: '   ' })).toBeNull();
    expect(sanitizeCard(null)).toBeNull();
    expect(sanitizeCard('card')).toBeNull();
  });

  it('drops what it cannot vouch for instead of the whole card', () => {
    const c = sanitizeCard({
      id: 'p', title: 'T', mark: { label: 'CC', tint: 'red' }, seenAt: 'yesterday',
      tone: 'working', lines: [1, 'ok', null], status: 42,
    });
    expect(c?.mark).toEqual({ label: 'CC', tint: null, svg: null });
    expect(c?.seenAt).toBeNull();
    expect(c?.tone).toBe('neutral');
    expect(c?.lines).toEqual(['ok']);
    expect(c?.status).toBeNull();
  });

  it('clips an oversized title with an ellipsis rather than refusing it', () => {
    const c = sanitizeCard({ id: 'p', title: 'x'.repeat(500) });
    expect(c?.title.length).toBe(MAX_TITLE);
    expect(c?.title.endsWith('…')).toBe(true);
  });
});

describe('sanitizeCards', () => {
  it('keeps the first of two cards sharing an id and counts the other as dropped', () => {
    const { cards, dropped } = sanitizeCards([
      { id: 'a', title: 'first' }, { id: 'a', title: 'second' }, { id: 'b', title: 'b' },
    ]);
    expect(cards.map(c => c.title)).toEqual(['first', 'b']);
    expect(dropped).toBe(1);
  });

  it('caps a snapshot and reports how many fell past the cap', () => {
    const raw = Array.from({ length: MAX_CARDS_PER_SOURCE + 5 }, (_, i) => ({ id: `c${i}`, title: `t${i}` }));
    const { cards, dropped } = sanitizeCards(raw);
    expect(cards.length).toBe(MAX_CARDS_PER_SOURCE);
    expect(dropped).toBe(5);
  });

  it('renders nothing from a non-array payload', () => {
    expect(sanitizeCards({ cards: [] })).toEqual({ cards: [], dropped: 0 });
  });
});

describe('keys', () => {
  it('round-trips a source id that itself contains a colon', () => {
    const key = cardKey('@mnemosyne-plugins/ariadne', 'C:\\Users\\x\\s.jsonl');
    expect(splitKey(key)).toEqual({ sourceId: '@mnemosyne-plugins/ariadne', cardId: 'C:\\Users\\x\\s.jsonl' });
  });

  it('refuses a key with an empty half', () => {
    expect(splitKey('::x')).toBeNull();
    expect(splitKey('x::')).toBeNull();
    expect(splitKey('nothing')).toBeNull();
  });
});

describe('time lines', () => {
  it('is silent about a module that published less than the threshold ago', () => {
    expect(mutedFor(NOW - MUTE_AFTER_MS + 1, NOW)).toBeNull();
    expect(mutedFor(NOW - MUTE_AFTER_MS, NOW)).toBe(MUTE_AFTER_MS);
  });

  it('never fabricates an elapsed time from an unreadable stamp', () => {
    expect(elapsedSince(null, NOW)).toBeNull();
    expect(elapsedSince('not a date', NOW)).toBeNull();
    expect(elapsedSince(new Date(NOW - 5000).toISOString(), NOW)).toBe(5000);
  });

  it('formats with the largest non-zero unit', () => {
    expect(formatElapsed(12_000, U)).toBe('12 s');
    expect(formatElapsed(3 * 60_000, U)).toBe('3 min');
    expect(formatElapsed(2 * 3_600_000, U)).toBe('2 h');
    expect(formatElapsed(5 * 86_400_000, U)).toBe('5 d');
  });
});

describe('HUD geometry', () => {
  const vp = { w: 1200, h: 800 };

  it('stacks fresh pins down the right-hand column', () => {
    const first = nextHudPosition([], vp);
    expect(first).toEqual({ x: 1200 - CARD_W - HUD_MARGIN, y: HUD_MARGIN });
    const second = nextHudPosition([first], vp);
    expect(second.x).toBe(first.x);
    expect(second.y).toBe(first.y + HUD_STACK_H + HUD_GAP);
  });

  it('never returns NaN on an unmeasured viewport', () => {
    const p = nextHudPosition([], { w: 0, h: 0 });
    expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
  });

  it('keeps a dragged card reachable', () => {
    expect(clampHud(5000, 5000, vp)).toEqual({ x: 1200 - 48, y: 800 - 48 });
    expect(clampHud(-5000, -5000, vp)).toEqual({ x: 48 - CARD_W, y: 0 });
  });

  it('converts between the two levels with the pan and zoom at hand', () => {
    const pan = { x: 100, y: 50 };
    const world = hudToPlane({ x: 300, y: 250 }, pan, 0.5);
    expect(world).toEqual({ x: 400, y: 400 });
    expect(planeToHud(world, pan, 0.5, vp)).toEqual({ x: 300, y: 250 });
  });

  it('treats a zoom of zero as one instead of dividing by it', () => {
    expect(hudToPlane({ x: 10, y: 10 }, { x: 0, y: 0 }, 0)).toEqual({ x: 10, y: 10 });
  });

  it('takes a module logo, but only if it is path grammar', () => {
    // A module is a stranger and the host draws its card. The string lands in a
    // `d` ATTRIBUTE and never becomes markup, so the risk is not script — it is
    // a module quietly writing something that is not a shape. Anything outside
    // the path alphabet is dropped and the card falls back to the letters.
    const of = (svg: unknown) =>
      sanitizeCard({ id: 'p', title: 'T', mark: { label: 'OC', tint: null, svg } })?.mark?.svg;

    expect(of('M12 2 C6 2 3 7 3 11Z')).toBe('M12 2 C6 2 3 7 3 11Z');
    expect(of('M0 0 L1 1 Z')).toBe('M0 0 L1 1 Z');

    // Refused: not a shape.
    expect(of('</path><script>alert(1)</script>')).toBeNull();
    expect(of('url(#x)')).toBeNull();
    expect(of('M0 0 L1 1 Z" onload="x')).toBeNull();
    expect(of(42)).toBeNull();
    expect(of('')).toBeNull();
  });

  it('keeps the letters when a module ships no logo', () => {
    // Absent is absent: a card with no drawing must not lose its signature too.
    const c = sanitizeCard({ id: 'p', title: 'T', mark: { label: 'cc', tint: '#e07a3f' } });
    expect(c?.mark).toEqual({ label: 'CC', tint: '#e07a3f', svg: null });
  });

});

describe('stateIsDoubtful', () => {
  /**
   * Silence and doubt are two different questions, and merging them is what
   * made the colour unreachable on the board (field, 2026-09-08). The silence
   * line is a MEASUREMENT and appears at 30 s whatever the state; the colour
   * is the host still vouching for the agent's own claim.
   */
  it('lets a running state keep its colour through the silence line', () => {
    expect(mutedFor(NOW - MUTE_AFTER_MS, NOW)).not.toBeNull();
    expect(stateIsDoubtful('working', NOW - MUTE_AFTER_MS, NOW)).toBe(false);
    expect(stateIsDoubtful('working', NOW - (STATE_DOUBT_MS - 1), NOW)).toBe(false);
    expect(stateIsDoubtful('working', NOW - STATE_DOUBT_MS, NOW)).toBe(true);
  });

  it('doubts every state that can still change, and none that cannot', () => {
    const old = NOW - STATE_DOUBT_MS * 10;
    for (const st of AGENT_STATES) {
      expect(stateIsDoubtful(st, old, NOW)).toBe(!TERMINAL_STATES.includes(st));
    }
    // The two terminal ones, named: an agent that finished does not have to
    // keep saying so, and a closed session is not going to reopen.
    expect([...TERMINAL_STATES].sort()).toEqual(['closed', 'done']);
  });

  it('never manufactures doubt out of a stamp it could not read', () => {
    // An unreadable timestamp is an UNKNOWN. `now - NaN` is NaN and every
    // comparison against it is false, so this passes by accident unless the
    // guard is explicit -- which is why the zero and negative cases are here.
    expect(stateIsDoubtful('working', Number.NaN, NOW)).toBe(false);
    expect(stateIsDoubtful('working', 0, NOW)).toBe(false);
    expect(stateIsDoubtful('working', -1, NOW)).toBe(false);
    expect(stateIsDoubtful(null, NOW - STATE_DOUBT_MS * 10, NOW)).toBe(false);
  });

  it('is a longer wait than the silence line, not a shorter one', () => {
    // If these ever cross, the pill greys BEFORE the card admits the module
    // went quiet -- the reader would see doubt with nothing explaining it.
    expect(STATE_DOUBT_MS).toBeGreaterThan(MUTE_AFTER_MS);
  });
});

describe('sanitizeDocuments', () => {
  /**
   * The card OFFERS to open these, so the floor here is the same one the deep
   * link enforces: the host's reader renders markdown and hands anything else
   * to the OS, which is what that whole path exists to avoid.
   */
  it('keeps markdown, in order, and nothing else', () => {
    expect(sanitizeDocuments(['C:/t/a.md', 'C:/t/b.MDX', 'C:/t/c.markdown']))
      .toEqual(['C:/t/a.md', 'C:/t/b.MDX', 'C:/t/c.markdown']);
    expect(sanitizeDocuments(['C:/t/r.pdf', 'C:/t/s.docx', 'C:/t/i.ts', 'C:/t/x'])).toBeNull();
  });

  it('answers ABSENT for anything that is not a list of them', () => {
    // 🎭 Never an empty array: the card renders a heading when it gets one.
    for (const bad of [undefined, null, 'a.md', {}, [], [1, true, null], ['  ']]) {
      expect(sanitizeDocuments(bad), String(bad)).toBeNull();
    }
  });

  it('caps the list and drops repeats', () => {
    const many = Array.from({ length: 20 }, (_, i) => `C:/t/d${i}.md`);
    expect(sanitizeDocuments(many)?.length).toBe(MAX_CARD_DOCUMENTS);
    expect(sanitizeDocuments(['C:/t/a.md', ' C:/t/a.md ', 'C:/t/b.md']))
      .toEqual(['C:/t/a.md', 'C:/t/b.md']);
  });

  it('does not make a card out of documents alone... it does', () => {
    // A stats block that carries ONLY documents is still a stats block: the
    // card has something to draw, so it must not be discarded as empty.
    expect(sanitizeStats({ documents: ['C:/t/a.md'] })?.documents).toEqual(['C:/t/a.md']);
  });
});

/**
 * Arrival on the plane. The board is infinite and the cards are drawn at its
 * zoom, so the two things a screen-space rule gets wrong are exactly the two
 * pinned here: the column must land inside what the camera shows, and the
 * step between two arrivals must be a world distance.
 */
describe('nextPlanePosition — columns stay on screen (sweep 2026-09-23)', () => {
  it('never opens a column off the left edge: past the last visible one it falls back to the top, overlapping', () => {
    const vp = { w: 900, h: 260 };
    const pan = { x: 0, y: 0 };
    const existing: Array<{ x: number; y: number; h: number }> = [];
    for (let i = 0; i < 14; i += 1) {
      const p = nextPlanePosition(existing, pan, 1, vp, 200);
      expect(p.x + pan.x).toBeGreaterThanOrEqual(HUD_MARGIN);
      existing.push({ ...p, h: 200 });
    }
  });
});

describe('nextPlanePosition', () => {
  const vp = { w: 1200, h: 800 };

  it('puts the first card in the right-hand column of what the camera shows', () => {
    const pan = { x: 0, y: 0 };
    const first = nextPlanePosition([], pan, 1, vp);
    // At zoom 1 the world column is the HUD column, which is the point: the
    // card arrives where a card arrives.
    expect(first).toEqual({ x: 1200 - CARD_W - HUD_MARGIN, y: HUD_MARGIN });
  });

  it('follows the camera rather than a fixed world spot', () => {
    // Same viewport, board panned 2000px away: the arrival has to move with
    // it, or it lands where nobody is looking.
    const near = nextPlanePosition([], { x: 0, y: 0 }, 1, vp);
    const far = nextPlanePosition([], { x: -2000, y: -600 }, 1, vp);
    expect(far.x).toBe(near.x + 2000);
    expect(far.y).toBe(near.y + 600);
  });

  it('steps down by a WORLD height, not a screen one', () => {
    // At zoom 0.5 a screen-pixel step would leave a gap of one whole card;
    // at zoom 2 it would overlap them. The step is the same either way.
    for (const zoom of [0.5, 1, 2]) {
      const first = nextPlanePosition([], { x: 0, y: 0 }, zoom, vp);
      const second = nextPlanePosition([first], { x: 0, y: 0 }, zoom, vp);
      expect(second.x).toBe(first.x);
      expect(second.y).toBe(first.y + HUD_STACK_H + HUD_GAP);
    }
  });

  it('clears the right edge at the card SCREEN width, so a zoomed-in card is not half off', () => {
    const pan = { x: 0, y: 0 };
    const at2 = nextPlanePosition([], pan, 2, vp);
    // Its right edge in screen space, which is where it is actually painted.
    expect(at2.x * 2 + CARD_W * 2).toBe(vp.w - HUD_MARGIN);
  });

  it('opens a second column to the LEFT instead of running off the bottom or back over the first card', () => {
    const pan = { x: 0, y: 0 };
    const top = nextPlanePosition([], pan, 1, vp);
    const column = [top];
    for (let i = 1; i < 20; i += 1) column.push(nextPlanePosition(column, pan, 1, vp));
    // Nothing is ever placed below what the camera shows.
    for (const p of column) expect(p.y + HUD_STACK_H).toBeLessThanOrEqual(vp.h - HUD_MARGIN);
    // The second column starts at the top, one card-width plus a gap to the
    // left — and no two cards of the twenty share a spot: "back to the top"
    // used to paint the ninth arrival over the first.
    const second = column.find(p => p.x !== top.x)!;
    expect(second).toEqual({ x: top.x - (CARD_W + PLANE_GAP), y: top.y });
    const spots = new Set(column.map(p => `${p.x},${p.y}`));
    expect(spots.size).toBe(column.length);
  });

  /**
   * The step below a card is the card's MEASURED height when the layer has
   * one. The constant was a third of a full agent card and twice a folded one,
   * and both errors showed on the board (2026-09-17).
   */
  it('steps below a card by its measured height, and by the estimate when it has none', () => {
    const pan = { x: 0, y: 0 };
    const first = nextPlanePosition([], pan, 1, vp);
    const tall = { ...first, h: 260 };
    expect(nextPlanePosition([tall], pan, 1, vp).y).toBe(first.y + 260 + PLANE_GAP);
    expect(nextPlanePosition([first], pan, 1, vp).y).toBe(first.y + HUD_STACK_H + PLANE_GAP);
    // 🎭 A zero or unreadable height is not a height: the estimate, never a
    // card stacked on nothing.
    expect(nextPlanePosition([{ ...first, h: 0 }], pan, 1, vp).y).toBe(first.y + HUD_STACK_H + PLANE_GAP);
    expect(nextPlanePosition([{ ...first, h: Number.NaN }], pan, 1, vp).y).toBe(first.y + HUD_STACK_H + PLANE_GAP);
  });

  it('asks whether the NEW card fits, at its own height', () => {
    const pan = { x: 0, y: 0 };
    const top = nextPlanePosition([], pan, 1, vp);
    // A card as tall as the whole visible column, placed under one that is
    // already there: it cannot fit below, so it opens the next column.
    const visible = (vp.h - 2 * HUD_MARGIN);
    const at = nextPlanePosition([top], pan, 1, vp, visible - HUD_STACK_H);
    expect(at.x).toBe(top.x - (CARD_W + PLANE_GAP));
    expect(at.y).toBe(top.y);
  });

  it('ignores a card sitting in another column', () => {
    const pan = { x: 0, y: 0 };
    const first = nextPlanePosition([], pan, 1, vp);
    const elsewhere = { x: first.x - CARD_W * 3, y: first.y };
    expect(nextPlanePosition([elsewhere], pan, 1, vp)).toEqual(first);
  });

  it('never returns NaN on an unmeasured viewport or a zero zoom', () => {
    const a = nextPlanePosition([], { x: 0, y: 0 }, 0, { w: 0, h: 0 });
    expect(Number.isFinite(a.x) && Number.isFinite(a.y)).toBe(true);
    const b = nextPlanePosition([], { x: 0, y: 0 }, Number.NaN, vp);
    expect(Number.isFinite(b.x) && Number.isFinite(b.y)).toBe(true);
  });
});

/**
 * "Tidy everything" replays the arrival rule, so a tidied board and a board
 * filled by arrivals under a still camera are the same picture.
 */
describe('planeColumnLayout', () => {
  const vp = { w: 1200, h: 800 };
  const pan = { x: 0, y: 0 };

  it('lays the cards out in the order given, each below the last by its height', () => {
    const out = planeColumnLayout([{ key: 'a', h: 120 }, { key: 'b' }, { key: 'c', h: 40 }], [], pan, 1, vp);
    const top = nextPlanePosition([], pan, 1, vp);
    expect(out['a']).toEqual(top);
    expect(out['b']).toEqual({ x: top.x, y: top.y + 120 + PLANE_GAP });
    expect(out['c']).toEqual({ x: top.x, y: top.y + 120 + PLANE_GAP + HUD_STACK_H + PLANE_GAP });
  });

  it('flows around an obstacle that does not move', () => {
    const top = nextPlanePosition([], pan, 1, vp);
    const frozen = { x: top.x, y: top.y, h: 200 };
    const out = planeColumnLayout([{ key: 'a', h: 50 }], [frozen], pan, 1, vp);
    expect(out['a']).toEqual({ x: top.x, y: top.y + 200 + PLANE_GAP });
  });

  it('places nothing for no cards', () => {
    expect(planeColumnLayout([], [], pan, 1, vp)).toEqual({});
  });
});

describe('a dated measure (snapshot)', () => {
  it('is kept only with a readable date: without one the card would hide its age', () => {
    expect(sanitizeCard({ id: 'a', title: 'T', seenAt: '2026-10-05T00:00:00Z', snapshot: true })?.snapshot).toBe(true);
    expect(sanitizeCard({ id: 'a', title: 'T', snapshot: true })).not.toHaveProperty('snapshot');
    expect(sanitizeCard({ id: 'a', title: 'T', seenAt: '2026-10-05T00:00:00Z', snapshot: 'yes' })).not.toHaveProperty('snapshot');
  });
});
