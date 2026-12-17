// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoPlanCore — the pure arithmetic of "a batch of tasks lands in the backlog".
 *
 * Split out of `todoPlan` so the MAIN process can import it. Everything here is
 * a function of its arguments; `todoPlan` keeps the half that talks to the
 * renderer's store, and re-exports this one so no existing caller moved.
 *
 * The split exists because the same plan now has two destinations: the store
 * (app open, one writer) and the file itself (app closed, nobody holds a copy).
 * Importing `todoPlan` into main would have pulled `todoStore`, and with it
 * React and `window`, into the main bundle.
 *
 * @module widgets/todo/todoPlanCore
 */
import {
  categoriesOf, catColorAt, catLabel, findCategoryByRef, listOf, newCatKey, normalizePromise, withList,
  ensureNumbers, isTaskStatus, isTaskPriority, cleanAttachmentPath, newAttachmentId, normalizeOrigin,
  MAX_ATTACHMENTS, guessKind,
  type TabKey, type Task, type TaskAttachment, type TaskOrigin, type TaskPriority, type TaskPromise,
  type TaskStatus, type TodoCategory, type TodoData,
} from './todoShared';
import { gateAdd, withCapAfterAdd } from './todoAssist';

/** One task of a plan, before it has an id. */
export interface PlannedTask {
  text: string;
  /** The step it belongs to; absent = no section header. */
  group?: string;
  /** The task's longer note, the same field the row editor and the `edit` op write. */
  description?: string;
  /** Epoch ms it is due. Absent = no deadline was said, and none is made up. */
  dueAt?: number;
  /** A promise read out of a conversation (doc 154 lot 2). */
  promise?: TaskPromise;
  /** `note` = context for the project, not a thing to do (doc 170 §1). */
  kind?: 'note';
  status?: TaskStatus;
  priority?: TaskPriority;
  /** Files or folders the task is about, by absolute path. Nothing is read. */
  attachments?: Array<{ path: string; kind?: 'file' | 'dir'; label?: string }>;
}

/** Where the plan goes. */
export type PlanTarget =
  /** An existing list, by key (the chat dialog: the human pressed a chip). */
  | { kind: 'key'; key: TabKey }
  /** A list by displayed name (an agent); create it if it does not exist and
   *  `create` is true. */
  | { kind: 'name'; name: string; create: boolean; color?: string };

export interface TaskPlan {
  target: PlanTarget;
  tasks: PlannedTask[];
  /** Who files it. Absent = not recorded (never read as « the human »). */
  origin?: TaskOrigin;
  /**
   * The tasks wait in « À trier » until the human looks at them. True for an
   * agent and for a voice; false for the chat dialog, where the human read
   * the plan and pressed Create (doc 170 §4).
   */
  triage?: boolean;
}

export type PlanError = 'EMPTY_PLAN' | 'LIST_NOT_FOUND' | 'LIST_NAME_EMPTY' | 'CAP_REACHED' | 'WRITE_FAILED';

/** On `CAP_REACHED`: where the person's cap stands (doc 221 §3). */
export interface PlanCapInfo {
  open: number;
  max: number;
  /** Tasks that could still go in. 0 = locked until the backlog is drained. */
  room: number;
  unlockAt: number;
}

/**
 * What a plan LOST on its way in. A line with no text cannot become a task,
 * and a plan past the cap is cut — but a cut that nobody is told about reads
 * as the model, or the agent, having skipped a line (the G3 shape on the
 * agenda door, re-paid here: `added` let the caller INFER a cut, nothing said
 * it). Both counts are carried to the door that answers.
 */
export interface PlanDropped {
  /** Lines with no text after trimming. */
  empty: number;
  /** Non-empty lines past {@link MAX_PLAN_TASKS}, left out in order. */
  overflow: number;
  /**
   * Tasks FILED with their text or description shortened to the cap.
   *
   * 🚨 Counted since 2026-09-28: four real tasks of 323-383 characters were
   * cut mid-word at 300 under an answer that said nothing was lost (doc 96,
   * verification pass). Absent on hosts from before, never a zero.
   */
  clipped?: number;
}

