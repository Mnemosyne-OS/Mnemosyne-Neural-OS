// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The Agenda's `move` handler (agent door), pinned before it is split
 * (CONVENTIONS §4.3).
 *
 * The handler reads local days and times, so this file pins its zone
 * (`Europe/Paris`; a `*.tz.test.ts` file runs forked, where the pin takes,
 * and the first test checks it did).
 *
 * The store (`readAgendaState`, `loadAgenda`, `readAgenda`) and the two
 * writes (`editEvent`, which applies the new times to the scripted file, and
 * `detachAndMove`) are recorders writing into ONE journal, in order. The
 * readers of what was said and the picking by words run for real.
 *
 * Scenarios: every refusal, a one-off moved by day, by time, « next week »
 * from its own day, a whole-day appointment kept whole or given a time, a
 * series moved once (next occurrence, the day said, a day it does not
 * happen), and the rungs that compete: a time already moved out of the series
 * that comes BEFORE the series' next occurrence, a read-only source, a write
 * the file did not keep.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
process.env['TZ'] = 'Europe/Paris';

import { describe, it, expect, vi } from 'vitest';
import { join } from 'node:path';
import type { AgendaData, AgendaEvent } from '../../widgets/agenda/agendaShared';
import type { EditEventFields } from '../../widgets/agenda/agendaActions';
import type { BuiltinCtx } from './todoAgentHandlers';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';

interface World { status: string; afterLoad: string; data: AgendaData; writeOk: boolean; keepEdit: boolean }

const rec = vi.hoisted(() => ({ journal: [] as unknown[][], world: null as unknown }));
const world = () => rec.world as World;

vi.mock('../../widgets/agenda/agendaStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../widgets/agenda/agendaStore')>()),
  readAgendaState: () => { rec.journal.push(['readAgendaState', world().status]); return { status: world().status }; },
  loadAgenda: async () => { rec.journal.push(['loadAgenda']); world().status = world().afterLoad; },
  readAgenda: () => { rec.journal.push(['readAgenda']); return world().data; },
}));
vi.mock('../../widgets/agenda/agendaActions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../widgets/agenda/agendaActions')>()),
  editEvent: async (id: string, fields: EditEventFields) => {
    rec.journal.push(['editEvent', id, plain(fields)]);
    const w = world();
    if (w.writeOk && w.keepEdit) {
      w.data = { ...w.data, events: w.data.events.map((e) => (e.id !== id ? e : { ...e, startAt: fields.startAt ?? e.startAt })) };
    }
    return w.writeOk;
  },
  detachAndMove: async (id: string, occStart: number, times: unknown) => {
    rec.journal.push(['detachAndMove', id, occStart, plain(times)]);
    return world().writeOk ? 'single-new' : null;
  },
}));

import { AGENDA_HANDLERS } from './agendaAgentHandlers';

/** Thursday 15 October 2026, 09:00. */
const NOW = new Date(2026, 9, 15, 9, 0, 0);
const t = (key: string, p?: Record<string, string | number>) => (p ? `${key} ${JSON.stringify(p)}` : key);
const ctxOf = (lang = 'fr'): BuiltinCtx => ({ t, lang, now: () => new Date(NOW.getTime()) });
const at = (d: number, h: number, m = 0) => new Date(2026, 9, d, h, m).getTime();

const ev = (id: string, title: string, startAt: number, extra: Partial<AgendaEvent> = {}): AgendaEvent => ({ id, title, startAt, ...extra });
const FILE: AgendaData = { events: [
  ev('dent', 'Dentiste', at(16, 15), { endAt: at(16, 16) }),
  ev('call', 'Appel banque', at(16, 11)),
  ev('r1', 'Réunion équipe', at(16, 10)),
  ev('r2', 'Réunion client', at(19, 14)),
  ev('bday', 'Anniversaire Léa', at(20, 0), { allDay: true }),
  // Mondays 18:00; the 19th was moved, on its own, to Tuesday the 20th.
  ev('yoga', 'Yoga', new Date(2026, 8, 7, 18).getTime(), { endAt: new Date(2026, 8, 7, 19).getTime(), recurrence: { kind: 'weekly', weekdays: [1] }, exdates: ['2026-10-19'] }),
  ev('yoga-20', 'Yoga', at(20, 18), { endAt: at(20, 19), seriesId: 'yoga' }),
  ev('swim', 'Natation', new Date(2026, 5, 1, 18).getTime(), { recurrence: { kind: 'daily' }, recurrenceUntil: new Date(2026, 6, 1).getTime() }),
  ev('pilates', 'Pilates', at(5, 12), { endAt: at(5, 13), recurrence: { kind: 'weekly', weekdays: [] } }),
  ev('ics', 'Cours ICS', at(21, 9), { endAt: at(21, 10), sourceId: 'ics:s1:k' }),
  ev('past', 'Vieux rendez-vous', new Date(2025, 0, 1, 9).getTime()),
] };

