// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * lib/guard/guardSignal.ts — the Guard's signal arithmetic (doc 152 §4, §5.1, §14).
 *
 * Pure: samples in, numbers out. No microphone, no clock, no React.
 *
 *  - {@link Resampler}: whatever rate the track delivers (48 kHz on the author's
 *    machine) → 16 kHz, the rate every clip of the app is written at.
 *  - {@link LevelWindows}: the level of each 50 ms window, in dBFS. 🚨 The
 *    detector judges 50 ms windows, never a one-second mean: measured on
 *    2026-10-14, three hand claps rose to −2.5 dBFS at the crest while the
 *    one-second RMS moved by 4 dB only (doc 152 §14).
 *  - {@link PcmRing}: the last N seconds, so a clip starts BEFORE the noise.
 *  - {@link calibrationFrom}: p95 of the windows = the floor. A measurement,
 *    never a chosen number.
 *
 * @module lib/guard/guardSignal
 */

export const CLIP_RATE = 16_000;
export const WINDOW_MS = 50;
export const WINDOW_SAMPLES = (CLIP_RATE * WINDOW_MS) / 1000; // 800

/** dBFS of an RMS value; −Infinity for silence (never a fabricated floor). */
export function toDb(rms: number): number {
  return rms > 0 ? 20 * Math.log10(rms) : -Infinity;
}

/**
 * Stateful linear-interpolation resampler, any input rate → {@link CLIP_RATE}.
 * State crosses chunk boundaries, so a stream cut into frames of any size
 * gives the same output as one long buffer.
 */
export class Resampler {
  private pos = 0; // position of the next output sample, in input samples, relative to `prev`
  private prev = 0; // last sample of the previous chunk
  private started = false;
  private readonly step: number;

  constructor(inRate: number, private readonly outRate = CLIP_RATE) {
    if (!Number.isFinite(inRate) || inRate <= 0) throw new Error(`bad input rate ${inRate}`);
    this.step = inRate / outRate;
  }

  push(input: Float32Array): Float32Array {
    if (input.length === 0) return new Float32Array(0);
    if (this.step === 1) return input.slice();
    const out: number[] = [];
    if (!this.started) {
      // The very first sample becomes `prev`; output sample 0 IS that sample (pos 0).
      this.started = true;
      this.prev = input[0] ?? 0;
      this.pos = 0;
      this.drain(input.subarray(1), out);
      return Float32Array.from(out);
    }
    this.drain(input, out);
    return Float32Array.from(out);
  }

  /** `pos` is measured from `prev` (index −1 of `input`). */
  private drain(input: Float32Array, out: number[]): void {
    const n = input.length;
    while (this.pos <= n) {
      const i = Math.floor(this.pos);
      const frac = this.pos - i;
      const a = i === 0 ? this.prev : (input[i - 1] ?? 0);
      const b = i >= n ? (n > 0 ? (input[n - 1] ?? 0) : this.prev) : (input[i] ?? 0);
      out.push(a + (b - a) * frac);
      this.pos += this.step;
    }
    this.pos -= n;
    if (n > 0) this.prev = input[n - 1] ?? 0;
  }
}

/** One 50 ms window. `atMs` = end of the window, on the stream's own clock. */
export interface LevelWindow {
  atMs: number;
  db: number;
}

/** Cuts a 16 kHz stream into 50 ms windows and reports each one's level. */
export class LevelWindows {
  private sum = 0;
  private n = 0;
  private samples = 0;

  push(input: Float32Array): LevelWindow[] {
    const out: LevelWindow[] = [];
    for (let i = 0; i < input.length; i++) {
      const x = input[i] ?? 0;
      this.sum += x * x;
      this.samples++;
      if (++this.n === WINDOW_SAMPLES) {
        out.push({ atMs: (this.samples * 1000) / CLIP_RATE, db: toDb(Math.sqrt(this.sum / WINDOW_SAMPLES)) });
        this.sum = 0;
        this.n = 0;
      }
    }
    return out;
  }
}

/**
 * The last `seconds` of a 16 kHz stream, as 16-bit PCM. Fixed memory: it
 * overwrites itself, and nothing reaches a disk unless something triggers.
 */
export class PcmRing {
  private readonly buf: Int16Array;
  private write = 0;
  private filled = 0;

  constructor(seconds: number) {
    this.buf = new Int16Array(Math.max(1, Math.round(seconds * CLIP_RATE)));
  }

  push(input: Float32Array): void {
    for (let i = 0; i < input.length; i++) {
      this.buf[this.write] = floatToInt16(input[i] ?? 0);
      this.write = (this.write + 1) % this.buf.length;
    }
    this.filled = Math.min(this.buf.length, this.filled + input.length);
  }

  /** Oldest first. Shorter than the ring until it has filled once. */
  snapshot(): Int16Array {
    const out = new Int16Array(this.filled);
    const start = (this.write - this.filled + this.buf.length) % this.buf.length;
    for (let i = 0; i < this.filled; i++) out[i] = this.buf[(start + i) % this.buf.length] ?? 0;
    return out;
  }

  /** Samples currently held. */
  get length(): number {
    return this.filled;
  }
}

export function floatToInt16(x: number): number {
  const c = Math.max(-1, Math.min(1, x));
  return c < 0 ? Math.round(c * 0x8000) : Math.round(c * 0x7fff);
}

export function float32ToInt16(input: Float32Array): Int16Array {
  const out = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) out[i] = floatToInt16(input[i] ?? 0);
  return out;
}

/** 16-bit PCM → little-endian bytes, whatever the platform's own order. */
export function int16ToBytes(pcm: Int16Array): Uint8Array {
  const out = new Uint8Array(pcm.length * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < pcm.length; i++) view.setInt16(i * 2, pcm[i] ?? 0, true);
  return out;
}

/** At least 10 s of windows before a calibration means anything. */
export const MIN_CALIBRATION_WINDOWS = 200;

export type CalibrationResult =
  | { ok: true; floorDb: number; peakDb: number; windows: number }
  | { ok: false; reason: 'too-short' | 'silent' };

/**
 * The floor of a room = the p95 of its 50 ms window levels; its peak = the
 * loudest window. 🎭 A track that rendered no finite level at all (muted,
 * dead device) is refused as `silent`, never stored as a floor of −∞ or 0.
 */
export function calibrationFrom(windowsDb: readonly number[]): CalibrationResult {
  if (windowsDb.length < MIN_CALIBRATION_WINDOWS) return { ok: false, reason: 'too-short' };
  const finite = windowsDb.filter(Number.isFinite).sort((a, b) => a - b);
  // More than half the windows without a level is a dead track, not a quiet room.
  if (finite.length < windowsDb.length / 2) return { ok: false, reason: 'silent' };
  const p95 = finite[Math.min(finite.length - 1, Math.floor(finite.length * 0.95))] ?? -Infinity;
  const peak = finite[finite.length - 1] ?? -Infinity;
  return { ok: true, floorDb: round1(p95), peakDb: round1(peak), windows: windowsDb.length };
}

function round1(x: number): number {
  return Math.round(x * 10) / 10;
}
