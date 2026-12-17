// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoStage — "stage clear": the moment the last open task of a list falls.
 *
 * The per-task cheer says "one down". This says "the LIST is done", which is a
 * different moment and, for anyone who ever fed a coin into a cabinet, the one
 * that matters. It is decided here, purely, from the file BEFORE the write —
 * because the answer changes what the same mutation records (the `cleared`
 * count) and what the cheer carries.
 *
 * ⚖️ A list of ONE task is not a stage: ticking it would clear it every time,
 * and a fanfare on every tick is no fanfare. Two tasks is the floor.
 *
 * 🎭 Archived tasks are not in the list and do not count either way: clearing is
 * about the tasks on the board, not about history.
 *
 * @module widgets/todo/todoStage
 */
import { isNote, listOf, type TabKey, type TodoData, type TodoStats } from './todoShared';

/** Fewest tasks a list needs for its completion to be a stage clear. */
export const STAGE_MIN_TASKS = 2;

export interface StageVerdict {
  /** Completing `taskId` now leaves the list with no open task. */
  cleared: boolean;
  /** How many tasks the list holds (done ones included). */
  total: number;
}

/**
 * Whether completing `taskId` clears its list.
 *
 * @param data - The file BEFORE the completion is applied.
 */
export function stageClearAfter(data: TodoData, tab: TabKey, taskId: string): StageVerdict {
  // Notes are not stages: a list of one task and four notes is a list of one.
  const list = listOf(data, tab).filter(t => !isNote(t));
  const total = list.length;
  if (total < STAGE_MIN_TASKS) return { cleared: false, total };
  const target = list.find(t => t.id === taskId);
  // Re-completing a task that is already done clears nothing new.
  if (!target || target.completed) return { cleared: false, total };
  const othersOpen = list.some(t => t.id !== taskId && !t.completed);
  return { cleared: !othersOpen, total };
}

/** One more list brought to zero. */
export function recordClear(stats: TodoStats): TodoStats {
  return { ...stats, cleared: (stats.cleared ?? 0) + 1 };
}
