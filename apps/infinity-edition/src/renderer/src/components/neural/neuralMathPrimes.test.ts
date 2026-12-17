// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * neuralMath — the prime families the graph lays nodes out on.
 *
 * `calculatePrimeLayout` turns the n-th member of a prime family into a polar
 * position: `r = sqrt(p) * 6`, `theta = p * 2.399963`. So a family that returns
 * the same value twice puts two nodes in the same place, and a family that
 * returns one value forever puts the whole graph on one point.
 *
 * Both happened. The two cached families restarted their scan of the prime
 * sequence at zero on every call while keeping the cache they had already
 * filled, so each call re-pushed values that were already there. Measured
 * before the fix, asking for indices 0..11 in order: twin gave
 * 3,5,3,5,3,5,3,5,3,5,3,5 and sophie gave 2,2,2,2,2,2,2,2,2,2,2,2 — two radii
 * for one family, a single point for the other.
 *
 * The second half of the defect is subtler and is what these tests pin hardest:
 * the answer depended on the ORDER the caller asked. The graph widget and the
 * canvas backdrop are two instances of the same component asking for different
 * ranges, from a pair of functions whose docblocks promise determinism.
 */
import { describe, it, expect, vi } from 'vitest';

/** A fresh module, so the module-level caches start empty. */
async function fresh() {
  vi.resetModules();
  return import('./neuralMath');
}

/** Members of the twin-prime pairs, in order: (3,5) (5,7) (11,13) (17,19)… */
const TWIN = [3, 5, 5, 7, 11, 13, 17, 19, 29, 31, 41, 43];
/** p such that 2p+1 is also prime. */
const SOPHIE = [2, 3, 5, 11, 23, 29, 41, 53, 83, 89, 113, 131];

describe('getNthTwinPrime', () => {
  it('walks the twin primes when asked in order', async () => {
    const { getNthTwinPrime } = await fresh();
    const got = TWIN.map((_, i) => getNthTwinPrime(i));
    expect(got).toEqual(TWIN);
  });

  it('gives the same answer when the caller jumps straight to a high index', async () => {
    // Order-independence, on a cold cache: this is the shape the graph and its
    // backdrop actually hit, and it is what "deterministic" has to mean.
    const { getNthTwinPrime } = await fresh();
    expect(getNthTwinPrime(11)).toBe(43);
    expect(getNthTwinPrime(0)).toBe(3);
    expect(getNthTwinPrime(6)).toBe(17);
  });

  it('never repeats the same pair, which is what the old cache did', async () => {
    const { getNthTwinPrime } = await fresh();
    const first12 = TWIN.map((_, i) => getNthTwinPrime(i));
    // 5 legitimately appears twice — it closes (3,5) and opens (5,7). Anything
    // beyond that is the cache eating its own tail.
    const counts = new Map<number, number>();
    for (const v of first12) counts.set(v, (counts.get(v) ?? 0) + 1);
    expect([...counts.values()].filter(c => c > 1)).toEqual([2]);
    expect(counts.get(5)).toBe(2);
  });
});

describe('getNthSophieGermain', () => {
  it('walks the Sophie Germain primes when asked in order', async () => {
    const { getNthSophieGermain } = await fresh();
    const got = SOPHIE.map((_, i) => getNthSophieGermain(i));
    expect(got).toEqual(SOPHIE);
  });

  it('gives the same answer when the caller jumps straight to a high index', async () => {
    const { getNthSophieGermain } = await fresh();
    expect(getNthSophieGermain(7)).toBe(53);
    expect(getNthSophieGermain(0)).toBe(2);
    expect(getNthSophieGermain(4)).toBe(23);
  });

  it('returns twelve DISTINCT values, not one value twelve times', async () => {
    const { getNthSophieGermain } = await fresh();
    const got = SOPHIE.map((_, i) => getNthSophieGermain(i));
    expect(new Set(got).size).toBe(12);
  });

  it('only returns p when 2p+1 is prime', async () => {
    const { getNthSophieGermain, isPrime } = await fresh();
    for (let i = 0; i < 12; i++) {
      const p = getNthSophieGermain(i);
      expect(isPrime(2 * p + 1), `2*${p}+1 should be prime`).toBe(true);
    }
  });
});

describe('calculatePrimeLayout', () => {
  it('spreads twin-family nodes over distinct positions', async () => {
    const { calculatePrimeLayout } = await fresh();
    const spots = Array.from({ length: 12 }, (_, i) => calculatePrimeLayout(i, 'twin', 1));
    const distinct = new Set(spots.map(s => `${s.r.toFixed(4)}|${s.theta.toFixed(4)}`));
    // 12 indices, 11 distinct spots: the repeated 5 is the real twin sequence,
    // not the cache defect. Before the fix there were TWO.
    expect(distinct.size).toBe(11);
  });

  it('does not stack every Sophie-Germain node on one point', async () => {
    const { calculatePrimeLayout } = await fresh();
    const spots = Array.from({ length: 12 }, (_, i) => calculatePrimeLayout(i, 'sophie', 1));
    const distinct = new Set(spots.map(s => `${s.r.toFixed(4)}|${s.theta.toFixed(4)}`));
    expect(distinct.size).toBe(12);
  });

  it('leaves the uncached families alone', async () => {
    // standard/icard/trochet/nieman read getNthPrime directly and were never
    // affected; asserting it keeps the fix from being read as wider than it is.
    const { calculatePrimeLayout } = await fresh();
    for (const family of ['standard', 'icard', 'trochet', 'nieman']) {
      const spots = Array.from({ length: 8 }, (_, i) => calculatePrimeLayout(i, family, 1));
      const distinct = new Set(spots.map(s => `${s.r.toFixed(4)}|${s.theta.toFixed(4)}`));
      expect(distinct.size, `${family} should spread its nodes`).toBe(8);
    }
  });
});
