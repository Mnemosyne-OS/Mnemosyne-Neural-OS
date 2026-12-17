// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaAddModel — the pure half of the add dialog (field 2026-10-23,
 * « optimise l'ajout »): the duration chips, and how a duration picked in the
 * form rides a start read from the text.
 *
 * Kept out of `AgendaAddForm.tsx` for Fast Refresh (a `.tsx` exports its
 * component and nothing else) and because the arithmetic is what a test can
 * hold: jsdom draws none of the dialog.
 *
 * @module widgets/agenda/agendaAddModel
 */
import { fromLocalInputValue, toLocalInputValue } from './agendaDateInput';

/** The one-click lengths offered under the end field, in minutes. */
export const DURATION_PRESETS = [30, 60, 90, 120] as const;

/**
 * How long the form's block lasts, in whole minutes: null when either field
 * is unreadable or the end is not after the start (no duration, never a zero
 * or a negative one).
 */
export function formDurationMinutes(start: string, end: string): number | null {
  const s = fromLocalInputValue(start);
  const e = fromLocalInputValue(end);
  if (s === null || e === null || e <= s) return null;
  return Math.round((e - s) / 60_000);
}

/** The end field's value `minutes` after the start field's, or null when the start is unreadable. */
export function endAfter(start: string, minutes: number): string | null {
  const s = fromLocalInputValue(start);
  return s === null ? null : toLocalInputValue(s + minutes * 60_000);
}

/**
 * A start read from the text, with the form's duration carried onto it.
 *
 * « Dentiste demain 14h » says when it starts and not how long it lasts; a
 * « 1 h » chip pressed in the form says how long and not when. Before, the
 * text won outright and the chip was dropped without a word. Now the text
 * keeps its start and its own end when it names one (« 14h-16h »), and an
 * all-day reading stays all day; otherwise the form's duration rides the
 * parsed start, so what the preview line shows is what gets written.
 */
export function withFormDuration<T extends { startAt: number; endAt: number | null; allDay: boolean }>(
  times: T,
  formDuration: number | null,
): T {
  if (times.allDay || times.endAt !== null || formDuration === null) return times;
  return { ...times, endAt: times.startAt + formDuration * 60_000 };
}

/** « 30 min », « 1 h », « 1,5 h » in the language asked for (Intl, no locale key). */
export function formatDuration(minutes: number, lang: string): string {
  const hours = minutes >= 60;
  return new Intl.NumberFormat(lang, {
    style: 'unit', unit: hours ? 'hour' : 'minute', unitDisplay: 'short', maximumFractionDigits: 1,
  }).format(hours ? minutes / 60 : minutes);
}
