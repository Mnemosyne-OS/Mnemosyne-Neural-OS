// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { awaitStep, initialTourState, tourReducer, type Tour } from './tourMachine';

const step = (id: string) => ({ id, targets: ['#x'], titleKey: 'a', bodyKey: 'b', ghost: 'point' as const });
const TOUR: Tour = { id: 't', titleKey: 't', steps: [step('a'), step('b'), step('c')] };

describe('tourReducer', () => {
  it('walks forward, then finishes past the last step', () => {
    let s = initialTourState(TOUR);
    s = tourReducer(s, { type: 'next' });
    s = tourReducer(s, { type: 'next' });
    expect(s).toEqual({ index: 2, total: 3, finished: false });
    s = tourReducer(s, { type: 'next' });
    expect(s.finished).toBe(true);
    expect(tourReducer(s, { type: 'next' })).toBe(s);
  });

  it('never goes below the first step, and goes back from the end card to the last step', () => {
    const s = initialTourState(TOUR);
    expect(tourReducer(s, { type: 'prev' }).index).toBe(0);
    const done = { index: 2, total: 3, finished: true };
    expect(tourReducer(done, { type: 'prev' })).toEqual({ index: 2, total: 3, finished: false });
  });

  it('restarts at the first step', () => {
    expect(tourReducer({ index: 2, total: 3, finished: true }, { type: 'restart' })).toEqual({ index: 0, total: 3, finished: false });
  });

  it('a tour with no step is finished at once', () => {
    expect(initialTourState({ id: 'e', titleKey: 'e', steps: [] }).finished).toBe(true);
  });
});

describe('awaitStep', () => {
  it('is not met by a menu still on screen from the step before', () => {
    let s = { armed: false, met: false };
    s = awaitStep(s, true);
    s = awaitStep(s, true);
    expect(s.met).toBe(false);
  });

  it('is met when the menu appears after it was seen gone', () => {
    let s = { armed: false, met: false };
    s = awaitStep(s, true);
    s = awaitStep(s, false);
    expect(s.met).toBe(false);
    s = awaitStep(s, true);
    expect(s.met).toBe(true);
    expect(awaitStep(s, false).met).toBe(true);
  });
});
