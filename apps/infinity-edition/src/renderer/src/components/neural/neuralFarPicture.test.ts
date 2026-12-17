// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * neuralFarPicture.test — the far view's picture (doc 59 §6.14): which
 * memories, how many, where in the box, how big.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  FAR_DOT_R_MAX, FAR_DOT_R_MIN, FAR_MAX_DOTS,
  colourPerKind, farDotRadius, farPicture, farScene, frameDots, sampleEvenly, type FarInput,
} from './neuralFarPicture';
import type { GraphNode } from './neuralTypes';

function node(id: number, over: Partial<GraphNode> = {}): GraphNode {
  return {
    id, label: `n${id}`, spineType: 'concept', vectorDim: 'local', vaultId: 'v1', vaultName: 'One',
    degree: 1, x: id, y: id * 2, z: 0, vx: 0, vy: 0, vz: 0, ...over,
  } as GraphNode;
}

const NO_FILTER = { hiddenVaults: new Set<string>(), hiddenSpines: new Set<string>(), vaultWeights: {} };

function input(nodes: GraphNode[], over: Partial<FarInput> = {}): FarInput {
  return {
    nodes, positionOf: (n) => n, filters: NO_FILTER, colorOf: () => '#abcdef',
    width: 800, height: 600, depth: false, ...over,
  };
}

describe('sampleEvenly', () => {
  it('keeps the whole list when it is short enough, as a new array', () => {
    const list = [1, 2, 3];
    const out = sampleEvenly(list, 5);
    expect(out).toEqual([1, 2, 3]);
    expect(out).not.toBe(list);
  });

  it('keeps at most `max`, spread over the whole list rather than its head', () => {
    // Three vaults of 100 memories, in the order they stream in.
    const list = [...Array(300).keys()].map((i) => ({ vault: Math.floor(i / 100) }));
    const out = sampleEvenly(list, 30);
    expect(out).toHaveLength(30);
    expect(out.filter((x) => x.vault === 0)).toHaveLength(10);
    expect(out.filter((x) => x.vault === 1)).toHaveLength(10);
    expect(out.filter((x) => x.vault === 2)).toHaveLength(10);
  });

  it('gives the same items for the same list, every time', () => {
    const list = [...Array(1000).keys()];
    expect(sampleEvenly(list, 37)).toEqual(sampleEvenly(list, 37));
  });

  it('keeps nothing for a max that is not a finite number', () => {
    expect(sampleEvenly([1, 2, 3], Number.NaN)).toEqual([]);
    expect(sampleEvenly([1, 2, 3], -4)).toEqual([]);
  });
});

describe('farDotRadius', () => {
  it('gives fewer dots a bigger radius', () => {
    expect(farDotRadius(100, 820, 564)).toBeGreaterThan(farDotRadius(400, 820, 564));
  });

  it('stays inside its bounds', () => {
    expect(farDotRadius(1, 2000, 2000)).toBe(FAR_DOT_R_MAX);
    expect(farDotRadius(1_000_000, 300, 200)).toBe(FAR_DOT_R_MIN);
  });

  it('reads from afar at the default window: ~7 px for a full cloud', () => {
    const r = farDotRadius(FAR_MAX_DOTS, 820, 564);
    expect(r).toBeGreaterThan(6);
    expect(r).toBeLessThan(8);
  });

  it('answers the largest radius for no dot or a box not measured', () => {
    expect(farDotRadius(0, 800, 600)).toBe(FAR_DOT_R_MAX);
    expect(farDotRadius(10, 0, 600)).toBe(FAR_DOT_R_MAX);
  });
});

describe('farPicture', () => {
  it('paints at most FAR_MAX_DOTS, and counts every memory the map shows', () => {
    const nodes = [...Array(2000).keys()].map((i) => node(i + 1));
    const pic = farPicture(input(nodes));
    expect(pic.dots).toHaveLength(FAR_MAX_DOTS);
    expect(pic.total).toBe(2000);
  });

  it('paints none of what the human took off the map', () => {
    const nodes = [
      node(1),
      node(2, { vaultId: 'off' }),
      node(3, { vaultName: 'Muted' }),
      node(4, { spineType: 'decision' }),
      node(5, { vaultName: 'Weighted' }),
    ];
    const pic = farPicture(input(nodes, {
      filters: {
        hiddenVaults: new Set(['off']),
        hiddenSpines: new Set(['DECISION']),
        vaultWeights: { Muted: 0, Weighted: 40 },
      },
    }));
    expect(pic.total).toBe(2);
    expect(pic.dots).toHaveLength(2);
  });

  it('skips a memory the view did not place (the atlas size floor)', () => {
    const nodes = [node(1), node(2), node(3)];
    const pic = farPicture(input(nodes, { positionOf: (n) => (n.id === 2 ? undefined : n) }));
    expect(pic.total).toBe(2);
  });

  it('fits the whole cloud in the box, margin kept, whatever its own scale', () => {
    const nodes = [node(1, { x: -5000, y: 3 }), node(2, { x: 9000, y: -7000 }), node(3, { x: 12, y: 40 })];
    const pic = farPicture(input(nodes, { width: 400, height: 300 }));
    const margin = 300 * 0.08;
    for (const d of pic.dots) {
      expect(d.x).toBeGreaterThanOrEqual(margin - 1e-9);
      expect(d.x).toBeLessThanOrEqual(400 - margin + 1e-9);
      expect(d.y).toBeGreaterThanOrEqual(margin - 1e-9);
      expect(d.y).toBeLessThanOrEqual(300 - margin + 1e-9);
    }
    // The longer side of the cloud spans the box: the fit is tight, not timid.
    const xs = pic.dots.map((d) => d.x);
    const ys = pic.dots.map((d) => d.y);
    const spanX = Math.max(...xs) - Math.min(...xs);
    const spanY = Math.max(...ys) - Math.min(...ys);
    expect(Math.max(spanX / (400 - 2 * margin), spanY / (300 - 2 * margin))).toBeCloseTo(1, 6);
  });

  it('puts a lone memory at the centre', () => {
    const pic = farPicture(input([node(1, { x: 777, y: -3 })]));
    expect(pic.dots[0]).toMatchObject({ x: 400, y: 300 });
  });

  it('paints nothing in a box not measured yet, and still counts', () => {
    const pic = farPicture(input([node(1), node(2)], { width: 0 }));
    expect(pic.dots).toEqual([]);
    expect(pic.total).toBe(2);
  });

  it('keeps a flat map as it is: y down, every dot alike', () => {
    const pic = farPicture(input([node(1, { x: 0, y: 0 }), node(2, { x: 0, y: 100 })]));
    expect(pic.dots[1]!.y).toBeGreaterThan(pic.dots[0]!.y);
    expect(pic.dots[0]!.r).toBe(pic.dots[1]!.r);
    expect(pic.dots[0]!.alpha).toBe(pic.dots[1]!.alpha);
  });

  it('turns a 3D figure up the right way and paints its front over its back', () => {
    const back = node(1, { x: 0, y: 0, z: -50 });
    const front = node(2, { x: 10, y: 100, z: 50 });
    const pic = farPicture(input([front, back], { depth: true }));
    const [first, second] = pic.dots;
    // Back to front: the back first, whatever the population's order.
    expect(first!.x).toBeLessThan(second!.x);
    // three's y points up: the higher memory is nearer the top of the box.
    expect(second!.y).toBeLessThan(first!.y);
    expect(second!.r).toBeGreaterThan(first!.r);
    expect(second!.alpha).toBeGreaterThan(first!.alpha);
  });
});

