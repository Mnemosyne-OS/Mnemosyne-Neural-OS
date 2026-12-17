// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useAgendaAlarms.test.ts — the lifetime of an appointment's ring (sweep A1).
 *
 * Same seam as useTodoAlarms.test: a ring ends when a human answers it, and
 * at no other moment. Plus the two agenda-shaped rules — an occurrence missed
 * while the app was closed is not rung afterwards, and a recurring event that
 * already rang today stays quiet until tomorrow.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import { useAgendaAlarms, readAgendaRingingIds } from './useAgendaAlarms';
import { loadAgenda, resetAgendaStore } from './agendaStore';
import { resetAgendaRingAck } from './agendaRingAck';
import { snoozeEventAlarm, dismissEventRing, deleteEvent, setAlarm } from './agendaActions';
import { defaultAlarm, dayKey, type AgendaData, type AgendaEvent, type AgendaAlarm } from './agendaShared';
import { resetWindowAttention } from '../../../lib/windowAttention';

// The chime reaches WebAudio, which jsdom does not have.
vi.mock('../todo/todoChime', () => ({ playRing: vi.fn(), stopRing: vi.fn() }));

const mnemo = () => window.mnemo as unknown as {
  vault: { getConfig: ReturnType<typeof vi.fn> };
  dialog: { readFile: ReturnType<typeof vi.fn>; writeFile: ReturnType<typeof vi.fn> };
};

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** A Monday morning, local time. */
const T0 = new Date(2026, 7, 31, 9, 0, 0, 0).getTime();

/** Starts in ten minutes with a fifteen-minute lead: due five minutes ago. */
function dueEvent(over: Partial<AgendaEvent> = {}, alarm: Partial<AgendaAlarm> = {}): AgendaEvent {
  return {
    id: 'e1', title: 'Dentist', startAt: T0 + 10 * MIN, createdAt: T0 - DAY, updatedAt: T0 - DAY,
    alarm: { ...defaultAlarm(15), sound: false, ...alarm },
    ...over,
  };
}

function fileWith(...events: AgendaEvent[]): AgendaData {
  return { events };
}

async function mount(data: AgendaData) {
  mnemo().dialog.readFile.mockResolvedValue({ success: true, content: JSON.stringify(data) });
  await act(async () => { await loadAgenda(); });
  const view = renderHook(() => useAgendaAlarms({ title: 'Appointment' }));
  await act(async () => { await Promise.resolve(); });
  return view;
}

async function tickFor(ms: number): Promise<void> {
  await act(async () => { vi.advanceTimersByTime(ms); });
  await act(async () => { await Promise.resolve(); });
}

