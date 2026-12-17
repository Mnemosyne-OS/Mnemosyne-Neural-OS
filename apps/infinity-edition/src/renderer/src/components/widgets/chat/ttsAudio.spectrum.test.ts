// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * getTtsSpectrum — the light behind the orb reads her spectrum every frame
 * (doc 31 §11.2). 🚨 Before anything has played it answers false and opens
 * NOTHING: going through ttsOutput() would create an AudioContext from a
 * paint loop, on every machine that opens the orb without a word spoken yet.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe('getTtsSpectrum', () => {
  it('answers false and opens no AudioContext while nothing has played', async () => {
    const created = vi.fn();
    vi.stubGlobal('AudioContext', class { constructor() { created(); } });
    const { getTtsSpectrum } = await import('./ttsAudio');
    const out = new Uint8Array(128).fill(7);
    expect(getTtsSpectrum(out)).toBe(false);
    expect(created).not.toHaveBeenCalled();
    expect(out.every(b => b === 7)).toBe(true); // left untouched
  });

  it('reads the analyser once playback created it', async () => {
    const getByteFrequencyData = vi.fn((a: Uint8Array) => a.fill(200));
    vi.stubGlobal('AudioContext', class {
      state = 'running';
      destination = {};
      createAnalyser() { return { fftSize: 0, smoothingTimeConstant: 0, connect() {}, getByteFrequencyData }; }
    });
    const { getTtsSpectrum, ttsOutput } = await import('./ttsAudio');
    ttsOutput(); // what playback does
    const out = new Uint8Array(128);
    expect(getTtsSpectrum(out)).toBe(true);
    expect(out[0]).toBe(200);
  });
});
