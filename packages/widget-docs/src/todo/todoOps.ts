// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoOps — the CHANGES an agent may make to a backlog it did not create.
 *
 * `todoPlan` files new tasks. This is the other half: editing, checking off,
 * moving, tidying away and deleting — plus the lists themselves. Until it
 * existed an agent could only ever ADD, so "no, not that one, remove it" ended
 * with the human doing it by hand, which is the whole reason the door was worth
 * having.
 *
 * ## Why pure, and why one write
 *
 * Everything here computes the WHOLE next file and returns it. Nothing touches
 * the store, the disk or a window — so:
 *  - the same function serves the renderer's bridge (app open, the store is the
 *    only writer) and main's headless path (app closed, nobody holds a copy);
 *  - a batch of eight ops is ONE save, not eight. A batch that half-lands is the
 *    worst state there is: the person cannot tell which half, and neither can
 *    the agent.
 *
 * Every op still reports its OWN outcome. An op that could not be done (the id
 * names nothing, the list still holds tasks) does not sink the batch — it comes
 * back named, so the agent reads which of the eight it must ask about instead of
 * a single "failed" it can only re-send whole.
 *
 * ## What it deliberately refuses
 *
 * 🚨 IT NEVER MATCHES BY TITLE. Every op names an id the caller read back from
 * {@link todoSnapshot}, or the task's number (#42), which names one task for
 * the life of the file (doc 170). Attaching and detaching a file name the task
 * the same way and store a path, never a content. "Delete the task about the invoice" is how an agent
 * deletes the wrong task, with a sentence that reads perfectly either way.
 *
 * 🚨 REMOVING A TASK ARCHIVES IT. The archive is not a bin (doc 96 §9): the
 * entry keeps its list and its date and goes back with one press. Actually
 * DELETING requires `permanent: true` said out loud — a word an agent has to
 * choose, not a default it can fall into.
 *
 * 🚨 A LIST THAT HOLDS TASKS IS NOT DELETED, and the refusal carries the count.
 * Same rule the manager panel enforces on the human: choosing a destination for
 * someone, or dropping their tasks, is how a tidy-up becomes a loss.
 *
 * ## What it does NOT do, on purpose
 *
 * Checking a task off here records the tally and the streak, because those are
 * facts about the backlog. It does NOT fire the celebration, the pin offer or
 * the chime: those answer a gesture someone made on screen, and an agent ticking
 * a box in the background is not that gesture. `toggleComplete` remains the path
 * for a human press.
 *
 * @module widgets/todo/todoOps
 */
import {
  categoriesOf, catColorAt, catLabel, findCategoryByRef, forArchive, isBuiltinKey,
  listOf, newCatKey, recordCompletion, withList, emptyStats, ensureNumbers,
  isTaskStatus, isTaskPriority, isNote, cleanAttachmentPath, newAttachmentId, attachmentPathKey,
  parseTaskNumber, guessKind, MAX_ATTACHMENTS,
  type AttachmentKind, type TabKey, type Task, type TaskAttachment, type TodoCategory, type TodoData,
} from './todoShared';
import { parseExternalDate } from '../agenda/agendaDateInput';

/** Longest batch accepted in one call. Past it a caller is sending a migration. */
export const MAX_TODO_OPS = 100;
export const MAX_OP_TEXT_CHARS = 300;
export const MAX_OP_GROUP_CHARS = 80;
export const MAX_OP_DESCRIPTION_CHARS = 4000;
export const MAX_LIST_NAME_CHARS = 80;

/**
 * One change.
 *
 * `null` on an optional field CLEARS it; leaving the field out leaves the value
 * alone. The distinction matters: an edit form that sent `undefined` for every
 * untouched field could never empty a description (the shape the agenda's
 * `EditEventFields` names for the same reason).
 */
