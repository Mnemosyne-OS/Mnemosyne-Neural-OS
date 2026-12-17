// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaBridge — the renderer's half of "an agent files appointments into
 * the calendar." Mirrors widgets/todo/todoBridge.ts.
 *
 * Main cannot write `agenda_widget.json` without racing the store that owns
 * it (see main/ipc/agendaBridgeHandlers). So main sends the plan here, this
 * hook applies it through `importAgendaPlan`, and answers on the second
 * channel. Mounted ONCE, canvas-wide (AgendaCanvasBridge) — a bridge that
 * only answered while the Agenda window was open would tell an agent "no
 * answer" about a calendar that is right there.
 *
 * 🚨 A request that arrives before the store has read the file WAITS for the
 * read (loadAgenda is idempotent) instead of failing.
 *
 * @module widgets/agenda/agendaBridge
 */
import { useEffect } from 'react';
import { loadAgenda, readAgendaState } from './agendaStore';
import { importAgendaPlan, MAX_PLAN_EVENTS, type PlannedEvent } from './agendaPlan';
import { filedAgendaArrivalFrom } from '../todo/todoArrival';
import { announceArrival } from '../todo/todoArrivalStore';

interface ExternalAddRequest {
  requestId: string;
  events: PlannedEvent[];
  source: string;
  sourceName?: string;
}

/**
 * Applies one external request and returns the answer to send back.
 * Separate from the hook so a test can drive it without React.
 */
export async function answerExternalAdd(
  req: ExternalAddRequest,
): Promise<Parameters<typeof window.mnemo.agenda.externalAddDone>[0]> {
  if (readAgendaState().status === 'idle' || readAgendaState().status === 'loading') {
    await loadAgenda();
  }
  const result = await importAgendaPlan({ events: req.events ?? [] });
  // What did NOT land is said out loud, even on the happy path: an agent that
  // sent sixty events and reads `added: 50` is being told a true number about
  // a request that was silently cut ([[truncation-must-announce-itself]]).
  // Both counts travel in the ANSWER, not only in this log (sweep G3): the
  // log is read by nobody at the other end of the RPC, the answer is.
  const lost = result.skipped > 0 || result.truncated > 0
    ? ` (${result.skipped} refused, ${result.truncated} over the ${MAX_PLAN_EVENTS}-event cap)`
    : '';
  const { skipped, truncated } = result;
  if (result.ok) {
    console.info(`[AGENDA-BRIDGE] ${req.source} filed ${result.added} event(s)${lost}`);
    // 🚨 An appointment that appears in the human's week with nothing on screen
    // moving is indistinguishable from no write at all. The CHANGE door has
    // announced itself since it existed (agendaOpBridge); this one never did,
    // so an agent could fill a Tuesday in silence.
    // 🚨 Through `announceArrival`: the events are ALREADY on disk here, and
    // this same promise is what answers the agent. A card that threw would have
    // said WRITE_FAILED for a write that succeeded.
    announceArrival(() => filedAgendaArrivalFrom(
      { source: req.source ?? '', ...(req.sourceName ? { sourceName: req.sourceName } : {}) },
      result.filed,
      Date.now(),
    ));
    return { requestId: req.requestId, ok: true, added: result.added, skipped, truncated };
  }
  console.warn(`[AGENDA-BRIDGE] ${req.source} refused: ${result.error}${lost}`);
  return { requestId: req.requestId, ok: false, error: result.error, skipped, truncated };
}

/** Listens for main's requests for the life of the canvas. */
export function useAgendaExternalBridge(): void {
  useEffect(() => {
    const api = window.mnemo?.agenda;
    if (!api?.onExternalAdd) return;
    const unsub = api.onExternalAdd((raw) => {
      const req = raw as ExternalAddRequest;
      if (!req || typeof req.requestId !== 'string') return;
      void answerExternalAdd(req).then(
        res => api.externalAddDone(res),
        err => {
          console.error('[AGENDA-BRIDGE] answer failed:', err);
          api.externalAddDone({ requestId: req.requestId, ok: false, error: 'WRITE_FAILED' });
        },
      );
    });
    return unsub;
  }, []);
}
