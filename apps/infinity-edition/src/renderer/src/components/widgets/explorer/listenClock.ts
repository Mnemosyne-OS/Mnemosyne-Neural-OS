// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * listenClock — the seconds of a track really played, as pure functions
 * (doc 199 §3).
 *
 * Built from the media element's `timeupdate` steps: a step forward of at
 * most MAX_STEP_S while playing is listening; a bigger jump is a seek, a step
 * back is a seek or a restart, and neither adds time. A pause or a seek
 * forgets the last position, so the next step only sets the base.
 *
 * The clock reports ONCE per start (one queue token): the moment the played
 * time reaches the threshold of main's rule. Main judges it again; this copy
 * only decides when to ask.
 *
 * @module components/widgets/explorer/listenClock
 */

/** `timeupdate` fires every 0.25 s or so; anything above 2 s between two is a jump. */
export const MAX_STEP_S = 2;

export interface ListenClock {
  playedS: number;
  /** The last position seen while playing, `null` after a pause or a seek. */
  lastT: number | null;
  reported: boolean;
}

export const startClock = (): ListenClock => ({ playedS: 0, lastT: null, reported: false });

/** One `timeupdate` while playing. */
export function tick(c: ListenClock, t: number): ListenClock {
  if (!Number.isFinite(t)) return c;
  if (c.lastT === null) return { ...c, lastT: t };
  const step = t - c.lastT;
  return { ...c, lastT: t, playedS: step > 0 && step <= MAX_STEP_S ? c.playedS + step : c.playedS };
}

/** A pause, a seek, a stall: the next step only sets the base. */
export const lose = (c: ListenClock): ListenClock => ({ ...c, lastT: null });

/** The seconds this start must play, from main's rule. `null` = it can never count. */
export function thresholdS(rule: MusicListenRule, durationS: number | null): number | null {
  if (durationS === null) return rule.capS;
  if (durationS < rule.minTrackS) return null;
  return Math.min(durationS * rule.fraction, rule.capS);
}

/** True once per start, when the played time reaches the threshold. */
export function isDue(c: ListenClock, rule: MusicListenRule | null, durationS: number | null): boolean {
  if (c.reported || !rule) return false;
  const need = thresholdS(rule, durationS);
  return need !== null && c.playedS >= need;
}
