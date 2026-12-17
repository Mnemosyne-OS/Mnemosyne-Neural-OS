// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaExternalSync.test.ts — ICS and CalDAV calendars entering the Agenda
 * (doc 168 lot 4), and the layers every calendar is drawn in.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  externalSourceId, mergeExternalEvents, parseCaldavSourceId, pushPendingCaldav, sourceOfExternal, syncOneSource,
} from './agendaExternalSync';
import { applyLayers, layerKeyOf } from './agendaLayers';
import { isWritableSource, type AgendaData, type AgendaEvent } from './agendaShared';
import { loadAgenda, readAgenda, resetAgendaStore } from './agendaStore';
import { editEvent } from './agendaActions';
import { lockReasonFor } from './agendaWeekModel';

const NOW = new Date(2026, 9, 23, 10).getTime();
const HOUR = 3_600_000;
const ics: CalendarSourceDTO = { id: 'aaaaaaaaaaaa', kind: 'ics', name: 'Fériés', host: 'x', color: '#33b679', enabled: true, createdAt: 1 };
const dav: CalendarSourceDTO = { id: 'bbbbbbbbbbbb', kind: 'caldav', name: 'iCloud', host: 'caldav.icloud.com', color: '#039be5', enabled: true, createdAt: 1 };
const dto = (over: Partial<ExternalEventDTO> = {}): ExternalEventDTO => ({ uid: 'u1', key: 'u1', recurring: false, title: 'T', startAt: NOW + HOUR, allDay: false, ...over });
const inWindow = (events: ExternalEventDTO[]) => ({ events, from: NOW - 30 * 24 * HOUR, to: NOW + 180 * 24 * HOUR });

describe('source ids', () => {
  it('an ICS appointment is read-only, a CalDAV one is writable, a CalDAV occurrence is not', () => {
    const a = externalSourceId(ics, dto());
    const b = externalSourceId(dav, dto({ resource: '/123/cal/u1.ics' }));
    const c = externalSourceId(dav, dto({ resource: '/123/cal/s.ics', uid: 's', key: 's#20261023T070000', recurring: true }));
    expect(a).toBe('ics:aaaaaaaaaaaa:u1');
    expect(isWritableSource(a)).toBe(false);
    expect(isWritableSource(b)).toBe(true);
    expect(isWritableSource(c)).toBe(false);
    expect(lockReasonFor({ sourceId: c })).toBe('imported');
    // A Google calendar shared to read: its appointments do not move either.
    const readOnly = new Set(['google:team@group:']);
    expect(lockReasonFor({ sourceId: 'google:team@group:e1' }, readOnly)).toBe('imported');
    expect(lockReasonFor({ sourceId: 'google:primary:e1' }, readOnly)).toBeNull();
    expect(parseCaldavSourceId(b)).toEqual({ source: 'bbbbbbbbbbbb', resource: '/123/cal/u1.ics', uid: 'u1' });
    expect(parseCaldavSourceId(c)).toBeNull();
    expect(sourceOfExternal(c)).toBe('bbbbbbbbbbbb');
  });
});

