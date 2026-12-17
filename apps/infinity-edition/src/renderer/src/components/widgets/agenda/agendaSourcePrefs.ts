// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaSourcePrefs — per-machine choices about the calendars the Agenda
 * reads (doc 168 lots 3-4): which Google calendars are synced, and which
 * calendar layers are hidden from view.
 *
 * In `localStorage`, like the other Agenda preferences (agendaPrefs): these
 * are about what this screen shows, not data about the calendar itself. A
 * value that cannot be read gives the default, and the failure is logged.
 *
 * @module widgets/agenda/agendaSourcePrefs
 */

const GOOGLE_KEY = 'mnemo:agenda-google-calendars';
const HIDDEN_KEY = 'mnemo:agenda-hidden-layers';
/** Fired on `window` when a choice changes, so every Agenda surface re-reads it. */
export const SOURCE_PREFS_EVENT = 'mnemo:agenda-source-prefs';

/** The Google calendars a sync reads. Never chosen = the primary one, what every sync read before. */
export function readGoogleCalendarChoice(): string[] {
  try {
    const raw = localStorage.getItem(GOOGLE_KEY);
    if (raw === null) return ['primary'];
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return ['primary'];
    return list.filter((v): v is string => typeof v === 'string' && v.length > 0 && v.length <= 300);
  } catch (err) {
    console.warn('[agendaSourcePrefs] google calendars unreadable, the primary one is read:', err);
    return ['primary'];
  }
}

/** Saves the Google calendars a sync reads, and tells every Agenda surface. */
export function writeGoogleCalendarChoice(ids: readonly string[]): void {
  try {
    localStorage.setItem(GOOGLE_KEY, JSON.stringify(Array.from(new Set(ids))));
    window.dispatchEvent(new Event(SOURCE_PREFS_EVENT));
  } catch (err) {
    console.warn('[agendaSourcePrefs] could not save the google calendars:', err);
  }
}

/** Layer keys (agendaLayers.layerKeyOf) hidden from the views. Never chosen = none. */
export function readHiddenLayers(): Set<string> {
  try {
    const raw = localStorage.getItem(HIDDEN_KEY);
    if (raw === null) return new Set();
    const list: unknown = JSON.parse(raw);
    return new Set(Array.isArray(list) ? list.filter((v): v is string => typeof v === 'string') : []);
  } catch (err) {
    console.warn('[agendaSourcePrefs] hidden layers unreadable, every layer shows:', err);
    return new Set();
  }
}

/** Saves the hidden layers, and tells every Agenda surface. */
export function writeHiddenLayers(keys: ReadonlySet<string>): void {
  try {
    localStorage.setItem(HIDDEN_KEY, JSON.stringify([...keys]));
    window.dispatchEvent(new Event(SOURCE_PREFS_EVENT));
  } catch (err) {
    console.warn('[agendaSourcePrefs] could not save the hidden layers:', err);
  }
}
