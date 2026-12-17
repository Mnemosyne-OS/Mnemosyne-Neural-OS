// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * auraVoice — her voice, as the aura reads it: a smoothed loudness, sixteen
 * spectrum bands, and the attack of each syllable.
 *
 * The orb already moves with the loudness (`getTtsLevel`). The aura adds the
 * two things a single number cannot carry: WHERE the energy sits (low vowels vs
 * bright consonants, folded into bands) and WHEN a syllable lands (the onset,
 * which fires shockwaves and pulse bursts). Without onsets a loud reply reads as
 * a steady glow; with them the light keeps time with the words.
 *
 * Pure: the caller reads the analyser and hands the bytes over.
 *
 * @module shell/voice/aura/auraVoice
 */
import { BAND_COUNT, ease } from './auraKit';

/** Bins of the shared TTS analyser (fftSize 256 → 128 bins of ~187 Hz at 48 kHz). */
export const SPECTRUM_BINS = 128;

/**
 * Highest bin folded into the bands. Speech carries almost nothing above
 * ~13 kHz, and bands spread over empty bins would sit dark forever.
 */
const TOP_BIN = 72;

/** Byte level (0..1) under which a bin counts as silent, and the span above it mapped to 0..1. */
const SPECTRUM_FLOOR = 0.3;
const SPECTRUM_SPAN = 0.55;

/** A rise of the loudness over its slow average larger than this is an attack. */
const ONSET_RISE = 0.16;
/** No second attack within this many seconds (a syllable is ~200 ms). */
const ONSET_REFRACTORY_S = 0.14;

/** Log-spaced bin edges, so the low bands are not one bin wide and empty. */
export const BAND_EDGES: readonly number[] = (() => {
  const edges: number[] = [];
  for (let i = 0; i <= BAND_COUNT; i++) {
    const e = Math.round(Math.pow(TOP_BIN, i / BAND_COUNT));
    edges.push(Math.max(i + 1, e)); // strictly increasing: every band owns a bin
  }
  return edges;
})();

export interface VoiceState {
  level: number;
  /** Slow average the attacks are measured against. */
  slow: number;
  onset: number;
  onsetFired: boolean;
  cooldown: number;
  bands: Float32Array;
}

/** A silent voice: the aura starts dark and lets the first syllable land. */
export function createVoiceState(): VoiceState {
  return { level: 0, slow: 0, onset: 0, onsetFired: false, cooldown: 0, bands: new Float32Array(BAND_COUNT) };
}

/**
 * Advances the voice by `dt` seconds.
 *
 * @param raw - Loudness this frame, 0..1 (0 when she is not speaking).
 * @param spectrum - The analyser's byte magnitudes, or null when none was read:
 *   the bands then fall back to silence, they are never invented from the level.
 */
export function stepVoice(v: VoiceState, raw: number, spectrum: Uint8Array | null, dt: number): void {
  const target = raw > 1 ? 1 : raw > 0 ? raw : 0;
  // Fast attack, slower release: a syllable lands at once and lets go gently.
  v.level += (target - v.level) * ease(target > v.level ? 30 : 8, dt);
  v.slow += (target - v.slow) * ease(2.5, dt);

  v.cooldown = Math.max(0, v.cooldown - dt);
  v.onsetFired = false;
  if (v.cooldown === 0 && target - v.slow > ONSET_RISE) {
    v.onset = 1;
    v.onsetFired = true;
    v.cooldown = ONSET_REFRACTORY_S;
  } else {
    v.onset *= Math.exp(-dt * 5.5);
  }

  for (let i = 0; i < BAND_COUNT; i++) {
    let value = 0;
    if (spectrum) {
      const lo = BAND_EDGES[i] ?? 1;
      const hi = Math.min(spectrum.length, BAND_EDGES[i + 1] ?? lo + 1);
      let sum = 0, n = 0;
      for (let b = lo; b < hi; b++) { sum += spectrum[b] ?? 0; n++; }
      const mean = n > 0 ? sum / n / 255 : 0;
      // The analyser's bytes are DECIBELS mapped onto 0..255, not amplitudes:
      // speech sits around 0.5-0.85 in its strong bins, so a plain gain pins
      // the low bands at 1 for the whole reply. Floor, stretch, and lift the
      // highs a little (speech is quieter there).
      value = Math.min(1, Math.pow(Math.max(0, (mean - SPECTRUM_FLOOR) / SPECTRUM_SPAN), 1.2) * (1 + i * 0.05));
    }
    const cur = v.bands[i] ?? 0;
    v.bands[i] = cur + (value - cur) * ease(value > cur ? 24 : 7, dt);
  }
}

/**
 * A voice that is not there: the studio preview speaks with it so the effect
 * can be judged without anyone talking. Phrases of ~2.8 s, a pause, syllables
 * at ~4.6 Hz, and three moving formant bumps written into `out`.
 *
 * @returns The loudness (0..1) and whether this instant is inside a phrase.
 */
export function demoVoice(t: number, out: Uint8Array): { level: number; speaking: boolean } {
  const cycle = t % 4.2;
  const speaking = cycle < 2.8;
  const phrase = speaking ? Math.sin((cycle / 2.8) * Math.PI) ** 0.35 : 0;
  const syll = Math.max(0, Math.sin(Math.PI * 2 * 4.6 * t + 0.8 * Math.sin(Math.PI * 2 * 1.3 * t)));
  const stress = 0.55 + 0.45 * Math.sin(Math.PI * 2 * 0.7 * t + 1.1);
  const env = phrase * Math.pow(syll, 0.6) * stress;
  const f1 = 6 + 2 * Math.sin(t * 3.1), f2 = 16 + 4 * Math.sin(t * 2.1 + 0.6), f3 = 34 + 6 * Math.sin(t * 1.4);
  for (let b = 0; b < out.length; b++) {
    const a = Math.exp(-((b - f1) ** 2) / 18) + 0.7 * Math.exp(-((b - f2) ** 2) / 40) + 0.38 * Math.exp(-((b - f3) ** 2) / 120);
    // Written on the analyser's decibel-like scale, like the real thing.
    const lin = env * a;
    out[b] = lin > 0.004 ? Math.min(255, Math.round(255 * (0.3 + 0.62 * Math.sqrt(lin)))) : 0;
  }
  return { level: env * 0.9, speaking };
}
