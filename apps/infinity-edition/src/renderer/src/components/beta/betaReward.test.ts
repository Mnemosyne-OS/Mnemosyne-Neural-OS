// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, beforeEach } from 'vitest';
import {
  resolveBetaRewardState,
  readBetaRewardClaimedAt,
  BETA_REWARD_CLAIMED_KEY,
  BETA_REWARD_ENABLED,
} from './betaReward';

describe('resolveBetaRewardState', () => {
  // The whole point of the dormant state: while no server can pay a claim, the
  // UI must render NOTHING about a reward. A greyed-out "soon" is still a promise.
  it('is dormant while disabled, whatever the journey says', () => {
    expect(resolveBetaRewardState({ enabled: false, allComplete: false, claimedAt: null })).toBe('dormant');
    expect(resolveBetaRewardState({ enabled: false, allComplete: true, claimedAt: null })).toBe('dormant');
    expect(resolveBetaRewardState({ enabled: false, allComplete: true, claimedAt: 1 })).toBe('dormant');
  });

  it('locks an unfinished journey once enabled', () => {
    expect(resolveBetaRewardState({ enabled: true, allComplete: false, claimedAt: null })).toBe('locked');
  });

  it('opens the claim only at 5/5', () => {
    expect(resolveBetaRewardState({ enabled: true, allComplete: true, claimedAt: null })).toBe('claimable');
  });

  it('never re-offers a claim that already landed', () => {
    expect(resolveBetaRewardState({ enabled: true, allComplete: true, claimedAt: 1_700_000_000_000 })).toBe('claimed');
    expect(resolveBetaRewardState({ enabled: true, allComplete: false, claimedAt: 1_700_000_000_000 })).toBe('claimed');
  });

  it('ships dormant — flipping the flag without a paying endpoint is the bug', () => {
    expect(BETA_REWARD_ENABLED).toBe(false);
  });
});

describe('readBetaRewardClaimedAt', () => {
  beforeEach(() => localStorage.clear());

  it('is null when nothing was ever claimed', () => {
    expect(readBetaRewardClaimedAt()).toBeNull();
  });

  it('reads back a recorded claim', () => {
    localStorage.setItem(BETA_REWARD_CLAIMED_KEY, '1700000000000');
    expect(readBetaRewardClaimedAt()).toBe(1_700_000_000_000);
  });

  // A corrupt value must read as "never claimed", not as epoch 0 — `Number('x')`
  // is NaN and `Number('')` is 0, and a 0 here would claim a claim happened.
  it('treats an unparseable or zero value as never claimed', () => {
    for (const raw of ['', 'yesterday', '0', '-5']) {
      localStorage.setItem(BETA_REWARD_CLAIMED_KEY, raw);
      expect(readBetaRewardClaimedAt()).toBeNull();
    }
  });
});
