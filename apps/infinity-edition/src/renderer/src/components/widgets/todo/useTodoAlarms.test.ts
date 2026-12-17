// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useTodoAlarms.test.ts — the lifetime of a ring.
 *
 * FIELD, 2026-08-30, Tony: "j'ai eu la notif qui est apparue et elle a disparu,
 * je me suis demandé ce que c'était." The alert was real and lasted one tick.
 *
 * The engine records the ring the moment it starts (that is what stops the same
 * reminder firing twice), and it then asked the SCHEDULE whether the ring was
 * still on. One second later the answer was no — because the engine itself had
 * just moved the schedule. So the reminder removed itself before it could be
 * read, and the only thing left on screen long enough to notice was the pinned
 * card on the plane, which is of the plane and scales with the zoom.
 *
 * Every case below is about that seam: a ring ends when a human answers it, and
 * at no other moment.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import { useTodoAlarms } from './useTodoAlarms';
import { loadTodos, mutateTodos, resetTodoStore } from './todoStore';
import { resetRingAck } from './todoRingAck';
import { snoozeTask, dismissRing, toggleComplete, setAlarm, deleteTask } from './todoActions';
import { makeAlarm, RING_REPEAT_MAX, RING_REPEAT_MS } from './todoAlarm';
import { UNIT_MS, type TodoData, type TaskAlarm } from './todoShared';
import { playRing, stopRing } from './todoChime';
import { writeNotificationPref, resetNotificationPrefs } from '../../../lib/notificationPrefs';

// The chime reaches WebAudio, which jsdom does not have. What it plays is
// todoChime's own business (and its own test file); here it must only not throw.
vi.mock('./todoChime', () => ({ playRing: vi.fn(), stopRing: vi.fn() }));

const mnemo = () => window.mnemo as unknown as {
  vault: { getConfig: ReturnType<typeof vi.fn> };
  dialog: { readFile: ReturnType<typeof vi.fn>; writeFile: ReturnType<typeof vi.fn> };
};

/** A Monday morning, so the numbers in the failures read as clock times. */
const T0 = new Date('2026-08-31T09:00:00.000Z').getTime();

/** Half-hourly, last rung 31 minutes ago: overdue by one minute at T0. */
function overdueAlarm(): TaskAlarm {
  return { ...makeAlarm(30, 'minute', T0 - 31 * UNIT_MS.minute), sound: false };
}

function fileWith(alarm: TaskAlarm | null): TodoData {
  return {
    wip: [{
      id: 'a',
      text: 'call the notary',
      completed: false,
      ...(alarm ? { alarm } : {}),
    }],
    perso: [],
    other: [],
  };
}

/** Mounts the engine with the file already loaded, at T0. */
async function mount(data: TodoData) {
  mnemo().dialog.readFile.mockResolvedValue({ success: true, content: JSON.stringify(data) });
  await act(async () => { await loadTodos(); });
  const view = renderHook(() => useTodoAlarms({ title: 'Reminder' }));
  // The mount tick runs inside renderHook; let the write it queues settle.
  await act(async () => { await Promise.resolve(); });
  return view;
}

