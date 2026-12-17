// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * agendaFarModel — picking the one appointment the distance view counts down
 * to, out of a whole file of one-off and recurring events.
 */
import { describe, it, expect } from 'vitest';
import {
  nextFarEvent, fitOneLine, formatWhen, todayArcs, fitLines, fitMixedLine, farLayout, dialArcPath, dialPoint,
} from './agendaFarModel';
import type { AgendaEvent } from './agendaShared';

const at = (y: number, m: number, d: number, h = 9): number => new Date(y, m - 1, d, h).getTime();

const event = (fields: Partial<AgendaEvent> & { id: string; title: string; startAt: number }): AgendaEvent => ({
  ...fields,
});

describe('nextFarEvent', () => {
  it('says nothing scheduled when there are no events at all', () => {
    expect(nextFarEvent([], at(2026, 9, 3))).toBeNull();
  });

  it('picks the soonest of several one-off events, not the first in the file', () => {
    const events = [
      event({ id: 'a', title: 'Later', startAt: at(2026, 9, 10) }),
      event({ id: 'b', title: 'Sooner', startAt: at(2026, 9, 4) }),
    ];
    const next = nextFarEvent(events, at(2026, 9, 3));
    expect(next?.id).toBe('b');
    expect(next?.title).toBe('Sooner');
    expect(next?.at).toBe(at(2026, 9, 4));
  });

  it('never returns an event that has already started', () => {
    const events = [
      event({ id: 'past', title: 'Gone', startAt: at(2026, 9, 1) }),
      event({ id: 'future', title: 'Coming', startAt: at(2026, 9, 5) }),
    ];
    const next = nextFarEvent(events, at(2026, 9, 3));
    expect(next?.id).toBe('future');
  });

  it('follows a recurring event to its NEXT occurrence, not its anchor', () => {
    const events = [
      event({
        id: 'daily', title: 'Standup', startAt: at(2026, 9, 1, 9),
        recurrence: { kind: 'daily' },
      }),
    ];
    const next = nextFarEvent(events, at(2026, 9, 3, 10)); // past today's 9am
    expect(next?.at).toBe(at(2026, 9, 4, 9));
  });

  it('carries the colour and the all-day flag through', () => {
    const events = [event({ id: 'a', title: 'Trip', startAt: at(2026, 9, 5), color: '#00e5ff', allDay: true })];
    const next = nextFarEvent(events, at(2026, 9, 3));
    expect(next).toMatchObject({ color: '#00e5ff', allDay: true });
  });

  it('says nothing when every event is a recurrence that has already ended', () => {
    const events = [
      event({
        id: 'a', title: 'Gone', startAt: at(2026, 1, 1),
        recurrence: { kind: 'weekly', weekdays: [] }, recurrenceUntil: at(2026, 2, 1),
      }),
    ];
    expect(nextFarEvent(events, at(2026, 9, 3))).toBeNull();
  });
});

describe('fitOneLine', () => {
  it('keeps the wanted size when the text fits', () => {
    expect(fitOneLine('1h 05m', 300, 40, 12)).toBe(40);
  });
  it('shrinks the size when the text would overflow, never below the floor', () => {
    const shrunk = fitOneLine('1234j 23h 59m 59s', 120, 40, 12);
    expect(shrunk).toBeLessThan(40);
    expect(shrunk).toBeGreaterThanOrEqual(12);
    expect(fitOneLine('x'.repeat(200), 50, 40, 12)).toBe(12);
  });
  it('returns the wanted size for an empty string or an unmeasured width', () => {
    expect(fitOneLine('', 0, 40, 12)).toBe(40);
    expect(fitOneLine('1h', 0, 40, 12)).toBe(40);
  });
});

