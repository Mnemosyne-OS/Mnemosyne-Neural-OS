// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * drawAtlasFrame, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario builds one board by hand (no layout pass: the reference must
 * not move when `layoutAtlas` does), then paints a scripted series of frames,
 * changing the camera, the filters, the hover and the selection between them.
 * What is recorded per frame: whether it painted, the ordered journal of every
 * 2D-context call and property set, the HUD text, the hit-test map and the
 * frame key. Swapping two draw calls changes the journal.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { drawAtlasFrame, type AtlasFrameEnv, type AtlasState } from './atlasFrame';
import type { AtlasPlot } from './neuralAtlas';
import { NEURAL_PALETTE_DARK, NEURAL_PALETTE_LIGHT } from './neuralGraphPalette';
import type { GraphNode, GraphLink } from './neuralTypes';
import { recordingContext, checkGolden, playTwice } from '../../testing/goldenKit';

function node(id: number, vaultId: string, extra: Partial<GraphNode> = {}): GraphNode {
  return {
    id, label: `memory ${id}`, spineType: 'concept', vectorDim: 'local',
    vaultId, vaultName: `Vault ${vaultId}`, degree: 0,
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
    ...extra,
  };
}
const link = (source: number, target: number, weight = 0.9, interVault = false): GraphLink =>
  ({ source, target, weight, flowOffset: 0, interVault });
const plot = (vaultId: string, label: string, x: number, y: number, w: number, h: number, count: number, shape: 'rect' | 'disc' = 'rect'): AtlasPlot =>
  ({ shape, vaultId, label, count, x, y, w, h, headerH: 26 });

const NODES: GraphNode[] = [
  node(1, 'a'), node(2, 'a', { spineType: 'decision' }), node(3, 'a', { label: '' }),
  node(4, 'b', { label: 'a label much longer than twenty-four characters' }), node(5, 'b'),
  node(6, 'c'), node(7, 'a'), node(8, 'a'), node(9, 'b', { spineType: 'emotion' }),
  node(10, 'm', { vaultName: 'Muted' }), node(11, 'e'),
];
const POSITIONS = new Map<number, { x: number; y: number }>([
  [1, { x: 40, y: 60 }], [2, { x: 80, y: 60 }], [3, { x: 120, y: 100 }],
  [4, { x: 300, y: 80 }], [5, { x: 340, y: 120 }], [6, { x: 500, y: 60 }],
  [8, { x: 9000, y: 9000 }], [9, { x: 360, y: 150 }], [10, { x: 60, y: 130 }], [11, { x: 620, y: 70 }],
]);
const PLOTS: AtlasPlot[] = [
  plot('a', 'Alpha', 0, 0, 200, 160, 6),
  plot('b', 'Beta, a vault with a long name', 250, 0, 160, 186, 12345, 'disc'),
  plot('c', 'Gamma', 450, 0, 100, 100, 1),
  plot('far', 'Far away', 5000, 5000, 100, 100, 2),
  plot('e', 'Ab', 600, 0, 35, 60, 12345),
  plot('m', 'Muted', 0, 200, 100, 60, 1),
];
const LINKS: GraphLink[] = [
  link(1, 2), link(2, 3, 0.5), link(1, 4, 0.9, true), link(3, 7), link(4, 5, 0.5, true),
  link(5, 9, 0.95), link(1, 11, 0.7, true), link(2, 1, 0.9),
];
/** 400 links whose ends are not on the map: they only push the density over its line. */
const FILLER: GraphLink[] = Array.from({ length: 400 }, (_, i) => link(1000 + i, 2000 + i));

interface Built { env: AtlasFrameEnv; journal: unknown[][]; hud: { textContent: string } }

function build(opts: { state?: boolean; width?: number; height?: number; links?: GraphLink[] } = {}): Built {
  const { ctx, journal } = recordingContext();
  const state: AtlasState = {
    layout: { plots: PLOTS, positions: POSITIONS, plotIndex: new Map(), board: { x: 0, y: 0, w: 640, h: 260 }, cell: 16 },
    degrees: new Map([[1, 3], [2, 2], [4, 9], [5, 1]]),
    nodeById: new Map(NODES.map(n => [n.id, n])),
    revision: 3,
  };
  const hud = { textContent: '' };
  const env: AtlasFrameEnv = {
    ctx,
    canvas: { width: opts.width ?? 800, height: opts.height ?? 600 } as HTMLCanvasElement,
    allNodesRef: { current: NODES },
    linksRef: { current: opts.links ?? LINKS },
    atlasRef: { current: opts.state === false ? null : state },
    hiddenSpinesRef: { current: new Set() },
    hiddenVaultsRef: { current: new Set() },
    vaultWeightsRef: { current: {} },
    transformRef: { current: { x: 20, y: 20, scale: 1 } },
    projMapRef: { current: new Map() },
    hoveredRef: { current: null },
    legendLensRef: { current: 'spine' },
    vaultColorsRef: { current: { a: '#ff0000', b: '#00ff00', e: '#0000ff' } },
    isDarkRef: { current: true },
    TCRef: { current: NEURAL_PALETTE_DARK },
    hudCountRef: { current: hud as unknown as HTMLSpanElement },
    frameKeyRef: { current: '' },
    selectedNodeId: null,
  };
  return { env, journal, hud };
}

type Step = (env: AtlasFrameEnv) => void;
interface Scenario { name: string; opts?: Parameters<typeof build>[0]; frames: Step[] }
const same: Step = () => {};

const LABELS = { memories: (n: number) => `${n} memories on the map`, frame: 'Click to frame the vault' };

