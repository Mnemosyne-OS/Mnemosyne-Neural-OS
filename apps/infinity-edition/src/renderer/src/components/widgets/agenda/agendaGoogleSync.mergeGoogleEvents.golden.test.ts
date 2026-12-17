// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * mergeGoogleEvents, pinned before it is split (CONVENTIONS §4.3).
 *
 * One file holding every case the merge knows (unchanged, changed, a local
 * edit kept, a local edit that Google overtook, a mark cleared, a mark set,
 * one outside the window, another calendar, a dismissed one, the same list
 * of people in a new array) is merged against scripted reads: complete,
 * truncated, empty, of another calendar. What is recorded: the counts, the
 * resulting events, and whether the SAME file came back (nothing to write).
 *
 * New ids come from `Date.now` and `Math.random`, both pinned per play.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi } from 'vitest';
import { join } from 'node:path';
import { mergeGoogleEvents, type FetchedWindow } from './agendaGoogleSync';
import type { AgendaData, AgendaEvent } from './agendaShared';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

const NOW = 1_800_000_000_000;
const H = 3_600_000;
const FROM = NOW - 10 * 24 * H;
const TO = NOW + 30 * 24 * H;

const g = (cal: string, id: string) => `google:${cal}:${id}`;
const ev = (id: string, extra: Partial<AgendaEvent>): AgendaEvent => ({ id, title: `T ${id}`, startAt: NOW + H, endAt: NOW + 2 * H, ...extra });
const dto = (id: string, extra: Partial<CalendarEventDTO> = {}): CalendarEventDTO =>
  ({ id, calendarId: 'primary', title: `T ${id}`, startAt: NOW + H, endAt: NOW + 2 * H, allDay: false, ...extra });

const PEOPLE = [{ name: 'Ana', email: 'ana@example.com', response: 'accepted' as const }];

const DATA: AgendaData = {
  events: [
    ev('local', { title: 'Made here' }),
    ev('same', { sourceId: g('primary', 'same') }),
    ev('renamed', { sourceId: g('primary', 'renamed') }),
    ev('pending-kept', { sourceId: g('primary', 'pending-kept'), title: 'Edited here', syncPending: NOW - 5 * H }),
    ev('pending-back', { sourceId: g('primary', 'pending-back'), title: 'Edited here', syncPending: NOW - 5 * H, upstreamMissingAt: NOW - 24 * H }),
    ev('pending-lost', { sourceId: g('primary', 'pending-lost'), title: 'Edited here', syncPending: NOW - 5 * H, color: '#f00' }),
    ev('marked-back', { sourceId: g('primary', 'marked-back'), upstreamMissingAt: NOW - 24 * H, alarm: { minutesBefore: 10, enabled: true } as AgendaEvent['alarm'] }),
    ev('gone', { sourceId: g('primary', 'gone') }),
    ev('gone-before-window', { sourceId: g('primary', 'gone-before-window'), startAt: FROM - H }),
    ev('gone-at-window-end', { sourceId: g('primary', 'gone-at-window-end'), startAt: TO }),
    ev('gone-already-marked', { sourceId: g('primary', 'gone-already-marked'), upstreamMissingAt: NOW - 48 * H }),
    ev('other-cal', { sourceId: g('work', 'other-cal') }),
    ev('people-same', { sourceId: g('primary', 'people-same'), attendees: PEOPLE.map((p) => ({ ...p })) }),
    ev('people-new', { sourceId: g('primary', 'people-new'), attendees: PEOPLE.map((p) => ({ ...p })) }),
    ev('dismissed-but-here', { sourceId: g('primary', 'dismissed-but-here') }),
    ev('ics', { sourceId: 'ics:s1:k' }),
  ],
  dismissedSources: [g('primary', 'dismissed'), g('primary', 'dismissed-but-here')],
};

const FULL: CalendarEventDTO[] = [
  dto('same'),
  dto('same', { title: 'A duplicate later in the list' }),
  dto('renamed', { title: 'New name', location: 'Room 2', description: 'notes', htmlLink: 'https://calendar.google.com/x', meetUrl: 'https://meet.google.com/a' }),
  dto('pending-kept', { updated: NOW - 6 * H }),
  dto('pending-back'),
  dto('pending-lost', { title: 'Changed in Google', updated: NOW - H }),
  dto('marked-back'),
  dto('people-same', { attendees: PEOPLE.map((p) => ({ ...p })) }),
  dto('people-new', { attendees: [{ ...PEOPLE[0]!, response: 'declined' }] }),
  dto('dismissed'),
  dto('dismissed-but-here', { title: 'Back from Google' }),
  dto('fresh', { title: 'New in Google', allDay: true, endAt: undefined }),
  dto('fresh-broken', { startAt: Number.NaN }),
  dto('fresh-work', { calendarId: 'work', title: 'From work' }),
];

interface Scenario { name: string; data: AgendaData; fetched: FetchedWindow; calendarId?: string }

const win = (events: CalendarEventDTO[], truncated = false): FetchedWindow => ({ events, from: FROM, to: TO, truncated });

const SCENARIOS: Scenario[] = [
  { name: 'a complete read of primary and work', data: DATA, fetched: win(FULL) },
  { name: 'a complete read, calendar named', data: DATA, fetched: win(FULL), calendarId: 'work' },
  { name: 'a truncated read marks nothing', data: DATA, fetched: win(FULL, true) },
  { name: 'an empty complete read: primary is the calendar read', data: DATA, fetched: win([]) },
  { name: 'an empty complete read of work', data: DATA, fetched: win([]), calendarId: 'work' },
  { name: 'an empty truncated read: the same file', data: DATA, fetched: win([], true) },
  { name: 'only unchanged events: the same file', data: DATA, fetched: win([dto('same'), dto('people-same', { attendees: PEOPLE.map((p) => ({ ...p })) }), dto('pending-kept')], true) },
  { name: 'an empty file', data: { events: [] }, fetched: win(FULL) },
];

/** A small seeded generator, so the ids of new events are the same on every play. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => { s = (s * 1_103_515_245 + 12_345) % 2_147_483_648; return s / 2_147_483_648; };
}

function play(s: Scenario): unknown {
  const now = vi.spyOn(Date, 'now').mockReturnValue(NOW);
  const random = vi.spyOn(Math, 'random').mockImplementation(seeded(7));
  try {
    const input = structuredClone(s.data);
    const out = mergeGoogleEvents(input, structuredClone(s.fetched), NOW, s.calendarId);
    return { ...out, sameFile: out.data === input, inputUntouched: JSON.stringify(input) === JSON.stringify(s.data) };
  } finally {
    now.mockRestore();
    random.mockRestore();
  }
}

const GOLDEN = join(__dirname, 'agendaGoogleSync.mergeGoogleEvents.golden.json');

describe('mergeGoogleEvents, pinned (golden)', () => {
  it('every scripted read merges exactly as before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