interface Scenario { name: string; args: Record<string, unknown>; lang?: string; world?: Partial<World> }

const SCENARIOS: Scenario[] = [
  { name: 'the file could not be read', args: { event: 'dentiste', day: 'samedi' }, world: { status: 'idle', afterLoad: 'error' } },
  { name: 'the file is read first', args: { event: 'dentiste', day: 'samedi' }, world: { status: 'idle' } },
  { name: 'neither a day nor a time', args: { event: 'dentiste' } },
  { name: 'no appointment by that name', args: { event: 'plombier', day: 'samedi' } },
  { name: 'two appointments by that name', args: { event: 'réunion', day: 'mardi' } },
  { name: 'an unreadable time', args: { event: 'dentiste', time: 'bientôt' } },
  { name: 'an unreadable day', args: { event: 'dentiste', day: 'bientôt' } },
  { name: 'a one-off to another day, same time and length', args: { event: 'le dentiste', day: 'samedi' } },
  { name: 'a one-off to another time, same day', args: { event: 'dentiste', time: '11 h' } },
  { name: 'a one-off to another day and time', args: { event: 'dentiste', day: 'lundi', time: '9 h 30' } },
  { name: 'next week, from its own day', args: { event: 'dentiste', day: 'la semaine prochaine' } },
  { name: 'next week with a time', args: { event: 'dentiste', day: 'la semaine prochaine', time: '17 h' } },
  { name: 'a one-off without an end', args: { event: 'appel', day: 'mardi' } },
  { name: 'a whole day to another day: stays whole', args: { event: 'anniversaire', day: 'samedi' } },
  { name: 'a whole day given a time', args: { event: 'anniversaire', day: 'samedi', time: '14 h' } },
  { name: 'a series, no day said: the time moved out comes first', args: { event: 'yoga', day: 'mercredi' } },
  { name: 'a series, the day said is the one moved out', args: { event: 'yoga', from: 'mardi 20 octobre', day: 'jeudi 22 octobre' } },
  { name: 'a series, the day said holds an occurrence', args: { event: 'yoga', from: '26 octobre', day: 'mardi 27 octobre', time: '19 h' } },
  { name: 'a series, the day said holds nothing', args: { event: 'yoga', from: 'lundi', day: 'mardi' } },
  { name: 'a series, the day said unreadable', args: { event: 'yoga', from: 'bientôt', day: 'mardi' } },
  { name: 'a series with no time moved out, next occurrence', args: { event: 'pilates', time: '13 h' } },
  { name: 'a series over: no coming occurrence', args: { event: 'natation', day: 'samedi' } },
  { name: 'a series moved once: the write failed', args: { event: 'pilates', day: 'mardi' }, world: { writeOk: false } },
  { name: 'from a calendar only read', args: { event: 'cours', day: 'samedi' } },
  { name: 'the write failed', args: { event: 'dentiste', day: 'samedi' }, world: { writeOk: false } },
  { name: 'the write said yes, the file kept the old time', args: { event: 'dentiste', day: 'samedi' }, world: { keepEdit: false } },
  { name: 'english', args: { event: 'Dentiste', day: 'saturday', time: '10 am' }, lang: 'en' },
];

async function play(s: Scenario): Promise<unknown> {
  rec.journal = [];
  rec.world = { status: 'ready', afterLoad: 'ready', data: structuredClone(FILE), writeOk: true, keepEdit: true, ...s.world } satisfies World;
  const result = await AGENDA_HANDLERS.move!(structuredClone(s.args), ctxOf(s.lang));
  return { result, journal: rec.journal };
}

const GOLDEN = join(__dirname, 'agendaAgentHandlers.move.golden.json');

describe('agenda move (agent door), pinned (golden)', () => {
  it('the zone pin took: this file proves nothing on a UTC clock', () => {
    expect(new Date(Date.UTC(2026, 6, 1, 12)).getHours()).toBe(14);
  });

  it('every scripted request reads and writes exactly as before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
