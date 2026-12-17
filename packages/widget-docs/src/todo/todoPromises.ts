// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoPromises — the promises the To-do holds, read back (doc 154 lot 2).
 *
 * A promise is an ordinary task carrying a `promise` block (who, which way,
 * heard where). It is OPEN while its task is not checked: ticking the task is
 * how a promise is kept, and the archive holds kept ones only, so it is never
 * read here.
 *
 * Two readers, both pure:
 *   - the person's sheet: the open promises with one person, both ways;
 *   - the morning briefing (lot 3): the open promises due before a moment,
 *     overdue ones included — a promise that slipped yesterday is the one the
 *     briefing exists for.
 *
 * @module todo/todoPromises
 */
import { samePerson, type PersonRef } from './todoPeople';
import { allTasks, type TabKey, type Task, type TaskPromise, type TodoData } from './todoShared';

/** One open promise, with the list its task lives in. */
export interface OpenPromise {
  tab: TabKey;
  task: Task;
  promise: TaskPromise;
}

/** Every open promise, in list order. */
export function openPromises(data: TodoData): OpenPromise[] {
  const out: OpenPromise[] = [];
  for (const { tab, task } of allTasks(data)) {
    if (task.completed || !task.promise) continue;
    out.push({ tab, task, promise: task.promise });
  }
  return out;
}

/**
 * The open promises made to or by `person`, both ways. A promise with nobody
 * identified matches nobody: « somebody » is not this person.
 *
 * Ordered by deadline (soonest first), then the ones with no deadline.
 */
export function openPromisesWith(data: TodoData, person: PersonRef): OpenPromise[] {
  return openPromises(data)
    .filter(p => !!p.promise.person && samePerson(p.promise.person, person))
    .sort(byDeadline);
}

/**
 * The open promises due BEFORE `before` (epoch ms, exclusive), overdue ones
 * included, soonest first. 🎭 A promise with no deadline is never « due »: no
 * deadline was said, and the briefing does not make one up.
 */
export function promisesDueBefore(data: TodoData, before: number): OpenPromise[] {
  return openPromises(data)
    .filter(p => { const d = promiseDeadline(p); return d !== null && d < before; })
    .sort(byDeadline);
}

/**
 * The instant a promise falls due, or null when no deadline was said. A
 * deadline said as a DAY (promise.allDay) falls due at the last millisecond
 * of that local day: « vendredi » is not late on Friday at 8 am.
 */
export function promiseDeadline(p: Pick<OpenPromise, 'task' | 'promise'>): number | null {
  const due = p.task.dueAt;
  if (due === undefined) return null;
  if (!p.promise.allDay) return due;
  const end = new Date(due);
  end.setHours(24, 0, 0, 0);
  return end.getTime() - 1;
}

function byDeadline(a: OpenPromise, b: OpenPromise): number {
  const da = promiseDeadline(a) ?? Number.POSITIVE_INFINITY;
  const db = promiseDeadline(b) ?? Number.POSITIVE_INFINITY;
  return da === db ? 0 : da < db ? -1 : 1;
}
