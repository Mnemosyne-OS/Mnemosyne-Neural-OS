// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaPrefs — the one per-machine preference the settings gear controls
 * right now: how far ahead a NEW appointment's reminder defaults to.
 *
 * Deliberately NOT in `agenda_widget.json`: this is a UI convenience for
 * whoever is sitting at this machine, not data about the calendar itself —
 * the same reasoning that keeps Todo's ring preferences in localStorage
 * (todoRingPrefs.ts) rather than in the backlog file.
 *
 * @module widgets/agenda/agendaPrefs
 */
import { MINUTES_BEFORE_PRESETS } from './agendaShared';

const KEY = 'mnemo:agenda-default-alarm-minutes';

/** `null` = "no reminder" is the default for a new appointment (also what a
 *  machine that has never touched this setting gets — the app shipped with
 *  no reminder before this preference existed, and a silent switch to "15
 *  min before" for everyone would be a surprise, not a default). */
export function readDefaultAlarmMinutes(): number | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null || raw.trim() === '') return null;
    const n = Number(raw);
    // Only a lead time this UI can actually offer. A hand-edited `999999`
    // would otherwise reach the composer's `<select>`, match no option, and
    // leave the reminder box showing whatever the browser picked instead of
    // what the settings gear says (CONVENTIONS rule 12's cousin: never let a
    // value the UI cannot represent through the door).
    if (!Number.isFinite(n) || !MINUTES_BEFORE_PRESETS.includes(n)) return null;
    return n;
  } catch (err) {
    // Storage disabled (private window, a cartridge's sandboxed frame): the
    // preference is simply unavailable, which is what `null` already means
    // here — but it is not the same as "nobody chose one", so it is logged.
    console.warn('[agendaPrefs] could not read the default reminder:', err);
    return null;
  }
}

export function writeDefaultAlarmMinutes(minutes: number | null): void {
  try {
    if (minutes === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, String(minutes));
  } catch (err) {
    // Best effort — a machine with storage disabled just keeps the fallback,
    // but a preference that silently refuses to stick is worth a line.
    console.warn('[agendaPrefs] could not save the default reminder:', err);
  }
}

// ── The view the window opens on (doc 168 lot 1) ─────────────────────────────

const VIEW_KEY = 'mnemo:agenda-view';
export type StoredAgendaView = 'month' | 'week' | 'day';

/**
 * Month, week or day, as last chosen on this machine. Never stored, or a value
 * this build does not know, = the month: the view every Agenda opened on before
 * the time grid existed.
 */
export function readAgendaView(): StoredAgendaView {
  try {
    const raw = localStorage.getItem(VIEW_KEY);
    return raw === 'week' || raw === 'day' ? raw : 'month';
  } catch (err) {
    console.warn('[agendaPrefs] could not read the agenda view:', err);
    return 'month';
  }
}

/** Remembers the view on this machine (a failure is logged and the choice is not kept). */
export function writeAgendaView(view: StoredAgendaView): void {
  try {
    localStorage.setItem(VIEW_KEY, view);
  } catch (err) {
    console.warn('[agendaPrefs] could not save the agenda view:', err);
  }
}

// ── The meeting card's lead time (doc 154 lot 1) ────────────────────────────

const PREP_KEY = 'mnemo:agenda-prep-lead-minutes';
/** What the settings gear offers; `null` (stored as `off`) switches the card off. */
export const PREP_LEAD_PRESETS = [5, 10, 15] as const;
/** The card is on by default: the doc's « 10 minutes avant ». */
export const DEFAULT_PREP_LEAD = 10;

/**
 * Minutes before a meeting its card appears, or `null` when switched off.
 * Never stored = the default. A value the gear cannot offer (hand-edited)
 * falls back to the default rather than to « off »: a card that silently
 * stops arriving is the failure this whole lot exists to avoid.
 */
export function readPrepLeadMinutes(): number | null {
  try {
    const raw = localStorage.getItem(PREP_KEY);
    if (raw === null) return DEFAULT_PREP_LEAD;
    if (raw === 'off') return null;
    const n = Number(raw);
    return (PREP_LEAD_PRESETS as readonly number[]).includes(n) ? n : DEFAULT_PREP_LEAD;
  } catch (err) {
    console.warn('[agendaPrefs] could not read the meeting card lead time:', err);
    return DEFAULT_PREP_LEAD;
  }
}

export function writePrepLeadMinutes(minutes: number | null): void {
  try {
    localStorage.setItem(PREP_KEY, minutes === null ? 'off' : String(minutes));
  } catch (err) {
    console.warn('[agendaPrefs] could not save the meeting card lead time:', err);
  }
}
