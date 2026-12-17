// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The Agenda's `add` handler (agent door), pinned before it is split
 * (CONVENTIONS §4.3).
 *
 * The handler reads local days and times, so this file pins its zone
 * (`Europe/Paris`; a `*.tz.test.ts` file runs forked, where the pin takes,
 * and the first test checks it did).
 *
 * The store (`readAgendaState`, `loadAgenda`, `readAgenda`), the write
 * (`addEvent`) and the stored default reminder are recorders writing into ONE
 * journal, in order. The readers of what was said (voiceDate, the quick
 * entry, the repeat words) run for real: they decide the date, and the date
 * is what this pins. `t` echoes its key and parameters.
 *
 * Scenarios: every refusal, each way a day is found (said, from the repeat,
 * today for a series, today or tomorrow from the time alone, with the
 * boundary at « now »), a weekly series that moves to its weekday, a rule
 * that moves to its first date, a time taken from the repeat, an end said
 * AND a length (the end wins), an end said on a whole day (ignored), the
 * reminder said, not said, said as zero, and a language read by the quick
 * entry first.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
process.env['TZ'] = 'Europe/Paris';

import { describe, it, expect, vi } from 'vitest';
import { join } from 'node:path';
import type { AgendaData, AgendaEvent } from '../../widgets/agenda/agendaShared';
import type { NewEventFields } from '../../widgets/agenda/agendaActions';
import type { BuiltinCtx } from './todoAgentHandlers';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';

interface World { status: string; afterLoad: string; data: AgendaData; writeOk: boolean; defaultAlarm: number | null }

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
  addEvent: async (fields: NewEventFields) => { rec.journal.push(['addEvent', plain(fields)]); return world().writeOk; },
}));
vi.mock('../../widgets/agenda/agendaPrefs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../widgets/agenda/agendaPrefs')>()),
  readDefaultAlarmMinutes: () => { rec.journal.push(['readDefaultAlarmMinutes']); return world().defaultAlarm; },
}));

import { AGENDA_HANDLERS } from './agendaAgentHandlers';

/** Thursday 15 October 2026, 09:00. */
const NOW = new Date(2026, 9, 15, 9, 0, 0);
const t = (key: string, p?: Record<string, string | number>) => (p ? `${key} ${JSON.stringify(p)}` : key);
const ctxOf = (lang = 'fr', now = NOW): BuiltinCtx => ({ t, lang, now: () => new Date(now.getTime()) });

const ev = (id: string, title: string, startAt: number, extra: Partial<AgendaEvent> = {}): AgendaEvent => ({ id, title, startAt, ...extra });
const FILE: AgendaData = { events: [ev('e1', 'Dentiste', new Date(2026, 9, 16, 15).getTime(), { endAt: new Date(2026, 9, 16, 16).getTime() })] };

interface Scenario { name: string; args: Record<string, unknown>; lang?: string; now?: Date; world?: Partial<World> }

