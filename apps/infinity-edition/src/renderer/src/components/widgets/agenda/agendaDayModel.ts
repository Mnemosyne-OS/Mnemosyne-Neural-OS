// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaDayModel — the pure half of "one day of the calendar".
 *
 * What a single day holds is computed from the whole file, never by filtering
 * the forward-looking `items` list of the Agenda window: that list only looks
 * ahead from now, while a day can be in the past (the grid invites it, it has
 * arrows) — the exact mismatch the near view's `selectedItems` already fixed.
 * This module is that computation, pulled out so the day window and the Agenda
 * window read a day THE SAME WAY (two surfaces, one answer about the same day).
 *
 * @module widgets/agenda/agendaDayModel
 */
import { occurrencesInRange } from './agendaRecurrence';
import { dayKeyEnd, dayKeyStart, type AgendaEvent } from './agendaShared';
import type { Task } from '../todo/todoShared';

// The task variant carries its own `dueAt` (copied from `task.dueAt` at the
// point it is known non-null) so no caller needs a non-null assertion on a
// field the type itself still marks optional.
export type AgendaListItem =
  | { kind: 'event'; event: AgendaEvent; start: number }
  | { kind: 'task'; task: Task; dueAt: number };

export function itemSort(a: AgendaListItem, b: AgendaListItem): number {
  const at = a.kind === 'event' ? a.start : a.dueAt;
  const bt = b.kind === 'event' ? b.start : b.dueAt;
  return at - bt;
}

/**
 * Everything on `startKey`..`endKey` (inclusive, local days): every event
 * occurrence — recurring ones included — and every OPEN task due in the span,
 * in time order. `null` when a key is not a day at all.
 *
 * 🎭 A completed task is not "something on that day" any more, and a task
 * with no due date never was.
 */
export function itemsInDays(
  events: readonly AgendaEvent[],
  tasks: readonly Task[],
  startKey: string,
  endKey: string = startKey,
): AgendaListItem[] | null {
  const from = dayKeyStart(startKey);
  const to = dayKeyEnd(endKey);
  if (from === null || to === null) return null;
  const out: AgendaListItem[] = [];
  for (const event of events) {
    for (const occ of occurrencesInRange(event, from, to)) {
      out.push({ kind: 'event', event, start: occ.start });
    }
  }
  for (const task of tasks) {
    if (task.completed || task.dueAt == null) continue;
    if (task.dueAt < from || task.dueAt > to) continue;
    out.push({ kind: 'task', task, dueAt: task.dueAt });
  }
  return out.sort(itemSort);
}

/**
 * The day as its title — « samedi 26 septembre » in the app language, or the
 * raw key when the key is not a day (a title that lies about the date is worse
 * than one that shows its id).
 */
export function dayTitle(dayKey: string, lang: string): string {
  const start = dayKeyStart(dayKey);
  if (start === null) return dayKey;
  return new Intl.DateTimeFormat(lang, { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(start));
}
