// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cartridgeAgenda — a cartridge files appointments into the host calendar.
 *
 * Why a cartridge needs it: a follow-up kept inside a cartridge never rings.
 * The alarm engine lives on the canvas, so an appointment only rings when it
 * is in the host's Agenda (doc 124 §3.3, first caller the pro CRM cartridge,
 * mnemo-crm).
 *
 * Nothing is reimplemented. The request goes through `answerExternalAdd`, the
 * exact path the agent door (`sdk.agenda.add`, MCP) already takes: it waits for
 * the store's first read, validates each event with the file loader's own
 * reader, writes once, and shows the arrival card that names what landed. A
 * cartridge that writes into the human's week is announced like an agent is.
 *
 * Add-only on purpose. A cartridge cannot read, change or remove appointments
 * through this door: it can put a date in the calendar, and only the human
 * takes it out.
 *
 * @module hooks/pluginBridge/cartridgeAgenda
 */
import { answerExternalAdd } from '../../components/widgets/agenda/agendaBridge';
import type { PlannedEvent } from '../../components/widgets/agenda/agendaPlan';
import { withIpcTimeout } from '../../lib/ipcTimeout';

const AGENDA_ADD_LABEL = 'agenda.add';

export interface CartridgeAgendaResult {
  added: number;
  /** Events refused as unreadable (bad date, unknown cadence, bad lead time). */
  skipped: number;
  /** Events past the per-call cap, never looked at. */
  truncated: number;
}

/**
 * Applies one cartridge request. Throws a CODE on refusal, like every other
 * bridge action, so the cartridge's promise rejects with something it can
 * name ('EMPTY_PLAN', 'WRITE_FAILED', 'INVALID_PAYLOAD', 'TIMEOUT').
 */
export async function cartridgeAgendaAdd(pluginId: string, payload: unknown): Promise<CartridgeAgendaResult> {
  const events = (payload as { events?: unknown } | null | undefined)?.events;
  if (!Array.isArray(events)) throw new Error('INVALID_PAYLOAD');
  // Rule 9: a store that never finishes its first read must not hold the
  // cartridge's promise forever. A late write still lands and still shows its
  // arrival card; the cartridge is only told it could not wait for it.
  const res = await withIpcTimeout(
    answerExternalAdd({
      requestId: `cartridge:${pluginId}:${Date.now()}`,
      events: events as PlannedEvent[],
      source: pluginId,
    }),
    AGENDA_ADD_LABEL,
  ).catch((err: unknown) => {
    if (err instanceof Error && err.message === `${AGENDA_ADD_LABEL} timed out`) {
      console.warn(`[cartridgeAgenda] ${pluginId}: the agenda did not answer in time`);
      throw new Error('TIMEOUT');
    }
    throw err;
  });
  if (!res.ok) throw new Error(res.error ?? 'WRITE_FAILED');
  return { added: res.added ?? 0, skipped: res.skipped ?? 0, truncated: res.truncated ?? 0 };
}