const SCENARIOS: Scenario[] = [
  { name: 'the file could not be read', args: { title: 'x', day: 'demain' }, world: { status: 'idle', afterLoad: 'error' } },
  { name: 'the file is read first, then written', args: { title: 'Dentiste', day: 'demain', time: '15 h' }, world: { status: 'idle' } },
  { name: 'the file is still loading', args: { title: 'Dentiste', day: 'demain', time: '15 h' }, world: { status: 'loading' } },
  { name: 'no title', args: { title: '   ', day: 'demain' } },
  { name: 'a repeat partly understood', args: { title: 'Bureau', day: 'lundi', repeat: 'tous les lundis sauf en août' } },
  { name: 'a repeat not understood', args: { title: 'Club', day: 'mardi', repeat: 'parfois' } },
  { name: 'an unreadable time', args: { title: 'x', day: 'demain', time: 'bientôt' } },
  { name: 'an unreadable day', args: { title: 'x', day: 'bientôt', time: '15 h' } },
  { name: 'day and time said', args: { title: 'Dentiste', day: 'jeudi prochain', time: '15 h', location: '  Cabinet ', note: ' carte vitale ' } },
  { name: 'a day and no time: whole day', args: { title: 'Anniversaire', day: 'demain' } },
  { name: 'a weekly series with no day: the next of its weekday', args: { title: 'Natation', time: '18 h', repeat: 'tous les lundis' } },
  { name: 'a weekly series from a day said: the next of its weekday', args: { title: 'Natation', day: 'demain', time: '18 h', repeat: 'tous les lundis' } },
  { name: 'a series whose words carry the time', args: { title: 'Standup', day: 'lundi', repeat: 'tous les lundis à 9h' } },
  { name: 'a series whose words carry the time, a time said too', args: { title: 'Standup', day: 'lundi', time: '10 h', repeat: 'tous les lundis à 9h' } },
  { name: 'a series of weekdays from today', args: { title: 'Standup', time: '9 h', repeat: 'du lundi au vendredi' } },
  { name: 'a rule that picks its own days', args: { title: 'Club', day: 'mardi', time: '18 h', repeat: 'le premier mardi du mois' } },
  { name: 'a daily series, no day, no time', args: { title: 'Pilules', repeat: 'tous les jours' } },
  { name: 'a time alone, still to come: today', args: { title: 'dentiste', time: '10 h' } },
  { name: 'a time alone, passed: tomorrow', args: { title: 'dentiste', time: '8 h' } },
  { name: 'a time alone, exactly now: tomorrow', args: { title: 'dentiste', time: '9 h' } },
  { name: 'nothing said of when', args: { title: 'Flou' } },
  { name: 'an end said', args: { title: 'Atelier', day: 'demain', time: '14 h', endTime: '17 h' } },
  { name: 'an end and a length said: the end wins', args: { title: 'Atelier', day: 'demain', time: '14 h', endTime: '17 h', minutes: 30 } },
  { name: 'a length said', args: { title: 'Atelier', day: 'demain', time: '14 h', minutes: 45 } },
  { name: 'an end before the start', args: { title: 'x', day: 'demain', time: '14 h', endTime: '13 h' } },
  { name: 'an end unreadable', args: { title: 'x', day: 'demain', time: '14 h', endTime: 'tard' } },
  { name: 'an end said on a whole day: ignored', args: { title: 'Fête', day: 'demain', endTime: '17 h', minutes: 60 } },
  { name: 'a reminder said', args: { title: 'Dit', day: 'demain', time: '10 h', reminder: 30 } },
  { name: 'a reminder said as zero', args: { title: 'Dit', day: 'demain', time: '10 h', reminder: 0 } },
  { name: 'no reminder said, none set', args: { title: 'Sans', day: 'demain', time: '11 h' }, world: { defaultAlarm: null } },
  { name: 'the write failed', args: { title: 'Dentiste', day: 'demain', time: '15 h' }, world: { writeOk: false } },
  { name: 'german, the quick entry first', args: { title: 'Zahnarzt', day: 'Donnerstag', time: '15 Uhr' }, lang: 'de' },
  { name: 'german, an unreadable day', args: { title: 'x', day: 'irgendwann' }, lang: 'de' },
  { name: 'english, a series', args: { title: 'Gym', day: 'monday', time: '7 pm', repeat: 'every monday' }, lang: 'en' },
];

async function play(s: Scenario): Promise<unknown> {
  rec.journal = [];
  rec.world = { status: 'ready', afterLoad: 'ready', data: structuredClone(FILE), writeOk: true, defaultAlarm: 10, ...s.world } satisfies World;
  const result = await AGENDA_HANDLERS.add!(structuredClone(s.args), ctxOf(s.lang, s.now));
  return { result, journal: rec.journal };
}

const GOLDEN = join(__dirname, 'agendaAgentHandlers.add.golden.json');

describe('agenda add (agent door), pinned (golden)', () => {
  it('the zone pin took: this file proves nothing on a UTC clock', () => {
    expect(new Date(Date.UTC(2026, 6, 1, 12)).getHours()).toBe(14);
  });

  it('every scripted request reads and writes exactly as before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