/** Advances the shared clock and lets every write it triggers settle. */
async function tickFor(ms: number): Promise<void> {
  await act(async () => { vi.advanceTimersByTime(ms); });
  await act(async () => { await Promise.resolve(); });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  resetTodoStore();
  resetRingAck();
  vi.clearAllMocks();
  mnemo().vault.getConfig.mockResolvedValue({ rootPath: 'C:/memory' });
  mnemo().dialog.writeFile.mockResolvedValue({ success: true });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('a ring that has started', () => {
  it('is still on screen five seconds later', async () => {
    const { result } = await mount(fileWith(overdueAlarm()));
    expect(result.current.ringing).toHaveLength(1);

    // 🚨 THE REGRESSION. By now the engine has written `lastFiredAt`, so the
    // schedule says the next ring is in half an hour. That is a statement about
    // the NEXT ring and says nothing about this one.
    await tickFor(5000);
    expect(result.current.ringing).toHaveLength(1);
    expect(result.current.ringing[0]?.task.id).toBe('a');
  });

  it('is still on screen ten minutes later, long after the chime has given up', async () => {
    const { result } = await mount(fileWith(overdueAlarm()));
    await tickFor(10 * UNIT_MS.minute);
    // The sound stops after five repeats; the alert does not stop at all.
    expect(result.current.ringing).toHaveLength(1);
  });

  it('does not ring the same task a second time while it is already ringing', async () => {
    const { result } = await mount(fileWith(overdueAlarm()));
    // Past the cadence, so the schedule would say "due" again if anything asked.
    await tickFor(31 * UNIT_MS.minute);
    expect(result.current.ringing).toHaveLength(1);
  });
});

describe('a ring that is answered', () => {
  it('leaves the moment it is snoozed, without waiting for the next tick', async () => {
    const { result } = await mount(fileWith(overdueAlarm()));
    expect(result.current.ringing).toHaveLength(1);

    await act(async () => { await snoozeTask('a', 15); });
    expect(result.current.ringing).toHaveLength(0);

    await tickFor(2000);
    expect(result.current.ringing).toHaveLength(0);
  });

  it('comes back when the snooze is spent, and not before', async () => {
    const { result } = await mount(fileWith(overdueAlarm()));
    await act(async () => { await snoozeTask('a', 15); });

    await tickFor(14 * UNIT_MS.minute);
    expect(result.current.ringing).toHaveLength(0);

    await tickFor(2 * UNIT_MS.minute);
    expect(result.current.ringing).toHaveLength(1);
  });

  it('leaves when it is dismissed, and waits out a whole interval', async () => {
    const { result } = await mount(fileWith(overdueAlarm()));
    await act(async () => { await dismissRing('a'); });
    expect(result.current.ringing).toHaveLength(0);

    await tickFor(29 * UNIT_MS.minute);
    expect(result.current.ringing).toHaveLength(0);

    await tickFor(2 * UNIT_MS.minute);
    expect(result.current.ringing).toHaveLength(1);
  });

  it('leaves when the task is ticked off', async () => {
    const { result } = await mount(fileWith(overdueAlarm()));
    await act(async () => { await toggleComplete('a', { celebrate: false }); });
    expect(result.current.ringing).toHaveLength(0);

    await tickFor(2 * UNIT_MS.hour);
    expect(result.current.ringing).toHaveLength(0);
  });

  it('leaves when the alarm is switched off, and does not come back', async () => {
    const { result } = await mount(fileWith(overdueAlarm()));
    await act(async () => { await setAlarm('a', { ...overdueAlarm(), enabled: false }); });
    expect(result.current.ringing).toHaveLength(0);

    await tickFor(2 * UNIT_MS.hour);
    expect(result.current.ringing).toHaveLength(0);
  });

  it('leaves when the task is deleted mid-ring', async () => {
    const { result } = await mount(fileWith(overdueAlarm()));
    await act(async () => { await deleteTask('a'); });
    await tickFor(1000);
    expect(result.current.ringing).toHaveLength(0);
  });
});

describe('the channels that are allowed to be missing', () => {
  const toast = vi.fn();
  beforeEach(() => {
    toast.mockClear();
    window.localStorage.clear();
    resetNotificationPrefs();
    vi.stubGlobal('Notification', class {
      static permission = 'granted';
      onerror: (() => void) | null = null;
      constructor(title: string, opts: { body: string }) { toast(title, opts.body); }
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
    resetNotificationPrefs();
  });

  it('🚨 the chime gives up after RING_REPEAT_MAX; the alert on screen never does', async () => {
    const { result } = await mount(fileWith({ ...overdueAlarm(), sound: true }));
    expect(vi.mocked(playRing)).toHaveBeenCalledTimes(1);
    // Long enough for 30 repeats at RING_REPEAT_MS: the count must stop at the cap.
    await tickFor(30 * RING_REPEAT_MS);
    expect(vi.mocked(playRing)).toHaveBeenCalledTimes(RING_REPEAT_MAX);
    expect(RING_REPEAT_MAX).toBe(5);
    expect(result.current.ringing).toHaveLength(1);
  });

  it('raises the OS toast by default', async () => {
    await mount(fileWith(overdueAlarm()));
    expect(toast).toHaveBeenCalledWith('Reminder', 'call the notary');
  });

  it('🚨 the OS toast obeys its switch — and the alert on screen does not', async () => {
    writeNotificationPref('alarmOsToast', false);
    const { result } = await mount(fileWith(overdueAlarm()));
    expect(toast).not.toHaveBeenCalled();
    // The rail has no switch: the ring is on screen all the same.
    expect(result.current.ringing).toHaveLength(1);
  });

  it('🚨 the sound is CUT when the ringing set shrinks without an acknowledgement', async () => {
    // A task can vanish without any answer passing through the actions: the
    // file re-read after another window wrote it. The tick is then the only
    // place that can hear that the ring is over.
    const { result } = await mount(fileWith({ ...overdueAlarm(), sound: true }));
    expect(result.current.ringing).toHaveLength(1);
    vi.mocked(stopRing).mockClear();
    await act(async () => { await mutateTodos(d => ({ ...d, wip: [] })); });
    await tickFor(1000);
    expect(result.current.ringing).toHaveLength(0);
    expect(vi.mocked(stopRing)).toHaveBeenCalled();
  });

  it('deleting a ringing task cuts the sound at once, before any tick', async () => {
    const { result } = await mount(fileWith({ ...overdueAlarm(), sound: true }));
    expect(result.current.ringing).toHaveLength(1);
    vi.mocked(stopRing).mockClear();
    await act(async () => { await deleteTask('a'); });
    expect(vi.mocked(stopRing)).toHaveBeenCalled();
    expect(result.current.ringing).toHaveLength(0);
  });
});

describe('an engine switched off (a secondary window)', () => {
  it('🚨 rings nothing and writes nothing on a task that is due', async () => {
    mnemo().dialog.readFile.mockResolvedValue({ success: true, content: JSON.stringify(fileWith({ ...overdueAlarm(), sound: true })) });
    await act(async () => { await loadTodos(); });
    const { result } = renderHook(() => useTodoAlarms({ title: 'Reminder', enabled: false }));
    await act(async () => { await Promise.resolve(); });
    await tickFor(5000);

    expect(result.current.ringing).toHaveLength(0);
    expect(vi.mocked(playRing)).not.toHaveBeenCalled();
    // markAlarmFired never ran: the file is the primary window's to write.
    expect(mnemo().dialog.writeFile).not.toHaveBeenCalled();
  });
});

describe('a task with nothing to say', () => {
  it('never rings without an alarm', async () => {
    const { result } = await mount(fileWith(null));
    await tickFor(2 * UNIT_MS.hour);
    expect(result.current.ringing).toHaveLength(0);
  });

  it('never rings before its first interval is up', async () => {
    const fresh = { ...makeAlarm(30, 'minute', T0), sound: false };
    const { result } = await mount(fileWith(fresh));
    await tickFor(29 * UNIT_MS.minute);
    expect(result.current.ringing).toHaveLength(0);
  });
});
