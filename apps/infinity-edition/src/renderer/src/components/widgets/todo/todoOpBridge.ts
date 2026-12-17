// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoOpBridge — the renderer's half of "an agent CHANGES the backlog".
 *
 * `todoBridge` answers "file these new tasks". This answers the other door:
 * read the backlog back, edit, check off, move, tidy away, delete, and the
 * lists themselves.
 *
 * Same reason for existing as its sibling: while a window is open the store is
 * the file's only writer, so main cannot touch the file without racing it. It
 * sends the ops here, this applies them through `mutateTodos` as ONE write, and
 * answers on the second channel.
 *
 * 🚨 A request that arrives before the store has read the file WAITS for the
 * read. The first agent call after boot is exactly when the store may still be
 * idle, and `mutateTodos` refuses to write before the first load — so without
 * this the first call of every session would answer WRITE_FAILED.
 *
 * 🚨 IT ALSO ANSWERS `todo:externalReload`. Main writes the file directly when
 * no window is open; if one appears mid-write, its store is holding the version
 * from before. That message is main saying "you are behind" — see
 * `main/widgets/headlessWidgetFile`.
 *
 * @module widgets/todo/todoOpBridge
 */
import { useEffect } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { loadTodos, mutateTodos, readTodos, readTodoState, refusalForStore, reloadTodos } from './todoStore';
// 🪤 TYPE-ONLY here, and the values are pulled with `import()` below. The
// bridge is mounted on the canvas layer, which is in the first paint of every
// window, so a static import would put the whole ops-and-snapshot arithmetic
// into the boot bundle for a door that most sessions never knock on
// (`bootImportsDrift.test.ts`). The 15s the host waits is a very long time for
// a dynamic import of two pure modules.
import type { TodoOp, TodoOpsOutcome } from './todoOps';
import type { SnapshotOptions } from './todoSnapshot';
import { changeArrivalFrom } from './todoArrival';
import { announceArrival } from './todoArrivalStore';

interface ExternalOpRequest {
  requestId: string;
  /** Present = this is a READ, and `ops` is absent. */
  read?: SnapshotOptions;
  ops?: TodoOp[];
  source?: string;
  sourceName?: string;
}

/** Makes sure the store holds the file before anything is read or written. */
async function ensureLoaded(): Promise<void> {
  const status = readTodoState().status;
  if (status === 'idle' || status === 'loading') await loadTodos();
}

/**
 * Applies one external request and returns the answer to send back.
 * Separate from the hook so a test can drive it without React.
 */
export async function answerExternalOp(
  req: ExternalOpRequest,
  t: (key: string) => string,
): Promise<Record<string, unknown>> {
  await ensureLoaded();

  if (req.read) {
    // A read of a store that could not load its file must not answer with the
    // empty backlog: "you have no tasks" and "I could not look" are different
    // sentences, and only one of them is a reason to stop asking. Checked
    // BEFORE the import, so a broken file does not also pay for a chunk.
    const state = readTodoState();
    if (state.status !== 'ready') {
      return { requestId: req.requestId, ok: false, error: `FILE_${state.status.toUpperCase()}` };
    }
    const { todoSnapshot } = await import('./todoSnapshot');
    return { requestId: req.requestId, ok: true, view: todoSnapshot(readTodos(), t, req.read) };
  }

  const ops = Array.isArray(req.ops) ? req.ops : [];
  if (ops.length === 0) {
    return { requestId: req.requestId, ok: false, error: 'EMPTY_PLAN' };
  }

  const { applyTodoOps, appliedCount } = await import('./todoOps');
  let outcome: TodoOpsOutcome | null = null;
  const wrote = await mutateTodos(data => {
    outcome = applyTodoOps(data, ops, t);
    // `mutateTodos` writes only when the value actually changed, and a batch
    // where every op was refused returns the SAME object — so a batch of six
    // stale ids costs no write at all.
    return outcome.data;
  });
  const o = outcome as TodoOpsOutcome | null;
  if (!o) {
    // The mutator never ran: the store has not read the file. Nothing was even
    // looked at, so there is no per-op verdict to report — and the refusal
    // names the file's state, not a write that never happened.
    return { requestId: req.requestId, ok: false, error: refusalForStore() };
  }

  const applied = appliedCount(o.results);
  if (applied > 0 && !wrote) {
    // Ops that should have changed something, and no write: the disk refused.
    // Reporting them as applied would be the store telling the agent it did
    // something the file does not know about.
    return { requestId: req.requestId, ok: false, error: 'WRITE_FAILED', results: o.results };
  }

  console.info(`[TODO-OPS] ${req.source ?? 'unknown'} applied ${applied}/${o.results.length} change(s)`
    + (o.truncated > 0 ? ` — ${o.truncated} past the cap were not looked at` : ''));

  // A change nobody is told about is indistinguishable from no change, and
  // this one can happen while the To-do window is closed. `changeArrivalFrom`
  // is what refuses to announce a batch that changed nothing.
  announceArrival(() => changeArrivalFrom(
    { source: req.source ?? '', ...(req.sourceName ? { sourceName: req.sourceName } : {}) },
    o.results,
    Date.now(),
  ));

  return {
    requestId: req.requestId,
    ok: true,
    results: o.results,
    applied,
    truncated: o.truncated,
    lists: o.lists,
  };
}

/** Listens for main's op requests, and for "you are behind", for the life of
 *  the canvas. */
export function useTodoOpBridge(): void {
  const { t } = useI18n();
  useEffect(() => {
    const api = window.mnemo?.todo;
    if (!api?.onExternalOp) return;
    const unsubOp = api.onExternalOp((raw) => {
      const req = raw as ExternalOpRequest;
      if (!req || typeof req.requestId !== 'string') return;
      void answerExternalOp(req, t).then(
        res => api.externalOpDone(res),
        err => {
          console.error('[TODO-OPS] answer failed:', err);
          api.externalOpDone({ requestId: req.requestId, ok: false, error: 'WRITE_FAILED' });
        },
      );
    });
    const unsubReload = api.onExternalReload?.(() => {
      console.warn('[TODO-OPS] main wrote the file while this window was starting — re-reading');
      void reloadTodos();
    });
    return () => {
      unsubOp();
      unsubReload?.();
    };
  }, [t]);
}
