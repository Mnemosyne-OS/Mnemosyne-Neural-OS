// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * GLFrameBuilder.build, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario keeps ONE builder across a series of frames (the buffers are
 * reused, grown only when a frame needs more) and records, per frame: the
 * packed floats each buffer holds up to its count, the counts, the HUD's link
 * count, the nodes left to the canvas above, the buffers' sizes and whether
 * they were reused, and every `colorOf` call in order.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { GLFrameBuilder, NODE_STRIDE, LINE_STRIDE, POINT_STRIDE, type GLFrameInput, type GLFrameBuffers } from './glFrameBuffers';
import type { GraphLink, GraphNode } from './neuralTypes';
import type { ProjectedNode } from './canvasGraphTypes';
import { checkGolden, playTwice } from '../../testing/goldenKit';

function node(id: number, spineType: string, vaultId: string): GraphNode {
  return { id, label: `n${id}`, spineType, vectorDim: 'local', vaultId, vaultName: vaultId, degree: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
}
function proj(id: number, sx: number, sy: number, spine = 'NOTE', vault = 'v', scale3 = 1, r3 = 4): ProjectedNode {
  return { n: node(id, spine, vault), sx, sy, sz: 0, scale3, r3 };
}
function link(source: number, target: number, over: Partial<GraphLink> = {}): GraphLink {
  return { source, target, weight: 0.9, flowOffset: 0.5, interVault: false, ...over };
}

type Frame = Partial<GLFrameInput> & { projected: ProjectedNode[]; links: GraphLink[] };

const COLORS: Record<string, string> = {
  IDEA: '#ff0000', NOTE: '#00ff00', TASK: '#11223380', EMOTION: 'rgb(10, 20, 30)', FAINT: 'rgba(1,2,3,0)', ODD: 'var(--x)',
};

const BASIC_P = [
  proj(1, 10, 10, 'IDEA', 'a', 0.1), proj(2, 60, 15, 'NOTE', 'a', 0.8, 6), proj(3, 30, 80, 'TASK', 'b'),
  proj(4, 90, 90, 'EMOTION', 'b', 1.2), proj(5, 120, 20, 'ODD', 'c'), proj(6, 140, 70, 'NOTE', 'c'),
  proj(7, 50, 50, 'IDEA', 'a'), proj(8, 50, 50, 'NOTE', 'a'),
];
const BASIC_L = [
  link(1, 2), link(2, 3, { interVault: true, weight: 0.4 }), link(3, 4, { flowOffset: -0.3 }),
  link(4, 5, { interVault: true, flowOffset: 1.7 }), link(5, 6, { weight: 0.1 }), link(1, 99), link(98, 2),
  link(6, 1, { interVault: true }), link(7, 8), link(2, 7, { weight: 0.95, flowOffset: 0.05 }),
];

/** Three clusters on screen, for the cords. */
function cluster(vault: string, first: number, cx: number, cy: number, n: number, spine = 'NOTE'): ProjectedNode[] {
  return Array.from({ length: n }, (_, k) => proj(first + k, cx + Math.cos(k * 2.4) * (8 + k * 3), cy + Math.sin(k * 2.4) * (8 + k * 3), spine, vault));
}
const CLUSTERS = [...cluster('a', 1, 100, 100, 6), ...cluster('b', 20, 400, 120, 5, 'IDEA'), ...cluster('c', 40, 250, 380, 4), proj(60, 600, 600, 'TASK', 'solo')];
const CORDS = [
  link(1, 20, { interVault: true }), link(2, 21, { interVault: true, weight: 0.3 }), link(3, 40, { interVault: true }),
  link(20, 41, { interVault: true, flowOffset: 0.9 }), link(1, 2, { interVault: true }), link(4, 5),
  link(60, 22, { interVault: true }), link(21, 22),
];

/** Links whose ends are not projected: they push the count over the density line and draw nothing. */
const FILLER = Array.from({ length: 400 }, (_, i) => link(1000 + i, 2000 + i));

interface Scenario { name: string; frames: Frame[] }
const SCENARIOS: Scenario[] = [
  { name: 'an empty frame', frames: [{ projected: [], links: [] }] },
  {
    name: 'nodes and links, hovered, selected, pinged, a highlighted link',
    frames: [
      { projected: BASIC_P, links: BASIC_L },
      { projected: BASIC_P, links: BASIC_L, hovered: 2, selected: 5, pinged: new Set([7]), highlightedLink: { sourceId: 2, targetId: 1 } },
      { projected: BASIC_P, links: BASIC_L, highlightedLink: { sourceId: 3, targetId: 4 }, linkAlpha: 0.4, linkInter: 'rgba(1,2,3,0)', linkFlow: '#00000000' },
    ],
  },
  {
    name: 'a dense graph: weak links culled only when zoomed out',
    frames: [
      { projected: BASIC_P, links: [...BASIC_L, ...FILLER], scale: 0.59 },
      { projected: BASIC_P, links: [...BASIC_L, ...FILLER], scale: 0.6 },
      { projected: BASIC_P, links: [...BASIC_L.slice(0, 3)], scale: 0.2 },
    ],
  },
  {
    name: 'bundled cords between clusters',
    frames: [
      { projected: CLUSTERS, links: CORDS, bundle: true },
      { projected: CLUSTERS, links: CORDS, bundle: false },
      { projected: CLUSTERS, links: CORDS, bundle: true, linkAlpha: 0.25, hovered: 1 },
    ],
  },
  {
    name: 'two cluster centres on one spot',
    frames: [{
      projected: [proj(1, 10, 10, 'NOTE', 'a'), proj(2, 30, 30, 'NOTE', 'a'), proj(3, 10, 30, 'IDEA', 'b'), proj(4, 30, 10, 'IDEA', 'b')],
      links: [link(1, 3, { interVault: true }), link(2, 4, { interVault: true, flowOffset: 0 })],
      bundle: true,
    }],
  },
  {
    name: 'buffers grow, then are reused',
    frames: [
      { projected: BASIC_P.slice(0, 2), links: [link(1, 2)] },
      { projected: Array.from({ length: 200 }, (_, i) => proj(i + 1, i * 3, (i * 7) % 90, i % 2 ? 'IDEA' : 'NOTE')), links: Array.from({ length: 199 }, (_, i) => link(i + 1, i + 2, { weight: (i % 10) / 10 })) },
      { projected: BASIC_P.slice(0, 3), links: [link(1, 2), link(2, 3)] },
    ],
  },
];

const r6 = (v: number): string => {
  const x = Math.round(v * 1e6) / 1e6;
  return Object.is(x, -0) ? '0' : String(x);
};
const flat = (a: Float32Array, n: number): string => Array.from(a.subarray(0, n), r6).join(' ');

function play(s: Scenario): unknown {
  const b = new GLFrameBuilder();
  let prev: GLFrameBuffers | null = null;
  return s.frames.map((f) => {
    const calls: string[] = [];
    const input: GLFrameInput = {
      projMap: new Map(f.projected.map((p) => [p.n.id, p])),
      scale: 1,
      colorOf: (spine) => { calls.push(spine); return COLORS[spine] ?? '#808080'; },
      linkInter: '#0000ff',
      linkFlow: 'rgba(0,229,255,0.55)',
      hovered: null,
      selected: null,
      pinged: new Set(),
      highlightedLink: null,
      ...f,
    };
    const out = b.build(input);
    const rec = {
      nodeCount: out.nodeCount,
      lineVertexCount: out.lineVertexCount,
      pointCount: out.pointCount,
      onScreenLinks: out.onScreenLinks,
      onTop: out.onTop.map((p) => p.n.id),
      nodes: flat(out.nodes, out.nodeCount * NODE_STRIDE),
      lines: flat(out.lines, out.lineVertexCount * LINE_STRIDE),
      points: flat(out.points, out.pointCount * POINT_STRIDE),
      sizes: [out.nodes.length, out.lines.length, out.points.length],
      reused: prev ? [out.nodes === prev.nodes, out.lines === prev.lines, out.points === prev.points] : null,
      colorOf: calls,
    };
    prev = out;
    return rec;
  });
}

const GOLDEN = join(__dirname, 'glFrameBuffers.GLFrameBuilder.build.golden.json');

describe('GLFrameBuilder.build, pinned (golden)', () => {
  it('every scripted frame packs exactly what it packed before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
