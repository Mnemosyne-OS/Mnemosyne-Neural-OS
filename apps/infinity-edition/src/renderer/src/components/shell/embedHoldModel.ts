// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * embedHoldModel — the pure half of the title bar's vectorisation pause
 * (EmbedHoldControl). Kept out of the .tsx so React Fast Refresh keeps working.
 */

/** The state main pushes (models/embedPause). Fields added later are optional. */
export interface EmbedPauseView {
  busy: boolean;
  paused: boolean;
  hold?: { kind: 'timed'; until: number } | { kind: 'restart' } | null;
  carried?: boolean;
}

/** The durations offered, in minutes. */
export const HOLD_PRESETS_MIN = [30, 60, 120] as const;

/**
 * Minutes left on a timed hold, rounded UP (a pause with 20 s left still says
 * "1 min", never "0 min" which reads as over). `null` when there is no deadline
 * or it is behind us.
 */
export function holdMinutesLeft(hold: EmbedPauseView['hold'], now: number): number | null {
  if (!hold || hold.kind !== 'timed') return null;
  const ms = hold.until - now;
  if (!(ms > 0)) return null;
  return Math.ceil(ms / 60_000);
}

/** Splits minutes into hours and the rest, for "{h} h {m}". */
export function splitMinutes(total: number): { h: number; m: number } {
  return { h: Math.floor(total / 60), m: total % 60 };
}
