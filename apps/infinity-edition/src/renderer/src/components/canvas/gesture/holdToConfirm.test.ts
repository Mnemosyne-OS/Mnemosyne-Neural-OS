// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { stepHold, initialHoldState } from './holdToConfirm';

describe('stepHold', () => {
  it('does nothing on the first frame a target appears', () => {
    const r = stepHold(initialHoldState(), 'a', 0, 500);
    expect(r.confirmed).toBeNull();
    expect(r.state).toEqual({ targetId: 'a', since: 0 });
  });

  it('confirms once the same target has held for holdMs', () => {
    const held = stepHold(initialHoldState(), 'a', 0, 500);
    const r = stepHold(held.state, 'a', 500, 500);
    expect(r.confirmed).toBe('a');
  });

  it('does not confirm one tick before holdMs', () => {
    const held = stepHold(initialHoldState(), 'a', 0, 500);
    const r = stepHold(held.state, 'a', 499, 500);
    expect(r.confirmed).toBeNull();
  });

  it('resets the timer when the target changes, never carrying over progress', () => {
    const held = stepHold(initialHoldState(), 'a', 0, 500);
    const switched = stepHold(held.state, 'b', 400, 500);
    expect(switched.confirmed).toBeNull();
    expect(switched.state).toEqual({ targetId: 'b', since: 400 });
    // Even well past the ORIGINAL target's deadline, the new one hasn't held long enough.
    const r = stepHold(switched.state, 'b', 600, 500);
    expect(r.confirmed).toBeNull();
  });

  it('a null target cancels a hold in progress', () => {
    const held = stepHold(initialHoldState(), 'a', 0, 500);
    const r = stepHold(held.state, null, 100, 500);
    expect(r.confirmed).toBeNull();
    expect(r.state).toEqual(initialHoldState());
  });

  it('after confirming, the same held target does not fire again next frame', () => {
    const held = stepHold(initialHoldState(), 'a', 0, 500);
    const confirmed = stepHold(held.state, 'a', 500, 500);
    expect(confirmed.confirmed).toBe('a');
    const next = stepHold(confirmed.state, 'a', 501, 500);
    expect(next.confirmed).toBeNull();
    // It restarted counting — the SAME target held again will confirm again
    // after another full holdMs, not immediately.
    expect(next.state).toEqual({ targetId: 'a', since: 501 });
  });
});

import { stepLatchedHold, initialLatchedHoldState } from './holdToConfirm';

describe('stepLatchedHold', () => {
  const HOLD = 500;
  /** Feed the same target every `step` ms from `from` to `to`; return every confirm time. */
  function run(target: string, from: number, to: number, step = 50) {
    let s = initialLatchedHoldState();
    const fired: number[] = [];
    for (let t = from; t <= to; t += step) {
      const r = stepLatchedHold(s, target, t, HOLD);
      s = r.state;
      if (r.confirmed !== null) fired.push(t);
    }
    return { state: s, fired };
  }

  it('confirms once, then never again while the same target is held — however long', () => {
    // A plain hold would fire at 500, 1000, 1500, 2000, 2500, 3000 here.
    const { fired } = run('icon', 0, 3000);
    expect(fired).toEqual([500]);
  });

  it('shows no progress after firing: the hold underneath stays empty', () => {
    const { state } = run('icon', 0, 900);
    expect(state.hold).toEqual(initialHoldState());
    expect(state.firedFor).toBe('icon');
  });

  it('a null target clears the latch, and a fresh hold on the same target counts from scratch', () => {
    const first = run('icon', 0, 600);
    const cleared = stepLatchedHold(first.state, null, 650, HOLD);
    expect(cleared.state).toEqual(initialLatchedHoldState());
    // Back on the icon: nothing at 700, confirm at 700 + 500.
    let s = cleared.state;
    const fired: number[] = [];
    for (let t = 700; t <= 1300; t += 50) {
      const r = stepLatchedHold(s, 'icon', t, HOLD);
      s = r.state;
      if (r.confirmed !== null) fired.push(t);
    }
    expect(fired).toEqual([1200]);
  });

  it('a different target clears the latch and starts its own hold', () => {
    const first = run('a', 0, 600);
    const moved = stepLatchedHold(first.state, 'b', 650, HOLD);
    expect(moved.confirmed).toBeNull();
    expect(moved.state).toEqual({ hold: { targetId: 'b', since: 650 }, firedFor: null });
    expect(stepLatchedHold(moved.state, 'b', 1150, HOLD).confirmed).toBe('b');
  });

  it('before firing, it is exactly a plain hold (progress readable through .hold)', () => {
    const s = stepLatchedHold(initialLatchedHoldState(), 'a', 100, HOLD);
    expect(s.state.hold).toEqual({ targetId: 'a', since: 100 });
    expect(stepLatchedHold(s.state, 'a', 599, HOLD).confirmed).toBeNull();
    expect(stepLatchedHold(s.state, 'a', 600, HOLD).confirmed).toBe('a');
  });
});