export type PlanOutcome =
  | {
    ok: true; data: TodoData; key: TabKey; label: string; added: number; created: boolean; dropped: PlanDropped;
    /** The numbers (#42) of the tasks written, in order, so the caller can say them back. */
    nums: number[];
    /**
     * The text of the tasks actually WRITTEN, in order.
     *
     * 🚨 Not what the caller asked for: `cleanPlan` drops the empty lines and
     * everything past the cap, so naming from the request would name tasks
     * that are not in the list. The notice that shows these is checked against
     * a memory by a human, and a name it cannot find there is worse than no
     * name at all.
     */
    titles: string[];
  }
  | { ok: false; error: Exclude<PlanError, 'WRITE_FAILED'>; lists: string[]; cap?: PlanCapInfo };

/** Longest task text accepted; a plan is a list of lines, not of documents. */
export const MAX_TASK_CHARS = 300;
/** Longest description accepted: the same cap as the `edit` op's. */
export const MAX_TASK_DESCRIPTION_CHARS = 4000;
export const MAX_GROUP_CHARS = 80;
export const MAX_PLAN_TASKS = 200;

/** Trims, caps and drops the empties, the order kept — and COUNTS what it dropped or shortened. */
export function cleanPlan(raw: ReadonlyArray<PlannedTask>): { tasks: PlannedTask[]; dropped: PlanDropped } {
  const tasks: PlannedTask[] = [];
  const dropped: PlanDropped = { empty: 0, overflow: 0, clipped: 0 };
  for (const item of raw) {
    const fullText = (item.text ?? '').trim();
    if (!fullText) { dropped.empty += 1; continue; }
    if (tasks.length >= MAX_PLAN_TASKS) { dropped.overflow += 1; continue; }
    const text = fullText.slice(0, MAX_TASK_CHARS);
    const fullDesc = (item.description ?? '').trim();
    const description = fullDesc.slice(0, MAX_TASK_DESCRIPTION_CHARS);
    if (text.length < fullText.length || description.length < fullDesc.length) {
      dropped.clipped = (dropped.clipped ?? 0) + 1;
    }
    const group = (item.group ?? '').trim().slice(0, MAX_GROUP_CHARS);
    const dueAt = typeof item.dueAt === 'number' && Number.isFinite(item.dueAt) ? item.dueAt : null;
    // Read through the stored-file reader, so a plan can never file a promise
    // the next boot would drop.
    const promise = item.promise === undefined ? null : normalizePromise(item.promise);
    const attachments = (Array.isArray(item.attachments) ? item.attachments : [])
      .map(a => ({ a, path: cleanAttachmentPath(a?.path) }))
      .filter((x): x is { a: { path: string; kind?: 'file' | 'dir'; label?: string }; path: string } => x.path !== null)
      .slice(0, MAX_ATTACHMENTS)
      .map(({ a, path }) => ({
        path,
        ...(a.kind === 'file' || a.kind === 'dir' ? { kind: a.kind } : {}),
        ...(typeof a.label === 'string' && a.label.trim() ? { label: a.label.trim().slice(0, 120) } : {}),
      }));
    tasks.push({
      text,
      ...(group ? { group } : {}),
      ...(description ? { description } : {}),
      ...(dueAt !== null ? { dueAt } : {}),
      ...(promise ? { promise } : {}),
      ...(item.kind === 'note' ? { kind: 'note' as const } : {}),
      ...(isTaskStatus(item.status) && item.kind !== 'note' ? { status: item.status } : {}),
      ...(isTaskPriority(item.priority) ? { priority: item.priority } : {}),
      ...(attachments.length ? { attachments } : {}),
    });
  }
  return { tasks, dropped };
}

/** The tasks alone — for callers that only draw them. */
export function cleanPlannedTasks(raw: ReadonlyArray<PlannedTask>): PlannedTask[] {
  return cleanPlan(raw).tasks;
}

function labelsOf(data: TodoData, t: (key: string) => string): string[] {
  return categoriesOf(data).map(c => catLabel(c, t));
}

