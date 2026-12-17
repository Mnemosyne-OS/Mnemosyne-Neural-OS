// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * When the app keeps quiet (doc 154 lot 4): which appointments count, from
 * when, until when.
 */
import { describe, it, expect } from 'vitest';
import { quietCounts, quietWindow } from './quietModel';
import type { AgendaEvent } from './agendaShared';

const MIN = 60_000;
const at = (h: number, m = 0) => new Date(2026, 9, 14, h, m).getTime();
const meeting: AgendaEvent = { id: 'm', title: 'Point devis', startAt: at(10), endAt: at(11), attendees: [{ name: 'Léa' }] };
const video: AgendaEvent = { id: 'v', title: 'Visio', startAt: at(10), endAt: at(10, 30), meetUrl: 'https://meet.google.com/a-b-c' };
const dentist: AgendaEvent = { id: 'd', title: 'Dentiste', startAt: at(10), endAt: at(10, 45) };

describe('quietCounts', () => {
  it('by default only appointments with somebody or a video link', () => {
    expect(quietCounts(meeting, 'people')).toBe(true);
    expect(quietCounts(video, 'people')).toBe(true);
    expect(quietCounts(dentist, 'people')).toBe(false);
  });

  it('« all » counts every timed appointment, « off » none', () => {
    expect(quietCounts(dentist, 'all')).toBe(true);
    expect(quietCounts(meeting, 'off')).toBe(false);
  });

  it('⚖️ never a whole-day one, never one the owner declined, never one everybody else declined', () => {
    expect(quietCounts({ ...meeting, allDay: true }, 'all')).toBe(false);
    expect(quietCounts({ ...meeting, attendees: [{ name: 'Léa' }, { self: true, response: 'declined' }] }, 'people')).toBe(false);
    expect(quietCounts({ ...meeting, attendees: [{ name: 'Léa', response: 'declined' }] }, 'people')).toBe(false);
  });
});

describe('quietWindow', () => {
  it('nothing before the start, the end of the meeting while it runs, nothing after', () => {
    expect(quietWindow([meeting], at(9, 59), 'people')).toBeNull();
    expect(quietWindow([meeting], at(10), 'people')).toEqual({ until: at(11), title: 'Point devis' });
    expect(quietWindow([meeting], at(10, 59), 'people')?.until).toBe(at(11));
    expect(quietWindow([meeting], at(11), 'people')).toBeNull();
  });

  it('a dentist reminder keeps nothing quiet by default', () => {
    expect(quietWindow([dentist], at(10, 10), 'people')).toBeNull();
    expect(quietWindow([dentist], at(10, 10), 'all')?.until).toBe(at(10, 45));
    expect(quietWindow([meeting], at(10, 10), 'off')).toBeNull();
  });

  it('an appointment with no end lasts an hour', () => {
    const open: AgendaEvent = { id: 'o', title: 'Ouvert', startAt: at(14), attendees: [{ name: 'Marc' }] };
    expect(quietWindow([open], at(14, 30), 'people')?.until).toBe(at(15));
  });

  it('back-to-back meetings are one quiet stretch', () => {
    const next: AgendaEvent = { id: 'n', title: 'Suite', startAt: at(11), endAt: at(11, 30), attendees: [{ name: 'Marc' }] };
    const later: AgendaEvent = { id: 'l', title: 'Plus tard', startAt: at(11, 31), endAt: at(12), attendees: [{ name: 'Marc' }] };
    expect(quietWindow([meeting, next, later], at(10, 30), 'people')?.until).toBe(at(11, 30));
  });

  it('two meetings at once: the later end wins, the first started names it', () => {
    const overlap: AgendaEvent = { id: 'x', title: 'Autre', startAt: at(10, 15), endAt: at(11, 45), attendees: [{ name: 'Zoé' }] };
    expect(quietWindow([overlap, meeting], at(10, 30), 'people')).toEqual({ until: at(11, 45), title: 'Point devis' });
    expect(quietWindow([overlap, meeting], at(10, 30) + MIN, 'people')?.until).toBe(at(11, 45));
  });

  it('a weekly meeting counts on its occurrence of today', () => {
    const weekly: AgendaEvent = { ...meeting, id: 'w', startAt: at(10) - 7 * 24 * 60 * MIN, endAt: at(11) - 7 * 24 * 60 * MIN, recurrence: { kind: 'weekly', weekdays: [] } };
    expect(quietWindow([weekly], at(10, 20), 'people')?.until).toBe(at(11));
  });
});

describe('the bound (one rule with main)', () => {
  it('🚨 an appointment longer than a day keeps nothing quiet (a three-day fair with a guest)', () => {
    const fair: AgendaEvent = { id: 'f', title: 'Salon', startAt: at(9), endAt: at(9) + 3 * 24 * 60 * MIN, attendees: [{ name: 'Marc' }] };
    expect(quietWindow([fair], at(10), 'people')).toBeNull();
    expect(quietWindow([fair], at(10), 'all')).toBeNull();
  });

  it('a chain of back-to-back meetings never runs more than a day ahead', () => {
    const chain: AgendaEvent[] = Array.from({ length: 40 }, (_, i) => ({ id: `c${i}`, title: `C${i}`, startAt: at(10) + i * 60 * MIN, endAt: at(10) + (i + 1) * 60 * MIN, attendees: [{ name: 'Léa' }] }));
    const w = quietWindow(chain, at(10, 30), 'people');
    expect(w!.until - at(10, 30)).toBeLessThanOrEqual(24 * 60 * MIN);
  });

  it('« all »: a meeting every other participant declined keeps nothing quiet either', () => {
    const e: AgendaEvent = { id: 'x', title: 'Point', startAt: at(9), endAt: at(10), attendees: [{ self: true }, { email: 'a@b.co', response: 'declined' }] };
    expect(quietWindow([e], at(9, 1), 'all')).toBeNull();
  });
});