describe('mergeExternalEvents', () => {
  it('adds, then updates by key, never twice', () => {
    const first = mergeExternalEvents({ events: [] }, ics, inWindow([dto()]), NOW);
    expect(first.added).toBe(1);
    const second = mergeExternalEvents(first.data, ics, inWindow([dto({ title: 'Renamed' })]), NOW + 1);
    expect(second).toMatchObject({ added: 0, updated: 1 });
    expect(second.data.events).toHaveLength(1);
    expect(second.data.events[0]?.title).toBe('Renamed');
  });

  it('marks what the source no longer returns, only its own, never deletes', () => {
    const data: AgendaData = { events: [
      { id: 'a', title: 'x', startAt: NOW + HOUR, sourceId: 'ics:aaaaaaaaaaaa:old' },
      { id: 'b', title: 'y', startAt: NOW + HOUR, sourceId: 'ics:cccccccccccc:other' },
    ] };
    const out = mergeExternalEvents(data, ics, inWindow([]), NOW);
    expect(out.data.events.find(e => e.id === 'a')?.upstreamMissingAt).toBe(NOW);
    expect(out.data.events.find(e => e.id === 'b')?.upstreamMissingAt).toBeUndefined();
    expect(out.data.events).toHaveLength(2);
  });

  it('a CalDAV calendar switched off or refused this time is not read, so its appointments are not marked not found', () => {
    const home = externalSourceId(dav, dto({ resource: '/123/calendars/home/a.ics', uid: 'a' }));
    const work = externalSourceId(dav, dto({ resource: '/123/calendars/work/b.ics', uid: 'b' }));
    const gone = externalSourceId(dav, dto({ resource: '/123/calendars/home/c.ics', uid: 'c' }));
    const data: AgendaData = { events: [
      { id: 'a', title: 'in home', startAt: NOW + HOUR, sourceId: home },
      { id: 'b', title: 'in work', startAt: NOW + HOUR, sourceId: work },
      { id: 'c', title: 'gone from home', startAt: NOW + HOUR, sourceId: gone },
    ] };
    const out = mergeExternalEvents(data, dav, {
      ...inWindow([dto({ resource: '/123/calendars/home/a.ics', uid: 'a' })]),
      calendars: ['https://p52-caldav.icloud.com/123/calendars/home/'],
    }, NOW);
    expect(out.data.events.find(e => e.id === 'b')?.upstreamMissingAt).toBeUndefined();
    expect(out.data.events.find(e => e.id === 'c')?.upstreamMissingAt).toBe(NOW);
    expect(out.missing).toBe(1);
    // A read that names no calendar measured none.
    expect(mergeExternalEvents(data, dav, inWindow([]), NOW).missing).toBe(0);
  });

  it('a delete made here stays, and a pending CalDAV edit is kept unless the server changed later', () => {
    const sid = externalSourceId(dav, dto({ resource: '/r.ics' }));
    expect(mergeExternalEvents({ events: [], dismissedSources: [sid] }, dav, inWindow([dto({ resource: '/r.ics' })]), NOW).data.events).toEqual([]);
    const pending: AgendaData = { events: [{ id: 'p', title: 'Mine', startAt: NOW + HOUR, sourceId: sid, syncPending: NOW - 50 }] };
    expect(mergeExternalEvents(pending, dav, inWindow([dto({ resource: '/r.ics', updated: NOW - 100 })]), NOW).data.events[0]?.title).toBe('Mine');
    const later = mergeExternalEvents(pending, dav, inWindow([dto({ resource: '/r.ics', updated: NOW - 10 })]), NOW);
    expect(later.data.events[0]).toMatchObject({ title: 'T' });
    expect(later.data.events[0]?.syncPending).toBeUndefined();
    expect(later.conflicts).toBe(1);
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
  beforeEach(() => { resetAgendaStore(); vi.clearAllMocks(); });

  it('a sync reads the source and files its appointments', async () => {
    onDisk({ events: [] });
    await loadAgenda();
    vi.mocked(window.mnemo.calendarSources.fetch).mockResolvedValueOnce({ success: true, data: { ...inWindow([dto()]), skipped: 1, calendars: [] } });
    const res = await syncOneSource(ics, NOW);
    expect(res).toMatchObject({ ok: true, read: 1, skipped: 1, added: 1 });
    expect(readAgenda().events[0]?.sourceId).toBe('ics:aaaaaaaaaaaa:u1');
  });

  it('a refused fetch is said with its code, and nothing is written', async () => {
    onDisk({ events: [] });
    await loadAgenda();
    vi.mocked(window.mnemo.calendarSources.fetch).mockResolvedValueOnce({ success: false, error: 'AUTH_FAILED' });
    expect(await syncOneSource(dav, NOW)).toMatchObject({ ok: false, error: 'AUTH_FAILED' });
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
  });

  it('a CalDAV edit made here is marked and written back with its resource and UID', async () => {
    const sid = externalSourceId(dav, dto({ resource: '/123/cal/u1.ics' }));
    onDisk({ events: [{ id: 'e', title: 'Old', startAt: NOW + HOUR, sourceId: sid }] });
    await loadAgenda();
    await editEvent('e', { title: 'New' });
    vi.mocked(window.mnemo.calendarSources.updateEvent).mockResolvedValueOnce({ success: true, data: { updated: true } });
    expect(await pushPendingCaldav()).toEqual({ pushed: 1, failed: 0, refused: 0, lastError: null });
    expect(window.mnemo.calendarSources.updateEvent).toHaveBeenCalledWith(expect.objectContaining({
      id: 'bbbbbbbbbbbb', resource: '/123/cal/u1.ics', uid: 'u1', title: 'New',
    }));
    expect(readAgenda().events[0]?.syncPending).toBeUndefined();
  });

  it('a CalDAV refusal for good clears the mark, any other keeps it', async () => {
    const sid = externalSourceId(dav, dto({ resource: '/123/cal/u1.ics' }));
    onDisk({ events: [{ id: 'e', title: 'Mine', startAt: NOW + HOUR, sourceId: sid, syncPending: NOW }] });
    await loadAgenda();
    vi.mocked(window.mnemo.calendarSources.updateEvent).mockResolvedValueOnce({ success: false, error: 'TIMEOUT' });
    expect(await pushPendingCaldav()).toEqual({ pushed: 0, failed: 1, refused: 0, lastError: 'TIMEOUT' });
    expect(readAgenda().events[0]?.syncPending).toBe(NOW);
    vi.mocked(window.mnemo.calendarSources.updateEvent).mockResolvedValueOnce({ success: false, error: 'FORBIDDEN' });
    expect(await pushPendingCaldav()).toEqual({ pushed: 0, failed: 0, refused: 1, lastError: 'FORBIDDEN' });
    expect(readAgenda().events[0]?.syncPending).toBeUndefined();
  });
});

describe('layers', () => {
  it('names the layer of every kind of appointment', () => {
    expect(layerKeyOf(undefined)).toBe('local');
    expect(layerKeyOf('google:x@group.calendar.google.com:ev_1')).toBe('google:x@group.calendar.google.com');
    expect(layerKeyOf('ics:aaaaaaaaaaaa:u1')).toBe('ics:aaaaaaaaaaaa');
    expect(layerKeyOf('caldav:bbbbbbbbbbbb:%2Fr:u#20261023T070000')).toBe('caldav:bbbbbbbbbbbb');
  });

  it('hides a layer, fills its colour, keeps the person’s own colour, and returns the same array when nothing changes', () => {
    const events: AgendaEvent[] = [
      { id: 'l', title: 'local', startAt: 0 },
      { id: 'i', title: 'ics', startAt: 0, sourceId: 'ics:aaaaaaaaaaaa:u' },
      { id: 'c', title: 'mine', startAt: 0, sourceId: 'ics:aaaaaaaaaaaa:v', color: '#ffffff' },
      { id: 'g', title: 'g', startAt: 0, sourceId: 'google:primary:x' },
    ];
    const out = applyLayers(events, new Set(['google:primary']), new Map([['ics:aaaaaaaaaaaa', '#33b679']]));
    expect(out.map(e => [e.id, e.color])).toEqual([['l', undefined], ['i', '#33b679'], ['c', '#ffffff']]);
    expect(applyLayers(events, new Set(), new Map())).toBe(events);
  });
});

