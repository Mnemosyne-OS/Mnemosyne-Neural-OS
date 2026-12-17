// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SONDE à VRAIES DONNÉES (doc 31 §11, passe du 2026-10-14) — laissée en place.
 *
 * The neural aura paints the figure the person chose in the Neural Map widget,
 * with the SAME keys. `createNeuralAura.paint` returns silently on an empty
 * figure. So every figure the widget can store (TOPOLOGY_OPTIONS × prime
 * families × seeds 1..23 × primes off) is built here at the aura's 200 nodes:
 * it must have nodes, links, a finite extent, and the painter must actually
 * send pulses down it while she speaks.
 */
import { describe, it, expect } from 'vitest';
import { buildShapeCloud, readShapeConfig } from './neuralShapeCloud';
import * as cu from '../neural/controlsUtils';
import { createNeuralAura } from '../shell/voice/aura/auraNeural';
import { BAND_COUNT, type AuraScene } from '../shell/voice/aura/auraKit';

const topologies = (cu as unknown as { TOPOLOGY_OPTIONS: string[] }).TOPOLOGY_OPTIONS;
const anyCu = cu as unknown as Record<string, unknown>;
const families = (anyCu.PRIME_FAMILY_OPTIONS ?? anyCu.PRIME_FAMILIES ?? anyCu.FAMILY_OPTIONS ?? ['standard']) as string[];

/** A context that accepts everything and checks for non-finite numbers. */
function sink(bad: string[]): CanvasRenderingContext2D {
  const gradient = { addColorStop: () => {} };
  return new Proxy({}, {
    get: (_t, k: string) => (k === 'createRadialGradient' || k === 'createLinearGradient')
      ? () => gradient
      : (...a: unknown[]) => { for (const v of a) if (typeof v === 'number' && !Number.isFinite(v)) bad.push(`${k}(${a.join(',')})`); },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
}

function scene(f: number): AuraScene {
  const bands = new Float32Array(BAND_COUNT).fill(0.6);
  return { w: 800, h: 600, cx: 400, cy: 300, r: 60, t: f / 60, dt: 1 / 60, level: 0.9, onset: f % 12 === 0 ? 1 : 0.3, onsetFired: f % 12 === 0, bands, phase: 'speaking', color: '#a78bff' };
}

describe('every figure the Neural Map can store, at the aura\'s size', () => {
  it('builds with nodes, links, a finite extent and a finite tumble', () => {
    const rows: string[] = [];
    const failures: string[] = [];
    for (const topology of topologies) {
      for (const primeFamily of families) {
        for (const primeSeed of [1, 7, 13, 23]) {
          for (const disablePrimes of [false, true]) {
            const c = buildShapeCloud(200, 3, { topology, primeFamily, primeSeed, disablePrimes });
            const ok = c.nodes.length >= 150 && c.links.length > 0 && Number.isFinite(c.extent) && c.extent > 0 && Number.isFinite(c.tumble.x) && Number.isFinite(c.tumble.y);
            if (!ok) failures.push(`${topology}/${primeFamily}/${primeSeed}/${disablePrimes ? 'noprimes' : 'primes'}: nodes=${c.nodes.length} links=${c.links.length} extent=${c.extent} tumble=${c.tumble.x},${c.tumble.y}`);
            if (primeFamily === families[0] && primeSeed === 1 && !disablePrimes) rows.push(`${topology}: nodes=${c.nodes.length} links=${c.links.length} extent=${c.extent.toFixed(0)}`);
          }
        }
      }
    }
    console.log(`[REAL-DATA] families=${JSON.stringify(families)} topologies=${topologies.length}\n` + rows.join('\n'));
    if (failures.length) console.log('[REAL-DATA] FAILURES:\n' + failures.join('\n'));
    expect(failures).toEqual([]);
    // Every stored figure is built: ~11 s alone on a fast desktop, past the
    // 15 s default on a loaded suite or a CI runner.
  }, 120_000);

  it('the painter fires pulses on every figure while she speaks, with finite numbers only', () => {
    const quiet: string[] = [];
    const bad: string[] = [];
    for (const topology of topologies) {
      localStorage.setItem('mnemo:graph_topology', topology);
      localStorage.setItem('mnemo:graph_prime_family', families[0] ?? 'standard');
      localStorage.setItem('mnemo:graph_prime_seed', '1');
      localStorage.removeItem('mnemo:graph_disable_primes');
      expect(readShapeConfig().topology).toBe(topology);
      const painter = createNeuralAura();
      let max = 0;
      const errs: string[] = [];
      for (let f = 0; f < 120; f++) { painter.paint(sink(errs), scene(f)); max = Math.max(max, painter.livePulses()); }
      if (max === 0) quiet.push(topology);
      if (errs.length) bad.push(`${topology}: ${errs[0]}`);
    }
    console.log(`[REAL-DATA] figures with no pulse at all: ${JSON.stringify(quiet)}; non-finite: ${JSON.stringify(bad)}`);
    expect(quiet).toEqual([]);
    expect(bad).toEqual([]);
  });
});
