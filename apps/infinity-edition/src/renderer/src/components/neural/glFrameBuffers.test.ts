// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * glFrameBuffers — what the GPU layer is told to draw. The rules are the
 * canvas painter's (canvasGraphRenderer), and each one is pinned here because
 * the GL layer itself cannot run under jsdom.
 */
import { describe, it, expect } from 'vitest';
import {
  GLFrameBuilder, parseColor, NODE_STRIDE, LINE_STRIDE, POINT_STRIDE, CURVE_SEGMENTS, COMET_POINTS, BUNDLE_SEGMENTS,
  type GLFrameInput,
} from './glFrameBuffers';
import type { GraphLink, GraphNode } from './neuralTypes';
import type { ProjectedNode } from './canvasGraphTypes';

function node(id: number, spineType = 'NOTE'): GraphNode {
  return { id, label: `n${id}`, spineType, vectorDim: 'local', vaultId: 'v', vaultName: 'V', degree: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
}
function proj(id: number, sx = id * 10, spine = 'NOTE', scale3 = 1): ProjectedNode {
  return { n: node(id, spine), sx, sy: 5, sz: 0, scale3, r3: 4 };
}
function link(source: number, target: number, over: Partial<GraphLink> = {}): GraphLink {
  return { source, target, weight: 0.9, flowOffset: 0.5, interVault: false, ...over };
}
function input(projected: ProjectedNode[], links: GraphLink[], over: Partial<GLFrameInput> = {}): GLFrameInput {
  return {
    projected, projMap: new Map(projected.map((p) => [p.n.id, p])), links, scale: 1,
    colorOf: (s) => (s === 'IDEA' ? '#ff0000' : '#00ff00'),
    linkInter: '#0000ff', linkFlow: 'rgba(0,229,255,0.55)',
    hovered: null, selected: null, pinged: new Set(), highlightedLink: null,
    ...over,
  };
}

describe('parseColor', () => {
  it('reads hex, hex with alpha, rgb and rgba', () => {
    expect(parseColor('#ff0080')).toEqual([1, 0, 128 / 255, 1]);
    expect(parseColor('#ff008080')[3]).toBeCloseTo(128 / 255);
    expect(parseColor('rgb(255, 0, 0)')).toEqual([1, 0, 0, 1]);
    expect(parseColor('rgba(0,229,255,0.55)')).toEqual([0, 229 / 255, 1, 0.55]);
  });
  it('draws an unreadable colour grey, never transparent', () => {
    expect(parseColor('var(--x)')[3]).toBe(1);
  });
});

describe('GLFrameBuilder — nodes', () => {
  it('packs every resting node, in order (far to near), with its colour and floored depth', () => {
    const b = new GLFrameBuilder().build(input([proj(1, 10, 'IDEA', 0.1), proj(2, 20)], []));
    expect(b.nodeCount).toBe(2);
    expect(Array.from(b.nodes.subarray(0, NODE_STRIDE))).toEqual([10, 5, 4, Math.fround(0.3), 1, 0, 0]);
    expect(b.nodes[NODE_STRIDE]).toBe(20);
  });

  it('leaves the hovered, the selected and the pinged node to the canvas above', () => {
    const b = new GLFrameBuilder().build(input([proj(1), proj(2), proj(3), proj(4)], [], { hovered: 1, selected: 2, pinged: new Set([3]) }));
    expect(b.nodeCount).toBe(1);
    expect(b.onTop.map((p) => p.n.id)).toEqual([1, 2, 3]);
  });
});

describe('GLFrameBuilder — synapses', () => {
  it('cuts a synapse into CURVE_SEGMENTS pieces, two vertices each, from one end to the other', () => {
    const b = new GLFrameBuilder().build(input([proj(1, 0), proj(2, 100)], [link(1, 2)]));
    expect(b.lineVertexCount).toBe(CURVE_SEGMENTS * 2);
    const last = (b.lineVertexCount - 1) * LINE_STRIDE;
    expect(b.lines[0]).toBe(0);
    expect(b.lines[last]).toBeCloseTo(100);
  });

  it('bends it the way the painter does (same seed, same side)', () => {
    const b = new GLFrameBuilder().build(input([proj(1, 0), proj(2, 100)], [link(1, 2)]));
    // seed = (1*17 + 2*31) % 100 = 79 → bend > 0 → control point below the chord's normal.
    const mid = (CURVE_SEGMENTS - 1) * LINE_STRIDE; // end of the 4th piece of 8 = t 0.5
    const yAtMid = b.lines[mid + 1]!;
    expect(yAtMid).not.toBeCloseTo(5);
  });

  it('colours a synapse by its source spine, an inter-vault one by the palette, and dashes only that one', () => {
    const b = new GLFrameBuilder().build(input([proj(1, 0, 'IDEA'), proj(2, 100), proj(3, 200)], [link(1, 2), link(2, 3, { interVault: true })]));
    expect(Array.from(b.lines.subarray(2, 5))).toEqual([1, 0, 0]);
    expect(b.lines[6]).toBe(-1); // solid
    const inter = CURVE_SEGMENTS * 2 * LINE_STRIDE;
    expect(Array.from(b.lines.subarray(inter + 2, inter + 5))).toEqual([0, 0, 1]);
    expect(b.lines[inter + 6]).toBe(0); // dash distance starts at 0
    expect(b.lines[inter + LINE_STRIDE + 6]).toBeGreaterThan(0);
  });

  it('counts a link on screen before the zoom cull, and not one whose end is off the map', () => {
    const many = Array.from({ length: 450 }, () => link(1, 2, { weight: 0.5 }));
    const b = new GLFrameBuilder().build(input([proj(1), proj(2)], [...many, link(1, 99)], { scale: 0.4 }));
    expect(b.onScreenLinks).toBe(450);
    expect(b.lineVertexCount).toBe(0); // dense + zoomed out + weak: culled
  });

  it('keeps a strong link through the cull, and every link of a sparse graph', () => {
    const dense = new GLFrameBuilder().build(input([proj(1), proj(2)], [...Array.from({ length: 450 }, () => link(1, 2, { weight: 0.5 })), link(1, 2, { weight: 0.9 })], { scale: 0.4 }));
    expect(dense.lineVertexCount).toBe(CURVE_SEGMENTS * 2);
    const sparse = new GLFrameBuilder().build(input([proj(1), proj(2)], [link(1, 2, { weight: 0.1 })], { scale: 0.4 }));
    expect(sparse.lineVertexCount).toBe(CURVE_SEGMENTS * 2);
  });

  it('leaves the highlighted link to the canvas, in either direction', () => {
    const b = new GLFrameBuilder().build(input([proj(1), proj(2)], [link(1, 2)], { highlightedLink: { sourceId: 2, targetId: 1 } }));
    expect(b.onScreenLinks).toBe(1);
    expect(b.lineVertexCount).toBe(0);
    expect(b.pointCount).toBe(0);
  });
});

describe('GLFrameBuilder — the constellation dims its links', () => {
  it('scales every synapse and comet alpha by linkAlpha, and leaves the nodes', () => {
    const full = new GLFrameBuilder().build(input([proj(1, 0), proj(2, 100)], [link(1, 2)]));
    const dim = new GLFrameBuilder().build(input([proj(1, 0), proj(2, 100)], [link(1, 2)], { linkAlpha: 0.35 }));
    expect(dim.lines[5]!).toBeCloseTo(full.lines[5]! * 0.35, 5);
    expect(dim.points[6]!).toBeCloseTo(full.points[6]! * 0.35, 5);
    expect(Array.from(dim.nodes.subarray(0, dim.nodeCount * 7))).toEqual(Array.from(full.nodes.subarray(0, full.nodeCount * 7)));
  });
});

describe('GLFrameBuilder — bundling the synapses between two vaults', () => {
  /** Vault A around x 0, vault B around x 400, both with some spread. */
  function twoVaults(): ProjectedNode[] {
    const out: ProjectedNode[] = [];
    for (let i = 0; i < 6; i++) {
      const a = proj(i + 1, 0 + (i % 3) * 20); a.sy = (i - 3) * 30; a.n.vaultId = 'A';
      const b = proj(i + 11, 400 + (i % 3) * 20); b.sy = (i - 3) * 30; b.n.vaultId = 'B';
      out.push(a, b);
    }
    return out;
  }
  /** The point at t = 0.5 of the n-th synapse (its middle vertex). */
  function middle(b: ReturnType<GLFrameBuilder['build']>, firstVertex: number, segments: number): [number, number] {
    const o = (firstVertex + segments) * LINE_STRIDE; // after segments/2 pieces of 2 vertices
    return [b.lines[o]!, b.lines[o + 1]!];
  }

  it('makes synapses between the same two vaults meet in the middle, where straight ones stay apart', () => {
    const nodes = twoVaults();
    const inter = [link(1, 11, { interVault: true }), link(6, 16, { interVault: true })];
    const straight = new GLFrameBuilder().build(input(nodes, inter));
    const bundled = new GLFrameBuilder().build(input(nodes, inter, { bundle: true }));
    const gap = (b: ReturnType<GLFrameBuilder['build']>, seg: number) => {
      const [x1, y1] = middle(b, 0, seg);
      const [x2, y2] = middle(b, seg * 2, seg);
      return Math.hypot(x1 - x2, y1 - y2);
    };
    expect(gap(bundled, BUNDLE_SEGMENTS)).toBeLessThan(gap(straight, CURVE_SEGMENTS) * 0.5);
  });

  it('draws a cord solid (no dash) and finer, and leaves a synapse inside one vault as it was', () => {
    const nodes = twoVaults();
    const b = new GLFrameBuilder().build(input(nodes, [link(1, 11, { interVault: true }), link(1, 2)], { bundle: true }));
    expect(b.lineVertexCount).toBe(BUNDLE_SEGMENTS * 2 + CURVE_SEGMENTS * 2);
    expect(b.lines[6]).toBe(-1);
    const plain = new GLFrameBuilder().build(input(nodes, [link(1, 2)]));
    const inside = Array.from(b.lines.subarray(BUNDLE_SEGMENTS * 2 * LINE_STRIDE, b.lineVertexCount * LINE_STRIDE));
    expect(inside).toEqual(Array.from(plain.lines.subarray(0, plain.lineVertexCount * LINE_STRIDE)));
  });

  it('leaves each cord at the EDGE of its cluster, not across the middle of it', () => {
    // Vault A: a ring of radius 100 around x 0; its memory 1 on the FAR side
    // (x −100). Vault B: small, around x 500. At t = 4/14 the cord is at
    // x ≈ 97 with the anchor at A's edge, ≈ 56 with it at A's centre (the
    // cord dragged back across A's memories).
    const nodes: ProjectedNode[] = [];
    for (let i = 0; i < 8; i++) {
      const t = (i / 8) * Math.PI * 2;
      const a = proj(i + 1, Math.round(-100 * Math.cos(t))); a.sy = 100 * Math.sin(t); a.n.vaultId = 'A';
      nodes.push(a);
    }
    for (let i = 0; i < 4; i++) { const b = proj(i + 11, 500 + i * 5); b.sy = i * 5; b.n.vaultId = 'B'; nodes.push(b); }
    const b = new GLFrameBuilder().build(input(nodes, [link(1, 11, { interVault: true })], { bundle: true }));
    const x = b.lines[(Math.round(BUNDLE_SEGMENTS / 4) * 2 - 1) * LINE_STRIDE]!;
    expect(x).toBeGreaterThan(75);
  });

  it('never reaches an anchor past 45 % of the distance: two close islands do not swap sides', () => {
    // Two rings of radius 100, centres 150 apart: the edge (110) is past the
    // middle. Capped, a quarter of the way along the cord is x ≈ 39; uncapped
    // the anchors cross and it is x ≈ 50.
    const ring = (vault: string, cx: number, first: number): ProjectedNode[] =>
      Array.from({ length: 8 }, (_, i) => {
        const t = (i / 8) * Math.PI * 2;
        const p = proj(first + i, cx + Math.round(100 * Math.cos(t))); p.sy = 100 * Math.sin(t); p.n.vaultId = vault;
        return p;
      });
    const a = proj(50, 0); a.n.vaultId = 'A';
    const b = proj(60, 150); b.n.vaultId = 'B';
    const nodes = [...ring('A', 0, 1), ...ring('B', 150, 11), a, b];
    const out = new GLFrameBuilder().build(input(nodes, [link(50, 60, { interVault: true })], { bundle: true }));
    const x = out.lines[(Math.round(BUNDLE_SEGMENTS / 4) * 2 - 1) * LINE_STRIDE]!;
    expect(x).toBeLessThan(45);
  });

  it('does not bundle without being asked, nor a link inside one vault', () => {
    const nodes = twoVaults();
    const off = new GLFrameBuilder().build(input(nodes, [link(1, 11, { interVault: true })]));
    expect(off.lineVertexCount).toBe(CURVE_SEGMENTS * 2);
    expect(off.lines[6]).toBe(0); // still dashed: an inter-vault synapse, unbundled
  });

  it('runs the comet along the cord', () => {
    const nodes = twoVaults();
    const b = new GLFrameBuilder().build(input(nodes, [link(1, 11, { interVault: true, flowOffset: 0.5 })], { bundle: true }));
    const [mx, my] = middle(b, 0, BUNDLE_SEGMENTS);
    expect(b.points[0]).toBeCloseTo(mx, 3);
    expect(b.points[1]).toBeCloseTo(my, 3);
  });
});

describe('GLFrameBuilder — comets', () => {
  it('puts COMET_POINTS points on the curve, head brightest', () => {
    const b = new GLFrameBuilder().build(input([proj(1, 0), proj(2, 100)], [link(1, 2, { flowOffset: 0.5 })]));
    expect(b.pointCount).toBe(COMET_POINTS);
    const alpha = (i: number) => b.points[i * POINT_STRIDE + 6]!;
    expect(alpha(0)).toBeGreaterThan(alpha(COMET_POINTS - 1));
    // The head sits at t = flowOffset: halfway along a chord from x 0 to 100.
    expect(b.points[0]).toBeCloseTo(50, 0);
  });

  it('wraps a tail that starts behind the head of the curve', () => {
    const b = new GLFrameBuilder().build(input([proj(1, 0), proj(2, 100)], [link(1, 2, { flowOffset: 0.01 })]));
    const xs = Array.from({ length: COMET_POINTS }, (_, i) => b.points[i * POINT_STRIDE]!);
    expect(xs.some((x) => x > 80)).toBe(true);
  });
});

describe('GLFrameBuilder — reuse', () => {
  it('grows its buffers and then keeps them: a second frame of the same size allocates nothing', () => {
    const builder = new GLFrameBuilder();
    const nodes = Array.from({ length: 300 }, (_, i) => proj(i + 1));
    const first = builder.build(input(nodes, []));
    const second = builder.build(input(nodes, []));
    expect(second.nodes).toBe(first.nodes);
  });
});
