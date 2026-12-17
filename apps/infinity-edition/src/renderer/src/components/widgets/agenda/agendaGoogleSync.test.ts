// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Google Calendar into the local Agenda (doc 153): deduplicated by sourceId so
 * a re-sync updates, the person's own fields kept, an appointment Google no
 * longer returns MARKED (never deleted) and only inside a complete window, and
 * the « join my meeting » rule.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  googleSourceId, meetingNow, meetingToJoin, mergeGoogleEvents, syncGoogleCalendar,
  JOIN_LEAD_MS, type FetchedWindow,
} from './agendaGoogleSync';
import { readAgenda, resetAgendaStore } from './agendaStore';
import type { AgendaData, AgendaEvent } from './agendaShared';

const NOW = Date.UTC(2026, 9, 15, 9, 0, 0);
const HOUR = 3_600_000;
const mock = (f: unknown) => f as ReturnType<typeof vi.fn>;

const dto = (id: string, over: Partial<CalendarEventDTO> = {}): CalendarEventDTO => ({
  id, calendarId: 'primary', title: `T ${id}`, startAt: NOW + HOUR, allDay: false, ...over,
});
const win = (events: CalendarEventDTO[], over: Partial<FetchedWindow> = {}): FetchedWindow => ({
  events, from: NOW - 30 * 24 * HOUR, to: NOW + 180 * 24 * HOUR, truncated: false, ...over,
});
const empty = (): AgendaData => ({ events: [] });

describe('mergeGoogleEvents', () => {
  it('files a new Google event with its sourceId, its Meet link and its page', () => {
    const out = mergeGoogleEvents(empty(), win([dto('a', { meetUrl: 'https://meet.google.com/a-b-c', htmlLink: 'https://calendar.google.com/a' })]), NOW);
    expect(out.added).toBe(1);
    expect(out.data.events[0]).toMatchObject({
      title: 'T a', sourceId: 'google:primary:a', meetUrl: 'https://meet.google.com/a-b-c', sourceUrl: 'https://calendar.google.com/a',
    });
  });

  it('a second sync UPDATES the same appointment, never files it twice', () => {
    const first = mergeGoogleEvents(empty(), win([dto('a')]), NOW).data;
    const second = mergeGoogleEvents(first, win([dto('a', { title: 'Renamed', startAt: NOW + 2 * HOUR })]), NOW + 1);
    expect(second.data.events).toHaveLength(1);
    expect(second.updated).toBe(1);
    expect(second.data.events[0]).toMatchObject({ id: first.events[0]!.id, title: 'Renamed', startAt: NOW + 2 * HOUR });
  });

  it('keeps what the person added (reminder, colour, prep tasks), drops what Google dropped', () => {
    const seeded: AgendaData = { events: [{
      id: 'l1', title: 'Old', startAt: NOW + HOUR, sourceId: googleSourceId('primary', 'a'),
      location: 'Lyon', meetUrl: 'https://meet.google.com/old', color: '#f00', linkedTaskIds: ['t1'],
      alarm: { minutesBefore: 10, enabled: true, sound: true, ring: 'chime', volume: 0.5, ringSeconds: 3, lastFiredKey: null, snoozedUntil: null, snoozedKey: null },
    } as AgendaEvent] };
    const out = mergeGoogleEvents(seeded, win([dto('a', { title: 'New' })]), NOW);
    const e = out.data.events[0]!;
    expect(e).toMatchObject({ title: 'New', color: '#f00', linkedTaskIds: ['t1'] });
    expect(e.alarm?.minutesBefore).toBe(10);
    expect(e.location).toBeUndefined();
    expect(e.meetUrl).toBeUndefined();
  });

  it('nothing changed → the SAME data, so nothing is written', () => {
    const first = mergeGoogleEvents(empty(), win([dto('a')]), NOW).data;
    const again = mergeGoogleEvents(first, win([dto('a')]), NOW + 5);
    expect(again.data).toBe(first);
    expect(again.added + again.updated + again.missing).toBe(0);
  });

  it('an appointment Google no longer returns is MARKED inside the window, never deleted, and unmarked when it returns', () => {
    const first = mergeGoogleEvents(empty(), win([dto('a'), dto('b')]), NOW).data;
    const gone = mergeGoogleEvents(first, win([dto('a')]), NOW + 10);
    expect(gone.missing).toBe(1);
    expect(gone.data.events).toHaveLength(2);
    expect(gone.data.events.find(e => e.sourceId === 'google:primary:b')?.upstreamMissingAt).toBe(NOW + 10);
    const back = mergeGoogleEvents(gone.data, win([dto('a'), dto('b')]), NOW + 20);
    expect(back.data.events.find(e => e.sourceId === 'google:primary:b')?.upstreamMissingAt).toBeUndefined();
  });

  it('outside the window read, or after a truncated read, nothing is marked', () => {
    const far: AgendaData = { events: [{ id: 'x', title: 'far', startAt: NOW + 400 * 24 * HOUR, sourceId: 'google:primary:far' }] };
    expect(mergeGoogleEvents(far, win([]), NOW).missing).toBe(0);
    const near: AgendaData = { events: [{ id: 'y', title: 'near', startAt: NOW + HOUR, sourceId: 'google:primary:near' }] };
    expect(mergeGoogleEvents(near, win([], { truncated: true }), NOW).missing).toBe(0);
    expect(mergeGoogleEvents(near, win([]), NOW).missing).toBe(1);
  });

  it('an appointment made here is never marked', () => {
    const local: AgendaData = { events: [{ id: 'm', title: 'mine', startAt: NOW + HOUR }] };
    expect(mergeGoogleEvents(local, win([]), NOW).data).toBe(local);
  });
});

