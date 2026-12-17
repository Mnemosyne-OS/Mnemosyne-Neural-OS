// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * neuralShapeCloud — a synthetic point cloud in the shape the Neural Map shows.
 *
 * The real map lays its chronicles out with neuralMath, and the person picks
 * the figure (cylinder, sphere, brain, primes…) in the Neural Map widget, which
 * persists it to localStorage. This builds a small fixed set of nodes with the
 * SAME math and the SAME keys, so anything painted from it reads as "my map"
 * without fetching a single chronicle, running physics or touching WebGL.
 *
 * Two painters use it: the canvas background layer (NeuralShapeBackdrop) and
 * the voice orb's neural aura. One builder, so the two can never disagree on
 * which figure is selected.
 *
 * Pure apart from the localStorage read; recompute it when the window event
 * 'mnemo:graphLayoutChanged' fires (the widget dispatches it on every change).
 *
 * @module canvas/neuralShapeCloud
 */
import {
  calculatePrimeLayout,
  calculateTopologyPosition,
  getPrimeRotationSpeeds,
} from '../neural/neuralMath';

/** The window event the Neural Map widget dispatches when its figure changes. */
export const GRAPH_LAYOUT_CHANGED_EVENT = 'mnemo:graphLayoutChanged';

/** Radius handed to the topology math; the cloud is auto-fitted afterwards. */
const LAYOUT_RADIUS = 200;

export interface CloudPoint { x: number; y: number; z: number }

export interface ShapeCloud {
  nodes: CloudPoint[];
  /** Index pairs into `nodes`, each undirected edge once. */
  links: Array<[number, number]>;
  /** Largest absolute coordinate — divide by it to fit the figure in a box. */
  extent: number;
  /** Per-frame rotation (radians) the prime configuration gives the figure. */
  tumble: { x: number; y: number };
}

export interface ShapeConfig {
  topology: string;
  primeFamily: string;
  primeSeed: number;
  disablePrimes: boolean;
}

/** Reads the live Neural Map figure (the keys the widget persists). */
export function readShapeConfig(): ShapeConfig {
  let topology = 'cylindrical', primeFamily = 'standard', seedRaw = NaN, disablePrimes = false;
  try {
    topology = localStorage.getItem('mnemo:graph_topology') || topology;
    primeFamily = localStorage.getItem('mnemo:graph_prime_family') || primeFamily;
    seedRaw = parseInt(localStorage.getItem('mnemo:graph_prime_seed') ?? '', 10);
    disablePrimes = localStorage.getItem('mnemo:graph_disable_primes') === 'true';
  } catch (err) {
    // A storage that refuses to be read paints the default figure, and says so.
    console.warn('[neuralShapeCloud] could not read the Neural Map figure, using the default:', err);
  }
  const primeSeed = Number.isNaN(seedRaw) ? 1 : Math.max(1, Math.min(23, seedRaw));
  return { topology, primeFamily, primeSeed, disablePrimes };
}

/**
 * Builds `count` nodes in the selected figure and links each to its
 * `neighbors` nearest nodes.
 *
 * The k-nearest web is O(n²) and computed once per figure, never per frame.
 * Edges are de-duplicated with a min-max key so every node keeps all K links
 * (a `j > i` filter would silently drop about half of them and leave the
 * figure looking sparse).
 */
export function buildShapeCloud(count: number, neighbors: number, config: ShapeConfig = readShapeConfig()): ShapeCloud {
  const { topology, primeFamily, primeSeed, disablePrimes } = config;
  const nodes: CloudPoint[] = [];
  for (let i = 0; i < count; i++) {
    const { theta } = calculatePrimeLayout(i, primeFamily, primeSeed, disablePrimes);
    const p = calculateTopologyPosition({ i, total: count, spiralAngle: theta, radius: LAYOUT_RADIUS, topology });
    // A few topologies emit non-finite coordinates at edge values: skip them.
    if (Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)) {
      nodes.push({ x: p.x, y: p.y, z: p.z });
    }
  }

  let extent = LAYOUT_RADIUS;
  for (const n of nodes) extent = Math.max(extent, Math.abs(n.x), Math.abs(n.y), Math.abs(n.z));

  const links: Array<[number, number]> = [];
  const seen = new Set<number>();
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    if (!a) continue;
    const dists: Array<{ j: number; d: number }> = [];
    for (let j = 0; j < nodes.length; j++) {
      if (j === i) continue;
      const b = nodes[j];
      if (!b) continue;
      const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
      dists.push({ j, d: dx * dx + dy * dy + dz * dz });
    }
    dists.sort((p, q) => p.d - q.d);
    for (let k = 0; k < neighbors && k < dists.length; k++) {
      const nb = dists[k];
      if (!nb) continue;
      const lo = i < nb.j ? i : nb.j, hi = i < nb.j ? nb.j : i;
      const key = lo * nodes.length + hi; // unique numeric edge key (cheaper than a string)
      if (!seen.has(key)) { seen.add(key); links.push([i, nb.j]); }
    }
  }

  const s = getPrimeRotationSpeeds(primeSeed, primeFamily, disablePrimes);
  return { nodes, links, extent, tumble: { x: s.x, y: s.y } };
}
