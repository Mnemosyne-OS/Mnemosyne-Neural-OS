// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaActions.test.ts — the mutation helpers, against a loaded store.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { loadAgenda, resetAgendaStore, readAgenda } from './agendaStore';
import {
  addEvent, editEvent, deleteEvent, setAlarm, markAlarmFired, toggleLinkedTask, findEvent, upcomingEvents,
  completeEventRing, setOccurrenceDone, rescheduleEventOccurrence,
} from './agendaActions';
import { defaultAlarm } from './agendaShared';

const mnemo = () => window.mnemo as unknown as {
  vault: { getConfig: ReturnType<typeof vi.fn> };
  dialog: { readFile: ReturnType<typeof vi.fn>; writeFile: ReturnType<typeof vi.fn> };
};

beforeEach(async () => {
  resetAgendaStore();
  vi.clearAllMocks();
  mnemo().vault.getConfig.mockResolvedValue({ rootPath: 'C:/memory' });
  mnemo().dialog.readFile.mockResolvedValue({ success: true, content: JSON.stringify({ events: [] }) });
  mnemo().dialog.writeFile.mockResolvedValue({ success: true });
  await loadAgenda();
});

afterEach(() => resetAgendaStore());

describe('addEvent', () => {
  it('adds a well-formed event', async () => {
    const ok = await addEvent({ title: 'Dentist', startAt: 1_700_000_000_000 });
    expect(ok).toBe(true);
    expect(readAgenda().events).toHaveLength(1);
    expect(readAgenda().events[0]?.title).toBe('Dentist');
  });

  it('refuses an empty title', async () => {
    const ok = await addEvent({ title: '   ', startAt: 1_700_000_000_000 });
    expect(ok).toBe(false);
    expect(readAgenda().events).toHaveLength(0);
  });

  it('refuses an unreadable start', async () => {
    const ok = await addEvent({ title: 'x', startAt: NaN });
    expect(ok).toBe(false);
  });
});

describe('editEvent', () => {
  it('patches one event, leaving others untouched by identity', async () => {
    await addEvent({ title: 'A', startAt: 1000 });
    await addEvent({ title: 'B', startAt: 2000 });
    const before = readAgenda().events;
    const id = before[0]!.id;
    await editEvent(id, { title: 'A renamed' });
    const after = readAgenda().events;
    expect(after[0]?.title).toBe('A renamed');
    expect(after[1]).toBe(before[1]);
  });

  it('clears a field when explicitly set to empty/undefined', async () => {
    await addEvent({ title: 'A', startAt: 1000, location: 'Room 1' });
    const id = readAgenda().events[0]!.id;
    await editEvent(id, { location: '' });
    expect(readAgenda().events[0]?.location).toBeUndefined();
  });
});

describe('deleteEvent', () => {
  it('removes the event', async () => {
    await addEvent({ title: 'A', startAt: 1000 });
    const id = readAgenda().events[0]!.id;
    const ok = await deleteEvent(id);
    expect(ok).toBe(true);
    expect(readAgenda().events).toHaveLength(0);
  });

  it('is a no-op for an unknown id', async () => {
    const ok = await deleteEvent('nope');
    expect(ok).toBe(false);
  });
});

describe('setAlarm / markAlarmFired', () => {
  it('sets and clears an alarm', async () => {
    await addEvent({ title: 'A', startAt: 1000 });
    const id = readAgenda().events[0]!.id;
    await setAlarm(id, defaultAlarm(15));
    expect(readAgenda().events[0]?.alarm?.minutesBefore).toBe(15);
    await setAlarm(id, null);
    expect(readAgenda().events[0]?.alarm).toBeUndefined();
  });

  it('records the occurrence key that rang', async () => {
    await addEvent({ title: 'A', startAt: 1000, alarm: defaultAlarm(15) });
    const id = readAgenda().events[0]!.id;
    await markAlarmFired(id, 'ev:2026-01-01');
    expect(readAgenda().events[0]?.alarm?.lastFiredKey).toBe('ev:2026-01-01');
  });
});

