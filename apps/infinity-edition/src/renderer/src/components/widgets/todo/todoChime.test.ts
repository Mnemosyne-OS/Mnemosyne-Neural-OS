// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoChime.test.ts — the sound of a reminder, held where it can be held.
 *
 * jsdom has no Web Audio at all, so nothing here can prove a speaker moved. It
 * proves the part that decides WHAT is played: how long the ring lasts, how
 * loud it is, and that a file naming a sound nobody ships still rings.
 *
 * The complaint this answers (2026-08-30, Tony): "elles sont ridicules, on
 * n'entend rien" — one sound, half a second, at a tenth of full scale.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { ringPlan, planSeconds, playRing, stopRing, isRinging, resetChime, playTick, TICK_GAP_MS } from './todoChime';
import { defaultTone, RING_IDS, type RingTone } from './todoShared';

const tone = (over: Partial<RingTone> = {}): RingTone => ({ ...defaultTone(), ...over });

describe('ringPlan — how long it rings', () => {
  it('fills the asked-for length instead of stopping after one figure', () => {
    const short = ringPlan(tone({ ringSeconds: 1 }));
    const long = ringPlan(tone({ ringSeconds: 10 }));
    expect(short.length).toBeGreaterThan(0);
    expect(long.length).toBeGreaterThan(short.length * 5);
    // The tail of the last note is allowed past the line; the ring must not be
    // wildly longer than what was asked for.
    expect(planSeconds(long)).toBeGreaterThan(9);
    expect(planSeconds(long)).toBeLessThan(11);
  });

  it('never starts a note past the end — 1s means about a second', () => {
    for (const ring of RING_IDS) {
      const plan = ringPlan(tone({ ring, ringSeconds: 1 }));
      expect(plan.length).toBeGreaterThan(0);
      expect(Math.max(...plan.map(n => n.at))).toBeLessThan(1);
    }
  });

  it('🚨 is far louder than the half-second beep it replaces', () => {
    // The old chime peaked at 0.10 whatever happened. Anything at or below that
    // at the DEFAULT volume means the complaint was not fixed.
    const peak = Math.max(...ringPlan(tone()).map(n => n.peak));
    expect(peak).toBeGreaterThan(0.4);
  });

  it('follows the slider, and 0 is silence rather than a floor', () => {
    const quiet = Math.max(...ringPlan(tone({ volume: 0 })).map(n => n.peak));
    const loud = Math.max(...ringPlan(tone({ volume: 1 })).map(n => n.peak));
    expect(quiet).toBeLessThan(loud / 5);
    expect(loud).toBeLessThanOrEqual(0.85);
  });

  it('lifts an unanswered ring a little without ever passing the ceiling', () => {
    const first = Math.max(...ringPlan(tone({ volume: 0.5 }), 0).map(n => n.peak));
    const fifth = Math.max(...ringPlan(tone({ volume: 0.5 }), 1).map(n => n.peak));
    expect(fifth).toBeGreaterThan(first);
    expect(Math.max(...ringPlan(tone({ volume: 1 }), 1).map(n => n.peak))).toBeLessThanOrEqual(0.85);
  });

  it('🚨 a sound this build does not know still RINGS', () => {
    // A hand-edited file, or one written by a later build. Falling back is the
    // whole point: an alarm that goes silent because of a typo in a field
    // nobody looks at is an alarm that failed without saying so.
    const plan = ringPlan({ ring: 'foghorn' as never, volume: 0.7, ringSeconds: 3 });
    expect(plan.length).toBeGreaterThan(0);
  });

  it('survives a file where every number is nonsense', () => {
    const plan = ringPlan({ ring: 'chime', volume: NaN, ringSeconds: NaN });
    expect(plan.length).toBeGreaterThan(0);
    expect(plan.every(n => Number.isFinite(n.peak) && Number.isFinite(n.at))).toBe(true);
  });

  it('gives each sound its own shape — five names, five figures', () => {
    const shapes = RING_IDS.map(ring => JSON.stringify(ringPlan(tone({ ring, ringSeconds: 2 }))));
    expect(new Set(shapes).size).toBe(RING_IDS.length);
  });
});

describe('playing it where there is no audio at all', () => {
  it('reports failure instead of throwing, and claims nothing is ringing', () => {
    resetChime();
    // jsdom: no AudioContext. This is the same path as a machine with no output
    // device, and the visual alert is what carries the reminder there.
    expect(playRing(tone())).toBe(false);
    expect(isRinging()).toBe(false);
    expect(() => stopRing()).not.toThrow();
  });
});

describe('playTick — the detent of a wheel', () => {
  afterEach(() => { vi.unstubAllGlobals(); resetChime(); });

  /** A fake Web Audio that records the pitch of each click. */
  function fakeAudio() {
    const freqs: number[] = [];
    const param = () => ({ setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() });
    class FakeCtx {
      currentTime = 0;
      destination = {};
      resume = () => Promise.resolve();
      createGain() { return { gain: param(), connect: (n: unknown) => n }; }
      createOscillator() {
        const frequency = { setValueAtTime: (f: number) => { freqs.push(f); } };
        return { type: '', frequency, connect: (n: unknown) => n, start: vi.fn(), stop: vi.fn() };
      }
    }
    vi.stubGlobal('AudioContext', FakeCtx);
    return freqs;
  }

  it('clicks higher going up than going down', () => {
    resetChime();
    const freqs = fakeAudio();
    expect(playTick(1, 1_000)).toBe(true);
    expect(playTick(-1, 2_000)).toBe(true);
    expect(freqs[0]).toBeGreaterThan(freqs[1] ?? Infinity);
  });

  it('a fast spin is thinned to one click per gap, never a buzz', () => {
    resetChime();
    const freqs = fakeAudio();
    expect(playTick(1, 1_000)).toBe(true);
    expect(playTick(1, 1_000 + TICK_GAP_MS - 1)).toBe(false);
    expect(playTick(1, 1_000 + TICK_GAP_MS)).toBe(true);
    expect(freqs).toHaveLength(2);
  });

  it('stays silent without throwing where there is no audio', () => {
    resetChime();
    expect(playTick(1, 5_000)).toBe(false);
  });
});
