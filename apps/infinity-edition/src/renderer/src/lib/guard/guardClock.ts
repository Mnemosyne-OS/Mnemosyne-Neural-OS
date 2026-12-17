// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * lib/guard/guardClock.ts — the hour Sentinel writes (« 22:14 ») in the app's
 * language, for the screen, the lock pad and the Telegram lines. One function:
 * three copies of it had grown in the lots of doc 152 §21.
 *
 * @module lib/guard/guardClock
 */

/** HH:MM of `epochMs` in `lang`; UTC with a log line when the locale cannot format. */
export function guardClock(epochMs: number, lang: string): string {
  try {
    return new Date(epochMs).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
  } catch (err) {
    console.warn('[guard] locale clock failed, using UTC:', err);
    return new Date(epochMs).toISOString().slice(11, 16);
  }
}
