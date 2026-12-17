// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoAssist — the two assistance rules of the backlog (doc 221): a cap on
 * open tasks that must be drained before it reopens, and a pick of what to do
 * now.
 *
 * Pure: every door that adds a task (the widget, voice, the chat dialog, the
 * agent bridge, the headless MCP path) asks {@link gateAdd} against the file it
 * is about to write, and writes {@link withCapAfterAdd} in the same save. The
 * lock is part of that save, never a second one.
 *
 * 🚨 A batch bigger than the room left is refused WHOLE. A plan that half-lands
 * is the state the plan door exists to avoid (todoPlanCore).
 *
 * ⚖️ Unticking and undo are NOT gated: they correct a gesture, they do not add
 * work, and refusing an undo traps the person (doc 221 §3).
 *
 * @module widgets/todo/todoAssist
 */
import {
  allTasks, isOpenTask, DEFAULT_ASSIST_CAP, DEFAULT_ASSIST_PICK,
  type TabKey, type Task, type TodoAssistCap, type TodoAssistPick, type TodoData,
} from './todoShared';

const DAY_MS = 86_400_000;

/** Where the cap stands. `off` = the rule is not switched on. */
export type CapPhase = 'off' | 'free' | 'grace' | 'locked';

export interface CapState {
  phase: CapPhase;
  /** Open tasks across every list, notes excluded. Measured, never estimated. */
  open: number;
  max: number;
  /** max + grace: the count at which the lock closes. */
  ceiling: number;
  unlockAt: number;
  /** Tasks that may still be added now. 0 when locked; Infinity when off. */
  room: number;
}

export function capOf(data: TodoData): TodoAssistCap {
  return data.assist?.cap ?? { ...DEFAULT_ASSIST_CAP };
}

export function pickOf(data: TodoData): TodoAssistPick {
  return data.assist?.pick ?? { ...DEFAULT_ASSIST_PICK };
}

/** Open things to do across every list. Notes are context, not work. */
export function countOpen(data: TodoData): number {
  let n = 0;
  for (const { task } of allTasks(data)) if (isOpenTask(task)) n += 1;
  return n;
}

export function capState(data: TodoData): CapState {
  const cap = capOf(data);
  const open = countOpen(data);
  const ceiling = cap.max + cap.grace;
  const base = { open, max: cap.max, ceiling, unlockAt: cap.unlockAt };
  if (!cap.on) return { ...base, phase: 'off', room: Infinity };
  const locked = open >= ceiling || (cap.locked === true && open > cap.unlockAt);
  if (locked) return { ...base, phase: 'locked', room: 0 };
  return { ...base, phase: open >= cap.max ? 'grace' : 'free', room: ceiling - open };
}

export type GateResult =
  | { ok: true; state: CapState }
  | { ok: false; error: 'CAP_REACHED'; state: CapState };

/** May `adding` open tasks go in, all of them? */
export function gateAdd(data: TodoData, adding: number): GateResult {
  const state = capState(data);
  if (adding <= 0 || state.phase === 'off') return { ok: true, state };
  if (adding > state.room) return { ok: false, error: 'CAP_REACHED', state };
  return { ok: true, state };
}

/**
 * The file after an accepted add, with the lock brought up to date: closed when
 * the add reached the ceiling, opened when it happened at or below `unlockAt`.
 * Identity kept when nothing changes, so a caller can tell a no-op.
 */
export function withCapAfterAdd(next: TodoData): TodoData {
  const cap = next.assist?.cap;
  if (!cap?.on) return next;
  const open = countOpen(next);
  const shouldLock = open >= cap.max + cap.grace;
  if (shouldLock === (cap.locked === true)) return next;
  const { locked: _old, ...rest } = cap;
  return { ...next, assist: { ...next.assist, cap: shouldLock ? { ...rest, locked: true } : rest } };
}

/**
 * Writes new cap settings (doc 221 §3).
 *
 * A real change RE-JUDGES the lock from the new numbers: locked iff the
 * backlog is at the new ceiling. Raising « alert at » from 10 to 50 at 13 open
 * must reopen adding; that is what the person meant by raising it. Switching
 * the rule on over a backlog already at the ceiling therefore locks at once,
 * and draining one task does not reopen it.
 *
 * A patch that changes nothing returns the file untouched, lock included.
 */