export type TodoOp =
  /** Rewrite a task's text and its optional fields. */
  | {
      op: 'edit';
      task: string;
      text?: string;
      description?: string | null;
      color?: string | null;
      group?: string | null;
      /** Epoch ms, or an ISO 8601 string read the way the agenda door reads
       *  one (this machine's local wall clock when no offset is given). */
      dueAt?: number | string | null;
      /** `doing` / `waiting` / `someday`; null = back to « to do ». */
      status?: string | null;
      /** `high` / `low`; null = normal. */
      priority?: string | null;
      /** `note` turns it into context; `task` turns a note back into a task. */
      kind?: 'note' | 'task';
    }
  /** Attach a file or a folder by its ABSOLUTE path. Nothing is read. */
  | { op: 'attach'; task: string; path: string; kind?: AttachmentKind; label?: string }
  /** Take an attachment off, by its path or its id. The file is not touched. */
  | { op: 'detach'; task: string; path: string }
  /** Check a task off, or back on. */
  | { op: 'complete'; task: string; done: boolean }
  /** Send a task to another list, by key or by displayed name. */
  | { op: 'move'; task: string; list: string }
  /** Tidy a task away (archive), or delete it for good with `permanent`.
   *  `dropped` archives it as « not planned » rather than as tidied. */
  | { op: 'remove'; task: string; permanent?: boolean; dropped?: boolean }
  /** A new, empty list. */
  | { op: 'list.create'; name: string; color?: string }
  /** Rename or recolour a list, the three originals included. */
  | { op: 'list.edit'; list: string; name?: string; color?: string }
  /** Remove an EMPTY, non-original list. */
  | { op: 'list.remove'; list: string };

export type TodoOpError =
  | 'TASK_NOT_FOUND'
  | 'LIST_NOT_FOUND'
  | 'LIST_NOT_EMPTY'
  | 'LIST_IS_BUILTIN'
  | 'NAME_EMPTY'
  | 'NAME_TAKEN'
  | 'TEXT_EMPTY'
  | 'BAD_DUE'
  | 'BAD_STATUS'
  | 'BAD_PRIORITY'
  | 'BAD_PATH'
  | 'TOO_MANY_ATTACHMENTS'
  | 'ATTACHMENT_NOT_FOUND'
  | 'IS_NOTE'
  | 'NO_CHANGE'
  | 'BAD_OP';

/** What became of one op. `subject` is what it touched, for the sentence the
 *  agent reads back — a task's text, a list's label. Absent when nothing was
 *  found to name: an invented subject is worse than none. */
export interface TodoOpResult {
  op: string;
  ok: boolean;
  error?: TodoOpError;
  subject?: string;
  /** On LIST_NOT_EMPTY: how many tasks are in the way. */
  count?: number;
  /** On `remove`: false = archived (recoverable), true = gone. */
  permanent?: boolean;
  /** On `move`: where it landed. */
  list?: string;
  /**
   * The KEY of the list this op touched — where a human would go to see it.
   *
   * 🚨 Not `list`, which is a LABEL for a sentence an agent reads back. This
   * one is an address, and the two must not be the same field: a label is
   * localised and renameable, a key is what a tab is found by.
   *
   * Absent when there is nowhere to go: an op that failed, or one that removed
   * the very list it names.
   */
  listKey?: TabKey;
  /** The task's number (#42), so the agent can say it back. */
  num?: number;
}

export interface TodoOpsOutcome {
  /** The whole next file. Identical to the input when nothing applied. */
  data: TodoData;
  results: TodoOpResult[];
  /** Ops past {@link MAX_TODO_OPS}, never looked at. 0 = none, and 0 is measured. */
  truncated: number;
  /** The list names that exist AFTER the batch — what a refused op needs. */
  lists: string[];
}

const numOf = (task: Task): { num?: number } => (task.num !== undefined ? { num: task.num } : {});

function trimTo(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '';
}

/**
 * The task an op names: by its id, or by its NUMBER (`#42`, `42`).
 *
 * A number is not a title: it names exactly one task for the life of the file
 * (ensureNumbers never hands one out twice), so accepting it does not reopen
 * the « delete the task about the invoice » door the id rule closed. An id is
 * tried first, so an id that happens to look like a number is still an id.
 */
function findTaskIn(data: TodoData, ref: string | number): { tab: TabKey; task: Task } | null {
  const id = typeof ref === 'string' ? ref : '';
  for (const cat of categoriesOf(data)) {
    const task = id ? listOf(data, cat.key).find(t => t.id === id) : undefined;
    if (task) return { tab: cat.key, task };
  }
  const num = parseTaskNumber(ref);
  if (num === null) return null;
  for (const cat of categoriesOf(data)) {
    const task = listOf(data, cat.key).find(t => t.num === num);
    if (task) return { tab: cat.key, task };
  }
  return null;
}

const pathKey = attachmentPathKey;

