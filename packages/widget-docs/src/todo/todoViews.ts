// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoViews — the ways a person looks at the backlog, as pure arithmetic
 * (doc 170 §3).
 *
 * The first real backlog this widget held had 129 open tasks in 21 lists, and
 * a strip of 21 tabs is not a way to look at anything: 101 of the tasks were
 * steps of plans an agent had filed, 79 were paragraphs, and the median one
 * had not been touched in 41 days. These are the questions the new screen asks
 * of the same file instead:
 *
 *  - TODAY — what to do now: in progress, due, late, or marked important.
 *  - PROJECTS — one line per list, with its progress and what is asleep in it.
 *  - STEPS — inside a project, the plan's steps, each with its own count.
 *  - TO TRIAGE — what an agent or a voice filed and nobody has looked at yet.
 *  - SEARCH — a word, or a number (`#42`).
 *
 * Shared by the widget and the voice handlers, so « what is on my plate
 * today » gets the same answer from both (the agent door reads the backlog
 * through `todoSnapshot`). Nothing here writes; nothing here knows a window
 * exists.
 *
 * 🎭 Every count is measured off the tasks in hand, and a NOTE is in none of
 * them (see `isOpenTask`): a warning an agent filed is context, and a progress
 * bar that a warning holds below 100 % is a bar that lies.
 *
 * @module todo/todoViews
 */
import {
  catKeys, categoriesOf, listOf, isNote, isOpenTask, isDoneTask, isArchivedDone, staleDays, lastTouched,
  parseTaskNumber, UNIT_MS,
  type TabKey, type Task, type TodoData,
} from './todoShared';
import { foldText } from './todoPeople';

// ── Today ────────────────────────────────────────────────────────────────────

/** Why a task is in Today, strongest first: the order the view sorts by. */
export type TodayReason = 'overdue' | 'due' | 'doing' | 'high';
const REASON_RANK: Record<TodayReason, number> = { overdue: 0, due: 1, doing: 2, high: 3 };