describe('meetingToJoin / meetingNow', () => {
  const ev = (id: string, startAt: number, over: Partial<AgendaEvent> = {}): AgendaEvent =>
    ({ id, title: id, startAt, meetUrl: `https://meet.google.com/${id}`, ...over });
  it('the one going on now, else the next within 15 minutes, else none', () => {
    expect(meetingToJoin([ev('on', NOW - 10 * 60_000, { endAt: NOW + HOUR })], NOW)?.id).toBe('on');
    expect(meetingToJoin([ev('soon', NOW + JOIN_LEAD_MS - 1)], NOW)?.id).toBe('soon');
    expect(meetingToJoin([ev('later', NOW + JOIN_LEAD_MS + 60_000)], NOW)).toBeNull();
    expect(meetingToJoin([ev('past', NOW - 3 * HOUR, { endAt: NOW - 2 * HOUR })], NOW)).toBeNull();
    expect(meetingToJoin([ev('nolink', NOW, { meetUrl: undefined })], NOW)).toBeNull();
  });
  it('one going on beats one about to start', () => {
    expect(meetingToJoin([ev('soon', NOW + 5 * 60_000), ev('on', NOW - 5 * 60_000)], NOW)?.id).toBe('on');
  });
  it('meetingNow skips a repeating appointment (its anchor is not this occurrence)', () => {
    expect(meetingNow([ev('standup', NOW - 60_000, { recurrence: { kind: 'daily' } })], NOW)).toBeNull();
  });
  it('meetingNow links an in-person meeting too, a video one first', () => {
    expect(meetingNow([ev('room', NOW - 60_000, { meetUrl: undefined })], NOW)?.id).toBe('room');
    expect(meetingNow([ev('room', NOW - 60_000, { meetUrl: undefined }), ev('video', NOW - 120_000)], NOW)?.id).toBe('video');
    expect(meetingNow([ev('allday', NOW, { allDay: true })], NOW)).toBeNull();
  });
});

describe('syncGoogleCalendar', () => {
  beforeEach(() => {
    resetAgendaStore();
    vi.clearAllMocks();
    mock(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' });
    mock(window.mnemo.dialog.readFile).mockResolvedValue({ success: true, content: JSON.stringify({ events: [] }) });
    mock(window.mnemo.dialog.writeFile).mockResolvedValue({ success: true });
  });

  it('reads the window, writes once, counts', async () => {
    mock(window.mnemo.calendar.listEvents).mockResolvedValue({ success: true, data: win([dto('a'), dto('b')]) });
    const res = await syncGoogleCalendar(NOW);
    expect(res).toMatchObject({ ok: true, added: 2, updated: 0, missing: 0 });
    expect(window.mnemo.dialog.writeFile).toHaveBeenCalledTimes(1);
    expect(readAgenda().events.map(e => e.sourceId)).toEqual(['google:primary:a', 'google:primary:b']);
  });

  it('a refusal from main is passed on as its code, and nothing is written', async () => {
    mock(window.mnemo.calendar.listEvents).mockResolvedValue({ success: false, error: 'API_NOT_ENABLED' });
    expect(await syncGoogleCalendar(NOW)).toEqual({ ok: false, error: 'API_NOT_ENABLED' });
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
  });

  it('a disk that refuses the write is WRITE_FAILED, not a success', async () => {
    mock(window.mnemo.calendar.listEvents).mockResolvedValue({ success: true, data: win([dto('a')]) });
    mock(window.mnemo.dialog.writeFile).mockResolvedValue({ success: false, error: 'EPERM' });
    expect(await syncGoogleCalendar(NOW)).toEqual({ ok: false, error: 'WRITE_FAILED' });
  });
});
