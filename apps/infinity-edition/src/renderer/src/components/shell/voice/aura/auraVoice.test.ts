// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * auraVoice — her voice as the light reads it. What is pinned:
 *  - every band owns at least one bin (no band dark forever);
 *  - a syllable attack fires ONCE, then waits out its refractory time;
 *  - the bands come from the spectrum and NEVER from the loudness alone;
 *  - the analyser's bytes are decibels: a quiet floor reads as silence;
 *  - the simulated voice pauses between phrases.
 */
import { describe, it, expect } from 'vitest';
import { BAND_EDGES, SPECTRUM_BINS, createVoiceState, demoVoice, stepVoice } from './auraVoice';
import { BAND_COUNT } from './auraKit';

const DT = 1 / 60;

function run(v: ReturnType<typeof createVoiceState>, raw: number, spectrum: Uint8Array | null, frames: number) {
  let fired = 0;
  for (let i = 0; i < frames; i++) { stepVoice(v, raw, spectrum, DT); if (v.onsetFired) fired++; }
  return fired;
}

describe('BAND_EDGES', () => {
  it('splits the bins into strictly increasing bands inside the analyser', () => {
    expect(BAND_EDGES).toHaveLength(BAND_COUNT + 1);
    for (let i = 1; i < BAND_EDGES.length; i++) {
      expect(BAND_EDGES[i] ?? 0).toBeGreaterThan(BAND_EDGES[i - 1] ?? 0);
    }
    expect(BAND_EDGES[0]).toBeGreaterThanOrEqual(1); // bin 0 is DC, never speech
    expect(BAND_EDGES[BAND_COUNT] ?? Infinity).toBeLessThanOrEqual(SPECTRUM_BINS);
  });
});

describe('stepVoice — loudness and attacks', () => {
  it('stays dark and silent in silence', () => {
    const v = createVoiceState();
    expect(run(v, 0, null, 120)).toBe(0);
    expect(v.level).toBe(0);
    expect(v.onset).toBe(0);
  });

  it('fires one attack when the voice jumps, not one per frame', () => {
    const v = createVoiceState();
    run(v, 0, null, 30);
    // Held loud for 0.1 s: shorter than the refractory window plus the slow
    // average catching up, so exactly one attack.
    expect(run(v, 0.9, null, 6)).toBe(1);
    expect(v.onset).toBeGreaterThan(0.5);
  });

  it('lands fast and lets go slower', () => {
    const up = createVoiceState();
    run(up, 1, null, 6); // 0.1 s
    expect(up.level).toBeGreaterThan(0.9);
    const down = createVoiceState();
    run(down, 1, null, 60);
    run(down, 0, null, 6); // 0.1 s of silence
    expect(down.level).toBeGreaterThan(0.3);
    expect(1 - down.level).toBeLessThan(up.level);
  });

  it('fires again on the next syllable after the refractory time', () => {
    const v = createVoiceState();
    let fired = 0;
    for (let syl = 0; syl < 4; syl++) {
      fired += run(v, 0, null, 20);
      fired += run(v, 0.9, null, 8);
    }
    expect(fired).toBe(4);
  });
});

describe('stepVoice — spectrum bands', () => {
  it('lights the band that owns the loud bins, and only that one', () => {
    const v = createVoiceState();
    const spec = new Uint8Array(SPECTRUM_BINS);
    const lo = BAND_EDGES[6] ?? 0, hi = BAND_EDGES[7] ?? 0;
    for (let b = lo; b < hi; b++) spec[b] = 240;
    run(v, 0.5, spec, 30);
    expect(v.bands[6] ?? 0).toBeGreaterThan(0.6);
    for (let i = 0; i < BAND_COUNT; i++) if (i !== 6) expect(v.bands[i] ?? 0).toBeLessThan(0.01);
  });

  it('never invents bands from the loudness when no spectrum was read', () => {
    const v = createVoiceState();
    run(v, 1, null, 60);
    expect(v.level).toBeGreaterThan(0.9);
    expect(Array.from(v.bands).every(b => b === 0)).toBe(true);
  });

  it('reads the decibel floor as silence', () => {
    const v = createVoiceState();
    const spec = new Uint8Array(SPECTRUM_BINS).fill(Math.round(0.25 * 255));
    run(v, 0.5, spec, 60);
    expect(Array.from(v.bands).every(b => b === 0)).toBe(true);
  });

  it('does not pin a loud band at 1 (the dB scale is stretched, not amplified)', () => {
    const v = createVoiceState();
    const spec = new Uint8Array(SPECTRUM_BINS).fill(Math.round(0.6 * 255));
    run(v, 0.5, spec, 60);
    expect(v.bands[0] ?? 0).toBeGreaterThan(0.3);
    expect(v.bands[0] ?? 1).toBeLessThan(0.8);
  });
});

describe('demoVoice', () => {
  it('speaks in phrases and pauses between them', () => {
    const out = new Uint8Array(SPECTRUM_BINS);
    const pause = demoVoice(3.5, out); // 3.5 s into a 4.2 s cycle: the pause
    expect(pause.speaking).toBe(false);
    expect(pause.level).toBe(0);
    expect(Array.from(out).every(b => b === 0)).toBe(true);
    let peak = 0;
    for (let t = 0; t < 2.8; t += 0.01) peak = Math.max(peak, demoVoice(t, out).level);
    expect(peak).toBeGreaterThan(0.5);
  });

  it('is deterministic (the same instant paints the same frame)', () => {
    const a = new Uint8Array(SPECTRUM_BINS), b = new Uint8Array(SPECTRUM_BINS);
    expect(demoVoice(1.234, a)).toEqual(demoVoice(1.234, b));
    expect(Array.from(a)).toEqual(Array.from(b));
  });
});
