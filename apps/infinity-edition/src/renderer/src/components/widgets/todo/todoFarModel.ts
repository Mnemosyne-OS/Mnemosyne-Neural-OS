// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoFarModel — the pure half of the distance view: what is counted, over
 * which lists, and how much of it is done.
 *
 * Kept out of TodoFar.tsx on purpose: a module that exports a component AND a
 * function is the pair React Fast Refresh refuses, and every save above it would
 * reload the whole widget (doc 59 §6.8).
 *
 * 🎭 ABSENT IS NOT ZERO. A completion rate over nothing is not 0 %, it is no
 * rate at all — `pct` is null and the view says nothing. A "0 % done" over an
 * empty list reads as a backlog nobody has started.
 *
 * @module widgets/todo/todoFarModel
 */
import { isNote, isOpenTask, isArchivedDone, type ArchivedTask, type TabKey, type Task } from './todoShared';
import { todayReason, type TodayReason } from './todoViews';

/** What the far view counts: every list, or one of them by key. */
export type FarScope = 'all' | TabKey;

export const FAR_ALL: FarScope = 'all';

export interface FarScopeStats {
  /** Unfinished tasks in scope. */
  open: number;
  /** Finished tasks in scope (the archive is not a list and is not counted). */
  done: number;
  total: number;
  /** done / total, rounded; null when there is nothing to take a rate of. */
  pct: number | null;
}

/**
 * A scope that names a list which no longer exists falls back to every list:
 * a list can be deleted from the manager while the far view is counting it,
 * and a count over a list that is gone would be a very confident zero.
 */
export function resolveFarScope(scope: FarScope, keys: readonly TabKey[]): FarScope {
  if (scope === FAR_ALL) return FAR_ALL;
  return keys.includes(scope) ? scope : FAR_ALL;
}

/** How many blocks the segmented bar has. */
export const ARCADE_SEGMENTS = 16;

/**
 * How many of them are lit. The two ends are honest: an empty bar means 0 and
 * a full bar means 100, so anything in between lights at least one block and
 * leaves at least one dark — 3 % is not "nothing" and 99 % is not "done".
 */
export function litSegments(pct: number, segments: number = ARCADE_SEGMENTS): number {
  if (pct <= 0) return 0;
  if (pct >= 100) return segments;
  return Math.max(1, Math.min(segments - 1, Math.round((pct / 100) * segments)));
}

// Done work in the archive counts, by the package's one rule (`isArchivedDone`,
// doc 170 §10): the gauge, the tiles and an agent's read cannot disagree.
export function farScopeStats(
  items: ReadonlyArray<{ tab: TabKey; task: Task }>,
  scope: FarScope,
  archive: readonly ArchivedTask[] = [],
): FarScopeStats {
  let open = 0;
  let done = 0;
  for (const { tab, task } of items) {
    if (scope !== FAR_ALL && tab !== scope) continue;
    // A note is context, not work: it is in no count (doc 170 §1).
    if (isNote(task)) continue;
    if (task.completed) done += 1;
    else open += 1;
  }
  for (const entry of archive) {
    if (scope !== FAR_ALL && entry.cat !== scope) continue;
    if (isArchivedDone(entry)) done += 1;
  }
  const total = open + done;
  return {
    open, done, total,
    pct: total === 0 ? null : Math.round((done / total) * 100),
  };
}

/** The three readings the far view puts under the count, over the same scope. */
export interface FarCounts {
  /** What Today holds in scope: late, due, in progress or important, outside triage. */
  today: number;
  /** Of those, the late ones. */
  overdue: number;
  /** Open tasks in scope still waiting in « À trier ». */
  triage: number;
}

/** Today's arithmetic (`todayReason`) over one scope, so the chips and the Today tab agree. */
export function farScopeCounts(
  items: ReadonlyArray<{ tab: TabKey; task: Task }>,
  scope: FarScope,
  now: number,
): FarCounts {
  const out: FarCounts = { today: 0, overdue: 0, triage: 0 };
  for (const { tab, task } of items) {
    if (scope !== FAR_ALL && tab !== scope) continue;
    if (!isOpenTask(task)) continue;
    if (task.triage) { out.triage += 1; continue; }
    const reason = todayReason(task, now);
    if (reason) out.today += 1;
    if (reason === 'overdue') out.overdue += 1;
  }
  return out;
}

const NEXT_RANK: Record<TodayReason, number> = { overdue: 0, due: 1, doing: 2, high: 3 };

/**
 * The one task to do next in scope, for the far view to tick: the strongest of
 * Today (late, due, in progress, important; the soonest due first), else the
 * first plain open task in list order. Never a task waiting in triage (nobody
 * has said they want it), never one set aside (`someday`) or waiting on
 * someone, never a note. Null when nothing qualifies — the card is then absent.
 */
export function farNextTask(
  items: ReadonlyArray<{ tab: TabKey; task: Task }>,
  scope: FarScope,
  now: number,
): { tab: TabKey; task: Task } | null {
  let best: { tab: TabKey; task: Task; rank: number } | null = null;
  for (const { tab, task } of items) {
    if (scope !== FAR_ALL && tab !== scope) continue;
    if (!isOpenTask(task) || task.triage) continue;
    if (task.status === 'someday' || task.status === 'waiting') continue;
    const reason = todayReason(task, now);
    const rank = reason ? NEXT_RANK[reason] : 4;
    const better = !best
      || rank < best.rank
      || (rank === best.rank && (task.dueAt ?? Number.MAX_SAFE_INTEGER) < (best.task.dueAt ?? Number.MAX_SAFE_INTEGER));
    if (better) best = { tab, task, rank };
  }
  return best ? { tab: best.tab, task: best.task } : null;
}
