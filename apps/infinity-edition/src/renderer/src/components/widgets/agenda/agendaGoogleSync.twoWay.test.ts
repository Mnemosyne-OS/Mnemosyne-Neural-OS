// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Google both ways (doc 168 lot 3): an edit made here waits to be sent and is
 * not overwritten meanwhile, Google wins when it changed the event later, a
 * delete made here stays a delete here, and several calendars are read.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mergeGoogleEvents, parseGoogleSourceId, pushPendingGoogle, syncGoogleCalendar, type FetchedWindow } from './agendaGoogleSync';
import { applyAgendaOps } from './agendaOps';
import { emptyAgendaData, type AgendaData, type AgendaEvent } from './agendaShared';
import { deleteEvent, editEvent } from './agendaActions';
import { readAgenda, resetAgendaStore, loadAgenda } from './agendaStore';

const NOW = new Date(2026, 9, 23, 10).getTime();
const HOUR = 3_600_000;
const win = (events: CalendarEventDTO[]): FetchedWindow => ({ events, from: NOW - 30 * 24 * HOUR, to: NOW + 180 * 24 * HOUR, truncated: false });
const dto = (id: string, over: Partial<CalendarEventDTO> = {}): CalendarEventDTO => ({ id, calendarId: 'primary', title: `T-${id}`, startAt: NOW + HOUR, allDay: false, ...over });
const local = (over: Partial<AgendaEvent> = {}): AgendaEvent => ({ id: 'ev1', title: 'Mine', startAt: NOW + 2 * HOUR, sourceId: 'google:primary:a', ...over });

describe('parseGoogleSourceId', () => {
  it('splits the calendar from the event', () => {
    expect(parseGoogleSourceId('google:x@group.calendar.google.com:abc_20261023')).toEqual({ calendarId: 'x@group.calendar.google.com', eventId: 'abc_20261023' });
    expect(parseGoogleSourceId('ics:a:b')).toBeNull();
    expect(parseGoogleSourceId('google:nocolon')).toBeNull();
  });
});

describe('mergeGoogleEvents both ways', () => {
  it('a pending local edit is kept when Google did not change since', () => {
    const data: AgendaData = { events: [local({ syncPending: NOW - 10 })] };
    const out = mergeGoogleEvents(data, win([dto('a', { updated: NOW - 1000 })]), NOW);
    expect(out.data.events[0]).toMatchObject({ title: 'Mine', syncPending: NOW - 10 });
    expect(out.conflicts).toBe(0);
  });

  it('Google wins when it changed the event after the local edit, and it is counted', () => {
    const data: AgendaData = { events: [local({ syncPending: NOW - 1000 })] };
    const out = mergeGoogleEvents(data, win([dto('a', { updated: NOW - 10 })]), NOW);
    expect(out.data.events[0]?.title).toBe('T-a');
    expect(out.data.events[0]?.syncPending).toBeUndefined();
    expect(out.conflicts).toBe(1);
  });

  it('an appointment deleted here does not come back', () => {
    const data: AgendaData = { events: [], dismissedSources: ['google:primary:a'] };
    const out = mergeGoogleEvents(data, win([dto('a'), dto('b')]), NOW);
    expect(out.data.events.map(e => e.sourceId)).toEqual(['google:primary:b']);
    expect(out.data.dismissedSources).toEqual(['google:primary:a']);
  });

  it('a calendar read with nothing in it marks its own appointments missing, not another calendar’s', () => {
    const data: AgendaData = { events: [
      local({ id: 'p', sourceId: 'google:primary:a' }),
      local({ id: 's', sourceId: 'google:sport@group:b' }),
    ] };
    const out = mergeGoogleEvents(data, win([]), NOW, 'sport@group');
    expect(out.data.events.find(e => e.id === 's')?.upstreamMissingAt).toBe(NOW);
    expect(out.data.events.find(e => e.id === 'p')?.upstreamMissingAt).toBeUndefined();
  });
});