/** Replaces one task wherever it lives, leaving every other list identical. */
function replaceTask(data: TodoData, tab: TabKey, taskId: string, next: Task): TodoData {
  return withList(data, tab, listOf(data, tab).map(t => (t.id === taskId ? next : t)));
}

function labelsOf(data: TodoData, t: (key: string) => string): string[] {
  return categoriesOf(data).map(c => catLabel(c, t));
}

/**
 * Applies one op to one file state.
 *
 * Returns the next state and the outcome. `data` comes back UNCHANGED (by
 * identity) whenever the op did nothing — the caller uses that to tell a real
 * write from a no-op without diffing.
 */
function applyOne(
  data: TodoData,
  raw: TodoOp,
  t: (key: string) => string,
  now: number,
): { data: TodoData; result: TodoOpResult } {
  const kind = raw?.op;
  const no = (error: TodoOpError, extra: Partial<TodoOpResult> = {}): { data: TodoData; result: TodoOpResult } =>
    ({ data, result: { op: String(kind ?? 'unknown'), ok: false, error, ...extra } });

  switch (kind) {
    case 'edit': {
      const found = findTaskIn(data, raw.task);
      if (!found) return no('TASK_NOT_FOUND');
      const { tab, task } = found;
      // A rewrite that empties the text would leave a row nothing can be read
      // off — `normalizeTask` drops such a task on the next read, so accepting
      // it here is how a task disappears at the next boot rather than now.
      const text = raw.text === undefined ? task.text : trimTo(raw.text, MAX_OP_TEXT_CHARS);
      if (!text) return no('TEXT_EMPTY', { subject: task.text });

      const next: Task = { ...task, text };
      if (raw.description !== undefined) {
        const d = raw.description === null ? '' : trimTo(raw.description, MAX_OP_DESCRIPTION_CHARS);
        if (d) next.description = d; else delete next.description;
      }
      if (raw.color !== undefined) {
        const c = raw.color === null ? '' : String(raw.color).trim();
        if (c) next.color = c; else delete next.color;
      }
      if (raw.group !== undefined) {
        const g = raw.group === null ? '' : trimTo(raw.group, MAX_OP_GROUP_CHARS);
        if (g) next.group = g; else delete next.group;
      }
      if (raw.status !== undefined) {
        if (raw.status === null) delete next.status;
        else if (isTaskStatus(raw.status)) next.status = raw.status;
        else return no('BAD_STATUS', { subject: task.text });
      }
      if (raw.priority !== undefined) {
        if (raw.priority === null) delete next.priority;
        else if (isTaskPriority(raw.priority)) next.priority = raw.priority;
        else return no('BAD_PRIORITY', { subject: task.text });
      }
      if (raw.kind === 'note') {
        // A note is not something to tick: one that was ticked keeps no
        // completion, or it would count as done in a list where notes count
        // for nothing.
        next.kind = 'note';
        next.completed = false;
        delete next.completedAt;
        delete next.status;
        delete next.triage;
      } else if (raw.kind === 'task') {
        delete next.kind;
      }
      if (raw.dueAt !== undefined) {
        if (raw.dueAt === null) delete next.dueAt;
        else {
          // 🚨 A due date nobody can read is REFUSED, never read as "clear it".
          // `"2026-09-10"` (a tool call's string) used to fall into the
          // `else delete` and an edit meant to SET a due date cleared the one
          // the task had, under `ok: true`. Strings are read the way the agenda
          // door reads them; a value that resolves to nothing is an error.
          const due = typeof raw.dueAt === 'number' || typeof raw.dueAt === 'string'
            ? parseExternalDate(raw.dueAt)
            : null;
          if (due === null) return no('BAD_DUE', { subject: task.text });
          next.dueAt = due;
        }
      }
      next.updatedAt = now;
      return {
        data: replaceTask(data, tab, task.id, next),
        result: { op: 'edit', ok: true, subject: next.text, listKey: tab, ...numOf(next) },
      };
    }

    case 'attach': {
      const found = findTaskIn(data, raw.task);
      if (!found) return no('TASK_NOT_FOUND');
      const { tab, task } = found;
      const path = cleanAttachmentPath(raw.path);
      if (!path) return no('BAD_PATH', { subject: task.text });
      const list = task.attachments ?? [];
      if (list.some(a => pathKey(a.path) === pathKey(path))) return no('NO_CHANGE', { subject: task.text });
      if (list.length >= MAX_ATTACHMENTS) return no('TOO_MANY_ATTACHMENTS', { subject: task.text, count: list.length });
      const label = trimTo(raw.label, 120);
      const att: TaskAttachment = {
        id: newAttachmentId(), kind: guessKind(path, raw.kind), path,
        ...(label ? { label } : {}),
        addedBy: 'agent', addedAt: now,
      };
      const next: Task = { ...task, attachments: [...list, att], updatedAt: now };
      return {
        data: replaceTask(data, tab, task.id, next),
        result: { op: 'attach', ok: true, subject: task.text, listKey: tab, ...numOf(next) },
      };
    }

    case 'detach': {
      const found = findTaskIn(data, raw.task);
      if (!found) return no('TASK_NOT_FOUND');
      const { tab, task } = found;
      const list = task.attachments ?? [];
      const ref = typeof raw.path === 'string' ? raw.path.trim() : '';
      const kept = list.filter(a => a.id !== ref && pathKey(a.path) !== pathKey(ref));
      if (!ref || kept.length === list.length) return no('ATTACHMENT_NOT_FOUND', { subject: task.text });
      const { attachments: _all, ...rest } = task;
      const next: Task = { ...rest, ...(kept.length ? { attachments: kept } : {}), updatedAt: now };
      return {
        data: replaceTask(data, tab, task.id, next),
        result: { op: 'detach', ok: true, subject: task.text, listKey: tab, ...numOf(next) },
      };
    }

    case 'complete': {
      const found = findTaskIn(data, raw.task);
      if (!found) return no('TASK_NOT_FOUND');
      const { tab, task } = found;
      const done = raw.done === true;
      if (isNote(task)) return no('IS_NOTE', { subject: task.text });
      if (task.completed === done) return no('NO_CHANGE', { subject: task.text });
      const next: Task = done
        ? { ...task, completed: true, completedAt: now, updatedAt: now }
        : (() => { const { completedAt: _drop, ...rest } = task; return { ...rest, completed: false, updatedAt: now }; })();
      const withTask = replaceTask(data, tab, task.id, next);
      // The tally counts finishing, never un-finishing (toggleComplete's rule:
      // a history does not run backwards because a task was reopened).
      const stats = done ? recordCompletion(data.stats ?? emptyStats(), now) : data.stats;
      return {
        data: stats ? { ...withTask, stats } : withTask,
        result: { op: 'complete', ok: true, subject: next.text, listKey: tab, ...numOf(next) },
      };
    }

    case 'move': {
      const found = findTaskIn(data, raw.task);
      if (!found) return no('TASK_NOT_FOUND');
      const target = findCategoryByRef(categoriesOf(data), raw.list ?? '', t);
      if (!target) return no('LIST_NOT_FOUND', { subject: found.task.text });
      if (target.key === found.tab) {
        return no('NO_CHANGE', { subject: found.task.text, list: catLabel(target, t) });
      }
      const without = withList(data, found.tab, listOf(data, found.tab).filter(x => x.id !== found.task.id));
      return {
        data: withList(without, target.key, [...listOf(without, target.key), { ...found.task, updatedAt: now }]),
        // Where it LANDED, not where it came from: that is where it is now.
        result: { op: 'move', ok: true, subject: found.task.text, list: catLabel(target, t), listKey: target.key, ...numOf(found.task) },
      };
    }

    case 'remove': {
      const found = findTaskIn(data, raw.task);
      if (!found) return no('TASK_NOT_FOUND');
      const { tab, task } = found;
      const permanent = raw.permanent === true;
      const without = withList(data, tab, listOf(data, tab).filter(x => x.id !== task.id));
      const next: TodoData = permanent
        ? without
        : { ...without, archive: [forArchive(task, tab, now, raw.dropped === true ? 'dropped' : undefined), ...(data.archive ?? [])] };
      return {
        data: next,
        // The list it was taken out of — still somewhere to go, and the place
        // the human would check to see that it is gone.
        result: { op: 'remove', ok: true, subject: task.text, permanent, listKey: tab, ...numOf(task) },
      };
    }

    case 'list.create': {
      const name = trimTo(raw.name, MAX_LIST_NAME_CHARS);
      if (!name) return no('NAME_EMPTY');
      const cats = categoriesOf(data);
      // A second "Perso" is not a new list, it is two tabs the person cannot
      // tell apart — and the resolver behind every other op would then have to
      // pick one of them for them.
      if (findCategoryByRef(cats, name, t)) return no('NAME_TAKEN', { subject: name });
      const key = newCatKey();
      const color = typeof raw.color === 'string' && raw.color.trim()
        ? raw.color.trim()
        : catColorAt(cats.length);
      return {
        data: {
          ...data,
          cats: [...cats.map(c => ({ ...c })), { key, label: name, color }],
          lists: { ...(data.lists ?? {}), [key]: [] },
        },
        result: { op: 'list.create', ok: true, subject: name },
      };
    }

    case 'list.edit': {
      const cats = categoriesOf(data).map(c => ({ ...c }));
      const hit = findCategoryByRef(cats, raw.list ?? '', t);
      const idx = hit ? cats.findIndex(c => c.key === hit.key) : -1;
      const current = idx < 0 ? undefined : cats[idx];
      if (!current) return no('LIST_NOT_FOUND');
      const before = catLabel(current, t);
      const name = raw.name === undefined ? (current.label ?? '') : trimTo(raw.name, MAX_LIST_NAME_CHARS);
      const color = typeof raw.color === 'string' && raw.color.trim() ? raw.color.trim() : current.color;
      // Clearing an ORIGINAL's name gives it back its localised default (the
      // manager's rule). A custom list with no name would be a tab showing its
      // own key, so that one is refused.
      if (!name && !isBuiltinKey(current.key)) return no('NAME_EMPTY', { subject: before });
      if (name && name.toLowerCase() !== before.toLowerCase()) {
        const clash = findCategoryByRef(cats, name, t);
        if (clash && clash.key !== current.key) return no('NAME_TAKEN', { subject: name });
      }
      if (name === (current.label ?? '') && color === current.color) {
        return no('NO_CHANGE', { subject: before });
      }
      const next: TodoCategory = { key: current.key, color, ...(name ? { label: name } : {}) };
      cats[idx] = next;
      return {
        data: { ...data, cats },
        result: { op: 'list.edit', ok: true, subject: catLabel(next, t) },
      };
    }

    case 'list.remove': {
      const target = findCategoryByRef(categoriesOf(data), raw.list ?? '', t);
      if (!target) return no('LIST_NOT_FOUND');
      const label = catLabel(target, t);
      // The three originals ARE the fields that make the file readable at all
      // (todoShared): removing one would make every older build refuse it.
      if (isBuiltinKey(target.key)) return no('LIST_IS_BUILTIN', { subject: label });
      const held = listOf(data, target.key).length;
      if (held > 0) return no('LIST_NOT_EMPTY', { subject: label, count: held });
      const lists = { ...(data.lists ?? {}) };
      delete lists[target.key];
      return {
        data: {
          ...data,
          cats: categoriesOf(data).filter(c => c.key !== target.key).map(c => ({ ...c })),
          lists,
        },
        result: { op: 'list.remove', ok: true, subject: label },
      };
    }

    default:
      return no('BAD_OP');
  }
}

