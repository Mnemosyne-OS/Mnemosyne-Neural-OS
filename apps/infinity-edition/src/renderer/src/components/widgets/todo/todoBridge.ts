// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoBridge — the renderer's half of "an agent files tasks into the backlog".
 *
 * Main cannot write `todo_widget.json` without racing the store that owns it
 * (see main/ipc/todoBridgeHandlers). So main sends the plan here, this hook
 * applies it through the same `importTaskPlan` the chat dialog uses, and
 * answers on the second channel. Mounted ONCE, on the canvas layer, next to the
 * alarm engine — a bridge that only answered while the To-do window was open
 * would tell an agent "no answer" about a backlog that is right there.
 *
 * 🚨 A request that arrives before the store has read the file WAITS for the
 * read (loadTodos is idempotent) instead of failing: the first agent call after
 * boot is exactly when the store may still be idle.
 *
 * The answer is the store's verdict, untouched — including the list names on
 * `LIST_NOT_FOUND`, so the agent picks instead of guessing.
 *
 * @module widgets/todo/todoBridge
 */
import { useEffect } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { loadTodos, readTodoState, refusalForStore } from './todoStore';
import { importTaskPlan, type PlanTarget } from './todoPlan';
import { arrivalFrom } from './todoArrival';
import { announceArrival } from './todoArrivalStore';
import type { CleanTask } from '@mnemosyne-workspace/widget-docs/todo/todoExternal';

interface ExternalAddRequest {
  requestId: string;
  list?: string;
  createList?: boolean;
  color?: string;
  tasks: CleanTask[];
  /** The registered `appId` of whoever asked. */
  source: string;
  /** The name that app declared, when the host's registry had one. */
  sourceName?: string;
}

/** The list a plan with no name goes to: the first original, which always exists. */
export const DEFAULT_EXTERNAL_LIST = 'wip';

/** Turns the wire request into a plan target — exported for the tests. */
export function externalTarget(req: Pick<ExternalAddRequest, 'list' | 'createList' | 'color'>): PlanTarget {
  const name = (req.list ?? '').trim();
  if (!name) return { kind: 'key', key: DEFAULT_EXTERNAL_LIST };
  return { kind: 'name', name, create: req.createList === true, ...(req.color ? { color: req.color } : {}) };
}

/**
 * Applies one external request and returns the answer to send back.
 * Separate from the hook so a test can drive it without React.
 */
export async function answerExternalAdd(
  req: ExternalAddRequest,
  t: (key: string) => string,
): Promise<Parameters<typeof window.mnemo.todo.externalAddDone>[0]> {
  if (readTodoState().status === 'idle' || readTodoState().status === 'loading') {
    await loadTodos();
  }
  // 🚨 What an agent files waits in « À trier » until the human looks at it,
  // with who filed it (doc 170 §4): the first real backlog was 101 plan steps
  // nobody had ever accepted, in lists nobody could tell apart.
  const result = await importTaskPlan({
    target: externalTarget(req),
    tasks: req.tasks ?? [],
    origin: { by: 'agent', ...(req.sourceName ? { name: req.sourceName } : {}), source: req.source },
    triage: true,
  }, t);
  if (result.ok) {
    // What the plan lost is SAID, to the log and to the agent: `added` alone
    // let a caller infer a cut, and an inference is not a message (the agenda
    // door's G3 lesson).
    const clipped = result.dropped.clipped ?? 0;
    const lost = result.dropped.empty + result.dropped.overflow + clipped;
    const dropped = lost > 0 ? { dropped: result.dropped } : {};
    console.info(`[TODO-BRIDGE] ${req.source} filed ${result.added} task(s) into "${result.label}"${result.created ? ' (created)' : ''}`
      + (lost > 0 ? ` — ${result.dropped.empty} empty line(s) and ${result.dropped.overflow} past the cap left out, ${clipped} shortened` : ''));
    // A console line is not a channel: until this card, an agent could fill a
    // list while the To-do window was closed and nothing on screen moved.
    // `arrivalFrom` is what refuses to announce a non-event (added 0, no list).
    announceArrival(() => arrivalFrom(
      { source: req.source, ...(req.sourceName ? { sourceName: req.sourceName } : {}) },
      { ok: true, listKey: result.key, listLabel: result.label, added: result.added, created: result.created, titles: result.titles },
      Date.now(),
    ));
    return { requestId: req.requestId, ok: true, listKey: result.key, listLabel: result.label, added: result.added, created: result.created, ...dropped };
  }
  // `importTaskPlan` says WRITE_FAILED for a store that never read its file
  // too; the agent is told which of the two it was.
  const error = result.error === 'WRITE_FAILED' ? refusalForStore() : result.error;
  console.warn(`[TODO-BRIDGE] ${req.source} refused: ${error}`);
  return { requestId: req.requestId, ok: false, error, lists: result.lists };
}

/** Listens for main's requests for the life of the canvas. */
export function useTodoExternalBridge(): void {
  const { t } = useI18n();
  useEffect(() => {
    const api = window.mnemo?.todo;
    if (!api?.onExternalAdd) return;
    const unsub = api.onExternalAdd((raw) => {
      const req = raw as ExternalAddRequest;
      if (!req || typeof req.requestId !== 'string') return;
      void answerExternalAdd(req, t).then(
        res => api.externalAddDone(res),
        err => {
          console.error('[TODO-BRIDGE] answer failed:', err);
          api.externalAddDone({ requestId: req.requestId, ok: false, error: 'WRITE_FAILED' });
        },
      );
    });
    return unsub;
  }, [t]);
}