export function withCapSettings(data: TodoData, patch: Partial<Omit<TodoAssistCap, 'locked'>>): TodoData {
  const prev = capOf(data);
  const merged = { ...prev, ...patch };
  const max = Math.max(1, Math.round(merged.max));
  const grace = Math.max(0, Math.round(merged.grace));
  const unlockAt = Math.min(max - 1, Math.max(0, Math.round(merged.unlockAt)));
  const on = merged.on === true;
  if (data.assist?.cap && on === prev.on && max === prev.max && grace === prev.grace && unlockAt === prev.unlockAt) {
    return data;
  }
  const locked = on && countOpen(data) >= max + grace;
  const cap: TodoAssistCap = { on, max, grace, unlockAt, ...(locked ? { locked: true as const } : {}) };
  return { ...data, assist: { ...data.assist, cap } };
}

export function withPickSettings(data: TodoData, patch: Partial<TodoAssistPick>): TodoData {
  const prev = pickOf(data);
  const merged = { ...prev, ...patch };
  const pick: TodoAssistPick = {
    on: merged.on,
    mode: merged.mode === 'random' ? 'random' : 'smart',
    count: Math.min(3, Math.max(1, Math.round(merged.count))),
    horizonDays: Math.min(60, Math.max(1, Math.round(merged.horizonDays))),
  };
  return { ...data, assist: { ...data.assist, pick } };
}

/** Why a task was put forward — shown on the card. */
export type PickReason = 'overdue' | 'dueSoon' | 'old' | 'random' | 'none';

export interface PickedTask {
  tab: TabKey;
  task: Task;
  reason: PickReason;
  score: number;
}

/** Things a person could do right now: open, not a note, not waiting on anyone. */
export function isPickable(task: Task): boolean {
  return isOpenTask(task) && task.triage !== true && task.status !== 'waiting' && task.status !== 'someday';
}

/**
 * Score of one task. 🎭 ABSENT IS NOT ZERO: no `dueAt` or no `createdAt` adds
 * nothing, never a date made up to fill the line.
 */
export function scoreTask(task: Task, now: number, horizonDays: number): { score: number; reason: PickReason } {
  let score = 0;
  let reason: PickReason = 'none';
  if (typeof task.dueAt === 'number' && Number.isFinite(task.dueAt)) {
    const left = task.dueAt - now;
    if (left < 0) {
      score += 100 + 5 * Math.min(30, Math.floor(-left / DAY_MS));
      reason = 'overdue';
    } else if (left <= horizonDays * DAY_MS) {
      score += 40 + 40 * (1 - left / (horizonDays * DAY_MS));
      reason = 'dueSoon';
    }
  }
  if (typeof task.createdAt === 'number' && Number.isFinite(task.createdAt) && task.createdAt <= now) {
    const age = Math.min(30, (now - task.createdAt) / DAY_MS);
    score += (20 * age) / 30;
    if (reason === 'none' && age >= 7) reason = 'old';
  }
  if (task.priority === 'high') score += 15;
  if (task.priority === 'low') score -= 10;
  if (task.status === 'doing') score += 10;
  return { score, reason };
}

/**
 * Up to `count` tasks to do now. `skip` holds the ids the person set aside this
 * session. `rand` is injected so the random mode is testable.
 */
export function pickTasks(
  data: TodoData,
  now: number,
  rand: () => number = Math.random,
  skip: ReadonlySet<string> = new Set(),
): PickedTask[] {
  const rules = pickOf(data);
  const pool = allTasks(data).filter(({ task }) => isPickable(task) && !skip.has(task.id));
  if (pool.length === 0) return [];
  if (rules.mode === 'random') {
    const bag = [...pool];
    const out: PickedTask[] = [];
    while (out.length < rules.count && bag.length > 0) {
      const i = Math.min(bag.length - 1, Math.floor(rand() * bag.length));
      const [hit] = bag.splice(i, 1);
      if (hit) out.push({ ...hit, reason: 'random', score: 0 });
    }
    return out;
  }
  return pool
    .map(({ tab, task }) => ({ tab, task, ...scoreTask(task, now, rules.horizonDays) }))
    // Ties go to the older task: the one that waited longest.
    .sort((a, b) => b.score - a.score || (a.task.createdAt ?? Infinity) - (b.task.createdAt ?? Infinity))
    .slice(0, rules.count);
}
