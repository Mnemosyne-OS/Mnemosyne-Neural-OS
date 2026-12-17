// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The wake listener's 20 s of memory (doc 165 §5). Indices are absolute, the
 * ring overwrites itself, and a span it no longer holds whole is refused:
 * a sentence with its first word cut is a different sentence.
 */
import { describe, it, expect } from 'vitest';
import { WakeRing, toInt16Pcm } from './wakeRing';

const seq = (from: number, n: number) => Float32Array.from({ length: n }, (_, i) => from + i);

describe('WakeRing', () => {
  it('hands back exactly the samples asked for, by absolute index', () => {
    const r = new WakeRing(10);
    r.push(seq(0, 4));
    r.push(seq(4, 3));
    expect(r.total).toBe(7);
    expect(Array.from(r.slice(2, 6)!)).toEqual([2, 3, 4, 5]);
  });

  it('wraps around the end of its buffer', () => {
    const r = new WakeRing(10);
    r.push(seq(0, 8));
    r.push(seq(8, 6)); // 8..13, written over 0..3
    expect(Array.from(r.slice(6, 14)!)).toEqual([6, 7, 8, 9, 10, 11, 12, 13]);
  });

  it('🎭 refuses a span partly overwritten, never a shorter slice passed off as the whole', () => {
    const r = new WakeRing(10);
    r.push(seq(0, 15));
    expect(r.slice(4, 12)).toBeNull(); // 4 is gone (the ring holds 5..14)
    expect(Array.from(r.slice(5, 7)!)).toEqual([5, 6]);
  });

  it('refuses a span that has not arrived yet, and nonsense', () => {
    const r = new WakeRing(10);
    r.push(seq(0, 5));
    expect(r.slice(3, 6)).toBeNull();
    expect(r.slice(4, 4)).toBeNull();
    expect(r.slice(-1, 2)).toBeNull();
    expect(r.slice(1.5, 3)).toBeNull();
  });

  it('a chunk longer than the ring keeps its tail and still counts every sample', () => {
    const r = new WakeRing(4);
    r.push(seq(0, 9));
    expect(r.total).toBe(9);
    expect(Array.from(r.slice(5, 9)!)).toEqual([5, 6, 7, 8]);
  });

  it('reset starts the count again at 0 (a new listen, a new stream in the engine)', () => {
    const r = new WakeRing(10);
    r.push(seq(0, 5));
    r.reset();
    expect(r.total).toBe(0);
    expect(r.slice(0, 1)).toBeNull();
  });
});

describe('toInt16Pcm', () => {
  it('little-endian 16-bit, clipped at full scale', () => {
    const v = new DataView(toInt16Pcm(Float32Array.from([0, 1, -1, 2, -2, 0.5])));
    expect([0, 1, 2, 3, 4, 5].map(i => v.getInt16(i * 2, true))).toEqual([0, 32767, -32768, 32767, -32768, 16384]);
  });
});