/**
 * Applies a batch and returns the whole next file.
 *
 * Ops are applied IN ORDER, each against the state the previous one left. That
 * is what makes "create a list, then move three tasks into it" a single call
 * instead of two round-trips — and it is why a failing op leaves the rest
 * alone rather than rewinding them.
 *
 * @param t - Resolves the localised names of the three original lists, so an
 *   agent that read "En cours" back from the snapshot finds the same list.
 */
export function applyTodoOps(
  data: TodoData,
  ops: readonly TodoOp[],
  t: (key: string) => string,
  now: number = Date.now(),
): TodoOpsOutcome {
  const list = Array.isArray(ops) ? ops : [];
  const taken = list.slice(0, MAX_TODO_OPS);
  const truncated = Math.max(0, list.length - taken.length);

  let next = data;
  const results: TodoOpResult[] = [];
  for (const op of taken) {
    const step = applyOne(next, op, t, now);
    next = step.data;
    results.push(step.result);
  }
  // Identity kept when nothing applied: the caller tells a write from a no-op by it.
  if (next !== data) next = ensureNumbers(next);
  return { data: next, results, truncated, lists: labelsOf(next, t) };
}

/** How many ops of a batch actually changed something. */
export function appliedCount(results: readonly TodoOpResult[]): number {
  return results.filter(r => r.ok).length;
}
