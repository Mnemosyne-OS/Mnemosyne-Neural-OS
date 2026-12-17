// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * calculateTopologyPosition, pinned before it is split (CONVENTIONS §4.3).
 *
 * Every figure the function knows, plus a name it does not (the default
 * helix), is asked for the same grid of points: the first and last of a
 * population, a population of one (the `total - 1 || 1` guards), a zero
 * radius, and indices past the attractors' cached length (they wrap). The
 * brain is asked with and without a vault region. `Math.random` (the flat
 * figure's jitter) is a fixed sequence restarted per scenario.
 *
 * The Lorenz and Rössler figures fill a module cache on first use: the
 * reference holds what that cache gave, so filling it in another order shows.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { afterEach, describe, it, vi } from 'vitest';
import { join } from 'node:path';
import { calculateTopologyPosition } from './neuralMath';
import { regionsByVault } from './neuralBrain';
import { checkGolden, playTwice } from '../../testing/goldenKit';

const TOPOLOGIES = [
  'brain', 'spherical', 'toroidal', 'flat', 'mobius', 'klein', 'lorenz', 'double_helix', 'trefoil', 'rossler',
  'dini', 'seashell', 'torus_knot', 'borromean', 'astroid', 'enneper', 'saddle', 'catenoid', 'clifford',
  'helix', 'no such figure',
];

const POINTS: Array<{ i: number; total: number; radius?: number }> = [
  { i: 0, total: 1 }, { i: 0, total: 10 }, { i: 1, total: 10 }, { i: 2, total: 10 }, { i: 3, total: 10 },
  { i: 7, total: 10 }, { i: 9, total: 10 }, { i: 5, total: 2 }, { i: 3, total: 10, radius: 0 },
  { i: 1234, total: 5000 }, { i: 150005, total: 200000 }, { i: 300007, total: 400000 },
];

const REGIONS = regionsByVault([
  { vaultId: 'a' }, { vaultId: 'a' }, { vaultId: 'b' }, { vaultId: 'a' }, { vaultId: 'c' }, { vaultId: 'b' },
]);

interface Scenario { name: string; topology: string; withRegion?: boolean }
const SCENARIOS: Scenario[] = [
  ...TOPOLOGIES.map((topology) => ({ name: topology, topology })),
  { name: 'brain with vault regions', topology: 'brain', withRegion: true },
  { name: 'helix with vault regions (ignored)', topology: 'helix', withRegion: true },
];

afterEach(() => { vi.restoreAllMocks(); });

function play(s: Scenario): unknown {
  let k = 0;
  vi.spyOn(Math, 'random').mockImplementation(() => ((k++ * 0.37) % 1));
  const out = POINTS.map((p, n) => calculateTopologyPosition({
    i: p.i,
    total: p.total,
    spiralAngle: p.i * 2.399963 + 0.3,
    radius: p.radius ?? 200,
    topology: s.topology,
    region: s.withRegion ? REGIONS[n % REGIONS.length] : undefined,
  }));
  vi.restoreAllMocks();
  return out;
}

const GOLDEN = join(__dirname, 'neuralMath.calculateTopologyPosition.golden.json');

describe('calculateTopologyPosition, pinned (golden)', () => {
  it('every figure places every point exactly where it did before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
