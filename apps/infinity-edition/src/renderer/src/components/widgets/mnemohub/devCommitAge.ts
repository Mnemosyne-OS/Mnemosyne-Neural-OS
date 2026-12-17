// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * devCommitAge — how long ago an app's last commit was, in a few characters
 * (« il y a 3 j », « 3 days ago »), for the one-line-per-app view of the Dev tab.
 *
 * Pure, no React (Fast Refresh: a .tsx exporting values and a component
 * reloads the whole Hub on every save).
 *
 * @module widgets/mnemohub/devCommitAge
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * @returns the age in the reader's language, or `null` when the date is
 * unreadable (never an invented « now »).
 */
export function commitAge(iso: string, now: Date, lang: string): string | null {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return null;
  // A commit dated slightly ahead (clock skew) reads as « now », not « in 2 min ».
  const ms = Math.max(0, now.getTime() - at);
  // `short`, not `narrow`: French narrow drops « il y a » and prints « -3 j ».
  const fmt = new Intl.RelativeTimeFormat(lang, { numeric: 'auto', style: 'short' });
  if (ms < HOUR) return fmt.format(-Math.floor(ms / MINUTE), 'minute');
  if (ms < DAY) return fmt.format(-Math.floor(ms / HOUR), 'hour');
  if (ms < 30 * DAY) return fmt.format(-Math.floor(ms / DAY), 'day');
  if (ms < 365 * DAY) return fmt.format(-Math.floor(ms / (30 * DAY)), 'month');
  return fmt.format(-Math.floor(ms / (365 * DAY)), 'year');
}