/** The last millisecond of the local calendar day `now` falls in. */
export function endOfDay(now: number): number {
  const d = new Date(now);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

/** The first millisecond of that day. */
export function startOfDay(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * Why this task belongs in Today, or null when it does not.
 *
 * A promise said as a DAY (« vendredi ») is due at the END of that day, never
 * late on its morning (doc 154): its dueAt is midnight, so it is « due » all
 * day and « overdue » only once the day is over. Any due date at local
 * midnight is read the same way: it names a day, not an instant.
 *
 * A task set aside on purpose (`someday`) is never pulled back in by its
 * priority alone; a due date still does, because a date is a fact about the
 * world and a « later » is a feeling about it.
 */
export function todayReason(task: Task, now: number): TodayReason | null {
  if (!isOpenTask(task)) return null;
  if (task.dueAt !== undefined) {
    // A date with no time (local midnight: a day picked in the editor, an
    // ISO date from an agent) is due all that day, like a promise said as a day.
    const allDay = task.promise?.allDay === true || startOfDay(task.dueAt) === task.dueAt;
    const lateFrom = allDay ? endOfDay(task.dueAt) : task.dueAt;
    if (lateFrom < startOfDay(now)) return 'overdue';
    if (task.dueAt <= endOfDay(now)) return now > lateFrom ? 'overdue' : 'due';
  }
  if (task.status === 'doing') return 'doing';
  if (task.priority === 'high' && task.status !== 'someday') return 'high';
  return null;
}

export interface ListedTask {
  tab: TabKey;
  task: Task;
}

export interface TodayItem extends ListedTask {
  reason: TodayReason;
}

/**
 * Today, sorted: late first, then due, then in progress, then important; inside
 * one reason, the soonest due date first, then the order the lists show.
 * Tasks still waiting in triage are left out — nobody has said they want them.
 */
export function todayPick(data: TodoData, now: number): TodayItem[] {
  const out: Array<TodayItem & { order: number }> = [];
  let order = 0;
  for (const tab of catKeys(data)) {
    for (const task of listOf(data, tab)) {
      order += 1;
      if (task.triage) continue;
      const reason = todayReason(task, now);
      if (reason) out.push({ tab, task, reason, order });
    }
  }
  out.sort((a, b) =>
    REASON_RANK[a.reason] - REASON_RANK[b.reason]
    || (a.task.dueAt ?? Number.MAX_SAFE_INTEGER) - (b.task.dueAt ?? Number.MAX_SAFE_INTEGER)
    || a.order - b.order);
  return out.map(({ order: _o, ...rest }) => rest);
}

/** How many items Today shows before « N more ». A day is not 40 things. */
export const TODAY_VISIBLE = 7;

// ── To triage ────────────────────────────────────────────────────────────────

export interface TriageGroup {
  tab: TabKey;
  tasks: Task[];
  /** The agent or voice that filed them, when every task of the group says the same. */
  by?: string;
}

/** What waits to be looked at, by list, in list order. */
export function triageGroups(data: TodoData): TriageGroup[] {
  const out: TriageGroup[] = [];
  for (const tab of catKeys(data)) {
    const tasks = listOf(data, tab).filter(t => t.triage && !t.completed);
    if (!tasks.length) continue;
    const names = new Set(tasks.map(t => t.origin?.name ?? t.origin?.by ?? ''));
    const only = names.size === 1 ? [...names][0] : '';
    out.push({ tab, tasks, ...(only ? { by: only } : {}) });
  }
  return out;
}

/** How many open tasks wait in « À trier », every list together. */
export function triageCount(data: TodoData): number {
  let n = 0;
  for (const tab of catKeys(data)) for (const t of listOf(data, tab)) if (t.triage && !t.completed) n += 1;
  return n;
}

// ── Projects and their steps ─────────────────────────────────────────────────

export interface ProjectStats {
  key: TabKey;
  /** Open things to do. */
  open: number;
  /** Things to do already ticked (still in the list, not archived). */
  done: number;
  /** Things to do of this list tidied into the archive DONE (`isArchivedDone`). */
  archivedDone: number;
  /**
   * (done + archivedDone) / all of it, rounded; null over nothing — never
   * « 0 % » of nothing. The archive counts: a list whose done work was tidied
   * away is not a list where nothing was done.
   */
  pct: number | null;
  notes: number;
  /** Open tasks untouched for {@link STALE_DAYS} days or more. */
  stale: number;
  triage: number;
  doing: number;
  /** The newest meaningful change in the list. Null when nothing recorded a date. */
  lastAt: number | null;
}

/** One list's counts, measured off its tasks; notes in none of the work counts. */
export function projectStats(data: TodoData, key: TabKey, now: number): ProjectStats {
  let open = 0, done = 0, notes = 0, stale = 0, triage = 0, doing = 0;
  let lastAt: number | null = null;
  for (const task of listOf(data, key)) {
    const at = lastTouched(task);
    if (at !== null && (lastAt === null || at > lastAt)) lastAt = at;
    if (isNote(task)) { notes += 1; continue; }
    if (task.completed) { done += 1; continue; }
    open += 1;
    if (task.triage) triage += 1;
    if (task.status === 'doing') doing += 1;
    if (staleDays(task, now) !== null) stale += 1;
  }
  const archivedDone = (data.archive ?? []).filter(a => a.cat === key && isArchivedDone(a)).length;
  const finished = done + archivedDone;
  const total = open + finished;
  return {
    key, open, done, archivedDone,
    pct: total ? Math.round((finished / total) * 100) : null,
    notes, stale, triage, doing, lastAt,
  };
}

/** Every project, in the order the person arranged them. */
export function allProjectStats(data: TodoData, now: number): ProjectStats[] {
  return categoriesOf(data).map(c => projectStats(data, c.key, now));
}

export interface StepView {
  /** The step's name; null = the tasks of the list filed under no step. */
  name: string | null;
  /** 1-based position among the NAMED steps, what « étape 3 » means. 0 for the unnamed one. */
  index: number;
  tasks: Task[];
  open: number;
  done: number;
}

/**
 * A project's tasks, by step, notes left out (see {@link projectNotes}).
 *
 * Steps come in the order their first task appears — the order the plan was
 * filed in. Tasks with no step stay one group, placed where the first of them
 * appears, so a list nobody planned reads as a plain list.
 */
export function projectSteps(tasks: readonly Task[]): StepView[] {
  const byName = new Map<string, StepView>();
  const out: StepView[] = [];
  let named = 0;
  for (const task of tasks) {
    if (isNote(task)) continue;
    const name = task.group ?? null;
    const key = name ?? '\u0000';
    let step = byName.get(key);
    if (!step) {
      step = { name, index: name === null ? 0 : ++named, tasks: [], open: 0, done: 0 };
      byName.set(key, step);
      out.push(step);
    }
    step.tasks.push(task);
    if (isOpenTask(task)) step.open += 1;
    else if (isDoneTask(task)) step.done += 1;
  }
  return out;
}

/** The notes of a project, in list order. */
export function projectNotes(tasks: readonly Task[]): Task[] {
  return tasks.filter(isNote);
}

// ── Search ───────────────────────────────────────────────────────────────────

/**
 * Tasks matching a query. A number (`42`, `#42`) is a NUMBER and finds that
 * one task only — a search for #4 that also returned #41 and #400 would be a
 * worse answer to the only question a number asks. Words must ALL appear,
 * in the text, the description, the step or a file name.
 */
export function searchTasks(data: TodoData, query: string): ListedTask[] {
  const q = query.trim();
  if (!q) return [];
  const num = parseTaskNumber(q);
  const out: ListedTask[] = [];
  if (num !== null && /^#?\d+$/.test(q)) {
    for (const tab of catKeys(data)) {
      const task = listOf(data, tab).find(t => t.num === num);
      if (task) out.push({ tab, task });
    }
    return out;
  }
  const words = foldText(q).split(/\s+/).filter(Boolean);
  for (const tab of catKeys(data)) {
    for (const task of listOf(data, tab)) {
      const hay = foldText([
        task.text, task.description ?? '', task.group ?? '',
        ...(task.attachments ?? []).map(a => a.label ?? a.path),
      ].join(' '));
      if (words.every(w => hay.includes(w))) out.push({ tab, task });
    }
  }
  return out;
}

// ── What a row says about time ───────────────────────────────────────────────

/** Whole days until a due date (negative = late), counted in calendar days. Null without one. */
export function daysUntilDue(task: Pick<Task, 'dueAt'>, now: number): number | null {
  if (task.dueAt === undefined) return null;
  return Math.round((startOfDay(task.dueAt) - startOfDay(now)) / UNIT_MS.day);
}
