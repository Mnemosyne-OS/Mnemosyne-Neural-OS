// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoOverviewModel — the pure half of the overview: the whole backlog at
 * once, as counts and one tile per project (doc 170 §10).
 *
 * The other views answer one question each (what now, what is in this
 * project, what nobody has looked at). This one is the board a person reads
 * on a large screen: the day's counts across the top, then every project with
 * its progress, its open work split by status, its steps, and the next two or
 * three things to do in it. A tile is a summary, never the list: 114 open
 * tasks on one screen is the noise the redesign set out to remove.
 *
 * Kept out of TodoOverview.tsx: a module that exports a component AND a
 * function is the pair React Fast Refresh refuses (doc 59 §6.8).
 *
 * 🎭 Every count is measured off the file in hand, notes are in none of them,
 * and a rate over nothing stays null (`projectStats`): a project just created
 * is « 0 to do », never « 0 % done ».
 *
 * @module widgets/todo/todoOverviewModel
 */
import {
  categoriesOf, listOf, isNote, isOpenTask, isDoneTask,
  type TabKey, type Task, type TodoData,
} from './todoShared';
import {
  projectStats, projectSteps, todayPick, todayReason, type ProjectStats, type TodayReason,
} from './todoViews';

/** How many next tasks a tile shows. A tile is a summary, not the list. */
export const NEXT_PER_TILE = 3;

/** How many steps a tile draws before « N more ». */
export const STEPS_PER_TILE = 12;

/** The counts across the top of the overview, every list together. */
export interface OverviewCounts {
  /** What Today holds: late, due, in progress or important, outside triage. */
  today: number;
  /** Of those, the late ones. */
  overdue: number;
  doing: number;
  waiting: number;
  triage: number;
  /** Open tasks untouched for 30 days or more. */
  asleep: number;
  open: number;
}

/**
 * A project's work split for the status bar. `todo` is open with no status.
 * `done` counts the finished tasks still in the list AND those tidied into the
 * archive from it: the first real triage archived 58 done tasks, and a bar
 * that forgot them read every project as « 0 % done ».
 */
export interface StatusSplit {
  done: number;
  doing: number;
  todo: number;
  waiting: number;
  someday: number;
}

/** Why a task is next in its project, strongest first. */
export type NextReason = TodayReason | 'todo' | 'waiting' | 'someday';

const NEXT_RANK: Record<NextReason, number> = {
  overdue: 0, due: 1, doing: 2, high: 3, todo: 4, waiting: 5, someday: 6,
};

export interface OverviewNext {
  task: Task;
  reason: NextReason;
}

export interface OverviewStep {
  name: string;
  open: number;
  done: number;
}

export interface OverviewTile {
  key: TabKey;
  stats: ProjectStats;
  split: StatusSplit;
  /** Finished tasks of this list now in the archive (never the dropped ones). */
  archivedDone: number;
  /** split.done over all the work, rounded; null over nothing — never « 0 % » of nothing. */
  pct: number | null;
  overdue: number;
  /** The plan's named steps, in its order. Tasks under no step are in no pill. */
  steps: OverviewStep[];
  next: OverviewNext[];
  /** Open tasks outside triage that the tile does not show. */
  moreOpen: number;
}

export interface Overview {
  counts: OverviewCounts;
  /** Projects with something left, or nothing yet, in the person's order. */
  active: OverviewTile[];
  /** Work done and nothing left: folded at the end. */
  finished: OverviewTile[];
}

/**
 * FINISHED means work done and nothing left. A project with nothing in it yet
 * (one just created) is not finished: folded away, the list a person has just
 * made would seem to vanish. `done` may count the archive (see StatusSplit).
 */
export function isFinishedProject(s: { open: number; done: number }): boolean {
  return s.open === 0 && s.done > 0;
}

/** Why `task` comes next in its project, or null when it is not a candidate. */
export function nextReason(task: Task, now: number): NextReason | null {
  // Nobody has said they want a task still waiting in triage.
  if (!isOpenTask(task) || task.triage) return null;
  const today = todayReason(task, now);
  if (today) return today;
  if (task.status === 'waiting') return 'waiting';
  if (task.status === 'someday') return 'someday';
  return 'todo';
}

/** One project's tile: counts, the status split, the steps and what comes next. */
export function overviewTile(data: TodoData, key: TabKey, now: number): OverviewTile {
  const tasks = listOf(data, key);
  const stats = projectStats(data, key, now);
  // The archive's done work is progress too (projectStats counts it).
  const split: StatusSplit = { done: stats.archivedDone, doing: 0, todo: 0, waiting: 0, someday: 0 };
  let overdue = 0;
  const candidates: Array<OverviewNext & { order: number }> = [];
  tasks.forEach((task, order) => {
    if (isNote(task)) return;
    if (isDoneTask(task)) { split.done += 1; return; }
    if (!isOpenTask(task)) return;
    if (task.status === 'doing') split.doing += 1;
    else if (task.status === 'waiting') split.waiting += 1;
    else if (task.status === 'someday') split.someday += 1;
    else split.todo += 1;
    const reason = nextReason(task, now);
    if (reason === 'overdue') overdue += 1;
    if (reason) candidates.push({ task, reason, order });
  });
  candidates.sort((a, b) =>
    NEXT_RANK[a.reason] - NEXT_RANK[b.reason]
    || (a.task.dueAt ?? Number.MAX_SAFE_INTEGER) - (b.task.dueAt ?? Number.MAX_SAFE_INTEGER)
    || a.order - b.order);
  const steps = projectSteps(tasks)
    .filter((s): s is typeof s & { name: string } => s.name !== null)
    .map(s => ({ name: s.name, open: s.open, done: s.done }));
  return {
    key,
    stats,
    split,
    archivedDone: stats.archivedDone,
    pct: stats.pct,
    overdue,
    steps,
    next: candidates.slice(0, NEXT_PER_TILE).map(({ order: _o, ...rest }) => rest),
    moreOpen: Math.max(0, candidates.length - NEXT_PER_TILE),
  };
}

/** The whole overview, in the order the person arranged the projects. */
export function overviewModel(data: TodoData, now: number): Overview {
  // Today's two counts come from Today itself, so the tab and this board can
  // never disagree about what the day holds.
  const today = todayPick(data, now);
  const counts: OverviewCounts = {
    today: today.length,
    overdue: today.filter(x => x.reason === 'overdue').length,
    doing: 0, waiting: 0, triage: 0, asleep: 0, open: 0,
  };
  const active: OverviewTile[] = [];
  const finished: OverviewTile[] = [];
  for (const cat of categoriesOf(data)) {
    const tile = overviewTile(data, cat.key, now);
    (isFinishedProject({ open: tile.stats.open, done: tile.split.done }) ? finished : active).push(tile);
    counts.open += tile.stats.open;
    counts.doing += tile.stats.doing;
    counts.triage += tile.stats.triage;
    counts.asleep += tile.stats.stale;
    counts.waiting += tile.split.waiting;
  }
  return { counts, active, finished };
}

/** Width share of each status in a tile's bar, in %, summing to 100 over its work. */
export function splitWidths(split: StatusSplit): StatusSplit | null {
  const total = split.done + split.doing + split.todo + split.waiting + split.someday;
  if (!total) return null;
  const pct = (n: number) => (n / total) * 100;
  return {
    done: pct(split.done), doing: pct(split.doing), todo: pct(split.todo),
    waiting: pct(split.waiting), someday: pct(split.someday),
  };
}