describe('completeEventRing / setOccurrenceDone', () => {
  it('"done" silences the occurrence AND marks its day, the appointment stays', async () => {
    await addEvent({ title: 'A', startAt: 1000, alarm: defaultAlarm(15) });
    const id = readAgenda().events[0]!.id;
    await completeEventRing(id, `${id}:2026-01-01`);
    const event = readAgenda().events[0]!;
    expect(event.title).toBe('A');
    expect(event.alarm?.lastFiredKey).toBe(`${id}:2026-01-01`);
    expect(event.doneDays).toEqual(['2026-01-01']);
  });

  it('marks an appointment that has no reminder left', async () => {
    await addEvent({ title: 'A', startAt: 1000 });
    const id = readAgenda().events[0]!.id;
    await completeEventRing(id, `${id}:2026-01-01`);
    expect(readAgenda().events[0]?.doneDays).toEqual(['2026-01-01']);
  });

  it('a key that is not this event\'s occurrence marks nothing', async () => {
    await addEvent({ title: 'A', startAt: 1000 });
    const id = readAgenda().events[0]!.id;
    await completeEventRing(id, 'other:2026-01-01');
    await completeEventRing(id, `${id}:not-a-day`);
    expect(readAgenda().events[0]?.doneDays).toBeUndefined();
  });

  it('the mark is per day, is not doubled, and can be taken back', async () => {
    await addEvent({ title: 'Standup', startAt: 1000, recurrence: { kind: 'daily' } });
    const id = readAgenda().events[0]!.id;
    await setOccurrenceDone(id, '2026-01-01', true);
    await setOccurrenceDone(id, '2026-01-01', true);
    await setOccurrenceDone(id, '2026-01-02', true);
    expect(readAgenda().events[0]?.doneDays).toEqual(['2026-01-01', '2026-01-02']);
    await setOccurrenceDone(id, '2026-01-01', false);
    expect(readAgenda().events[0]?.doneDays).toEqual(['2026-01-02']);
    await setOccurrenceDone(id, '2026-01-02', false);
    expect(readAgenda().events[0]).not.toHaveProperty('doneDays');
  });
});

describe('rescheduleEventOccurrence — an alert dropped on another day', () => {
  const H = 3_600_000;

  it('moves a one-off, keeps its length, and arms the reminder again', async () => {
    await addEvent({ title: 'Dentist', startAt: 10 * H, endAt: 11 * H, alarm: defaultAlarm(15) });
    const id = readAgenda().events[0]!.id;
    await markAlarmFired(id, `${id}:1970-01-01`);
    expect(await rescheduleEventOccurrence(id, 10 * H, 50 * H)).toBe('moved');
    const event = readAgenda().events[0]!;
    expect([event.startAt, event.endAt]).toEqual([50 * H, 51 * H]);
    // Later the SAME day would never ring again if the fired key stayed.
    expect(event.alarm).toMatchObject({ lastFiredKey: null, snoozedUntil: null, snoozedKey: null, minutesBefore: 15 });
  });

  it('an appointment with no end stays a point in time', async () => {
    await addEvent({ title: 'Call', startAt: 10 * H });
    const id = readAgenda().events[0]!.id;
    await rescheduleEventOccurrence(id, 10 * H, 30 * H);
    expect(readAgenda().events[0]).toMatchObject({ startAt: 30 * H });
    expect(readAgenda().events[0]).not.toHaveProperty('endAt');
  });

  it('takes ONE occurrence out of a series, the series stays', async () => {
    const start = new Date(2026, 10, 2, 9, 0).getTime();
    const occ = new Date(2026, 10, 9, 9, 0).getTime();
    const to = new Date(2026, 10, 12, 14, 30).getTime();
    await addEvent({ title: 'Standup', startAt: start, endAt: start + H, recurrence: { kind: 'daily' }, alarm: defaultAlarm(5) });
    const id = readAgenda().events[0]!.id;
    expect(await rescheduleEventOccurrence(id, occ, to)).toBe('moved');
    const [series, single] = readAgenda().events;
    expect(series).toMatchObject({ id, startAt: start, recurrence: { kind: 'daily' }, exdates: ['2026-11-09'] });
    expect(single).toMatchObject({ title: 'Standup', startAt: to, endAt: to + H, seriesId: id });
    expect(single!.recurrence).toBeUndefined();
  });

  it('refuses an appointment from a calendar the app cannot write to', async () => {
    mnemo().dialog.readFile.mockResolvedValue({
      success: true,
      content: JSON.stringify({ events: [{ id: 'x', title: 'Holiday', startAt: 10 * H, sourceId: 'ics:feed:abc' }] }),
    });
    resetAgendaStore();
    await loadAgenda();
    expect(await rescheduleEventOccurrence('x', 10 * H, 50 * H)).toBe('locked');
    expect(readAgenda().events[0]?.startAt).toBe(10 * H);
  });

  it('says failed for an appointment that is not in the file', async () => {
    expect(await rescheduleEventOccurrence('nope', 0, 50 * H)).toBe('failed');
  });
});

describe('toggleLinkedTask', () => {
  it('adds then removes a linked task id, dropping the field when it empties', async () => {
    await addEvent({ title: 'A', startAt: 1000 });
    const id = readAgenda().events[0]!.id;
    await toggleLinkedTask(id, 'task-1');
    expect(readAgenda().events[0]?.linkedTaskIds).toEqual(['task-1']);
    await toggleLinkedTask(id, 'task-1');
    expect(readAgenda().events[0]?.linkedTaskIds).toBeUndefined();
  });
});

