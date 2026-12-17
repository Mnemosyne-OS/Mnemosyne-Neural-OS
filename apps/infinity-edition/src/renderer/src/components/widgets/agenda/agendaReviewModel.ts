// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaReviewModel — what was planned over the last days, and whether it was
 * done: the arithmetic of the Agenda's review panel.
 *
 * One row per appointment occurrence that has STARTED and per task whose due
 * date has passed, inside the window. Nothing later than `now` is listed: a
 * thing that has not happened yet is not late.
 *
 * - An appointment is done when its occurrence carries the done mark
 *   (`doneDays`, agendaShared).
 * - A task is done when it is ticked. A note is not something to do and is
 *   left out.
 *
 * Pure: the panel draws this, the widget writes the toggles.
 *
 * @module widgets/agenda/agendaReviewModel
 */
import { dayKey, dayKeyStart, isOccurrenceDone, type AgendaEvent } from './agendaShared';
import { occurrencesInRange } from './agendaRecurrence';
import { isNote, type Task } from '../todo/todoShared';

/** Today and the six days before it. */
export const REVIEW_DAYS = 7;

export type ReviewItem =
  | { kind: 'event'; key: string; title: string; at: number; allDay: boolean; done: boolean; eventId: string; day: string; color?: string }
  | { kind: 'task'; key: string; title: string; at: number; done: boolean; taskId: string };

export interface ReviewDay {
  dayKey: string;
  items: ReviewItem[];
}

export interface AgendaReview {
  /** Newest day first; a day with nothing planned is not listed. */
  days: ReviewDay[];
  done: number;
  total: number;
}

/** Midnight, local time, `days - 1` days before the day `now` falls in. */
export function reviewWindowStart(now: number, days: number = REVIEW_DAYS): number {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - (days - 1), 0, 0, 0, 0).getTime();
}

export function buildReview(
  events: readonly AgendaEvent[],
  tasks: readonly Task[],
  now: number,
  days: number = REVIEW_DAYS,
): AgendaReview {
  const from = reviewWindowStart(now, days);
  const byDay = new Map<string, ReviewItem[]>();
  const push = (item: ReviewItem) => {
    const key = dayKey(item.at);
    const list = byDay.get(key);
    if (list) list.push(item); else byDay.set(key, [item]);
  };

  for (const event of events) {
    for (const occ of occurrencesInRange(event, from, now)) {
      // An all-day appointment starts at midnight: it counts from its day on.
      if (occ.start > now) continue;
      push({
        kind: 'event', key: `e:${event.id}:${occ.start}`, title: event.title, at: occ.start,
        allDay: event.allDay === true, done: isOccurrenceDone(event, occ.start),
        eventId: event.id, day: dayKey(occ.start), ...(event.color ? { color: event.color } : {}),
      });
    }
  }
  for (const task of tasks) {
    const due = task.dueAt;
    if (isNote(task) || due === undefined || !Number.isFinite(due) || due < from || due > now) continue;
    push({ kind: 'task', key: `t:${task.id}`, title: task.text, at: due, done: task.completed, taskId: task.id });
  }

  const out: ReviewDay[] = Array.from(byDay.entries())
    .filter(([key]) => dayKeyStart(key) !== null)
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([key, items]) => ({ dayKey: key, items: items.sort((a, b) => a.at - b.at || a.key.localeCompare(b.key)) }));
  const all = out.flatMap(d => d.items);
  return { days: out, done: all.filter(i => i.done).length, total: all.length };
}
