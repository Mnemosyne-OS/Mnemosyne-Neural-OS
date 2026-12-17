// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * dailyPrefs — the per-machine choices of the assistant's day (doc 154 lots 3,
 * 4 and 6): the hour of the morning briefing, whether its text also goes to
 * Telegram, which appointments make the app keep quiet, and the hour of the
 * evening journal.
 *
 * localStorage, like the Agenda's other gear preferences (agendaPrefs): these
 * are about whoever sits at this machine, not about the calendar.
 *
 * The My Day screen's automatic opening (doc 282) is ON by default: it is a
 * display, nothing leaves the machine.
 *
 * 🚨 Every outward default is OFF and a value this module cannot read falls
 * back to OFF. The briefing speaks on its own and the Telegram switch sends
 * text out of the machine: neither may start because a stored value was
 * garbled. The quiet mode is the exception — its default (`people`) is the one
 * the doc chose, because a stored value nobody can read must not make the app
 * ring through a meeting either.
 *
 * 🚨 Sending to Telegram needs TWO facts: the switch, and the person's own
 * confirmation that the briefing's text leaves the machine
 * (`telegramConsentAt`, written only by the checkbox in Settings). Taking the
 * confirmation back turns the switch off with it.
 *
 * @module widgets/agenda/dailyPrefs
 */
import { useSyncExternalStore } from 'react';

/** Which appointments make the app keep quiet (doc 154 lot 4). */
export type QuietMode = 'people' | 'all' | 'off';
export const QUIET_MODES: readonly QuietMode[] = ['people', 'all', 'off'];

export interface DailyPrefs {
  /** « HH:MM », local time; null = no briefing (the default). */
  briefingTime: string | null;
  /** The briefing's text also goes to Telegram through Hermes. */
  briefingTelegram: boolean;
  /** ISO date the person confirmed that the text leaves the machine; null = never. */
  telegramConsentAt: string | null;
  quietMode: QuietMode;
  /** « HH:MM », local time; null = no evening journal (the default, doc 154 lot 6). */
  journalTime: string | null;
  /**
   * The My Day screen opens on its own at the first opening of the day (doc
   * 282 lot 1). ON by default, decided by Tony on 2026-12-01: the screen sends
   * nothing anywhere, it only shows what is already on this machine.
   */
  myDayAutoOpen: boolean;
}

/** The two moments of the day that come at a chosen hour, each with its own marks. */
export type DailyMoment = 'briefing' | 'journal';

export const DEFAULT_DAILY_PREFS: DailyPrefs = {
  briefingTime: null,
  briefingTelegram: false,
  telegramConsentAt: null,
  quietMode: 'people',
  journalTime: null,
  myDayAutoOpen: true,
};

/** Where the choices are stored (the browser preview presets one, renderer/src/preview). */
export const DAILY_PREFS_KEY = 'mnemo:daily-prefs';
/** The DELIVERED mark of each moment. The briefing's key predates the journal and is kept as it was. */
const GIVEN_KEYS: Record<DailyMoment, string> = {
  briefing: 'mnemo:briefing-given-day',
  journal: 'mnemo:journal-given-day',
};
export const DAILY_PREFS_EVENT = 'mnemo:daily-prefs-changed';

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** « HH:MM » when well formed, else null. */
function cleanTime(raw: unknown): string | null {
  return typeof raw === 'string' && HHMM.test(raw) ? raw : null;
}

