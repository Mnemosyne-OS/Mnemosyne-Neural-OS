// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * ConstellationLayout.step, pinned before it is split (CONVENTIONS §4.3).
 *
 * Layouts built by hand (nodes, links, iteration budget, strong gravity), then
 * stepped one iteration at a time past their end. Recorded after every step:
 * what it returned, the iteration and progress, and every position. Steps on
 * an empty layout, a single node (no repulsion pass), two linked nodes, hubs, and a cooling schedule short enough that its last steps are read.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { ConstellationLayout, type ConstellationLink, type ConstellationNode } from './constellationLayout';
import { checkGolden, playTwice } from '../../testing/goldenKit';

const n = (id: number, vault: string): ConstellationNode => ({ id, vault });
const l = (source: number, target: number, weight = 0.8): ConstellationLink => ({ source, target, weight });

interface Scenario { name: string; nodes: ConstellationNode[]; links: ConstellationLink[]; iterations: number; steps: number; strongGravity?: number }

const HUB_NODES = [n(1, 'a'), ...Array.from({ length: 14 }, (_, i) => n(10 + i, i % 3 ? 'a' : 'b')), n(40, 'c'), n(41, 'c')];
const HUB_LINKS = [...Array.from({ length: 14 }, (_, i) => l(1, 10 + i, 0.3 + (i % 5) * 0.15)), l(40, 41, 0.01), l(41, 12), l(10, 10)];

const SCENARIOS: Scenario[] = [
  { name: 'empty', nodes: [], links: [], iterations: 2, steps: 3 },
  { name: 'one node, no repulsion pass', nodes: [n(5, 'a')], links: [], iterations: 3, steps: 4 },
  { name: 'two linked nodes', nodes: [n(1, 'a'), n(2, 'a')], links: [l(1, 2, 1)], iterations: 4, steps: 5 },
  { name: 'two vaults of one node each', nodes: [n(1, 'a'), n(2, 'b')], links: [l(1, 2, 1)], iterations: 2, steps: 2 },
  { name: 'a hub and its spokes, three vaults', nodes: HUB_NODES, links: HUB_LINKS, iterations: 6, steps: 7 },
  { name: 'the hub, no strong gravity', nodes: HUB_NODES, links: HUB_LINKS, iterations: 3, steps: 3, strongGravity: 0 },
  { name: 'the hub, heavy strong gravity', nodes: HUB_NODES, links: HUB_LINKS, iterations: 3, steps: 3, strongGravity: 0.05 },
  {
    name: 'forty nodes, unlinked islands',
    nodes: Array.from({ length: 40 }, (_, i) => n(100 + i, `v${i % 4}`)),
    links: Array.from({ length: 30 }, (_, i) => l(100 + i, 100 + ((i * 7) % 40), 0.5 + (i % 3) * 0.2)),
    iterations: 5, steps: 5,
  },
];

const r6 = (v: number): string => {
  const x = Math.round(v * 1e6) / 1e6;
  return Object.is(x, -0) ? '0' : String(x);
};

function play(s: Scenario): unknown {
  const layout = s.strongGravity === undefined
    ? new ConstellationLayout(s.nodes, s.links, s.iterations)
    : new ConstellationLayout(s.nodes, s.links, s.iterations, s.strongGravity);
  const out: unknown[] = [{ start: [Array.from(layout.x, r6).join(' '), Array.from(layout.y, r6).join(' ')] }];
  for (let k = 0; k < s.steps; k++) {
    const ran = layout.step();
    out.push({
      ran,
      iteration: layout.iteration,
      progress: layout.progress,
      done: layout.done,
      x: Array.from(layout.x, r6).join(' '),
      y: Array.from(layout.y, r6).join(' '),
    });
  }
  return out;
}

const GOLDEN = join(__dirname, 'constellationLayout.ConstellationLayout.step.golden.json');

describe('ConstellationLayout.step, pinned (golden)', () => {
  it('every scripted step moves every node exactly as before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
