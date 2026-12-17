// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * listenClock.test.ts — the seconds really played (doc 199 §3).
 */
import { describe, it, expect } from 'vitest';
import { isDue, lose, startClock, thresholdS, tick, type ListenClock } from './listenClock';

const RULE: MusicListenRule = { minTrackS: 30, fraction: 0.5, capS: 240 };
const play = (c: ListenClock, from: number, to: number, step = 0.25): ListenClock => {
  let x = c;
  for (let t = from; t <= to + 1e-9; t += step) x = tick(x, t);
  return x;
};

describe('tick', () => {
  it('counts the steps of playback', () => {
    expect(play(startClock(), 0, 10).playedS).toBeCloseTo(10, 5);
  });

  it('🚨 a seek forward adds nothing: 10 s played then a jump to the end is 10 s', () => {
    let c = play(startClock(), 0, 10);
    c = tick(c, 190);
    c = play(c, 190.25, 192);
    expect(c.playedS).toBeCloseTo(12, 5);
  });

  it('a step back (seek or restart) adds nothing, then playback counts again', () => {
    let c = play(startClock(), 50, 60);
    c = tick(c, 0);
    c = play(c, 0.25, 5);
    expect(c.playedS).toBeCloseTo(15, 5);
  });

  it('after a pause the first step only sets the base', () => {
    let c = play(startClock(), 0, 10);
    c = lose(c);
    c = tick(c, 10.25);
    expect(c.playedS).toBeCloseTo(10, 5);
    expect(tick(c, 10.5).playedS).toBeCloseTo(10.25, 5);
  });

  it('a non-finite time changes nothing', () => {
    const c = play(startClock(), 0, 2);
    expect(tick(c, Number.NaN)).toBe(c);
  });
});

describe('thresholdS / isDue', () => {
  it('mirrors main: half, capped, jingles never', () => {
    expect(thresholdS(RULE, 200)).toBe(100);
    expect(thresholdS(RULE, 5879)).toBe(240);
    expect(thresholdS(RULE, 20)).toBeNull();
    expect(thresholdS(RULE, null)).toBe(240);
  });

  it('due once the threshold is reached, never twice, never without the rule', () => {
    const c = { ...startClock(), playedS: 100 };
    expect(isDue({ ...c, playedS: 99.9 }, RULE, 200)).toBe(false);
    expect(isDue(c, RULE, 200)).toBe(true);
    expect(isDue({ ...c, reported: true }, RULE, 200)).toBe(false);
    expect(isDue(c, null, 200)).toBe(false);
  });
});
