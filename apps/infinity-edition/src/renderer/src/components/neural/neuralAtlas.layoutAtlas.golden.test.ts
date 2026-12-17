// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * layoutAtlas, pinned before it is split (CONVENTIONS §4.3).
 *
 * Populations built by hand, laid out as grids and as discs, with the
 * defaults and with options of their own: an empty one, one vault, vaults
 * tied on size (the id breaks the tie), nodes with no vault id and no name,
 * spines mixed inside a plot (they band), a population given in two orders
 * (the answer must not move), many small vaults (the shelf wraps), one
 * aspect far from the default, and a board so wide that one row wins. Recorded: plots, every position and plot index
 * in id order, the board and the cell, and the input after the call.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { layoutAtlas, type AtlasLayoutOptions, type AtlasNodeInput } from './neuralAtlas';
import { checkGolden, playTwice, plain } from '../../testing/goldenKit';

const n = (id: number, vaultId: string, spineType = 'concept', vaultName = `Vault ${vaultId}`): AtlasNodeInput =>
  ({ id, vaultId, vaultName, spineType });

const MIXED = (): AtlasNodeInput[] => [
  n(5, 'a', 'decision'), n(1, 'a'), n(3, 'a', 'emotion'), n(2, 'a', 'decision'), n(4, 'a'), n(9, 'a', 'Concept'),
  n(10, 'b'), n(11, 'b', 'decision'), n(12, 'b'),
  n(20, 'c'), n(21, 'c'), n(22, 'c'),
  n(30, '', 'concept', ''), n(31, '', 'concept', '  '),
  n(40, 'd', 'concept', ''), n(50, 'e', 'concept', '  Named  '),
];

const MANY = (): AtlasNodeInput[] => Array.from({ length: 60 }, (_, i) => n(i + 1, `v${String(i % 13).padStart(2, '0')}`, i % 4 ? 'concept' : 'task'));

interface Scenario { name: string; nodes: () => AtlasNodeInput[]; opts?: AtlasLayoutOptions; noOpts?: boolean }
const SCENARIOS: Scenario[] = [
  { name: 'empty', nodes: () => [], noOpts: true },
  { name: 'empty, own cell', nodes: () => [], opts: { cell: 9 } },
  { name: 'one node', nodes: () => [n(1, 'a')], noOpts: true },
  { name: 'one node, disc', nodes: () => [n(1, 'a')], opts: { shape: 'disc' } },
  { name: 'mixed vaults, grid, defaults', nodes: MIXED, noOpts: true },
  { name: 'mixed vaults, reversed order', nodes: () => MIXED().reverse(), noOpts: true },
  { name: 'mixed vaults, disc', nodes: MIXED, opts: { shape: 'disc' } },
  { name: 'mixed vaults, every option', nodes: MIXED, opts: { shape: 'rect', cell: 10, pad: 4, header: 12, gap: 8, aspect: 0.5 } },
  { name: 'many small vaults, grid', nodes: MANY, noOpts: true },
  { name: 'many small vaults, disc, wide', nodes: MANY, opts: { shape: 'disc', aspect: 4, gap: 20 } },
  { name: 'many small vaults, tall', nodes: MANY, opts: { aspect: 0.2 } },
  { name: 'one big vault and dust', nodes: () => [...Array.from({ length: 50 }, (_, i) => n(i, 'big')), n(100, 'x'), n(101, 'y'), n(102, 'z')], opts: { aspect: 1 } },
  { name: 'three lone vaults, one row wins', nodes: () => [n(1, 'a'), n(2, 'b'), n(3, 'c')], opts: { aspect: 20 } },
];

function play(s: Scenario): unknown {
  const nodes = s.nodes();
  const before = JSON.stringify(plain(nodes));
  const out = s.noOpts ? layoutAtlas(nodes) : layoutAtlas(nodes, s.opts ?? {});
  const ids = [...out.positions.keys()].sort((a, b) => a - b);
  return {
    plots: out.plots,
    positions: ids.map((id) => [id, out.positions.get(id)?.x, out.positions.get(id)?.y]),
    positionOrder: [...out.positions.keys()],
    plotIndex: ids.map((id) => [id, out.plotIndex.get(id)]),
    board: out.board,
    cell: out.cell,
    untouched: JSON.stringify(plain(nodes)) === before,
  };
}

const GOLDEN = join(__dirname, 'neuralAtlas.layoutAtlas.golden.json');

describe('layoutAtlas, pinned (golden)', () => {
  it('every population is laid out exactly as before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
