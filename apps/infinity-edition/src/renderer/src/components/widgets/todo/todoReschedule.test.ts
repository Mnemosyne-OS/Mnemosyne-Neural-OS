// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * A task put off by dragging its alert onto a day of the Agenda, through the
 * real store and the file it writes: the due date moves, and the reminder
 * stays quiet until then.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { rescheduleTask } from './todoActions';
import { loadTodos, resetTodoStore } from './todoStore';
import { makeAlarm } from './todoAlarm';
import { emptyTodoData, type Task, type TodoData } from './todoShared';

const NOW = new Date(2026, 10, 9, 15, 0, 0, 0).getTime();
const H = 3_600_000;

function written(): TodoData {
  const calls = vi.mocked(window.mnemo.dialog.writeFile).mock.calls;
  return JSON.parse(calls[calls.length - 1]![1] as string) as TodoData;
}

async function seed(wip: Task[]) {
  const data = emptyTodoData();
  data.wip = wip;
  vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' } as never);
  vi.mocked(window.mnemo.dialog.readFile).mockResolvedValue({ success: true, content: JSON.stringify(data) } as never);
  vi.mocked(window.mnemo.dialog.writeFile).mockResolvedValue({ success: true } as never);
  await loadTodos();
  vi.mocked(window.mnemo.dialog.writeFile).mockClear();
}

beforeEach(() => {
  resetTodoStore();
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe('rescheduleTask', () => {
  it('moves the due date and keeps the reminder quiet until then', async () => {
    await seed([{ id: 't', text: 'Go public', completed: false, dueAt: NOW, alarm: makeAlarm(1, 'hour', NOW - H) }]);
    const to = NOW + 3 * 24 * H;
    expect(await rescheduleTask('t', to)).toBe(true);
    const task = written().wip[0]!;
    expect(task.dueAt).toBe(to);
    expect(task.alarm).toMatchObject({ snoozedUntil: to, lastFiredAt: NOW });
  });

  it('gives a due date to a task that had none, and leaves a task with no reminder without one', async () => {
    await seed([{ id: 't', text: 'Call back', completed: false }]);
    await rescheduleTask('t', NOW + H);
    expect(written().wip[0]).toMatchObject({ dueAt: NOW + H });
    expect(written().wip[0]).not.toHaveProperty('alarm');
  });

  it('a date already past only answers the ring: no snooze into the past', async () => {
    await seed([{ id: 't', text: 'Late', completed: false, alarm: makeAlarm(1, 'hour', NOW - H) }]);
    await rescheduleTask('t', NOW - 2 * H);
    const task = written().wip[0]!;
    expect(task.dueAt).toBe(NOW - 2 * H);
    expect(task.alarm?.lastFiredAt).toBe(NOW);
    expect(task.alarm?.snoozedUntil ?? null).toBeNull();
  });

  it('refuses a date it cannot read', async () => {
    await seed([{ id: 't', text: 'X', completed: false }]);
    expect(await rescheduleTask('t', Number.NaN)).toBe(false);
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
  });
});
