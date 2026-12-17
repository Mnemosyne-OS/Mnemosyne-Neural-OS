// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The whole-corpus mind map: chronicles resolve to files, wiki links merge
 * with semantic ones, and the radial layout is deterministic — same corpus,
 * same map.
 */
import { describe, it, expect } from 'vitest';
import {
  buildMindmapAdjacency, layoutMindmap, mindmapHub, mindmapTitleOf,
} from './notesMindmap';
import type { ResonanceTopology } from './notesResonance';

const A = 'C:/notes/alpha.md';
const B = 'C:/notes/beta.md';
const C = 'C:/notes/gamma.md';

function topo(): ResonanceTopology {
  return {
    nodes: [
      { id: 1, filePath: A }, { id: 2, filePath: A },
      { id: 3, filePath: B }, { id: 4, filePath: B },
      { id: 5, filePath: C },
    ],
    links: [
      { source: 1, target: 3, weight: 0.7 },
      { source: 2, target: 4, weight: 0.9 }, // same A–B pair, stronger
      { source: 1, target: 2, weight: 0.99 }, // two chronicles of ONE file
      { source: 5, target: 3, weight: 0.66 },
    ],
  };
}

describe('buildMindmapAdjacency', () => {
  it('keeps ONE pair per file couple, strongest link wins, both directions', () => {
    const adj = buildMindmapAdjacency(topo(), {}, {});
    const fromA = adj.neighbors.get('c:/notes/alpha.md') ?? [];
    expect(fromA).toHaveLength(1);
    expect(fromA[0]?.path).toBe('c:/notes/beta.md');
    expect(fromA[0]?.weight).toBe(0.9);
    const fromB = adj.neighbors.get('c:/notes/beta.md') ?? [];
    expect(fromB.map(n => n.path).sort()).toEqual(['c:/notes/alpha.md', 'c:/notes/gamma.md']);
  });

  it('a link between two chronicles of one file is not a connection', () => {
    const adj = buildMindmapAdjacency(topo(), {}, {});
    const fromA = adj.neighbors.get('c:/notes/alpha.md') ?? [];
    expect(fromA.some(n => n.path === 'c:/notes/alpha.md')).toBe(false);
  });

  it('merges a wiki link into an existing semantic pair as "both"', () => {
    const adj = buildMindmapAdjacency(topo(), { beta: [A] }, { beta: B });
    const fromA = adj.neighbors.get('c:/notes/alpha.md') ?? [];
    expect(fromA[0]?.kind).toBe('both');
    expect(fromA[0]?.weight).toBe(1); // a human said so
  });

  it('a deliberate wiki link outranks a computed similarity', () => {
    // C has a semantic neighbour (B, 0.66) and a wiki link to A.
    const adj = buildMindmapAdjacency(topo(), { alpha: [C] }, { alpha: A });
    const fromC = adj.neighbors.get('c:/notes/gamma.md') ?? [];
    expect(fromC[0]?.kind).toBe('wiki');
    expect(fromC[0]?.path).toBe('c:/notes/alpha.md');
  });

  it('a git commit or conversation atom is never a neighbour', () => {
    const t: ResonanceTopology = {
      nodes: [
        { id: 1, filePath: A },
        { id: 2, filePath: 'git:8f2a1c9d' },
        { id: 3, filePath: 'conversation-fact://42' },
      ],
      links: [{ source: 1, target: 2, weight: 0.9 }, { source: 1, target: 3, weight: 0.9 }],
    };
    const adj = buildMindmapAdjacency(t, {}, {});
    expect(adj.neighbors.get('c:/notes/alpha.md') ?? []).toEqual([]);
  });

  it('two spellings of one path merge into one node', () => {
    const t: ResonanceTopology = {
      nodes: [
        { id: 1, filePath: 'C:\\notes\\Alpha.md' },
        { id: 2, filePath: 'c:/notes/alpha.md' },
        { id: 3, filePath: B },
      ],
      links: [{ source: 1, target: 3, weight: 0.8 }, { source: 2, target: 3, weight: 0.5 }],
    };
    const adj = buildMindmapAdjacency(t, {}, {});
    const fromB = adj.neighbors.get('c:/notes/beta.md') ?? [];
    expect(fromB).toHaveLength(1);
    expect(fromB[0]?.weight).toBe(0.8);
  });
});

describe('layoutMindmap', () => {
  it('places the center at the origin, ring 1 on its radius, and links them', () => {
    const adj = buildMindmapAdjacency(topo(), {}, {});
    const layout = layoutMindmap(A, adj, { r1: 100, r2: 200 });
    const center = layout.nodes.find(n => n.ring === 0);
    expect(center?.x).toBe(0);
    expect(center?.title).toBe('alpha');
    const ring1 = layout.nodes.filter(n => n.ring === 1);
    expect(ring1).toHaveLength(1); // A's only neighbour is B
    expect(Math.hypot(ring1[0]?.x ?? 0, ring1[0]?.y ?? 0)).toBeCloseTo(100, 5);
    // B's other neighbour (C) lands on ring 2.
    const ring2 = layout.nodes.filter(n => n.ring === 2);
    expect(ring2.map(n => n.title)).toEqual(['gamma']);
    expect(layout.edges.some(e => e.from.endsWith('alpha.md') && e.to.endsWith('beta.md'))).toBe(true);
  });

  it('respects the ring caps', () => {
    const nodes = Array.from({ length: 30 }, (_, i) => ({ id: i + 10, filePath: `C:/n/n${i}.md` }));
    const links = nodes.map(n => ({ source: 1, target: n.id, weight: 0.9 }));
    const t: ResonanceTopology = { nodes: [{ id: 1, filePath: A }, ...nodes], links };
    const adj = buildMindmapAdjacency(t, {}, {});
    const layout = layoutMindmap(A, adj, { ring1Cap: 8 });
    expect(layout.nodes.filter(n => n.ring === 1)).toHaveLength(8);
  });

  it('is deterministic — same corpus, same map', () => {
    const adj = buildMindmapAdjacency(topo(), {}, {});
    expect(layoutMindmap(A, adj)).toEqual(layoutMindmap(A, adj));
  });
});

describe('mindmapHub', () => {
  it('picks the most connected note as the default center', () => {
    const adj = buildMindmapAdjacency(topo(), {}, {});
    expect(mindmapHub(adj)).toBe('c:/notes/beta.md');
  });
});

describe('mindmapTitleOf', () => {
  it('names a note by its file name without the extension', () => {
    expect(mindmapTitleOf('C:\\notes\\deep\\ma-note.md')).toBe('ma-note');
    expect(mindmapTitleOf('')).toBe('Note');
  });
});
