// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * agendaDayModel.test.ts — what one day holds, read the same way by the
 * Agenda window and the day window.
 */
import { describe, it, expect } from 'vitest';
import { itemsInDays, dayTitle } from './agendaDayModel';
import { dayKey, type AgendaEvent } from './agendaShared';
import type { Task } from '../todo/todoShared';

// Thursday 3 September 2026.
const DAY = new Date(2026, 8, 3, 0, 0, 0).getTime();
const KEY = dayKey(DAY);
const at = (h: number, m = 0, dayOffset = 0) => new Date(2026, 8, 3 + dayOffset, h, m).getTime();

const task = (over: Partial<Task> & { id: string }): Task =>
  ({ text: over.id, completed: false, ...over } as Task);

describe('itemsInDays', () => {
  it('returns the events of that day in time order, and nothing from other days', () => {
    const events: AgendaEvent[] = [
      { id: 'late', title: 'Late', startAt: at(18) },
      { id: 'early', title: 'Early', startAt: at(9) },
      { id: 'tomorrow', title: 'Tomorrow', startAt: at(9, 0, 1) },
      { id: 'yesterday', title: 'Yesterday', startAt: at(9, 0, -1) },
    ];
    const items = itemsInDays(events, [], KEY);
    expect(items?.map(i => i.kind === 'event' ? i.event.id : i.task.id)).toEqual(['early', 'late']);
  });

  it('includes the occurrence of a recurring event that falls on the day', () => {
    const weekly: AgendaEvent = {
      id: 'w', title: 'Weekly', startAt: at(10, 0, -7), recurrence: { kind: 'weekly', weekdays: [] },
    };
    const items = itemsInDays([weekly], [], KEY);
    expect(items).toHaveLength(1);
    expect(items?.[0]?.kind === 'event' && items[0].start).toBe(at(10));
  });

  it('lists an OPEN task due that day and leaves out a completed one and one with no due date', () => {
    const tasks = [
      task({ id: 'open', dueAt: at(14) }),
      task({ id: 'done', dueAt: at(15), completed: true }),
      task({ id: 'undated' }),
      task({ id: 'other-day', dueAt: at(14, 0, 2) }),
    ];
    const items = itemsInDays([], tasks, KEY);
    expect(items?.map(i => i.kind === 'task' ? i.task.id : i.event.id)).toEqual(['open']);
  });

  it('interleaves events and tasks by time', () => {
    const items = itemsInDays(
      [{ id: 'e', title: 'E', startAt: at(12) }],
      [task({ id: 't1', dueAt: at(9) }), task({ id: 't2', dueAt: at(16) })],
      KEY,
    );
    expect(items?.map(i => i.kind === 'task' ? i.task.id : i.event.id)).toEqual(['t1', 'e', 't2']);
  });

  it('covers a range of days when asked, inclusive on both ends', () => {
    const events: AgendaEvent[] = [
      { id: 'a', title: 'A', startAt: at(9) },
      { id: 'b', title: 'B', startAt: at(23, 30, 2) },
      { id: 'c', title: 'C', startAt: at(0, 30, 3) },
    ];
    const items = itemsInDays(events, [], KEY, dayKey(at(0, 0, 2)));
    expect(items?.map(i => i.kind === 'event' ? i.event.id : '')).toEqual(['a', 'b']);
  });

  it('returns null, not an empty list, for a key that is not a day', () => {
    expect(itemsInDays([{ id: 'e', title: 'E', startAt: at(9) }], [], 'not-a-day')).toBeNull();
  });
});

describe('dayTitle', () => {
  it('words the day in the language asked for', () => {
    expect(dayTitle(KEY, 'fr')).toMatch(/jeudi 3 septembre/);
    expect(dayTitle(KEY, 'en')).toMatch(/Thursday, September 3/);
  });
  it('shows the key itself rather than inventing a date for a bad key', () => {
    expect(dayTitle('garbage', 'fr')).toBe('garbage');
  });
});
