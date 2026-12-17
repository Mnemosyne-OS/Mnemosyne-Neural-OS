// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoExternal — the first pass over what an EXTERNAL caller sends to the
 * backlog door (`sdk.todo.add` / `sdk.todo.apply`), before it reaches the
 * pure appliers.
 *
 * Moved here from the app's `sdk-handlers-todo.ts` so the headless MCP daemon
 * runs the SAME gate the app runs: two copies of "what counts as a task line"
 * would drift, and the drift would only show on the machine of whoever closed
 * their laptop.
 *
 * It does NOT decide whether an op is possible — `applyTodoOps` is the one
 * judge of that. All this does is drop entries that are not shaped at all,
 * trim, cap, and COUNT what it cut.
 *
 * @module todo/todoExternal
 */

export const TODO_SCOPE = 'todo:write';
export const TODO_INTENT = 'TODO_WRITE';
export const TODO_READ_SCOPE = 'todo:read';
export const TODO_READ_INTENT = 'TODO_READ';
/** A plan is a list of lines; an agent that sends more is sending a document. */
export const TODO_MAX_TASKS = 200;
export const TODO_MAX_TASK_CHARS = 300;
export const TODO_MAX_GROUP_CHARS = 80;
/** A batch of changes is a handful; more than this is a migration. */
export const TODO_MAX_OPS = 100;
export const TODO_MAX_LIST_NAME = 80;

export interface CleanTask {
  text: string;
  group?: string;
  description?: string;
  /** `note` = context, not work (doc 170). Anything else is not a kind and is dropped. */
  kind?: 'note';
  status?: 'doing' | 'waiting' | 'someday';
  priority?: 'high' | 'low';
  /** Absolute paths only; `todoPlanCore.cleanPlan` is the judge, this only carries them. */
  attachments?: Array<{ path: string; kind?: 'file' | 'dir'; label?: string }>;
}

const STATUSES = new Set(['doing', 'waiting', 'someday']);
const PRIORITIES = new Set(['high', 'low']);

/**
 * The tasks as the door will carry them: strings or {text, group, description},
 * whitespace folded, empties dropped.
 *
 * 🚨 It does NOT cut the text or stop at the task cap any more. Both used to
 * happen here, BEFORE `cleanPlan`, which is the layer that counts: a 383-char
 * task reached it already at 300 and task 201 never reached it at all, so the
 * answer said nothing was lost (doc 96, verification pass 2026-09-28). The
 * caps live in `cleanPlan`, which counts what they cost. The bound kept here
 * is only against a payload that is not a plan (10x the cap).
 *
 * 🚨 `description` is carried: agents send it, the file has the field, and it
 * was dropped here without a word.
 */
export function cleanExternalTasks(raw: unknown): CleanTask[] {
  if (!Array.isArray(raw)) return [];
  const out: CleanTask[] = [];
  for (const item of raw) {
    let text = '';
    let group = '';
    let description = '';
    let extra: Omit<CleanTask, 'text' | 'group' | 'description'> = {};
    if (typeof item === 'string') text = item;
    else if (item && typeof item === 'object') {
      const r = item as Record<string, unknown>;
      text = typeof r.text === 'string' ? r.text : '';
      group = typeof r.group === 'string' ? r.group : typeof r.step === 'string' ? r.step : '';
      description = typeof r.description === 'string' ? r.description : '';
      const attachments = Array.isArray(r.attachments)
        ? (r.attachments as unknown[]).flatMap((a) => {
          if (typeof a === 'string') return [{ path: a }];
          if (!a || typeof a !== 'object') return [];
          const x = a as Record<string, unknown>;
          if (typeof x.path !== 'string') return [];
          return [{
            path: x.path,
            ...(x.kind === 'file' || x.kind === 'dir' ? { kind: x.kind as 'file' | 'dir' } : {}),
            ...(typeof x.label === 'string' ? { label: x.label } : {}),
          }];
        })
        : [];
      extra = {
        ...(r.kind === 'note' ? { kind: 'note' as const } : {}),
        ...(typeof r.status === 'string' && STATUSES.has(r.status) ? { status: r.status as CleanTask['status'] } : {}),
        ...(typeof r.priority === 'string' && PRIORITIES.has(r.priority) ? { priority: r.priority as CleanTask['priority'] } : {}),
        ...(attachments.length ? { attachments } : {}),
      };
    }
    text = text.trim().replace(/\s+/g, ' ');
    group = group.trim().replace(/\s+/g, ' ').slice(0, TODO_MAX_GROUP_CHARS);
    // A description keeps its line breaks: it is the long note, not a line.
    description = description.trim();
    if (!text) continue;
    out.push({ text, ...(group ? { group } : {}), ...(description ? { description } : {}), ...extra });
    if (out.length >= TODO_MAX_TASKS * 10) break;
  }
  return out;
}

/**
 * A first pass over the ops so a garbage payload never reaches the applier.
 *
 * 🚨 COUNTED, not just cut. This layer caps at the same number the pure
 * applier does, so the applier never sees the overflow and reported
 * `truncated: 0` for a batch of 150 - fifty changes vanished under an answer
 * that said nothing was cut. A truncation has to announce itself.
 */
export function cleanTodoOps(raw: unknown): { ops: Array<Record<string, unknown>>; overflow: number } {
  if (!Array.isArray(raw)) return { ops: [], overflow: 0 };
  const ops: Array<Record<string, unknown>> = [];
  let overflow = 0;
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r['op'] !== 'string' || !r['op']) continue;
    if (ops.length >= TODO_MAX_OPS) { overflow += 1; continue; }
    ops.push(r);
  }
  return { ops, overflow };
}

/** The read options exactly as the app's `sdk.todo.read` handler shapes them. */
export function cleanTodoReadOptions(p: Record<string, unknown>): { list?: string; includeDone: boolean; limit?: number; includePaths?: true } {
  const limit = typeof p['limit'] === 'number' && Number.isFinite(p['limit'])
    ? Math.max(1, Math.round(p['limit'] as number))
    : undefined;
  return {
    ...(typeof p['list'] === 'string' && p['list'].trim() ? { list: (p['list'] as string).trim() } : {}),
    includeDone: p['includeDone'] === true,
    ...(limit !== undefined ? { limit } : {}),
    ...(p['includePaths'] === true ? { includePaths: true as const } : {}),
  };
}

/** The add request exactly as the app's `sdk.todo.add` handler shapes it, or the refusal. */
export function cleanTodoAddRequest(p: Record<string, unknown>):
  | { ok: true; list?: string; createList: boolean; color?: string; tasks: CleanTask[] }
  | { ok: false; error: string } {
  const tasks = cleanExternalTasks(p['tasks']);
  if (tasks.length === 0) return { ok: false, error: 'EMPTY_PLAN: "tasks" must hold at least one non-empty line' };
  const list = typeof p['list'] === 'string' ? p['list'].trim().slice(0, TODO_MAX_LIST_NAME) : '';
  const createList = p['createList'] === true;
  const color = typeof p['color'] === 'string' && /^#[0-9a-fA-F]{6}$/.test(p['color']) ? p['color'] : undefined;
  return { ok: true, ...(list ? { list } : {}), createList, ...(color ? { color } : {}), tasks };
}
