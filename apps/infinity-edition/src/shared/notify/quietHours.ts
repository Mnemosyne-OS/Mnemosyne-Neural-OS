// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notify/quietHours.ts — until when the app keeps its sounds quiet (doc 154 lot 4).
 *
 * The renderer's « do not disturb » engine decides (an appointment is under
 * way, read from the agenda it holds) and tells main through
 * `daily:setQuiet`. Main then:
 *  - shows its ONE sound of its own silent: a cartridge watch's desktop
 *    notification (watch/cartridgeWatch) — the notification stays, its sound
 *    goes;
 *  - passes the window on to EVERY window (`daily:quietChanged`), so a To-do
 *    on a second display is quiet too.
 *
 * A window past its end is no longer quiet, even if nobody lifted it (a
 * closed window cannot lift what it set).
 *
 * 🚨 THE BOUND is one rule for both sides, and it lives here with no import
 * so the renderer can import it too ({@link spanMayQuiet}, {@link MAX_QUIET_MS}):
 * an appointment longer than a day is not a meeting (a three-day fair with a
 * guest), it is treated like a whole-day one and silences nothing; and no
 * window may run more than a day ahead.
 *
 * @module notify/quietHours
 */

/** No quiet window runs more than this ahead of now, on either side. */
export const MAX_QUIET_MS = 24 * 60 * 60_000;

/** Whether an appointment of this span may make the app keep quiet: longer than a day, never. */
export function spanMayQuiet(start: number, end: number): boolean {
  return end > start && end - start <= MAX_QUIET_MS;
}

/** Whether a quiet window ending at `until` is acceptable at `now`. */
export function quietUntilAllowed(until: number, now: number): boolean {
  return Number.isFinite(until) && until - now <= MAX_QUIET_MS;
}

let quietUntilMs: number | null = null;

/** Sets the end of the quiet window (epoch ms), or null to lift it. */
export function setQuietUntil(until: number | null): void {
  quietUntilMs = until !== null && Number.isFinite(until) ? until : null;
}

/** The end of the quiet window, or null. */
export function getQuietUntil(): number | null {
  return quietUntilMs;
}

/** True while main keeps its sounds quiet. */
export function isQuietNow(now: number = Date.now()): boolean {
  return quietUntilMs !== null && now < quietUntilMs;
}
