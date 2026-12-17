// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * buildConstellation, pinned before it is split (CONVENTIONS §4.3).
 *
 * Topologies built by hand: chunks of one file (two ids, one path written two
 * ways), pseudo-paths that are not files, nodes with no path and no spine,
 * links to unknown ids and self-links, a file pair linked twice (strongest
 * kept), spines tied on population, hidden spines (all of them too), and a
 * link cap. Recorded: the whole constellation, and the topology after the call
 * (the build must not touch it).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { buildConstellation, type ConstellationOptions } from './notesNeuralMap';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';

type Topo = Parameters<typeof buildConstellation>[0];

const TOPO = (): Topo => ({
  nodes: [
    { id: 1, filePath: 'C:\\Notes\\Alpha.md', spineType: 'idea' },
    { id: 2, filePath: 'c:/notes/alpha.md', spineType: 'task' },
    { id: 3, filePath: 'C:/Notes/Beta.md', spineType: 'IDEA' },
    { id: 4, filePath: 'C:/Notes/Gamma.md', spineType: 'task' },
    { id: 5, filePath: 'C:/Notes/Delta.md' },
    { id: 6, filePath: 'git:abc123', spineType: 'idea' },
    { id: 7, filePath: 'conversation-fact://9', spineType: 'idea' },
    { id: 8 },
    { id: 'n9', filePath: 'C:/Notes/sub/Epsilon.md', spineType: 'emotion' },
    { id: 10, filePath: 'C:/Notes/Zeta.md', spineType: 'task' },
    { id: 11, filePath: 'C:/Notes/Eta.md', spineType: 'idea' },
    { id: 12, filePath: 'C:/Notes/Theta.md', spineType: '' },
  ],
  links: [
    { source: 1, target: 3, weight: 0.4 },
    { source: 3, target: 2, weight: 0.7 },
    { source: 1, target: 2, weight: 0.99 },
    { source: 4, target: 5, weight: 0.5 },
    { source: 6, target: 3, weight: 0.9 },
    { source: 'n9', target: 4, weight: 0.8 },
    { source: '10', target: 11, weight: 0.65 },
    { source: 11, target: 3, weight: 0.65 },
    { source: 12, target: 1, weight: 0.3 },
    { source: 99, target: 1, weight: 0.9 },
    { source: 10, target: 4, weight: 0.2 },
  ],
});

const TIED = (): Topo => ({
  nodes: ['b', 'a', 'c', 'd'].flatMap((s, k) => [0, 1].map((j) => ({ id: k * 10 + j, filePath: `/n/${s}${j}.md`, spineType: s }))),
  links: [{ source: 0, target: 11, weight: 0.5 }, { source: 20, target: 21, weight: 0.5 }, { source: 30, target: 1, weight: 0.6 }],
});

interface Scenario { name: string; topo: () => Topo; opts?: ConstellationOptions; noOpts?: boolean }
const SCENARIOS: Scenario[] = [
  { name: 'empty topology', topo: () => ({ nodes: [], links: [] }) },
  { name: 'empty topology, no options', topo: () => ({ nodes: [], links: [] }), noOpts: true },
  { name: 'the corpus, defaults', topo: TOPO, noOpts: true },
  { name: 'the corpus, own radii', topo: TOPO, opts: { rMin: 10, rMax: 100 } },
  { name: 'the corpus, IDEA hidden', topo: TOPO, opts: { hiddenSpines: new Set(['IDEA']) } },
  { name: 'the corpus, every spine hidden', topo: TOPO, opts: { hiddenSpines: new Set(['IDEA', 'TASK', 'DOC_WATCH', 'EMOTION']) } },
  { name: 'the corpus, three links at most', topo: TOPO, opts: { maxLinks: 3 } },
  { name: 'the corpus, no link at all', topo: TOPO, opts: { maxLinks: 0 } },
  { name: 'spines tied on population', topo: TIED },
  { name: 'spines tied, one hidden', topo: TIED, opts: { hiddenSpines: new Set(['C']) } },
];

function play(s: Scenario): unknown {
  const topo = s.topo();
  const before = JSON.stringify(plain(topo));
  const out = s.noOpts ? buildConstellation(topo) : buildConstellation(topo, s.opts ?? {});
  return { out, untouched: JSON.stringify(plain(topo)) === before };
}

const GOLDEN = join(__dirname, 'notesNeuralMap.buildConstellation.golden.json');

describe('buildConstellation, pinned (golden)', () => {
  it('every topology draws exactly the sky it drew before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