/**
 * The whole next file, or a refusal. Pure: the store decides whether it is
 * written, and the tests assert the shape without a disk.
 *
 * @param t - Resolves the localised names of the three original lists, so an
 *   agent saying "En cours" finds the same list the tab strip shows.
 */
export function applyTaskPlan(
  data: TodoData,
  plan: TaskPlan,
  t: (key: string) => string,
  now: number = Date.now(),
): PlanOutcome {
  const { tasks, dropped } = cleanPlan(plan.tasks);
  if (tasks.length === 0) return { ok: false, error: 'EMPTY_PLAN', lists: labelsOf(data, t) };

  // The person's cap (doc 221): the whole plan or none of it. Notes are
  // context, not work, and do not count.
  const adding = tasks.filter(item => item.kind !== 'note').length;
  const gate = gateAdd(data, adding);
  if (!gate.ok) {
    const { open, max, room, unlockAt } = gate.state;
    return { ok: false, error: 'CAP_REACHED', lists: labelsOf(data, t), cap: { open, max, room, unlockAt } };
  }

  const cats = categoriesOf(data);
  let next: TodoData = data;
  let target: TodoCategory | null = null;
  let created = false;

  if (plan.target.kind === 'key') {
    const wanted = plan.target.key;
    target = cats.find(c => c.key === wanted) ?? null;
    if (!target) return { ok: false, error: 'LIST_NOT_FOUND', lists: labelsOf(data, t) };
  } else {
    const name = plan.target.name.trim();
    if (!name) return { ok: false, error: 'LIST_NAME_EMPTY', lists: labelsOf(data, t) };
    target = findCategoryByRef(cats, name, t);
    if (!target) {
      if (!plan.target.create) return { ok: false, error: 'LIST_NOT_FOUND', lists: labelsOf(data, t) };
      const key = newCatKey();
      target = { key, label: name, color: plan.target.color || catColorAt(cats.length) };
      next = {
        ...next,
        cats: [...cats, target],
        lists: { ...(next.lists ?? {}), [key]: [] },
      };
      created = true;
    }
  }

  // Ids the way addTask mints them, spread over `now` so two tasks planned in
  // the same millisecond still sort and never collide.
  const targetKey = target.key;
  const origin = plan.origin ? normalizeOrigin(plan.origin) : null;
  const addedBy: TaskAttachment['addedBy'] = origin?.by === 'agent' ? 'agent' : 'human';
  const fresh: Task[] = tasks.map((item, i) => ({
    id: `${targetKey}-${now + i}-${Math.random().toString(36).slice(2, 7)}`,
    text: item.text,
    completed: false,
    createdAt: now,
    ...(item.group ? { group: item.group } : {}),
    ...(item.description ? { description: item.description } : {}),
    ...(item.dueAt !== undefined ? { dueAt: item.dueAt } : {}),
    ...(item.promise ? { promise: item.promise } : {}),
    ...(item.kind ? { kind: item.kind } : {}),
    ...(item.status ? { status: item.status } : {}),
    ...(item.priority ? { priority: item.priority } : {}),
    ...(origin ? { origin } : {}),
    // A note waits for nobody: there is nothing in it to accept or refuse.
    ...(plan.triage === true && item.kind !== 'note' ? { triage: true as const } : {}),
    ...(item.attachments?.length ? {
      attachments: item.attachments.map(a => ({
        id: newAttachmentId(), kind: guessKind(a.path, a.kind), path: a.path,
        ...(a.label ? { label: a.label } : {}),
        addedBy, addedAt: now,
      })),
    } : {}),
  }));
  next = ensureNumbers(withList(next, target.key, [...listOf(next, target.key), ...fresh]));
  // A notes-only plan adds no work and must not reopen a locked backlog.
  if (adding > 0) next = withCapAfterAdd(next);
  const written = listOf(next, target.key).slice(-fresh.length);

  return {
    ok: true, data: next, key: target.key, label: catLabel(target, t),
    added: fresh.length, created, dropped,
    nums: written.map(f => f.num ?? 0).filter(n => n > 0),
    titles: fresh.map(f => f.text),
  };
}