describe('what marks an edit pending', () => {
  it('the agent door marks an edit of an imported appointment, and remembers a delete', () => {
    const data: AgendaData = { events: [local()] };
    const edited = applyAgendaOps(data, [{ op: 'edit', event: 'ev1', title: 'New' }], NOW);
    expect(edited.data.events[0]).toMatchObject({ title: 'New', syncPending: NOW });
    const deleted = applyAgendaOps(data, [{ op: 'remove', event: 'ev1' }], NOW);
    expect(deleted.data.events).toHaveLength(0);
    expect(deleted.data.dismissedSources).toEqual(['google:primary:a']);
  });

  it('an appointment made here is never marked', () => {
    const data: AgendaData = { events: [local({ sourceId: undefined })] };
    const out = applyAgendaOps(data, [{ op: 'edit', event: 'ev1', title: 'New' }], NOW).data.events[0];
    expect(out?.title).toBe('New');
    expect(out?.syncPending).toBeUndefined();
  });
});

describe('through the store', () => {
  const onDisk = (data: AgendaData) => {
    vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' } as never);
    vi.mocked(window.mnemo.dialog.readFile).mockImplementation(async (p: unknown) => (
      String(p).endsWith('agenda_widget.json') ? { success: true, content: JSON.stringify(data) } : { success: false, error: 'ENOENT' }
    ));
    vi.mocked(window.mnemo.dialog.writeFile).mockResolvedValue({ success: true } as never);
  };

  beforeEach(() => {
    resetAgendaStore();
    vi.clearAllMocks();
  });

  it('a local edit is marked, pushed with every field, and the mark goes on success', async () => {
    onDisk({ events: [local({ location: 'Salle 3' })] });
    await loadAgenda();
    await editEvent('ev1', { title: 'Renamed' });
    expect(readAgenda().events[0]?.syncPending).toBeTypeOf('number');
    vi.mocked(window.mnemo.calendar.updateEvent).mockResolvedValueOnce({ success: true, data: dto('a') });
    const res = await pushPendingGoogle();
    expect(res).toEqual({ pushed: 1, failed: 0, refused: 0, lastError: null });
    expect(window.mnemo.calendar.updateEvent).toHaveBeenCalledWith(expect.objectContaining({
      calendarId: 'primary', eventId: 'a', title: 'Renamed', location: 'Salle 3',
    }));
    expect(readAgenda().events[0]?.syncPending).toBeUndefined();
  });

  it('a refused push keeps the mark for the next sync', async () => {
    onDisk({ events: [local({ syncPending: NOW })] });
    await loadAgenda();
    vi.mocked(window.mnemo.calendar.updateEvent).mockResolvedValueOnce({ success: false, error: 'NETWORK_OFFLINE' });
    expect(await pushPendingGoogle()).toEqual({ pushed: 0, failed: 1, refused: 0, lastError: 'NETWORK_OFFLINE' });
    expect(readAgenda().events[0]?.syncPending).toBe(NOW);
  });

  it('a refusal for good (a calendar shared to read) clears the mark, Google’s version comes back, and it is counted', async () => {
    onDisk({ events: [local({ title: 'Moved here', syncPending: NOW })] });
    await loadAgenda();
    vi.mocked(window.mnemo.calendar.updateEvent).mockResolvedValue({ success: false, error: 'FORBIDDEN' });
    vi.mocked(window.mnemo.calendar.listEvents).mockResolvedValueOnce({ success: true, data: win([dto('a', { title: 'Theirs' })]) });
    const res = await syncGoogleCalendar(NOW, ['primary']);
    expect(res).toMatchObject({ ok: true, refused: 1, pending: 0 });
    expect(readAgenda().events[0]).toMatchObject({ title: 'Theirs' });
    expect(readAgenda().events[0]?.syncPending).toBeUndefined();
  });

  it('an edit made while its predecessor is on the wire keeps its own mark', async () => {
    onDisk({ events: [local({ syncPending: NOW })] });
    await loadAgenda();
    let answer: (v: { success: true; data: CalendarEventDTO }) => void = () => undefined;
    vi.mocked(window.mnemo.calendar.updateEvent).mockReturnValueOnce(new Promise(r => { answer = r; }));
    const push = pushPendingGoogle();
    await editEvent('ev1', { title: 'Again' });
    const newer = readAgenda().events[0]?.syncPending;
    expect(newer).toBeTypeOf('number');
    expect(newer).not.toBe(NOW);
    answer({ success: true, data: dto('a') });
    await push;
    expect(readAgenda().events[0]?.syncPending).toBe(newer);
  });

  it('one push at a time: a second call while one runs sends nothing twice', async () => {
    onDisk({ events: [local({ syncPending: NOW })] });
    await loadAgenda();
    let answer: (v: { success: true; data: CalendarEventDTO }) => void = () => undefined;
    vi.mocked(window.mnemo.calendar.updateEvent).mockReturnValueOnce(new Promise(r => { answer = r; }));
    const first = pushPendingGoogle();
    const second = pushPendingGoogle();
    answer({ success: true, data: dto('a') });
    expect(await second).toEqual(await first);
    expect(window.mnemo.calendar.updateEvent).toHaveBeenCalledTimes(1);
  });

  it('a sync sends what is pending BEFORE it reads', async () => {
    onDisk({ events: [local({ syncPending: NOW })] });
    await loadAgenda();
    const order: string[] = [];
    vi.mocked(window.mnemo.calendar.updateEvent).mockImplementation(async () => { order.push('push'); return { success: true, data: dto('a') }; });
    vi.mocked(window.mnemo.calendar.listEvents).mockImplementation(async () => { order.push('read'); return { success: true, data: win([dto('a')]) }; });
    await syncGoogleCalendar(NOW, ['primary']);
    expect(order).toEqual(['push', 'read']);
  });

  it('an edit of an appointment deleted in Google keeps its mark, and the appointment is marked not found', async () => {
    onDisk({ events: [local({ syncPending: NOW })] });
    await loadAgenda();
    vi.mocked(window.mnemo.calendar.updateEvent).mockResolvedValue({ success: false, error: 'NOT_FOUND' });
    vi.mocked(window.mnemo.calendar.listEvents).mockResolvedValueOnce({ success: true, data: win([]) });
    const res = await syncGoogleCalendar(NOW, ['primary']);
    expect(res).toMatchObject({ ok: true, missing: 1, pending: 1 });
    expect(readAgenda().events[0]).toMatchObject({ syncPending: NOW, upstreamMissingAt: NOW });
  });

  it('a delete here is remembered, and the source is not asked', async () => {
    onDisk({ events: [local()] });
    await loadAgenda();
    await deleteEvent('ev1');
    expect(readAgenda().dismissedSources).toEqual(['google:primary:a']);
    expect(window.mnemo.calendar.deleteEvent).not.toHaveBeenCalled();
  });

  it('a calendar that refuses on its own is named, and the others are still read', async () => {
    onDisk(emptyAgendaData());
    await loadAgenda();
    vi.mocked(window.mnemo.calendar.listEvents)
      .mockResolvedValueOnce({ success: false, error: 'NOT_FOUND' })
      .mockResolvedValueOnce({ success: true, data: win([dto('a')]) });
    const res = await syncGoogleCalendar(NOW, ['gone@group', 'primary']);
    expect(res).toMatchObject({ ok: true, added: 1, failedCalendars: [{ calendarId: 'gone@group', error: 'NOT_FOUND' }] });
  });

  it('a refusal about the sign-in stops the sync, and so does every calendar failing', async () => {
    onDisk(emptyAgendaData());
    await loadAgenda();
    vi.mocked(window.mnemo.calendar.listEvents).mockResolvedValueOnce({ success: false, error: 'TOKEN_EXPIRED' });
    expect(await syncGoogleCalendar(NOW, ['primary', 'b@group'])).toEqual({ ok: false, error: 'TOKEN_EXPIRED' });
    vi.mocked(window.mnemo.calendar.listEvents).mockResolvedValue({ success: false, error: 'FORBIDDEN' });
    expect(await syncGoogleCalendar(NOW, ['a@group', 'b@group'])).toEqual({ ok: false, error: 'FORBIDDEN' });
  });

  it('a sync reads every chosen calendar', async () => {
    onDisk(emptyAgendaData());
    await loadAgenda();
    vi.mocked(window.mnemo.calendar.listEvents)
      .mockResolvedValueOnce({ success: true, data: win([dto('a')]) })
      .mockResolvedValueOnce({ success: true, data: win([dto('b', { calendarId: 'sport@group' })]) });
    const res = await syncGoogleCalendar(NOW, ['primary', 'sport@group']);
    expect(res).toMatchObject({ ok: true, added: 2, read: 2 });
    expect(vi.mocked(window.mnemo.calendar.listEvents).mock.calls[1]?.[0]).toMatchObject({ calendarId: 'sport@group' });
  });
});
