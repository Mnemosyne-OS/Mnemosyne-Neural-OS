// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  Resampler, LevelWindows, PcmRing, calibrationFrom, int16ToBytes, floatToInt16, toDb, WINDOW_SAMPLES,
} from './guardSignal';

function sine(n: number, rate: number, hz: number, amp = 0.5): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = amp * Math.sin((2 * Math.PI * hz * i) / rate);
  return out;
}

describe('Resampler', () => {
  it('48 kHz → 16 kHz keeps one sample in three, across chunk boundaries', () => {
    const one = new Resampler(48_000).push(sine(48_000, 48_000, 200));
    const r = new Resampler(48_000);
    const src = sine(48_000, 48_000, 200);
    const parts: Float32Array[] = [];
    for (let i = 0; i < src.length; i += 1234) parts.push(r.push(src.subarray(i, i + 1234)));
    const chunked = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) { chunked.set(p, o); o += p.length; }
    expect(one.length).toBeGreaterThanOrEqual(15_999);
    expect(one.length).toBeLessThanOrEqual(16_001);
    expect(chunked.length).toBe(one.length);
    for (let i = 0; i < one.length; i += 997) expect(chunked[i]).toBeCloseTo(one[i] ?? 0, 6);
  });

  it('44.1 kHz gives one second of 16 kHz for one second of input', () => {
    const out = new Resampler(44_100).push(sine(44_100, 44_100, 100));
    expect(Math.abs(out.length - 16_000)).toBeLessThanOrEqual(1);
  });

  it('16 kHz passes through', () => {
    const src = sine(320, 16_000, 100);
    expect(Array.from(new Resampler(16_000).push(src))).toEqual(Array.from(src));
  });
});

describe('LevelWindows', () => {
  it('one level per 50 ms, on the stream clock', () => {
    const w = new LevelWindows();
    const out = w.push(sine(16_000, 16_000, 440, 0.5));
    expect(out).toHaveLength(20);
    expect(out[0]?.atMs).toBe(50);
    expect(out[19]?.atMs).toBe(1000);
    // A 0.5 sine has an RMS of 0.354 → −9.0 dBFS.
    expect(out[5]?.db).toBeCloseTo(-9.03, 1);
  });

  it('silence is −Infinity, never a fabricated floor', () => {
    expect(new LevelWindows().push(new Float32Array(WINDOW_SAMPLES))[0]?.db).toBe(-Infinity);
    expect(toDb(0)).toBe(-Infinity);
  });
});

describe('PcmRing', () => {
  it('keeps the last N seconds in order', () => {
    const ring = new PcmRing(1 / 16_000 * 4); // 4 samples
    ring.push(Float32Array.from([0.1, 0.2, 0.3]));
    expect(ring.snapshot().length).toBe(3);
    ring.push(Float32Array.from([0.4, 0.5, 0.6]));
    expect(Array.from(ring.snapshot())).toEqual([0.3, 0.4, 0.5, 0.6].map(floatToInt16));
  });

  it('writes little-endian bytes', () => {
    expect(Array.from(int16ToBytes(Int16Array.from([1, -2])))).toEqual([1, 0, 0xfe, 0xff]);
  });
});

describe('calibration is a measurement', () => {
  it('floor = p95, peak = max', () => {
    const levels = Array.from({ length: 1000 }, (_, i) => -60 + (i % 100) / 10); // -60 .. -50.1
    const r = calibrationFrom(levels);
    expect(r).toEqual({ ok: true, floorDb: -50.5, peakDb: -50.1, windows: 1000 });
  });

  it('refuses too short and a silent track', () => {
    expect(calibrationFrom(new Array(50).fill(-40))).toEqual({ ok: false, reason: 'too-short' });
    expect(calibrationFrom(new Array(400).fill(-Infinity))).toEqual({ ok: false, reason: 'silent' });
  });
});
