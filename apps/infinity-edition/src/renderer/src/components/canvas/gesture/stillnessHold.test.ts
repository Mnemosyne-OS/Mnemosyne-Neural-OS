// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { stepStillness, initialStillnessState } from './stillnessHold';

describe('stepStillness', () => {
  it('is never still on the first frame — nothing to compare against yet', () => {
    const r = stepStillness(initialStillnessState(), { x: 0.5, y: 0.5 }, 0.01);
    expect(r.still).toBe(false);
    expect(r.state.last).toEqual({ x: 0.5, y: 0.5 });
  });

  it('reports still when the point barely moved', () => {
    const first = stepStillness(initialStillnessState(), { x: 0.5, y: 0.5 }, 0.01);
    const r = stepStillness(first.state, { x: 0.505, y: 0.5 }, 0.01);
    expect(r.still).toBe(true);
  });

  it('reports NOT still when the point moved past the floor', () => {
    const first = stepStillness(initialStillnessState(), { x: 0.5, y: 0.5 }, 0.01);
    const r = stepStillness(first.state, { x: 0.6, y: 0.5 }, 0.01);
    expect(r.still).toBe(false);
  });

  it('a null point resets tracking rather than reporting stillness', () => {
    const first = stepStillness(initialStillnessState(), { x: 0.5, y: 0.5 }, 0.01);
    const r = stepStillness(first.state, null, 0.01);
    expect(r.still).toBe(false);
    expect(r.state).toEqual(initialStillnessState());
  });

  it('always updates the reference point, still or not, so drift accumulates correctly', () => {
    let state = initialStillnessState();
    state = stepStillness(state, { x: 0.5, y: 0.5 }, 0.01).state;
    state = stepStillness(state, { x: 0.51, y: 0.5 }, 0.01).state; // small step, "still"
    expect(state.last).toEqual({ x: 0.51, y: 0.5 });
  });
});
