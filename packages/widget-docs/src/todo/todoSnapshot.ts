// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoSnapshot — the backlog as an AGENT is allowed to read it back.
 *
 * The edit door (`todoOps`) names every subject by id, and refuses to match by
 * title. That rule only works if the caller has somewhere to GET the ids, which
 * is this: a flat, plain projection of the file, with the list a task lives in
 * resolved to the name the list carries on screen.
 *
 * ## What it leaves out, and why
 *
 * A pin's coordinates, an alarm's anchor and its snooze, the ring waveform, the
 * volume — none of that is something an agent can act on, and all of it is
 * noise in a context window. The projection keeps the FACT ("this one has a
 * reminder", "this one is on the canvas") and drops the geometry. An agent that
 * needs to retune a reminder is a feature nobody has asked for; if it ever is,
 * it gets its own op rather than a wider read.
 *
 * The archive is COUNTED, not listed. Its whole point is that it is out of the
 * way; handing back forty finished tasks in answer to "what is on my plate"
 * would bury the six that are.
 *
 * 🎭 Every count here is measured off the data in hand. A list nobody has
 * opened yet counts 0 open tasks because it holds none — never because the
 * projection could not tell.
 *
 * Pure, so main can serve it with the app closed and the tests can assert the
 * shape without a store.
 *
 * @module widgets/todo/todoSnapshot
 */
import {
  categoriesOf, catLabel, findCategoryByRef, listOf, isNote, isArchivedDone, pathName,
  type AttachmentKind, type OriginBy, type TaskPriority, type TaskStatus, type TodoData,
} from './todoShared';

/** How many tasks one read hands back. Past it the answer says it was cut. */
export const MAX_SNAPSHOT_TASKS = 300;

export interface TodoListView {
  /** The stable key. What an op should name when a label is ambiguous. */
  key: string;
  /** The name on the tab, localised for the originals. */
  name: string;
  color: string;
  /** Tasks not checked off. Notes are in neither count (doc 170 §1). */
  open: number;
  /** Tasks checked off and still in the list (not archived). */
  done: number;
  /**
   * Tasks of this list tidied into the archive DONE (`isArchivedDone`), so an
   * agent does not read a project as untouched after a tidy. Absent when none.
   */
  archivedDone?: number;
  /** Notes kept in the list. Absent when there are none. */
  notes?: number;
}

/**
 * An attachment as an agent may read it: what it is and what it is called.
 *
 * 🚨 The PATH travels only when the caller asked for it (`includePaths`), and
 * a folder's CONTENT never does. The remote agents door (doc 167) strips the
 * option, so a cloud agent learns that « Factures/ » is attached and not where
 * it lives on this machine.
 */
export interface TodoAttachmentView {
  kind: AttachmentKind;
  name: string;
  path?: string;
}

export interface TodoTaskView {
  id: string;
  text: string;
  /** The displayed name of the list it is in. */
  list: string;
  listKey: string;
  done: boolean;
  group?: string;
  description?: string;
  /** Epoch ms. Absent = no due date; never a fabricated one. */
  dueAt?: number;
  createdAt?: number;
  completedAt?: number;
  /** True when the task carries a reminder (enabled or not). Absent = none. */
  hasAlarm?: true;
  /** True when the task has a card on the canvas. Absent = none. */
  pinned?: true;
  /** The short number (#42) a person and an op can name it by. */
  num?: number;
  /** `note` = context, not a thing to do. Absent = a task. */
  kind?: 'note';
  status?: TaskStatus;
  priority?: TaskPriority;
  /** Who filed it, when that was recorded. Absent = not recorded. */
  origin?: { by: OriginBy; name?: string };
  /** Filed by an agent or a voice and not looked at by the human yet. */
  triage?: true;
  attachments?: TodoAttachmentView[];
}

export interface TodoSnapshotView {
  lists: TodoListView[];
  tasks: TodoTaskView[];
  /** Tasks that MATCHED the filter, before the cap. */
  total: number;
  /** Matching tasks past the cap, not returned. 0 is measured, not assumed. */
  truncated: number;
  /** Entries sitting in the archive. Listed nowhere — see the module note. */
  archived: number;
}

export interface SnapshotOptions {
  /** Only this list, by key or displayed name. Absent = every list. */
  list?: string;
  /** Include tasks already checked off. Default false: the open ones are the
   *  question almost every caller is actually asking. */
  includeDone?: boolean;
  /** Cap, clamped to {@link MAX_SNAPSHOT_TASKS}. */
  limit?: number;
  /** Hand back attachment PATHS, not only their names. Default false. */
  includePaths?: boolean;
}

/**
 * Reads the file into the view.
 *
 * A `list` that names nothing returns NO tasks and an empty `total` — the
 * caller sees the `lists` array in the same answer and can pick a real one.
 * Silently widening to every list would answer a question nobody asked.
 */
export function todoSnapshot(
  data: TodoData,
  t: (key: string) => string,
  opts: SnapshotOptions = {},
): TodoSnapshotView {
  const cats = categoriesOf(data);
  const lists: TodoListView[] = cats.map(cat => {
    const tasks = listOf(data, cat.key);
    const notes = tasks.filter(isNote).length;
    const archivedDone = (data.archive ?? []).filter(a => a.cat === cat.key && isArchivedDone(a)).length;
    return {
      key: cat.key,
      name: catLabel(cat, t),
      color: cat.color,
      open: tasks.filter(task => !task.completed && !isNote(task)).length,
      done: tasks.filter(task => task.completed && !isNote(task)).length,
      ...(archivedDone ? { archivedDone } : {}),
      ...(notes ? { notes } : {}),
    };
  });

  const wanted = (opts.list ?? '').trim();
  const only = wanted ? findCategoryByRef(cats, wanted, t) : null;
  // A named list that resolves to nothing must not fall back to "all" - see the
  // doc note. Stated as a flag rather than a sentinel key: a key nothing can
  // match is a trick the next reader has to decode.
  const filterToNothing = wanted !== '' && only === null;

  const cap = Math.max(1, Math.min(MAX_SNAPSHOT_TASKS, opts.limit ?? MAX_SNAPSHOT_TASKS));
  const tasks: TodoTaskView[] = [];
  let total = 0;

  for (const cat of cats) {
    if (filterToNothing) continue;
    if (only !== null && cat.key !== only.key) continue;
    const name = catLabel(cat, t);
    for (const task of listOf(data, cat.key)) {
      if (task.completed && opts.includeDone !== true) continue;
      total += 1;
      if (tasks.length >= cap) continue;
      tasks.push({
        id: task.id,
        text: task.text,
        list: name,
        listKey: cat.key,
        done: task.completed,
        ...(task.group ? { group: task.group } : {}),
        ...(task.description ? { description: task.description } : {}),
        ...(task.dueAt !== undefined ? { dueAt: task.dueAt } : {}),
        ...(task.createdAt !== undefined ? { createdAt: task.createdAt } : {}),
        ...(task.completedAt !== undefined ? { completedAt: task.completedAt } : {}),
        ...(task.alarm ? { hasAlarm: true as const } : {}),
        ...(task.pin ? { pinned: true as const } : {}),
        ...(task.num !== undefined ? { num: task.num } : {}),
        ...(task.kind ? { kind: task.kind } : {}),
        ...(task.status ? { status: task.status } : {}),
        ...(task.priority ? { priority: task.priority } : {}),
        ...(task.origin ? { origin: { by: task.origin.by, ...(task.origin.name ? { name: task.origin.name } : {}) } } : {}),
        ...(task.triage ? { triage: true as const } : {}),
        ...(task.attachments?.length ? {
          attachments: task.attachments.map(a => ({
            kind: a.kind,
            name: a.label ?? pathName(a.path),
            ...(opts.includePaths === true ? { path: a.path } : {}),
          })),
        } : {}),
      });
    }
  }

  return {
    lists,
    tasks,
    total,
    truncated: Math.max(0, total - tasks.length),
    archived: data.archive?.length ?? 0,
  };
}
