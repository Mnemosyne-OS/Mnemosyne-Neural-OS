// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The constellation: one star per file, spine sectors, deterministic sky.
 */
import { describe, it, expect } from 'vitest';
import { buildConstellation } from './notesNeuralMap';

const topo = () => ({
  nodes: [
    { id: 1, filePath: 'C:/n/a.md', spineType: 'DOCUMENT' },
    { id: 2, filePath: 'C:\\n\\a.md', spineType: 'DOCUMENT' }, // chunk, same file
    { id: 3, filePath: 'C:/n/b.md', spineType: 'DOCUMENT' },
    { id: 4, filePath: 'C:/n/c.md', spineType: 'IDEATIONAL' },
    { id: 5, filePath: 'C:/n/d.md', spineType: 'ideational' },
  ],
  links: [
    { source: 1, target: 3, weight: 0.7 },
    { source: 2, target: 3, weight: 0.9 }, // same file pair, stronger
    { source: 1, target: 2, weight: 0.99 }, // intra-file — not a link
    { source: 4, target: 5, weight: 0.8 },
  ],
});

describe('buildConstellation', () => {
  it('collapses chunks into one star per file and counts real neighbours', () => {
    const sky = buildConstellation(topo());
    expect(sky.nodes).toHaveLength(4);
    const a = sky.nodes.find(n => n.path.endsWith('a.md'));
    expect(a?.degree).toBe(1); // b only — its own chunks never count
  });

  it('keeps one link per file pair and resolves it to node indices', () => {
    const sky = buildConstellation(topo());
    expect(sky.links).toHaveLength(2);
    for (const l of sky.links) {
      expect(sky.nodes[l.a]).toBeDefined();
      expect(sky.nodes[l.b]).toBeDefined();
    }
    expect(Math.max(...sky.links.map(l => l.weight))).toBeCloseTo(0.9, 5);
  });

  it('normalizes spine case and lists every family in the legend', () => {
    const sky = buildConstellation(topo());
    expect(sky.spines).toEqual([
      { spine: 'DOCUMENT', count: 2 },
      { spine: 'IDEATIONAL', count: 2 },
    ]);
  });

  it('hiding a spine removes its stars and their links, never its legend chip', () => {
    const sky = buildConstellation(topo(), { hiddenSpines: new Set(['DOCUMENT']) });
    expect(sky.nodes.every(n => n.spine === 'IDEATIONAL')).toBe(true);
    expect(sky.links).toHaveLength(1); // only the IDEATIONAL pair survives
    expect(sky.spines.map(s => s.spine)).toContain('DOCUMENT');
  });

  it('is deterministic — same corpus, same sky', () => {
    expect(buildConstellation(topo())).toEqual(buildConstellation(topo()));
  });

  it('caps the link count', () => {
    const sky = buildConstellation(topo(), { maxLinks: 1 });
    expect(sky.links).toHaveLength(1);
    expect(sky.links[0]?.weight).toBeCloseTo(0.9, 5); // strongest kept
  });

  it('a git commit chronicle is not a star — nothing to open', () => {
    const t = topo();
    t.nodes.push({ id: 9, filePath: 'git:8f2a1c9d', spineType: 'GIT_HISTORY' });
    t.links.push({ source: 9, target: 3, weight: 0.95 });
    const sky = buildConstellation(t);
    expect(sky.nodes.some(n => n.path.startsWith('git:'))).toBe(false);
    expect(sky.spines.some(s => s.spine === 'GIT_HISTORY')).toBe(false);
    expect(sky.links).toHaveLength(2); // the git link never materialized
  });
});
