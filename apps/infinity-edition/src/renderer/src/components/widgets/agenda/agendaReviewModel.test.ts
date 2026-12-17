// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * agendaReviewModel.test.ts — the last seven days: what counts as planned,
 * what counts as done, and what is too early to be late.
 */
import { describe, it, expect } from 'vitest';
import { buildReview, reviewWindowStart } from './agendaReviewModel';
import type { AgendaEvent } from './agendaShared';
import type { Task } from '../todo/todoShared';

const at = (d: number, h = 9, mi = 0) => new Date(2026, 10, d, h, mi, 0, 0).getTime();
/** Monday 9 November 2026, 16:00. The window opens on Tuesday 3 at midnight. */
const NOW = at(9, 16);

const task = (over: Partial<Task> & { id: string }): Task => ({ text: over.id, completed: false, ...over });

describe('buildReview', () => {
  it('opens on midnight six days before today', () => {
    expect(reviewWindowStart(NOW)).toBe(at(3, 0));
  });

  it('lists what started inside the window, and nothing that has not happened yet', () => {
    const events: AgendaEvent[] = [
      { id: 'old', title: 'Too old', startAt: at(2, 23, 59) },
      { id: 'edge', title: 'First minute', startAt: at(3, 0) },
      { id: 'mid', title: 'Dentist', startAt: at(6, 14) },
      { id: 'soon', title: 'Tonight', startAt: at(9, 18) },
    ];
    const review = buildReview(events, [], NOW);
    expect(review.days.flatMap(d => d.items.map(i => i.title))).toEqual(['Dentist', 'First minute']);
    expect(review.total).toBe(2);
  });

  it('a series is one line per day, and only the day that was marked is done', () => {
    const standup: AgendaEvent = {
      id: 's', title: 'Standup', startAt: at(1, 9), recurrence: { kind: 'daily' }, doneDays: ['2026-11-05'],
    };
    const review = buildReview([standup], [], NOW);
    // Tue 3 .. Mon 9, all started by 16:00 on the 9th.
    expect(review.total).toBe(7);
    expect(review.done).toBe(1);
    const done = review.days.flatMap(d => d.items).filter(i => i.done);
    expect(done.map(i => (i.kind === 'event' ? i.day : ''))).toEqual(['2026-11-05']);
  });

  it('counts a task by its due date: ticked is done, a note is not a thing to do', () => {
    const tasks: Task[] = [
      task({ id: 'late', dueAt: at(7, 10) }),
      task({ id: 'ticked', dueAt: at(7, 12), completed: true }),
      task({ id: 'note', dueAt: at(7, 13), kind: 'note' } as Partial<Task> & { id: string }),
      task({ id: 'undated' }),
      task({ id: 'future', dueAt: at(10, 9) }),
      task({ id: 'ancient', dueAt: at(1, 9) }),
    ];
    const review = buildReview([], tasks, NOW);
    expect(review.days).toHaveLength(1);
    expect(review.days[0]!.items.map(i => [i.title, i.done])).toEqual([['late', false], ['ticked', true]]);
    expect([review.done, review.total]).toEqual([1, 2]);
  });

  it('puts the newest day first, and each day in the order of the clock', () => {
    const events: AgendaEvent[] = [
      { id: 'a', title: 'A', startAt: at(4, 15) },
      { id: 'b', title: 'B', startAt: at(8, 11) },
    ];
    const review = buildReview(events, [task({ id: 'T', dueAt: at(8, 9) })], NOW);
    expect(review.days.map(d => d.dayKey)).toEqual(['2026-11-08', '2026-11-04']);
    expect(review.days[0]!.items.map(i => i.title)).toEqual(['T', 'B']);
  });

  it('says nothing was planned with an empty list, never a made-up day', () => {
    expect(buildReview([], [], NOW)).toEqual({ days: [], done: 0, total: 0 });
  });
});
