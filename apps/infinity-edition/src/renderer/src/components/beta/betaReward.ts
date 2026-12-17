// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * betaReward — the claim seam of the beta quest, deliberately DORMANT.
 *
 * The quest shipped as a pure reveal: a tester crossed all five milestones and
 * nothing happened. A progress bar that fills to 5/5 reads as a promise, so the
 * silence at the end read as "I did everything and never got my credits" — the
 * interface implied a reward it never had.
 *
 * Two honest answers exist, and only one of them is a lie: advertising a reward
 * that no server can pay. So while `BETA_REWARD_ENABLED` is false the resolver
 * returns 'dormant' and the HUD must render NOTHING about a reward — no "soon",
 * no greyed-out amount, no teaser. An absent reward is absent, not zero.
 *
 * Turning it on is one flip plus one wire: set the flag, and point the claim at a
 * gate endpoint that grants server-side, once per license (the anti-replay lives
 * there, never here — these milestones are local signals and locally spoofable).
 *
 * @module components/beta/betaReward
 */

/**
 * Off until a gate endpoint can actually pay the claim. Flipping this without
 * that endpoint re-creates the exact bug this module exists to close.
 */
export const BETA_REWARD_ENABLED = false;

export type BetaRewardState =
  /** No reward exists — render nothing about one. */
  | 'dormant'
  /** A reward exists but the journey is unfinished. */
  | 'locked'
  /** Finished and unclaimed — the only state that shows a claim button. */
  | 'claimable'
  /** Already granted for this install. */
  | 'claimed';

export interface BetaRewardInputs {
  /** BETA_REWARD_ENABLED, injected so the resolver stays pure and testable. */
  enabled: boolean;
  allComplete: boolean;
  /** Epoch ms of a previous successful claim, or null if never claimed. */
  claimedAt: number | null;
}

export function resolveBetaRewardState({ enabled, allComplete, claimedAt }: BetaRewardInputs): BetaRewardState {
  if (!enabled) return 'dormant';
  if (claimedAt !== null) return 'claimed';
  return allComplete ? 'claimable' : 'locked';
}

/** Where a past claim is recorded — read by the resolver's caller. */
export const BETA_REWARD_CLAIMED_KEY = 'mnemo:beta_reward_claimed_at';

/** Epoch ms of the recorded claim, or null when there is none (or storage is unreadable). */
export function readBetaRewardClaimedAt(): number | null {
  try {
    const raw = localStorage.getItem(BETA_REWARD_CLAIMED_KEY);
    if (!raw) return null;
    const ts = Number(raw);
    return Number.isFinite(ts) && ts > 0 ? ts : null;
  } catch (err) {
    console.error('[betaReward] claim timestamp unreadable:', err);
    return null;
  }
}
