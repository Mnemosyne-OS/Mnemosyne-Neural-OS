// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaOpBridge — the renderer's half of "an agent CHANGES or REMOVES an
 * appointment". Mirrors `widgets/todo/todoOpBridge`.
 *
 * While a window is open the store is the calendar file's only writer, so main
 * sends the ops here, this applies them as ONE write, and answers on the second
 * channel. It also answers `agenda:externalReload` — main's way of saying "I
 * wrote that file while you were starting up, you are behind".
 *
 * 🚨 A REMOVAL LEAVES A CARD ON THE SHELL. The calendar has no archive, so an
 * appointment an agent removes is gone; if nothing on screen moved, the only
 * trace would be a console line the human never reads. The notice rides the
 * To-do arrival stack rather than growing a second column of cards.
 *
 * @module widgets/agenda/agendaOpBridge
 */
import { useEffect } from 'react';
import { loadAgenda, mutateAgenda, readAgenda, readAgendaState, reloadAgenda } from './agendaStore';
// Type-only, values pulled with `import()` below — see the note in
// widgets/todo/todoOpBridge: this hook is in the first paint of every window.
import type { AgendaOp, AgendaOpsOutcome } from './agendaOps';
import type { AgendaSnapshotOptions } from './agendaSnapshot';
import { changeArrivalFrom } from '../todo/todoArrival';
import { announceArrival } from '../todo/todoArrivalStore';

interface ExternalOpRequest {
  requestId: string;
  read?: AgendaSnapshotOptions;
  ops?: AgendaOp[];
  source?: string;
  sourceName?: string;
}

async function ensureLoaded(): Promise<void> {
  const status = readAgendaState().status;
  if (status === 'idle' || status === 'loading') await loadAgenda();
}

/** Applies one external request and returns the answer. Driveable without React. */
export async function answerExternalOp(req: ExternalOpRequest): Promise<Record<string, unknown>> {
  await ensureLoaded();

  if (req.read) {
    // "You have no appointments" and "I could not read the calendar" are
    // different sentences, and only one of them means stop asking.
    const state = readAgendaState();
    if (state.status !== 'ready') {
      return { requestId: req.requestId, ok: false, error: `FILE_${state.status.toUpperCase()}` };
    }
    const { agendaSnapshot } = await import('./agendaSnapshot');
    return { requestId: req.requestId, ok: true, view: agendaSnapshot(readAgenda(), Date.now(), req.read) };
  }

  const ops = Array.isArray(req.ops) ? req.ops : [];
  if (ops.length === 0) return { requestId: req.requestId, ok: false, error: 'EMPTY_PLAN' };

  const { applyAgendaOps, appliedCount } = await import('./agendaOps');
  let outcome: AgendaOpsOutcome | null = null;
  const wrote = await mutateAgenda(data => {
    outcome = applyAgendaOps(data, ops);
    return outcome.data;
  });
  const o = outcome as AgendaOpsOutcome | null;
  if (!o) return { requestId: req.requestId, ok: false, error: 'WRITE_FAILED' };

  const applied = appliedCount(o.results);
  if (applied > 0 && !wrote) {
    return { requestId: req.requestId, ok: false, error: 'WRITE_FAILED', results: o.results };
  }

  console.info(`[AGENDA-OPS] ${req.source ?? 'unknown'} applied ${applied}/${o.results.length} change(s)`
    + (o.truncated > 0 ? ` — ${o.truncated} past the cap were not looked at` : ''));

  // 🚨 The card names the appointments, so the results have to arrive with
  // their titles on them. `agendaOps` calls that field `title` and `todoOps`
  // calls it `subject`; the notice knows one name, and the mapping belongs
  // here rather than in the model, which must not learn two vocabularies.
  announceArrival(() => changeArrivalFrom(
    { source: req.source ?? '', ...(req.sourceName ? { sourceName: req.sourceName } : {}) },
    o.results.map(r => ({
      op: r.op,
      ok: r.ok,
      ...(r.title ? { subject: r.title } : {}),
      ...(typeof r.startAt === 'number' ? { at: r.startAt } : {}),
      ...(r.allDay ? { allDay: true } : {}),
    })),
    Date.now(),
    'agenda',
  ));

  return {
    requestId: req.requestId,
    ok: true,
    results: o.results,
    applied,
    truncated: o.truncated,
  };
}

/** Listens for the life of the canvas. */
export function useAgendaOpBridge(): void {
  useEffect(() => {
    const api = window.mnemo?.agenda;
    if (!api?.onExternalOp) return;
    const unsubOp = api.onExternalOp((raw) => {
      const req = raw as ExternalOpRequest;
      if (!req || typeof req.requestId !== 'string') return;
      void answerExternalOp(req).then(
        res => api.externalOpDone(res),
        err => {
          console.error('[AGENDA-OPS] answer failed:', err);
          api.externalOpDone({ requestId: req.requestId, ok: false, error: 'WRITE_FAILED' });
        },
      );
    });
    const unsubReload = api.onExternalReload?.(() => {
      console.warn('[AGENDA-OPS] main wrote the file while this window was starting — re-reading');
      void reloadAgenda();
    });
    return () => {
      unsubOp();
      unsubReload?.();
    };
  }, []);
}
