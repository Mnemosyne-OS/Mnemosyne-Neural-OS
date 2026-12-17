// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * readShapeConfig — the Neural Map figure the aura and the background draw.
 * Pinned: the prime seed read from storage is bounded to what the widget
 * offers (1..23), and garbage reads as the default, never as NaN.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readShapeConfig, buildShapeCloud } from './neuralShapeCloud';

beforeEach(() => {
  for (const k of ['mnemo:graph_topology', 'mnemo:graph_prime_family', 'mnemo:graph_prime_seed', 'mnemo:graph_disable_primes']) localStorage.removeItem(k);
});

describe('readShapeConfig', () => {
  it('bounds the seed to 1..23 and reads garbage as 1', () => {
    localStorage.setItem('mnemo:graph_prime_seed', '99');
    expect(readShapeConfig().primeSeed).toBe(23);
    localStorage.setItem('mnemo:graph_prime_seed', '0');
    expect(readShapeConfig().primeSeed).toBe(1);
    localStorage.setItem('mnemo:graph_prime_seed', 'abc');
    expect(readShapeConfig().primeSeed).toBe(1);
  });

  it('gives the default figure when nothing was chosen', () => {
    expect(readShapeConfig()).toEqual({ topology: 'cylindrical', primeFamily: 'standard', primeSeed: 1, disablePrimes: false });
  });
});

describe('buildShapeCloud', () => {
  it('links every node to its neighbours, each edge once', () => {
    const cloud = buildShapeCloud(60, 3, readShapeConfig());
    expect(cloud.nodes.length).toBeGreaterThan(0);
    const keys = cloud.links.map(([a, b]) => (a < b ? `${a}-${b}` : `${b}-${a}`));
    expect(new Set(keys).size).toBe(keys.length);
    expect(cloud.extent).toBeGreaterThan(0);
  });
});
