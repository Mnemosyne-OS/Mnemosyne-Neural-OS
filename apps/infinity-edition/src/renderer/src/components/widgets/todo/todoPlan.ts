// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoPlan — a batch of tasks lands in the backlog as ONE write, in order,
 * under the steps they were planned in.
 *
 * Two doors lead here and they hand over the same shape: the chat's
 * "tasks from this conversation" dialog (the human read the plan and pressed
 * Create) and the SDK bridge an external agent uses (`sdk.todo.add`, over the
 * MCP). Both are mutations of the same file, so both go through `mutateTodos`
 * and inherit its guards: nothing is written before the first read, a failed
 * write is reported and never rolled back.
 *
 * ## Why one write and not N `addTask`
 *
 * A plan of twelve tasks written as twelve saves is twelve chances for the disk
 * to disagree with the screen halfway through, and a half-imported plan is the
 * worst state: the person cannot tell which half. It is also twelve renders of
 * every consumer. `applyTaskPlan` is pure and computes the whole next file; the
 * store writes it once.
 *
 * ## Where the list is chosen
 *
 * The plan names its destination by KEY (a chip the human pressed) or by NAME
 * (an agent that read the list names). A name matches a list case-insensitively
 * on its displayed label; an unknown name is either created — when the caller
 * said so — or refused with the names that do exist, so the agent can pick one
 * instead of guessing again. 🚨 It never silently falls back to a default list:
 * "I filed them under Other" is the kind of success that costs an afternoon.
 *
 * @module widgets/todo/todoPlan
 */
import { mutateTodos } from './todoStore';
import { applyTaskPlan, type PlanDropped, type PlanError, type PlanOutcome, type TaskPlan } from './todoPlanCore';
import type { TabKey, Task } from './todoShared';

export * from './todoPlanCore';

export type ImportResult =
  | { ok: true; key: TabKey; label: string; added: number; created: boolean; dropped: PlanDropped; titles: string[] }
  | { ok: false; error: PlanError; lists: string[] };

/**
 * Applies the plan to the live store and writes it once.
 *
 * `WRITE_FAILED` covers both "the store has not read the file yet" and "the
 * disk refused": in both cases nothing was written, and the caller has a plan
 * it can show again rather than a half-filed backlog.
 */
export async function importTaskPlan(
  plan: TaskPlan,
  t: (key: string) => string,
): Promise<ImportResult> {
  let outcome: PlanOutcome | null = null;
  const wrote = await mutateTodos(data => {
    outcome = applyTaskPlan(data, plan, t);
    return outcome.ok ? outcome.data : data;
  });
  const o = outcome as PlanOutcome | null;
  if (!o) return { ok: false, error: 'WRITE_FAILED', lists: [] };
  if (!o.ok) return { ok: false, error: o.error, lists: o.lists };
  if (!wrote) return { ok: false, error: 'WRITE_FAILED', lists: [] };
  return { ok: true, key: o.key, label: o.label, added: o.added, created: o.created, dropped: o.dropped, titles: o.titles };
}

/**
 * Where a section header goes when a list is drawn: before the first task, and
 * wherever the group changes from the previous one. Tasks with no group under a
 * grouped one get no header of their own — they are simply "the rest".
 */
export function groupHeaderBefore(tasks: readonly Task[], index: number): string | null {
  const task = tasks[index];
  if (!task?.group) return null;
  const prev = index > 0 ? tasks[index - 1] : undefined;
  return prev?.group === task.group ? null : task.group;
}