describe('formatWhen', () => {
  const now = new Date(2026, 8, 3, 10, 0, 0).getTime();
  it('says today / tomorrow in the language asked for', () => {
    expect(formatWhen(now + 3_600_000, now, 'fr', false)).toMatch(/^aujourd.hui · 11:00$/);
    // en-US writes "09:00 AM": the clock convention is the locale's, so only the digits are pinned.
    expect(formatWhen(new Date(2026, 8, 4, 9, 0).getTime(), now, 'en', false)).toMatch(/^tomorrow · 09:00/);
  });
  it('compares by calendar day, not by 24 hours', () => {
    // 23:30 today is "today" even though it is 13.5 h away; 00:30 tomorrow is "tomorrow" at 14.5 h.
    expect(formatWhen(new Date(2026, 8, 3, 23, 30).getTime(), now, 'en', false)).toMatch(/^today/);
    expect(formatWhen(new Date(2026, 8, 4, 0, 30).getTime(), now, 'en', false)).toMatch(/^tomorrow/);
  });
  it('dates anything further out, and drops the time for an all-day event', () => {
    const at = new Date(2026, 9, 16, 9, 0).getTime();
    expect(formatWhen(at, now, 'en', false)).toMatch(/Fri.*16.*·.*09:00/);
    expect(formatWhen(at, now, 'en', true)).not.toMatch(/·/);
  });
});

describe('todayArcs', () => {
  // Wednesday 3 September 2026, 14:00 local.
  const now = new Date(2026, 8, 3, 14, 0).getTime();
  const min = (h: number, m = 0) => h * 60 + m;

  it("draws today's timed appointments in minutes past midnight, soonest first", () => {
    const arcs = todayArcs([
      event({ id: 'late', title: 'Dîner', startAt: at(2026, 9, 3, 20), endAt: at(2026, 9, 3, 22), color: '#3fa66a' }),
      event({ id: 'early', title: 'Dentiste', startAt: at(2026, 9, 3, 9), endAt: at(2026, 9, 3, 10) }),
      event({ id: 'other-day', title: 'Demain', startAt: at(2026, 9, 4, 9), endAt: at(2026, 9, 4, 10) }),
    ], now);
    expect(arcs.map(a => [a.eventId, a.from, a.to])).toEqual([['early', min(9), min(10)], ['late', min(20), min(22)]]);
    expect(arcs[1]?.color).toBe('#3fa66a');
    expect(arcs[1]?.start).toBe(at(2026, 9, 3, 20));
  });

  it('keeps the part of last night that runs into today, and the part of tonight that runs into tomorrow', () => {
    const arcs = todayArcs([
      event({ id: 'night', title: 'Train', startAt: new Date(2026, 8, 2, 22).getTime(), endAt: new Date(2026, 8, 3, 1, 30).getTime() }),
      event({ id: 'party', title: 'Fête', startAt: new Date(2026, 8, 3, 23).getTime(), endAt: new Date(2026, 8, 4, 2).getTime() }),
    ], now);
    expect(arcs.map(a => [a.eventId, a.from, a.to])).toEqual([['night', 0, min(1, 30)], ['party', min(23), 24 * 60]]);
  });

  it('gives an appointment without an end half an hour, and leaves all-day ones off the dial', () => {
    const arcs = todayArcs([
      event({ id: 'point', title: 'Rappel', startAt: at(2026, 9, 3, 16) }),
      event({ id: 'day', title: 'Salon', startAt: at(2026, 9, 3, 0), endAt: at(2026, 9, 3, 23), allDay: true }),
    ], now);
    expect(arcs.map(a => [a.eventId, a.from, a.to])).toEqual([['point', min(16), min(16, 30)]]);
  });

  it('follows a recurring series to the occurrence that falls today', () => {
    const arcs = todayArcs([
      event({ id: 'sport', title: 'Sport', startAt: at(2026, 8, 1, 18), endAt: at(2026, 8, 1, 19), recurrence: { kind: 'daily' } }),
    ], now);
    expect(arcs.map(a => [a.eventId, a.from, a.to])).toEqual([['sport', min(18), min(19)]]);
    expect(arcs[0]?.start).toBe(at(2026, 9, 3, 18));
  });

  it('keys every arc apart, even two occurrences of one series on the same day', () => {
    const arcs = todayArcs([
      event({ id: 'a', title: 'A', startAt: at(2026, 9, 3, 9), endAt: at(2026, 9, 3, 10) }),
      event({ id: 'b', title: 'B', startAt: at(2026, 9, 3, 9), endAt: at(2026, 9, 3, 10) }),
    ], now);
    expect(new Set(arcs.map(a => a.key)).size).toBe(2);
  });
});