/** Minutes after midnight of a « HH:MM »; null when unreadable. */
export function timeMinutes(time: string | null): number | null {
  const m = time ? HHMM.exec(time) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

let cached: DailyPrefs | null = null;

/** Reads the stored choices (cached: `useSyncExternalStore` compares by reference). */
export function readDailyPrefs(): DailyPrefs {
  if (cached) return cached;
  try {
    const raw = window.localStorage.getItem(DAILY_PREFS_KEY);
    const o: Record<string, unknown> = raw ? (JSON.parse(raw) as Record<string, unknown>) ?? {} : {};
    const consent = typeof o.telegramConsentAt === 'string' && Number.isFinite(Date.parse(o.telegramConsentAt))
      ? o.telegramConsentAt : null;
    cached = {
      briefingTime: cleanTime(o.briefingTime),
      // Only an explicit `true`, and only with the confirmation beside it.
      briefingTelegram: o.briefingTelegram === true && consent !== null,
      telegramConsentAt: consent,
      quietMode: QUIET_MODES.includes(o.quietMode as QuietMode) ? (o.quietMode as QuietMode) : 'people',
      journalTime: cleanTime(o.journalTime),
      // Only an explicit `false` turns it off: a missing or garbled value keeps the default.
      myDayAutoOpen: o.myDayAutoOpen !== false,
    };
  } catch (err) {
    console.warn('[dailyPrefs] stored choices unreadable, defaults used:', err);
    cached = DEFAULT_DAILY_PREFS;
  }
  return cached;
}

/**
 * Writes a change and tells the mounted engines.
 *
 * Taking the Telegram confirmation back also turns the switch off: a send
 * needs both, and a switch left « on » over a withdrawn consent would read as
 * a send that still happens.
 */
export function writeDailyPrefs(patch: Partial<DailyPrefs>): DailyPrefs {
  const merged: DailyPrefs = { ...readDailyPrefs(), ...patch };
  const next: DailyPrefs = {
    ...merged,
    briefingTime: cleanTime(merged.briefingTime),
    journalTime: cleanTime(merged.journalTime),
    briefingTelegram: merged.briefingTelegram === true && merged.telegramConsentAt !== null,
    myDayAutoOpen: merged.myDayAutoOpen !== false,
  };
  cached = next;
  try {
    window.localStorage.setItem(DAILY_PREFS_KEY, JSON.stringify(next));
  } catch (err) {
    console.warn('[dailyPrefs] could not store the choices:', err);
  }
  try {
    window.dispatchEvent(new CustomEvent(DAILY_PREFS_EVENT));
  } catch (err) {
    console.warn('[dailyPrefs] could not announce the change:', err);
  }
  return next;
}

function subscribe(fn: () => void): () => void {
  window.addEventListener(DAILY_PREFS_EVENT, fn);
  return () => { window.removeEventListener(DAILY_PREFS_EVENT, fn); };
}

/** The live choices; re-renders when one changes anywhere. */
export function useDailyPrefs(): DailyPrefs {
  return useSyncExternalStore(subscribe, readDailyPrefs);
}

/** Test seam. */
export function resetDailyPrefs(): void {
  cached = null;
}

// ── The day the briefing was given ──────────────────────────────────────────

/** The local day (`YYYY-MM-DD`) the moment (the briefing by default) was last given, or null. */
export function readGivenDay(moment: DailyMoment = 'briefing'): string | null {
  try {
    const v = window.localStorage.getItem(GIVEN_KEYS[moment]);
    return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
  } catch (err) {
    console.warn('[dailyPrefs] given day unreadable:', err);
    return null;
  }
}

/**
 * Records the day as given. A failure is said: the briefing may then come back
 * after a reload the same day.
 */
export function writeGivenDay(day: string, moment: DailyMoment = 'briefing'): void {
  try {
    window.localStorage.setItem(GIVEN_KEYS[moment], day);
  } catch (err) {
    console.warn('[dailyPrefs] could not record the briefing as given:', err);
  }
}

// ── The day the SETTING skipped ─────────────────────────────────────────────

/** The SKIPPED mark of each moment (the briefing's key predates the journal). */
const SKIPPED_KEYS: Record<DailyMoment, string> = {
  briefing: 'mnemo:briefing-skipped-day',
  journal: 'mnemo:journal-skipped-day',
};

/**
 * The day the setting skipped (an hour set when it was already past), or
 * null. A different mark from the delivered one: the setting may clear it, a
 * delivery never can be (doc 154 §3.1).
 */
export function readSkippedDay(moment: DailyMoment = 'briefing'): string | null {
  try {
    const v = window.localStorage.getItem(SKIPPED_KEYS[moment]);
    return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
  } catch (err) {
    console.warn('[dailyPrefs] skipped day unreadable:', err);
    return null;
  }
}

/** Writes the skipped day, or clears it (null). */
export function writeSkippedDay(day: string | null, moment: DailyMoment = 'briefing'): void {
  try {
    if (day === null) window.localStorage.removeItem(SKIPPED_KEYS[moment]);
    else window.localStorage.setItem(SKIPPED_KEYS[moment], day);
  } catch (err) {
    console.warn('[dailyPrefs] could not record the skipped day:', err);
  }
}

// ── The day the My Day screen opened on its own (doc 282 lot 1) ─────────────

const MY_DAY_SHOWN_KEY = 'mnemo:my-day-shown-day';

/** The local day (`YYYY-MM-DD`) the My Day screen last opened on its own, or null. */
export function readMyDayShownDay(): string | null {
  try {
    const v = window.localStorage.getItem(MY_DAY_SHOWN_KEY);
    return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
  } catch (err) {
    console.warn('[dailyPrefs] My Day shown day unreadable:', err);
    return null;
  }
}

/**
 * Records the day the screen opened on its own. A failure is said: the screen
 * may then open again after a reload the same day.
 */
export function writeMyDayShownDay(day: string): void {
  try {
    window.localStorage.setItem(MY_DAY_SHOWN_KEY, day);
  } catch (err) {
    console.warn('[dailyPrefs] could not record the My Day screen as shown:', err);
  }
}