/** The last agenda file written, parsed. */
function lastWritten(): AgendaData | null {
  const calls = mnemo().dialog.writeFile.mock.calls;
  if (calls.length === 0) return null;
  return JSON.parse(calls[calls.length - 1]![1]) as AgendaData;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  resetAgendaStore();
  resetAgendaRingAck();
  resetWindowAttention();
  vi.clearAllMocks();
  mnemo().vault.getConfig.mockResolvedValue({ rootPath: 'C:/memory' });
  mnemo().dialog.writeFile.mockResolvedValue({ success: true });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('a ring that has started', () => {
  it('rings for an appointment inside its lead time, and stays on screen', async () => {
    const { result } = await mount(fileWith(dueEvent()));
    expect(result.current.ringing).toHaveLength(1);
    expect(result.current.ringing[0]?.event.id).toBe('e1');
    expect(result.current.ringing[0]?.key).toBe(`e1:${dayKey(T0 + 10 * MIN)}`);
    // 🚨 The schedule has been moved forward by the engine itself; that says
    // nothing about this ring, which stays until a human answers it.
    await tickFor(5000);
    expect(result.current.ringing).toHaveLength(1);
    await tickFor(20 * MIN);
    expect(result.current.ringing).toHaveLength(1);
  });

  it('records the ring by its OCCURRENCE the moment it starts', async () => {
    await mount(fileWith(dueEvent()));
    const written = lastWritten();
    expect(written?.events[0]?.alarm?.lastFiredKey).toBe(`e1:${dayKey(T0 + 10 * MIN)}`);
  });

  it('does not ring the same occurrence a second time while it is already ringing', async () => {
    const { result } = await mount(fileWith(dueEvent()));
    await tickFor(15 * MIN);
    expect(result.current.ringing).toHaveLength(1);
  });
});

describe('a ring that is answered', () => {
  it('leaves the moment it is snoozed, and comes back when the snooze is spent — not before', async () => {
    const { result } = await mount(fileWith(dueEvent()));
    const key = result.current.ringing[0]!.key;
    await act(async () => { await snoozeEventAlarm('e1', key, 5); });
    expect(result.current.ringing).toHaveLength(0);

    await tickFor(4 * MIN);
    expect(result.current.ringing).toHaveLength(0);
    // 🚨 Five minutes REPLACED the schedule: it rings again even though the
    // occurrence "already rang" and the lead time has long passed.
    await tickFor(2 * MIN);
    expect(result.current.ringing).toHaveLength(1);
  });

  it('leaves when dismissed, and this occurrence never comes back', async () => {
    const { result } = await mount(fileWith(dueEvent()));
    const key = result.current.ringing[0]!.key;
    await act(async () => { await dismissEventRing('e1', key); });
    expect(result.current.ringing).toHaveLength(0);
    await tickFor(2 * HOUR);
    expect(result.current.ringing).toHaveLength(0);
  });

  it('leaves when the reminder is switched off, and does not come back', async () => {
    const { result } = await mount(fileWith(dueEvent()));
    await act(async () => { await setAlarm('e1', { ...defaultAlarm(15), sound: false, enabled: false }); });
    expect(result.current.ringing).toHaveLength(0);
    await tickFor(HOUR);
    expect(result.current.ringing).toHaveLength(0);
  });

  it('leaves when the appointment is deleted mid-ring', async () => {
    const { result } = await mount(fileWith(dueEvent()));
    await act(async () => { await deleteEvent('e1'); });
    await tickFor(1000);
    expect(result.current.ringing).toHaveLength(0);
  });
});

describe('what the app was closed for', () => {
  it('an appointment that started half an hour ago is not rung — the moment is gone', async () => {
    const { result } = await mount(fileWith(dueEvent({ startAt: T0 - 30 * MIN })));
    expect(result.current.ringing).toHaveLength(0);
    await tickFor(HOUR);
    expect(result.current.ringing).toHaveLength(0);
  });

  it('one that started three minutes ago still rings, once', async () => {
    const { result } = await mount(fileWith(dueEvent({ startAt: T0 - 3 * MIN }, { minutesBefore: 0 })));
    expect(result.current.ringing).toHaveLength(1);
  });

  // 🚨 NO CATCH-UP: closed for four days, a daily event rings once for today's.
  it('a daily event closed for days rings once for today and stays quiet once today rang', async () => {
    const anchor = T0 - 4 * DAY + 10 * MIN;
    const daily = dueEvent(
      { startAt: anchor, recurrence: { kind: 'daily', interval: 1 } as never },
      { lastFiredKey: `e1:${dayKey(anchor)}` },
    );
    const { result } = await mount(fileWith(daily));
    expect(result.current.ringing).toHaveLength(1);
    expect(result.current.ringing[0]?.key).toBe(`e1:${dayKey(T0 + 10 * MIN)}`);

    // Reopened later the same day, after that ring: nothing.
    cleanup();
    resetAgendaStore();
    const again = dueEvent(
      { startAt: anchor, recurrence: { kind: 'daily', interval: 1 } as never },
      { lastFiredKey: `e1:${dayKey(T0 + 10 * MIN)}` },
    );
    const second = await mount(fileWith(again));
    expect(second.result.current.ringing).toHaveLength(0);
  });
});

describe('who is ringing, for everyone else', () => {
  it('publishes the ringing set so the widget rows can show it, and empties it on dismiss', async () => {
    const { result } = await mount(fileWith(dueEvent()));
    expect(readAgendaRingingIds()).toEqual(['e1']);
    const key = result.current.ringing[0]!.key;
    await act(async () => { await dismissEventRing('e1', key); });
    expect(readAgendaRingingIds()).toEqual([]);
  });
});

describe('an appointment that is not due', () => {
  it('does not ring before its lead time, and rings when it is reached', async () => {
    const { result } = await mount(fileWith(dueEvent({ startAt: T0 + 30 * MIN })));
    expect(result.current.ringing).toHaveLength(0);
    await tickFor(14 * MIN);
    expect(result.current.ringing).toHaveLength(0);
    await tickFor(2 * MIN);
    expect(result.current.ringing).toHaveLength(1);
  });
});