describe('findEvent / upcomingEvents', () => {
  it('finds by id', async () => {
    await addEvent({ title: 'A', startAt: 1000 });
    const id = readAgenda().events[0]!.id;
    expect(findEvent(readAgenda(), id)?.title).toBe('A');
    expect(findEvent(readAgenda(), 'missing')).toBeNull();
  });

  it('sorts by the NEXT occurrence, not by the anchor', async () => {
    const now = new Date(2026, 8, 4, 12, 0, 0, 0).getTime();
    // A standup anchored two years ago whose next occurrence is tomorrow, and
    // a one-off next month. Sorting on `startAt` (what this used to do, under
    // a docstring that said otherwise) puts the two-year-old anchor first
    // forever.
    await addEvent({ title: 'One-off next month', startAt: new Date(2026, 9, 4, 9).getTime() });
    await addEvent({
      title: 'Old standup',
      startAt: new Date(2024, 0, 8, 9).getTime(),
      recurrence: { kind: 'daily' },
    });
    const sorted = upcomingEvents(readAgenda(), now);
    expect(sorted.map(e => e.title)).toEqual(['Old standup', 'One-off next month']);
  });

  it('drops what has no occurrence left — a past one-off, an ended series', async () => {
    const now = new Date(2026, 8, 4, 12, 0, 0, 0).getTime();
    await addEvent({ title: 'Gone', startAt: new Date(2026, 7, 1, 9).getTime() });
    await addEvent({
      title: 'Ended',
      startAt: new Date(2026, 0, 1, 9).getTime(),
      recurrence: { kind: 'daily' },
      recurrenceUntil: new Date(2026, 1, 1, 9).getTime(),
    });
    await addEvent({ title: 'Still coming', startAt: new Date(2026, 8, 20, 9).getTime() });
    expect(upcomingEvents(readAgenda(), now).map(e => e.title)).toEqual(['Still coming']);
  });
});

describe('editEvent — what a person can UN-set', () => {
  const START = new Date(2026, 8, 10, 9, 0, 0, 0).getTime();

  async function anEventWithEverything(): Promise<string> {
    await addEvent({
      title: 'Standup',
      startAt: START,
      endAt: START + 3_600_000,
      allDay: true,
      location: 'Room 3',
      description: 'Bring the deck',
      recurrence: { kind: 'weekly', weekdays: [] },
      recurrenceUntil: START + 30 * 86_400_000,
      alarm: defaultAlarm(15),
    });
    return readAgenda().events[0]!.id;
  }

  it('`null` clears the end time; absent leaves it', async () => {
    const id = await anEventWithEverything();
    await editEvent(id, { title: 'Standup' });
    expect(readAgenda().events[0]?.endAt).toBe(START + 3_600_000);
    await editEvent(id, { endAt: null });
    expect(readAgenda().events[0]?.endAt).toBeUndefined();
  });

  it('`null` stops the repeat, and takes the series end date with it', async () => {
    const id = await anEventWithEverything();
    await editEvent(id, { recurrence: null });
    expect(readAgenda().events[0]?.recurrence).toBeUndefined();
    // Left behind, it would bound a series that no longer exists — and
    // occurrencesInRange would then draw nothing at all for this event.
    expect(readAgenda().events[0]?.recurrenceUntil).toBeUndefined();
  });

  it('`false` clears the all-day flag', async () => {
    const id = await anEventWithEverything();
    await editEvent(id, { allDay: false });
    expect(readAgenda().events[0]?.allDay).toBeUndefined();
  });
});

describe('editEvent — the reminder', () => {
  it('`null` removes it', async () => {
    await addEvent({ title: 'A', startAt: 1000, alarm: defaultAlarm(15) });
    const id = readAgenda().events[0]!.id;
    await editEvent(id, { alarmMinutesBefore: null });
    expect(readAgenda().events[0]?.alarm).toBeUndefined();
  });

  it('a lead time on an event that had none creates one', async () => {
    await addEvent({ title: 'A', startAt: 1000 });
    const id = readAgenda().events[0]!.id;
    await editEvent(id, { alarmMinutesBefore: 60 });
    expect(readAgenda().events[0]?.alarm?.minutesBefore).toBe(60);
    expect(readAgenda().events[0]?.alarm?.enabled).toBe(true);
  });

  it('changing the lead time keeps the rest of the reminder', async () => {
    await addEvent({
      title: 'A',
      startAt: 1000,
      alarm: { ...defaultAlarm(15), ring: 'chime', volume: 0.25, lastFiredKey: 'a:2026-01-01' },
    });
    const id = readAgenda().events[0]!.id;
    await editEvent(id, { alarmMinutesBefore: 30 });
    const alarm = readAgenda().events[0]!.alarm!;
    expect(alarm.minutesBefore).toBe(30);
    expect(alarm.ring).toBe('chime');
    expect(alarm.volume).toBe(0.25);
    expect(alarm.lastFiredKey).toBe('a:2026-01-01');
  });

  it('an unreadable lead time is clamped, never stored as NaN', async () => {
    await addEvent({ title: 'A', startAt: 1000 });
    const id = readAgenda().events[0]!.id;
    await editEvent(id, { alarmMinutesBefore: Number.NaN });
    expect(readAgenda().events[0]?.alarm?.minutesBefore).toBe(0);
  });

  it('absent leaves the reminder exactly as it was', async () => {
    await addEvent({ title: 'A', startAt: 1000, alarm: defaultAlarm(15) });
    const id = readAgenda().events[0]!.id;
    await editEvent(id, { title: 'A renamed' });
    expect(readAgenda().events[0]?.alarm?.minutesBefore).toBe(15);
  });
});
