// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaWriters.dismissed.test.ts — every writer of `agenda_widget.json`
 * keeps `dismissedSources` (doc 168 §6 🪤). A writer that rebuilds
 * `{ events }` instead of `{ ...data, events }` drops the list, and every
 * imported appointment deleted here comes back at the next sync.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { loadAgenda, readAgenda, resetAgendaStore } from './agendaStore';
import {
  addEvent, deleteEvent, detachAndMove, editEvent, excludeOccurrence, moveWholeSeries, reattachOccurrence, restoreEvent, setAlarm, toggleLinkedTask,
} from './agendaActions';
import { pushPendingGoogle, syncGoogleCalendar } from './agendaGoogleSync';
import { pushPendingCaldav, syncOneSource } from './agendaExternalSync';
import { importAgendaPlan } from './agendaPlan';
import { defaultAlarm, type AgendaData, type AgendaEvent } from './agendaShared';

const NOW = new Date(2026, 9, 23, 10, 0).getTime();
const HOUR = 3_600_000;
const DISMISSED = ['google:primary:gone'];

const series: AgendaEvent = { id: 's', title: 'Yoga', startAt: NOW + HOUR, endAt: NOW + 2 * HOUR, recurrence: { kind: 'daily' }, alarm: defaultAlarm(5), linkedTaskIds: ['t1'] };
const google: AgendaEvent = { id: 'g', title: 'G', startAt: NOW + HOUR, sourceId: 'google:primary:a', syncPending: NOW - 10 };
const dav: AgendaEvent = { id: 'c', title: 'C', startAt: NOW + HOUR, sourceId: 'caldav:bbbbbbbbbbbb:%2Fr.ics:u1', syncPending: NOW - 10 };

function onDisk(data: AgendaData): void {
  vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' } as never);
  vi.mocked(window.mnemo.dialog.readFile).mockImplementation(async (p: unknown) => (
    String(p).endsWith('agenda_widget.json') ? { success: true, content: JSON.stringify(data) } : { success: false, error: 'ENOENT' }
  ));
  vi.mocked(window.mnemo.dialog.writeFile).mockResolvedValue({ success: true } as never);
}

function lastWrite(): AgendaData {
  const calls = vi.mocked(window.mnemo.dialog.writeFile).mock.calls;
  return JSON.parse(String(calls[calls.length - 1]?.[1])) as AgendaData;
}

const WINDOW = { from: NOW - 30 * 24 * HOUR, to: NOW + 180 * 24 * HOUR };

const writers: Array<[string, () => Promise<unknown>]> = [
  ['addEvent', () => addEvent({ title: 'n', startAt: NOW })],
  ['editEvent', () => editEvent('s', { title: 'Yoga 2' })],
  ['excludeOccurrence', () => excludeOccurrence('s', NOW + HOUR)],
  ['detachAndMove', () => detachAndMove('s', NOW + HOUR, { startAt: NOW + 3 * HOUR, endAt: null })],
  ['moveWholeSeries', () => moveWholeSeries('s', NOW + HOUR, { startAt: NOW + 2 * HOUR, endAt: null })],
  ['restoreEvent', () => restoreEvent({ ...series, title: 'back' })],
  ['reattachOccurrence', () => reattachOccurrence('s', NOW + HOUR, 'nope')],
  ['setAlarm', () => setAlarm('s', null)],
  ['toggleLinkedTask', () => toggleLinkedTask('s', 't2')],
  ['deleteEvent', () => deleteEvent('s')],
  ['importAgendaPlan', () => importAgendaPlan({ events: [{ title: 'plan', start: new Date(NOW).toISOString() }] })],
  ['pushPendingGoogle', async () => {
    vi.mocked(window.mnemo.calendar.updateEvent).mockResolvedValueOnce({ success: true, data: { id: 'a', calendarId: 'primary', title: 'G', startAt: NOW, allDay: false } });
    return pushPendingGoogle();
  }],
  ['pushPendingCaldav', async () => {
    vi.mocked(window.mnemo.calendarSources.updateEvent).mockResolvedValueOnce({ success: true, data: { updated: true } });
    return pushPendingCaldav();
  }],
  ['syncGoogleCalendar', async () => {
    vi.mocked(window.mnemo.calendar.listEvents).mockResolvedValue({ success: true, data: { events: [{ id: 'new', calendarId: 'primary', title: 'N', startAt: NOW + HOUR, allDay: false }], ...WINDOW, truncated: false } });
    vi.mocked(window.mnemo.calendar.updateEvent).mockResolvedValue({ success: false, error: 'NETWORK' });
    return syncGoogleCalendar(NOW, ['primary']);
  }],
  ['syncOneSource', async () => {
    vi.mocked(window.mnemo.calendarSources.fetch).mockResolvedValue({ success: true, data: { events: [{ uid: 'x', key: 'x', recurring: false, title: 'X', startAt: NOW + HOUR, allDay: false }], ...WINDOW, skipped: 0, calendars: [] } });
    return syncOneSource({ id: 'aaaaaaaaaaaa', kind: 'ics', name: 'F', host: 'x', color: '#33b679', enabled: true, createdAt: 1 }, NOW);
  }],
];

describe('every writer of the agenda file keeps the deletions remembered', () => {
  beforeEach(() => {
    resetAgendaStore();
    vi.clearAllMocks();
    onDisk({ events: [series, google, dav], dismissedSources: DISMISSED });
  });

  for (const [name, run] of writers) {
    it(name, async () => {
      await loadAgenda();
      const before = vi.mocked(window.mnemo.dialog.writeFile).mock.calls.length;
      await run();
      expect(vi.mocked(window.mnemo.dialog.writeFile).mock.calls.length, `${name} wrote nothing`).toBeGreaterThan(before);
      expect(lastWrite().dismissedSources).toEqual(DISMISSED);
      expect(readAgenda().dismissedSources).toEqual(DISMISSED);
    });
  }
});
