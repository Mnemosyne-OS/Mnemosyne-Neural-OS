// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * formatClock — elapsed seconds as a chrono, "03:12".
 *
 * Shared because two surfaces show the SAME close-time pass: the consolidation
 * modal, and the closing screen behind which the silent pass runs. Two copies
 * of one formatter is how two readings of one instant end up rounding
 * differently on the same machine at the same second (doc 119 §9).
 *
 * Tabular digits are the caller's job; this only decides the text.
 *
 * @module lib/formatClock
 */

/**
 * @param totalSeconds Elapsed seconds. Negative and fractional inputs are
 *   floored at zero and truncated: a clock that reads "-1" or "03:12.4" is
 *   reporting the caller's arithmetic, not the time.
 */
export function formatClock(totalSeconds: number): string {
  const s = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
