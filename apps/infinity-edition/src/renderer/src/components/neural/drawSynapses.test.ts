// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * drawSynapses — the two numbers the synapse pass owes the rest of the frame.
 *
 * Both defects here were invisible to a reader of the function: they are about
 * WHICH population it is handed and WHICH population the caller then reports.
 *  - the HUD printed the length of every loaded link beside a filtered node
 *    count, so hiding a spine dropped the N and left the E untouched;
 *  - the zoom-out cull weighed the unfiltered population, so a graph filtered
 *    down to a handful of links still lost its thin ones as if it were dense.
 *
 * The comet phase belongs to the frame, not to the painter — a third defect in
 * the same pass, and the only one with a control attached to it (see
 * `cometPhase` below).
 */
import { describe, it, expect } from 'vitest';
import { drawSynapses, type ProjectedNode } from './canvasGraphRenderer';
import type { GraphLink, GraphNode } from './neuralTypes';

/** A canvas context that records nothing and refuses nothing. */
function stubCtx(): CanvasRenderingContext2D {
  const noop = (): void => {};
  return {
    beginPath: noop, moveTo: noop, lineTo: noop, quadraticCurveTo: noop,
    stroke: noop, save: noop, restore: noop, setLineDash: noop,
    lineWidth: 0, strokeStyle: '',
  } as unknown as CanvasRenderingContext2D;
}

const PALETTE = {
  bg: '#000', linkInter: '#0ff', linkFlow: '#fff', nodeLabel: '#fff',
} as unknown as Parameters<typeof drawSynapses>[4];

function node(id: number, spineType = 'NOTE'): GraphNode {
  return {
    id, label: `n${id}`, spineType, vectorDim: 'local',
    vaultId: 'C:/v/a', vaultName: 'A', degree: 1,
    x: id * 10, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
  };
}

function projected(n: GraphNode, sx: number): ProjectedNode {
  return { n, sx, sy: 0, sz: 0, scale3: 1, r3: 4 };
}

function link(source: number, target: number, weight = 0.5): GraphLink {
  return { source, target, weight, flowOffset: 0.25, interVault: false };
}

/** projMap for nodes 1..count, all on screen. */
function onScreen(count: number): Map<number, ProjectedNode> {
  const m = new Map<number, ProjectedNode>();
  for (let i = 1; i <= count; i++) m.set(i, projected(node(i), i * 10));
  return m;
}

describe('drawSynapses — the edge count it reports', () => {
  it('counts the links whose two endpoints are on screen', () => {
    const drawn = drawSynapses(stubCtx(), [link(1, 2), link(2, 3)], onScreen(3), 1, PALETTE, null);
    expect(drawn).toBe(2);
  });

  it('does NOT count a link whose endpoint was filtered out of the projection', () => {
    // Node 3 is not in projMap — the vault it belongs to is muted, say. The old
    // HUD counted it anyway, because it printed the whole array's length.
    const drawn = drawSynapses(stubCtx(), [link(1, 2), link(2, 3)], onScreen(2), 1, PALETTE, null);
    expect(drawn).toBe(1);
  });

  it('reports zero for a graph with nothing on screen, not the number of links', () => {
    const drawn = drawSynapses(stubCtx(), [link(1, 2), link(3, 4)], new Map(), 1, PALETTE, null);
    expect(drawn).toBe(0);
  });

  it('still counts a link the zoom cull declined to paint', () => {
    // The readout describes the graph, not the subset this zoom rendered: a
    // number that changed while only the zoom changed would be read as memory
    // appearing and disappearing.
    const many = Array.from({ length: 500 }, (_, i) => link(1, 2, 0.1 + i * 0));
    const drawn = drawSynapses(stubCtx(), many, onScreen(2), 0.3, PALETTE, null);
    expect(drawn).toBe(500);
  });

  it('still counts the highlighted link, which is painted by another pass', () => {
    const drawn = drawSynapses(stubCtx(), [link(1, 2)], onScreen(2), 1, PALETTE, { sourceId: 1, targetId: 2 });
    expect(drawn).toBe(1);
  });
});

describe('drawSynapses — the comet phase', () => {
  it('leaves flowOffset alone: the frame owns it, and it owns the speed slider', () => {
    // The slider goes down to 0.0x and says so. While this function also
    // advanced the phase — at a fixed rate that ignored the slider — 0.0x
    // stopped nothing, and a drawn link moved twice per frame where a culled
    // one moved once.
    const l = link(1, 2);
    const before = l.flowOffset;
    drawSynapses(stubCtx(), [l], onScreen(2), 1, PALETTE, null);
    expect(l.flowOffset).toBe(before);
  });

  it('leaves it alone across several frames', () => {
    const l = link(1, 2);
    for (let i = 0; i < 10; i++) drawSynapses(stubCtx(), [l], onScreen(2), 1, PALETTE, null);
    expect(l.flowOffset).toBe(0.25);
  });
});

describe('drawSynapses — a guessed link (doc 208 §5.12)', () => {
  /** A context that records each dash pattern and stroke colour set. */
  function recordingCtx() {
    const dashes: number[][] = [];
    const strokes: string[] = [];
    const ctx = {
      beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {}, save() {}, restore() {},
      stroke() { strokes.push(String((ctx as { strokeStyle: unknown }).strokeStyle)); },
      setLineDash(d: number[]) { dashes.push(d); },
      lineWidth: 0, strokeStyle: '' as unknown,
    };
    return { ctx: ctx as unknown as CanvasRenderingContext2D, dashes, strokes };
  }

  it('🚨 a `dashed` link is drawn dashed, a found one solid', () => {
    const solid = recordingCtx();
    drawSynapses(solid.ctx, [link(1, 2)], onScreen(2), 1, PALETTE, null);
    expect(solid.dashes.some((d) => d.length > 0)).toBe(false);

    const guessed = recordingCtx();
    drawSynapses(guessed.ctx, [{ ...link(1, 2), dashed: true }], onScreen(2), 1, PALETTE, null);
    expect(guessed.dashes.some((d) => d.length > 0)).toBe(true);
  });

  it('colours a link by the colour the caller gives its source node', () => {
    const r = recordingCtx();
    drawSynapses(r.ctx, [link(1, 2)], onScreen(2), 1, PALETTE, null, () => '#123456');
    expect(r.strokes.some((s) => s.startsWith('#123456'))).toBe(true);
  });
});
