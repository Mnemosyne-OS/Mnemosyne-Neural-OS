// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { initialArmingState, stepArming, type ArmingState } from './panArming';

const PINCH_OPEN = 0.075;

describe('the exact bug this exists for: zoom → one hand still pinched', () => {
  it('disarms for the whole stretch the two-hand cluster owns the frame', () => {
    let state = initialArmingState();
    state = stepArming(state, { twoHandOwnsFrame: true, handPresent: false, pinch: null }, PINCH_OPEN);
    expect(state.armed).toBe(false);
  });

  it('stays disarmed on the handback frame, even with a hand present and closed', () => {
    const disarmed: ArmingState = { armed: false };
    const next = stepArming(disarmed, { twoHandOwnsFrame: false, handPresent: true, pinch: 0.03 }, PINCH_OPEN);
    expect(next.armed).toBe(false);
  });

  it('re-arms only once the hand is seen genuinely OPEN', () => {
    let state: ArmingState = { armed: false };
    // Still reads closed — stays disarmed.
    state = stepArming(state, { twoHandOwnsFrame: false, handPresent: true, pinch: 0.03 }, PINCH_OPEN);
    expect(state.armed).toBe(false);
    // Now genuinely open.
    state = stepArming(state, { twoHandOwnsFrame: false, handPresent: true, pinch: 0.09 }, PINCH_OPEN);
    expect(state.armed).toBe(true);
  });

  it('re-arms when the hand leaves entirely — nothing left to carry over', () => {
    const disarmed: ArmingState = { armed: false };
    const next = stepArming(disarmed, { twoHandOwnsFrame: false, handPresent: false, pinch: null }, PINCH_OPEN);
    expect(next.armed).toBe(true);
  });
});

describe('an unknown pinch is neither a release nor a hold', () => {
  it('an unmeasurable pinch (occlusion) changes nothing either way', () => {
    const disarmed: ArmingState = { armed: false };
    expect(stepArming(disarmed, { twoHandOwnsFrame: false, handPresent: true, pinch: null }, PINCH_OPEN).armed).toBe(false);

    const armed: ArmingState = { armed: true };
    expect(stepArming(armed, { twoHandOwnsFrame: false, handPresent: true, pinch: null }, PINCH_OPEN).armed).toBe(true);
  });

  it('a non-finite pinch is treated the same as unmeasurable, never as open', () => {
    const disarmed: ArmingState = { armed: false };
    const next = stepArming(disarmed, { twoHandOwnsFrame: false, handPresent: true, pinch: NaN }, PINCH_OPEN);
    expect(next.armed).toBe(false);
  });
});

describe('a genuine fresh session must not be gated', () => {
  it('starts armed — a hand already pinched at session start may still start a grab', () => {
    expect(initialArmingState().armed).toBe(true);
  });

  it('stays armed through an ordinary single-hand pan with no two-hand history', () => {
    let state = initialArmingState();
    state = stepArming(state, { twoHandOwnsFrame: false, handPresent: true, pinch: 0.03 }, PINCH_OPEN);
    expect(state.armed).toBe(true);
  });
});

describe('right at the pinchOpen boundary', () => {
  it('a pinch reading exactly pinchOpen counts as open (>=, not >)', () => {
    const disarmed: ArmingState = { armed: false };
    const next = stepArming(disarmed, { twoHandOwnsFrame: false, handPresent: true, pinch: PINCH_OPEN }, PINCH_OPEN);
    expect(next.armed).toBe(true);
  });

  it('a pinch just below pinchOpen does not re-arm', () => {
    const disarmed: ArmingState = { armed: false };
    const next = stepArming(disarmed, { twoHandOwnsFrame: false, handPresent: true, pinch: PINCH_OPEN - 0.001 }, PINCH_OPEN);
    expect(next.armed).toBe(false);
  });
});