describe('fitLines', () => {
  it('keeps the wanted size when the text fits in the lines allowed', () => {
    expect(fitLines('Dentiste', 200, 20, 12, 2)).toEqual({ size: 20, lines: 1 });
  });
  it('shrinks a long title until it fits in two lines, and says how many it takes', () => {
    const long = 'Point trimestriel avec l’équipe produit et les partenaires';
    const fit = fitLines(long, 200, 20, 12, 2);
    expect(fit.size).toBeLessThan(20);
    expect(fit.size).toBeGreaterThanOrEqual(12);
    expect(fit.lines).toBe(2);
  });
  it('never goes below the floor, and never reports more lines than allowed', () => {
    const fit = fitLines('x'.repeat(400), 100, 20, 12, 2);
    expect(fit).toEqual({ size: 12, lines: 2 });
  });
});

describe('fitMixedLine', () => {
  it('counts the small words around the time at their own size', () => {
    // 2 big glyphs + 5 small ones at 0.42 fit where 7 full glyphs would not.
    const runs = [{ text: 'dans ', ratio: 0.42 }, { text: '1h', ratio: 1 }];
    const plain = [{ text: 'dans 1h', ratio: 1 }];
    expect(fitMixedLine(runs, 100, 40, 12)).toBeGreaterThan(fitMixedLine(plain, 100, 40, 12));
  });
  it('keeps the wanted size when it fits, and never goes below the floor', () => {
    expect(fitMixedLine([{ text: '1h', ratio: 1 }], 500, 40, 12)).toBe(40);
    expect(fitMixedLine([{ text: '1234j 23h 59m 59s', ratio: 1 }], 40, 40, 12)).toBe(12);
  });
});

describe('farLayout', () => {
  it('before the first measure, still draws a day large enough to read', () => {
    // jsdom never measures: the fallback box must give the component test
    // its "day > 40 px and > 2 × the caption" with room to spare.
    const L = farLayout(0, 0);
    expect(L.day).toBeGreaterThan(40);
    expect(L.day).toBeGreaterThan(L.dialCaption * 2);
  });
  it('gives the dial what the card leaves: a one-line title makes the dial larger', () => {
    expect(farLayout(300, 290, 1).dial).toBeGreaterThan(farLayout(300, 290, 2).dial);
  });
  it('keeps the dial inside the box at the window\'s smallest size', () => {
    const L = farLayout(300, 290, 2);
    expect(L.wide).toBe(false);
    expect(L.dial).toBeLessThanOrEqual(300 - L.pad * 2);
    expect(L.dial + L.gap + L.pad * 2).toBeLessThan(290);
  });
  it('lays a window stretched sideways out as dial left, card right', () => {
    const L = farLayout(600, 320);
    expect(L.wide).toBe(true);
    expect(L.dial).toBeLessThanOrEqual(320 - L.pad * 2);
    expect(L.cardText).toBe(600 - L.pad * 2 - L.gap - L.dial - L.cardPad * 2);
  });
  it('measures the title beside the add button, never across it', () => {
    const L = farLayout(360, 450);
    expect(L.titleText).toBe(L.cardText - L.add - L.inner * 2);
  });
  it('never depends on the title for the widths, so measuring against a first call holds', () => {
    for (const [w, h] of [[300, 290], [360, 450], [600, 320]] as Array<[number, number]>) {
      expect(farLayout(w, h, 1).cardText).toBe(farLayout(w, h, 2).cardText);
      expect(farLayout(w, h, 1).titleText).toBe(farLayout(w, h, 2).titleText);
    }
  });
});

describe('the 24-hour dial', () => {
  it('puts midnight at the top and six in the morning on the right', () => {
    const top = dialPoint(0, 44);
    expect(top.x).toBeCloseTo(50);
    expect(top.y).toBeCloseTo(6);
    const right = dialPoint(6 * 60, 44);
    expect(right.x).toBeCloseTo(94);
    expect(right.y).toBeCloseTo(50);
  });
  it('draws an arc clockwise from its start to its end, the long way round only past twelve hours', () => {
    expect(dialArcPath(0, 6 * 60, 44)).toBe('M 50.000 6.000 A 44 44 0 0 1 94.000 50.000');
    expect(dialArcPath(0, 18 * 60, 44)).toMatch(/ 1 1 6\.000 50\.000$/);
  });
  it('never draws a whole day as nothing (a full circle has the same start and end)', () => {
    const path = dialArcPath(0, 24 * 60, 44);
    const [, x0, y0] = /^M (\S+) (\S+)/.exec(path)!;
    expect(path.endsWith(`${x0} ${y0}`)).toBe(false);
  });
});
