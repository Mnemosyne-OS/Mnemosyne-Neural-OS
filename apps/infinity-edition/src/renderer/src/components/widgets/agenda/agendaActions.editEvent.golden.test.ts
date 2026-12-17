// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * editEvent, pinned before it is split (CONVENTIONS §4.3).
 *
 * The store's write (`mutateAgenda`) and the ring's answer
 * (`acknowledgeAgendaRing`) are replaced by recorders that write into ONE
 * journal, in order; the write applies the edit to the scripted file and
 * records what it would write. `Date.now` is pinned.
 *
 * Every field in every state (set, cleared, untouched), and the rungs that
 * compete: a series cleared while its end date is set in the same edit, a
 * series spelled both ways with one cleared, an edit of what a writable
 * source owns versus one of what the person owns.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi } from 'vitest';
import { join } from 'node:path';
import type { AgendaData, AgendaEvent } from './agendaShared';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';

const rec = vi.hoisted(() => ({ journal: [] as unknown[][], data: null as unknown }));

vi.mock('./agendaStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./agendaStore')>()),
  mutateAgenda: async (fn: (d: AgendaData) => AgendaData) => {
    const before = rec.data as AgendaData;
    const next = fn(before);
    rec.journal.push(['mutateAgenda', next === before ? 'same file' : plain(next)]);
    rec.data = next;
    return next !== before;
  },
}));
vi.mock('./agendaRingAck', () => ({
  acknowledgeAgendaRing: (id: string) => { rec.journal.push(['acknowledgeAgendaRing', id]); },
}));

import { editEvent, type EditEventFields } from './agendaActions';

const NOW = 1_800_000_000_000;
const H = 3_600_000;
const ALARM = { minutesBefore: 15, enabled: true, rings: 2 } as unknown as AgendaEvent['alarm'];

const base = (extra: Partial<AgendaEvent> = {}): AgendaEvent => ({
  id: 'e', title: 'Dentist', startAt: NOW + H, endAt: NOW + 2 * H, createdAt: NOW - H, updatedAt: NOW - H, ...extra,
});
const FULL = base({
  description: 'old notes', location: 'Old room', color: '#123456', allDay: true,
  recurrence: { kind: 'weekly', weekdays: [1] }, recurrenceUntil: NOW + 900 * H, exdates: ['2027-01-04'],
  linkedTaskIds: ['t1'], alarm: ALARM,
});

interface Scenario { name: string; event: AgendaEvent; fields: EditEventFields; id?: string }

const S = (name: string, event: AgendaEvent, fields: EditEventFields, id?: string): Scenario => ({ name, event, fields, ...(id ? { id } : {}) });

const SCENARIOS: Scenario[] = [
  S('nothing said', FULL, {}),
  S('an unknown appointment', FULL, { title: 'x' }, 'missing'),
  S('title trimmed', base(), { title: '  Doctor  ' }),
  S('blank title keeps the old one', base(), { title: '   ' }),
  S('texts set', base(), { description: '  new notes ', location: ' Room 2 ', color: '#abcdef' }),
  S('texts cleared', FULL, { description: '  ', location: '', color: '' }),
  S('start moved past the end: the end goes', base(), { startAt: NOW + 3 * H }),
  S('end cleared', base(), { endAt: null as unknown as number }),
  S('end set before the start', base(), { endAt: NOW }),
  S('end set', base({ endAt: undefined }), { endAt: NOW + 5 * H }),
  S('all day set', base(), { allDay: true }),
  S('all day cleared', FULL, { allDay: false }),
  S('series set', base(), { recurrence: { kind: 'daily' } }),
  S('series cleared, its end and exceptions go', FULL, { recurrence: null as unknown as undefined }),
  S('series cleared while its end is set in the same edit', FULL, { recurrence: null as unknown as undefined, recurrenceUntil: NOW + 500 * H }),
  S('simple kind cleared, the rule stays: exceptions kept', { ...FULL, rrule: 'FREQ=WEEKLY;BYDAY=MO' }, { recurrence: null as unknown as undefined }),
  S('rule set', base(), { rrule: 'FREQ=DAILY;INTERVAL=2' }),
  S('rule cleared, no simple kind', base({ rrule: 'FREQ=DAILY', recurrenceUntil: NOW + 9 * H, exdates: ['2027-01-01'] }), { rrule: '' }),
  S('end date set', base({ recurrence: { kind: 'daily' } }), { recurrenceUntil: NOW + 50 * H }),
  S('end date cleared', FULL, { recurrenceUntil: null }),
  S('prep tasks set', base(), { linkedTaskIds: ['a', 'b'] }),
  S('prep tasks cleared', FULL, { linkedTaskIds: [] }),
  S('reminder cleared', FULL, { alarmMinutesBefore: null }),
  S('reminder retuned, clamped', FULL, { alarmMinutesBefore: 999_999 }),
  S('reminder made', base(), { alarmMinutesBefore: 30 }),
  S('google, what it owns: pending', base({ sourceId: 'google:primary:x' }), { title: 'Renamed' }),
  S('google, what the person owns: not pending', base({ sourceId: 'google:primary:x' }), { color: '#fff000' }),
  S('caldav occurrence: never pending', base({ sourceId: 'caldav:c1:%2Fcal%2Fa.ics:uid#20270101' }), { title: 'Renamed' }),
  S('ics: never pending', base({ sourceId: 'ics:s1:k' }), { location: 'Elsewhere' }),
  S('caldav, start moved: pending', base({ sourceId: 'caldav:c1:%2Fcal%2Fa.ics:uid' }), { startAt: NOW + 30 * H, endAt: NOW + 31 * H }),
];

async function play(s: Scenario): Promise<unknown> {
  const now = vi.spyOn(Date, 'now').mockReturnValue(NOW);
  rec.journal = [];
  rec.data = { events: [base({ id: 'other', title: 'Other' }), structuredClone(s.event)] } satisfies AgendaData;
  try {
    const ok = await editEvent(s.id ?? 'e', structuredClone(s.fields));
    return { ok, journal: rec.journal };
  } finally {
    now.mockRestore();
  }
}

const GOLDEN = join(__dirname, 'agendaActions.editEvent.golden.json');

describe('editEvent, pinned (golden)', () => {
  it('every scripted edit writes exactly what it wrote before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
