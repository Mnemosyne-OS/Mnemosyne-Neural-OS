// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaDateInput — the two conversions every `<input type="datetime-local">`
 * in this widget needs: epoch ms in, the input's local-time string out, and
 * back. No timezone math here on purpose — `datetime-local` carries no zone,
 * the browser reads/writes it as the machine's local wall clock, and that is
 * exactly the frame agendaRecurrence's calendar walk already uses.
 *
 * @module widgets/agenda/agendaDateInput
 */

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Epoch ms → the string a `datetime-local` input's `value` expects. */
export function toLocalInputValue(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A `datetime-local` input's value → epoch ms, or null when unreadable
 *  (empty string, or a browser that rejected the format). */
export function fromLocalInputValue(value: string): number | null {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/** A sensible default for a fresh "new appointment": now, rounded up to the
 *  next 5 minutes, half an hour out — so the picker never opens on a moment
 *  that has already passed. */
export function defaultStartValue(now: number = Date.now()): string {
  const rounded = Math.ceil((now + 30 * 60_000) / (5 * 60_000)) * (5 * 60_000);
  return toLocalInputValue(rounded);
}

/** `YYYY-MM-DD` and nothing else — the one ISO form the spec reads as UTC. */
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * A date from an EXTERNAL caller (the agent door: an ISO 8601 string with or
 * without an offset, or an epoch number already) → epoch ms, or null when it
 * cannot be trusted. An agent's own clock/timezone is not this machine's, so
 * an ISO string WITHOUT an offset (`"2026-09-10T14:00:00"`) is read as this
 * machine's own local wall clock — the same frame every date in this widget
 * already uses — rather than guessing UTC and silently shifting the hour an
 * agent typed.
 *
 * 🚨 A DATE-ONLY string is the exception the ECMAScript spec carves out, and
 * it is carved out the wrong way for a calendar: `new Date("2026-09-10")` is
 * midnight **UTC**, while `new Date("2026-09-10T00:00")` is midnight local.
 * So "book the dentist on 2026-09-10", the most ordinary thing an agent can
 * say, landed on the 9th at 20:00 in New York and on the 9th at 17:00 in Los
 * Angeles — every timezone west of Greenwich got the wrong DAY, and no error
 * anywhere. Read here as local midnight, which is what the words meant.
 */
export function parseExternalDate(value: string | number | undefined | null): number | null {
  if (value == null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const dateOnly = DATE_ONLY.exec(trimmed);
  if (dateOnly) {
    const [, y, m, d] = dateOnly;
    const at = new Date(Number(y), Number(m) - 1, Number(d), 0, 0, 0, 0);
    // Rejects the impossible (`2026-13-40`), which the Date constructor would
    // otherwise roll over into a plausible day in another month.
    if (at.getMonth() !== Number(m) - 1 || at.getDate() !== Number(d)) return null;
    return at.getTime();
  }
  const ms = new Date(trimmed).getTime();
  return Number.isFinite(ms) ? ms : null;
}