const SCENARIOS: Scenario[] = [
  { name: 'no atlas state yet', opts: { state: false }, frames: [same] },
  { name: 'zero-width canvas', opts: { width: 0 }, frames: [same] },
  { name: 'zero-height canvas', opts: { height: 0 }, frames: [same] },
  {
    name: 'dark board, nothing hovered, then unchanged, then moved',
    frames: [same, same, (e) => { e.transformRef.current = { x: 25, y: 20, scale: 1 }; }],
  },
  {
    name: 'light theme, a hidden spine, a muted vault, a hidden vault',
    frames: [(e) => {
      e.isDarkRef.current = false;
      e.TCRef.current = NEURAL_PALETTE_LIGHT;
      e.hiddenSpinesRef.current = new Set(['DECISION']);
      e.vaultWeightsRef.current = { Muted: 0, 'Vault a': 50 };
      e.hiddenVaultsRef.current = new Set(['c']);
    }, (e) => {
      // Same sizes, other names: the key must still move.
      e.hiddenSpinesRef.current = new Set(['EMOTION']);
      e.hiddenVaultsRef.current = new Set(['b']);
    }],
  },
  {
    name: 'vault lens, a hovered node with neighbours, a selected node',
    frames: [(e) => {
      e.legendLensRef.current = 'vault';
      e.hoveredRef.current = 1;
      e.selectedNodeId = 4;
    }, (e) => {
      e.TCRef.current = { ...NEURAL_PALETTE_DARK, hubRing: null };
      e.hoveredRef.current = 2;
    }],
  },
  {
    name: 'hovered and selected nodes that are not on screen',
    frames: [(e) => { e.hoveredRef.current = 8; e.selectedNodeId = 8; }, (e) => { e.hoveredRef.current = 777; e.selectedNodeId = 6; }],
  },
  {
    name: 'a hovered plot, with and without the click hint, then no labels',
    frames: [(e) => {
      e.hoveredPlotRef = { current: 'b' };
      e.hoveredPlotClickableRef = { current: true };
      e.plotLabelsRef = { current: LABELS };
    }, (e) => {
      e.hoveredPlotClickableRef = { current: false };
      e.hoveredPlotRef = { current: 'a' };
    }, (e) => {
      e.plotLabelsRef = undefined;
      e.hoveredPlotRef = { current: 'e' };
    }, (e) => {
      e.hoveredPlotRef = { current: 'far' };
      e.plotLabelsRef = { current: LABELS };
    }],
  },
  {
    name: 'a hovered node wins over a hovered plot',
    frames: [(e) => {
      e.hoveredPlotRef = { current: 'a' };
      e.plotLabelsRef = { current: LABELS };
      e.hoveredRef.current = 5;
    }],
  },
  {
    name: 'close up: node labels, then too many on screen',
    frames: [(e) => { e.transformRef.current = { x: -10, y: -10, scale: 2 }; }, (e) => {
      e.transformRef.current = { x: 0, y: 0, scale: 1.9 };
      e.allNodesRef.current = [...NODES, ...Array.from({ length: 180 }, (_, i) => node(100 + i, 'a'))];
      const positions = new Map(POSITIONS);
      for (let i = 0; i < 180; i++) positions.set(100 + i, { x: 10 + (i % 18) * 10, y: 10 + Math.floor(i / 18) * 14 });
      e.atlasRef.current = { ...e.atlasRef.current!, layout: { ...e.atlasRef.current!.layout, positions }, revision: 4 };
    }],
  },
  {
    name: 'zoomed out on a dense graph: weak links dropped',
    opts: { links: [...LINKS, ...FILLER] },
    frames: [(e) => { e.transformRef.current = { x: 300, y: 250, scale: 0.5 }; }, (e) => { e.transformRef.current = { x: 300, y: 250, scale: 0.6 }; }],
  },
  {
    name: 'far zoomed out: titles cut or gone',
    frames: [(e) => { e.transformRef.current = { x: 300, y: 250, scale: 0.3 }; }, (e) => { e.transformRef.current = { x: 300, y: 250, scale: 0.1 }; }],
  },
  {
    name: 'panned so plots fall off each edge',
    frames: [
      (e) => { e.transformRef.current = { x: -330, y: 20, scale: 1 }; },
      (e) => { e.transformRef.current = { x: 20, y: -300, scale: 1 }; },
      (e) => { e.transformRef.current = { x: 900, y: 20, scale: 1 }; },
      (e) => { e.transformRef.current = { x: 20, y: 700, scale: 1 }; },
    ],
  },
  {
    name: 'no links, no HUD, chrome hidden',
    opts: { links: [] },
    frames: [(e) => { e.hudCountRef.current = null; e.chromeHiddenRef = { current: true }; }, (e) => { e.chromeHiddenRef = { current: false }; }],
  },
  {
    name: 'a hovered node with no record in nodeById',
    frames: [(e) => {
      const st = e.atlasRef.current!;
      e.atlasRef.current = { ...st, nodeById: new Map([...st.nodeById].filter(([id]) => id !== 1)), revision: 9 };
      e.hoveredRef.current = 1;
    }],
  },
];

function play(s: Scenario): unknown {
  const { env, journal, hud } = build(s.opts);
  return s.frames.map((step) => {
    step(env);
    journal.length = 0;
    const painted = drawAtlasFrame(env);
    return {
      painted,
      calls: [...journal],
      hud: hud.textContent,
      proj: [...env.projMapRef.current.entries()],
      key: env.frameKeyRef.current,
    };
  });
}

const GOLDEN = join(__dirname, 'atlasFrame.drawAtlasFrame.golden.json');

describe('drawAtlasFrame, pinned (golden)', () => {
  it('every scripted frame paints exactly what it painted before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
