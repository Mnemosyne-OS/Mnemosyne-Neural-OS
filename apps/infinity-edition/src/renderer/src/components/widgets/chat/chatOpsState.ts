// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chatOpsState — what the model is shown before it proposes a change.
 *
 * 🚨 The ops vocabulary addresses a task or an event by its **id**
 * (`findTaskIn(data, taskId)` in widget-docs `todoOps`), never by its text. So
 * a model asked to check something off has to have been handed the id, and a
 * block that lists titles only would produce proposals that every single time
 * come back `TASK_NOT_FOUND` after the human approved them.
 *
 * ## Why the snapshots and not a new rendering
 *
 * `todoSnapshot`/`agendaSnapshot` are the view an MCP agent already reads
 * before it calls the same ops. Serving the chat's own model something else
 * would be a second description of the same two files, free to drift from the
 * one the doors are tested against. This module only turns that view into
 * lines.
 *
 * 🎭 A store that has NOT been read says nothing about itself, and the block
 * SAYS which half it could not read. Same rule as dayContext: "you have no
 * tasks" and "I could not open your backlog" are different sentences, and only
 * one of them is true while the file is loading.
 *
 * @module widgets/chat/chatOpsState
 */
import { todoSnapshot } from '../todo/todoSnapshot';
import { agendaSnapshot } from '../agenda/agendaSnapshot';
import type { TodoData } from '../todo/todoShared';
import type { AgendaData } from '../agenda/agendaShared';

/** How many open tasks the model is shown. Past this it is choosing among
 *  titles it cannot all read, and the block says how many it did not see. */
export const MAX_STATE_TASKS = 80;
/** How many appointments, and how far ahead. Sixty days covers "le mois
 *  prochain" without handing over a year of calendar. */
export const MAX_STATE_EVENTS = 40;
export const STATE_WINDOW_DAYS = 60;

const DAY_MS = 86_400_000;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** One line's worth of a task, for the dialog to name what a change touches. */
export interface KnownTask {
  id: string;
  text: string;
  list: string;
  listKey: string;
  done: boolean;
}

export interface KnownEvent {
  id: string;
  title: string;
  startAt: number;
}

export interface OpsState {
  /** The block handed to the model, or '' when neither store could be read. */
  block: string;
  /** Ids that EXIST, so a proposal naming anything else is dropped before the
   *  human is asked to approve it. */
  tasks: Map<string, KnownTask>;
  events: Map<string, KnownEvent>;
  /** False when neither file has been read: there is nothing to propose against. */
  readable: boolean;
}

export interface OpsStateStores {
  todo: TodoData | null;
  todoReady: boolean;
  agenda: AgendaData | null;
  agendaReady: boolean;
}

/** `2026-09-16 15:00`, the person's own wall clock — the format the ops door
 *  parses back (`parseExternalDate`, no offset = local). */
export function localStamp(at: number): string {
  const d = new Date(at);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * Builds the block and the index of what exists.
 *
 * English on purpose: it is read by the model, not by the human — the same
 * choice `taskPlan` made, and for the same reason.
 */
export function buildOpsState(
  stores: OpsStateStores,
  t: (key: string) => string,
  now: number = Date.now(),
): OpsState {
  const todo = stores.todoReady ? stores.todo : null;
  const agenda = stores.agendaReady ? stores.agenda : null;
  const tasks = new Map<string, KnownTask>();
  const events = new Map<string, KnownEvent>();

  if (!todo && !agenda) {
    return { block: '', tasks, events, readable: false };
  }

  const lines: string[] = [];
  lines.push(`Now: ${localStamp(now)} (${WEEKDAYS[new Date(now).getDay()]}), the user's own local clock.`);

  if (todo) {
    const view = todoSnapshot(todo, t, { limit: MAX_STATE_TASKS });
    lines.push('', 'LISTS (name — what a new task can be filed into):');
    for (const list of view.lists) {
      lines.push(`- "${list.name}" (${list.open} open)`);
    }
    lines.push('', 'OPEN TASKS (id is what an operation must name):');
    if (view.tasks.length === 0) lines.push('- (none)');
    for (const task of view.tasks) {
      tasks.set(task.id, {
        id: task.id, text: task.text, list: task.list, listKey: task.listKey, done: task.done,
      });
      const due = task.dueAt !== undefined ? ` due=${localStamp(task.dueAt)}` : '';
      const group = task.group ? ` step="${task.group}"` : '';
      lines.push(`- id=${task.id} list="${task.list}"${due}${group} text="${task.text}"`);
    }
    // A cut nobody is told about reads as a backlog shorter than it is.
    if (view.truncated > 0) {
      lines.push(`(${view.truncated} more open task(s) exist and are NOT listed here. `
        + 'Do not guess their ids.)');
    }
  } else {
    lines.push('', 'TASKS: could not be read — propose nothing about them.');
  }

  if (agenda) {
    const view = agendaSnapshot(agenda, now, {
      from: now - DAY_MS, to: now + STATE_WINDOW_DAYS * DAY_MS, limit: MAX_STATE_EVENTS,
    });
    lines.push('', `APPOINTMENTS (next ${STATE_WINDOW_DAYS} days; id is what an operation must name):`);
    if (view.events.length === 0) lines.push('- (none)');
    for (const event of view.events) {
      events.set(event.id, { id: event.id, title: event.title, startAt: event.startAt });
      const at = event.nextAt ?? event.startAt;
      const repeats = event.repeats ? ` repeats=${event.repeats}` : '';
      const where = event.location ? ` at="${event.location}"` : '';
      lines.push(`- id=${event.id} start=${localStamp(at)}${repeats}${where} title="${event.title}"`);
    }
    if (view.truncated > 0 || view.outsideWindow > 0) {
      lines.push(`(${view.truncated + view.outsideWindow} more appointment(s) exist outside this `
        + 'window or past the cap, and are NOT listed. Do not guess their ids.)');
    }
  } else {
    lines.push('', 'APPOINTMENTS: could not be read — propose nothing about them.');
  }

  return { block: lines.join('\n'), tasks, events, readable: true };
}