describe('frameDots — the 3D turn', () => {
  /** A figure spread on every axis, each memory coloured by its id so a frame can find it. */
  const FIGURE = [
    node(1, { x: -40, y: 10, z: 30 }), node(2, { x: 60, y: -20, z: -10 }), node(3, { x: 5, y: 70, z: 80 }),
    node(4, { x: -15, y: -45, z: -60 }), node(5, { x: 25, y: 0, z: 0 }),
  ];
  const scene = farScene({ ...input(FIGURE, { depth: true }), colorOf: (n) => `c${n.id}` });
  const W = 400;
  const H = 300;
  const ANGLES = [...Array(24).keys()].map((i) => (i * Math.PI) / 12);

  it('keeps every dot inside the margins at every angle of the turn', () => {
    const margin = Math.min(W, H) * 0.08;
    for (const a of ANGLES) {
      for (const d of frameDots(scene, W, H, a)) {
        expect(d.x).toBeGreaterThanOrEqual(margin - 1e-9);
        expect(d.x).toBeLessThanOrEqual(W - margin + 1e-9);
        expect(d.y).toBeGreaterThanOrEqual(margin - 1e-9);
        expect(d.y).toBeLessThanOrEqual(H - margin + 1e-9);
      }
    }
  });

  it('turns about the vertical axis at one scale: no memory moves up or down, the figure never zooms', () => {
    const heights = (a: number) => new Map(frameDots(scene, W, H, a).map((d) => [d.color, d.y]));
    const still = heights(0);
    for (const a of ANGLES) {
      for (const [c, y] of heights(a)) expect(y).toBeCloseTo(still.get(c)!, 9);
    }
  });

  it('half a turn shows the figure from behind: left and right swap, the front goes to the back', () => {
    const at = (a: number) => new Map(frameDots(scene, W, H, a).map((d) => [d.color, d]));
    const front = at(0);
    const back = at(Math.PI);
    for (const [c, d] of front) {
      expect(back.get(c)!.x - W / 2).toBeCloseTo(-(d.x - W / 2), 9);
    }
    // c3 is the nearest at rest (z 80), so the farthest from behind.
    const order = (m: Map<string, { alpha: number }>) => [...m.entries()].sort((a, b) => a[1].alpha - b[1].alpha)[0]![0];
    expect(order(back)).toBe('c3');
  });

  it('leaves a flat map where it is, whatever the angle', () => {
    const flat = farScene(input(FIGURE));
    expect(frameDots(flat, W, H, 1.3)).toEqual(frameDots(flat, W, H, 0));
  });

  it('builds the scene without a box: the count is there, the frame waits for a measure', () => {
    expect(scene.total).toBe(FIGURE.length);
    expect(scene.points).toHaveLength(FIGURE.length);
    expect(frameDots(scene, 0, H, 0)).toEqual([]);
  });
});

describe('colourPerKind', () => {
  it('asks once per kind of memory under the spine lens', () => {
    const colorOf = vi.fn((n: GraphNode) => (n.spineType === 'concept' ? '#111111' : '#222222'));
    const colour = colourPerKind('spine', colorOf);
    const nodes = [node(1), node(2), node(3, { spineType: 'decision' }), node(4)];
    expect(nodes.map(colour)).toEqual(['#111111', '#111111', '#222222', '#111111']);
    expect(colorOf).toHaveBeenCalledTimes(2);
  });

  it('asks once per vault under the vault lens', () => {
    const colorOf = vi.fn((n: GraphNode) => `#${n.vaultId}`);
    const colour = colourPerKind('vault', colorOf);
    const nodes = [node(1), node(2, { spineType: 'decision' }), node(3, { vaultId: 'v2' })];
    expect(nodes.map(colour)).toEqual(['#v1', '#v1', '#v2']);
    expect(colorOf).toHaveBeenCalledTimes(2);
  });
});
