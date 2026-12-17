// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * headless/todo — filing, changing and reading the backlog with NO WINDOW
 * OPEN, against a root the caller has already resolved.
 *
 * "It would already be nice to be able to put things down even when the app is
 * closed" — and it is the whole point: an agent door that only worked while the
 * human was looking at the app worked exactly when they could have typed it
 * themselves.
 *
 * It runs the SAME pure arithmetic the renderer runs (`todoPlanCore`,
 * `todoOps`, `todoSnapshot`), so a task filed with the app shut is
 * byte-indistinguishable from one filed with it open. Nothing is reimplemented
 * here; if the two ever disagreed, the disagreement would only show up on the
 * machine of whoever closed their laptop.
 *
 * 🚨 CALLERS MUST CHECK FOR A WINDOW FIRST. With a window, the renderer's store
 * is the file's only writer and the bridge is the path. This module is the
 * branch taken when there is nobody to ask. `widgetFile` explains why that is
 * safe. The app's wrapper passes `afterWrite` to tell a window that appeared
 * mid-write to re-read; the daemon has no window to tell and passes nothing.
 *
 * The one thing it cannot do is speak the human's language for a list name, so
 * `builtinListT` stands in for `t()` — a table of the three original lists,
 * drift-tested against the locale files by the app.
 *
 * @module headless/todo
 */
import { applyTaskPlan, type PlanTarget, type PlannedTask } from '../todo/todoPlanCore';
import { applyTodoOps, appliedCount, type TodoOp, type TodoOpResult } from '../todo/todoOps';
import { todoSnapshot, type SnapshotOptions, type TodoSnapshotView } from '../todo/todoSnapshot';
import { emptyTodoData, normalizeTodoData, type TodoData } from '../todo/todoShared';
import { builtinListT } from '../todo/builtinListNames';
import { headlessErrorCode, readWidgetFile, writeWidgetFile, TODO_FILE } from './widgetFile';

function read(root: string | null): { ok: true; path: string; data: TodoData } | { ok: false; error: string } {
  const res = readWidgetFile<TodoData>(root, TODO_FILE, raw => normalizeTodoData(raw, Date.now()), emptyTodoData);
  if (!res.ok) return { ok: false, error: headlessErrorCode(res.error) };
  return { ok: true, path: res.path, data: res.data };
}

/**
 * Writes, then runs the caller's after-write hook.
 *
 * Order matters: the hook runs AFTER the bytes are down, because a window
 * that appeared is only a problem once there is something on disk for its
 * store to be behind on.
 */
function write(path: string, data: TodoData, afterWrite?: () => void): boolean {
  const wrote = writeWidgetFile(path, data);
  if (wrote && afterWrite) afterWrite();
  return wrote;
}

export interface HeadlessAddRequest {
  list?: string;
  createList?: boolean;
  color?: string;
  tasks: PlannedTask[];
  /** The caller's appId: written as the tasks' origin (doc 170 §4). */
  source?: string;
  /** The name the caller's manifest declared, when the host knows it. */
  sourceName?: string;
}

export interface HeadlessAddResult {
  ok: boolean;
  error?: string;
  lists?: string[];
  listKey?: string;
  listLabel?: string;
  added?: number;
  created?: boolean;
  dropped?: { empty: number; overflow: number; clipped?: number };
}

/** The list a plan with no name goes to — the same default the renderer uses. */
const DEFAULT_LIST = 'wip';

/** Files a plan straight into the file. Mirrors the renderer's `answerExternalAdd`. */
export function headlessTodoAdd(
  root: string | null,
  req: HeadlessAddRequest,
  lang: string,
  afterWrite?: () => void,
): HeadlessAddResult {
  const t = builtinListT(lang);
  const current = read(root);
  if (!current.ok) return { ok: false, error: current.error };

  const name = (req.list ?? '').trim();
  const target: PlanTarget = name
    ? { kind: 'name', name, create: req.createList === true, ...(req.color ? { color: req.color } : {}) }
    : { kind: 'key', key: DEFAULT_LIST };

  // An external caller's tasks wait in « À trier » with their origin, exactly
  // as the window path files them (todoBridge.answerExternalAdd).
  const outcome = applyTaskPlan(current.data, {
    target,
    tasks: req.tasks ?? [],
    origin: { by: 'agent', ...(req.sourceName ? { name: req.sourceName } : {}), ...(req.source ? { source: req.source } : {}) },
    triage: true,
  }, t);
  if (!outcome.ok) return { ok: false, error: outcome.error, lists: outcome.lists };

  if (!write(current.path, outcome.data, afterWrite)) return { ok: false, error: 'WRITE_FAILED' };
  const lost = outcome.dropped.empty + outcome.dropped.overflow + (outcome.dropped.clipped ?? 0);
  return {
    ok: true,
    listKey: outcome.key,
    listLabel: outcome.label,
    added: outcome.added,
    created: outcome.created,
    ...(lost > 0 ? { dropped: outcome.dropped } : {}),
  };
}

export interface HeadlessOpsResult {
  ok: boolean;
  error?: string;
  results?: TodoOpResult[];
  applied?: number;
  truncated?: number;
  lists?: string[];
}

/**
 * Applies a batch of changes.
 *
 * A batch where NOTHING applied is not written and does not claim to be: the
 * answer carries every per-op refusal, and `ok` still reflects that the call
 * itself was served. A `false` here would say "the backlog is unreachable",
 * which is a different thing to fix.
 */
export function headlessTodoOps(
  root: string | null,
  ops: readonly TodoOp[],
  lang: string,
  afterWrite?: () => void,
): HeadlessOpsResult {
  const t = builtinListT(lang);
  const current = read(root);
  if (!current.ok) return { ok: false, error: current.error };

  const outcome = applyTodoOps(current.data, ops, t);
  const applied = appliedCount(outcome.results);
  if (applied > 0 && !write(current.path, outcome.data, afterWrite)) {
    return { ok: false, error: 'WRITE_FAILED' };
  }
  return {
    ok: true,
    results: outcome.results,
    applied,
    truncated: outcome.truncated,
    lists: outcome.lists,
  };
}

export interface HeadlessReadResult {
  ok: boolean;
  error?: string;
  view?: TodoSnapshotView;
}

export function headlessTodoRead(root: string | null, opts: SnapshotOptions, lang: string): HeadlessReadResult {
  const current = read(root);
  if (!current.ok) return { ok: false, error: current.error };
  return { ok: true, view: todoSnapshot(current.data, builtinListT(lang), opts) };
}
