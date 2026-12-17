// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaPlan — a batch of appointments lands in the calendar as ONE write.
 *
 * The door an external agent (Claude Code over the MCP, a cartridge) uses —
 * `sdk.agenda.add` — hands events here in the same shape a future in-chat
 * "add this to my calendar" dialog would. Both are mutations of the same
 * file, so both go through `mutateAgenda` and inherit its guards: nothing is
 * written before the first read, a failed write is reported and never
 * rolled back. Mirrors widgets/todo/todoPlan.ts.
 *
 * Validation is NOT reimplemented here: each candidate event is built as a
 * raw record and handed to `normalizeEvent` (agendaShared) — the exact same
 * reader the file loader itself uses — so an agent's plan can never sneak in
 * something a hand-edited file would have been refused for (an inverted
 * date span, an oversized title, a garbage recurrence kind).
 *
 * @module widgets/agenda/agendaPlan
 */
import { mutateAgenda } from './agendaStore';
import { applyAgendaPlan, type PlanError, type PlanOutcome, type AgendaPlan } from './agendaPlanCore';

export * from './agendaPlanCore';

export type ImportResult =
  | {
      ok: true; added: number; skipped: number; truncated: number;
      /**
       * What landed, named — forwarded from `applyAgendaPlan` so the shell can
       * tell the human WHICH appointments an agent put in their week.
       *
       * 🚨 Forwarding is the whole job of this line, and forgetting it cost a
       * bug that never reached a test: the caller read `result.filed` from an
       * object that did not carry it, and the arrival notice threw — inside a
       * bridge, which answers the agent WRITE_FAILED for a write that had just
       * SUCCEEDED. The card would have been the least of it.
       */
      filed: { title: string; startAt: number; allDay?: boolean }[];
    }
  | { ok: false; error: PlanError; skipped: number; truncated: number };

/**
 * Applies the plan to the live store and writes it once.
 *
 * `WRITE_FAILED` covers both "the store has not read the file yet" and "the
 * disk refused": in both cases nothing was written.
 */
export async function importAgendaPlan(plan: AgendaPlan): Promise<ImportResult> {
  let outcome: PlanOutcome | null = null;
  const wrote = await mutateAgenda(data => {
    outcome = applyAgendaPlan(data, plan);
    return outcome.ok ? outcome.data : data;
  });
  const o = outcome as PlanOutcome | null;
  // The mutator never ran (the store has not read the file yet), so nothing
  // was even LOOKED at — reporting 0 skipped is the only honest count here.
  if (!o) return { ok: false, error: 'WRITE_FAILED', skipped: 0, truncated: 0 };
  if (!o.ok) return { ok: false, error: o.error, skipped: o.skipped, truncated: o.truncated };
  if (!wrote) return { ok: false, error: 'WRITE_FAILED', skipped: o.skipped, truncated: o.truncated };
  return { ok: true, added: o.added, skipped: o.skipped, truncated: o.truncated, filed: o.filed };
}
