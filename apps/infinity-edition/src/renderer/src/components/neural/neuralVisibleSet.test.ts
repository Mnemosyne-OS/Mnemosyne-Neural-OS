// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * neuralVisibleSet.test — the rule that decides WHO the hologram draws.
 *
 * This code ran on every animation frame for months with no test at all: it is
 * canvas output, so a regression shows up as "the map looks wrong", never as a
 * red suite. These tests pin the two rules (cascade hide, largest component)
 * and the memo's invalidation, which is the part where a mistake would freeze
 * the map on a stale answer after the human toggles a legend entry.
 */
import { describe, it, expect } from 'vitest';
import { computeVisibleSet, memoVisibleSet, createVisibleSetCache, isShownOnMap } from './neuralVisibleSet';
import type { GraphNode, GraphLink } from './neuralTypes';

function node(id: number, spineType: string, vaultId = 'v1'): GraphNode {
  return {
    id, label: `n${id}`, spineType, vaultId,
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, degree: 0,
  } as unknown as GraphNode;
}
function link(source: number, target: number): GraphLink {
  return { source, target, weight: 1, flowOffset: 0 } as unknown as GraphLink;
}
const mapOf = (ns: GraphNode[]) => new Map(ns.map(n => [n.id, n]));

describe('computeVisibleSet', () => {
  it('returns everything when nothing is filtered', () => {
    const nodes = [node(1, 'note'), node(2, 'note')];
    const links = [link(1, 2)];
    const out = computeVisibleSet(nodes, links, mapOf(nodes), new Set(), new Set());
    expect(out.nodes).toHaveLength(2);
    expect(out.links).toHaveLength(1);
  });

  it('matches the hidden set on the NORMALIZED spine type, not the raw one', () => {
    // The legend stores normalized types (uppercased, families merged). A raw
    // lowercase entry must therefore match nothing — pinning this because the
    // failure mode is silent: the toggle simply does nothing.
    const nodes = [node(1, 'note'), node(2, 'note')];
    const links = [link(1, 2)];
    const map = mapOf(nodes);
    expect(computeVisibleSet(nodes, links, map, new Set(['note']), new Set()).nodes).toHaveLength(2);
    expect(computeVisibleSet(nodes, links, map, new Set(['NOTE']), new Set()).nodes).toHaveLength(0);
  });

  it('hides a spine type and CASCADES to what it disconnects', () => {
    // 1 —— 2 —— 3(CODE) —— 4(CODE) : hiding CODE takes 3 and 4, and 1-2 survive
    // because they still hold a visible link between them.
    const nodes = [node(1, 'note'), node(2, 'note'), node(3, 'code'), node(4, 'code')];
    const links = [link(1, 2), link(2, 3), link(3, 4)];
    const out = computeVisibleSet(nodes, links, mapOf(nodes), new Set(['CODE']), new Set());
    expect(out.nodes.map(n => n.id).sort()).toEqual([1, 2]);
    expect(out.links).toHaveLength(1);
  });

  it('falls back to any non-hidden node when the cascade would empty the map', () => {
    // 1 —— 2(CODE) —— 3 : hiding CODE leaves no visible LINK at all. Rather than
    // a blank canvas, the fallback keeps the non-hidden nodes — and the
    // largest-component rule then keeps one of the two isolated survivors.
    const nodes = [node(1, 'note'), node(2, 'code'), node(3, 'note')];
    const links = [link(1, 2), link(2, 3)];
    const out = computeVisibleSet(nodes, links, mapOf(nodes), new Set(['CODE']), new Set());
    expect(out.nodes).toHaveLength(1);
    expect(out.links).toHaveLength(0);
  });

  it('hides by origin vault too ([VAULT-LENS])', () => {
    const nodes = [node(1, 'note', 'a'), node(2, 'note', 'b'), node(3, 'note', 'a')];
    const links = [link(1, 3), link(1, 2)];
    const out = computeVisibleSet(nodes, links, mapOf(nodes), new Set(), new Set(['b']));
    expect(out.nodes.map(n => n.id).sort()).toEqual([1, 3]);
  });

  it('keeps only the largest connected component', () => {
    // 1-2-3 together, 4-5 apart → the pair is dropped.
    const nodes = [node(1, 'note'), node(2, 'note'), node(3, 'note'), node(4, 'note'), node(5, 'note')];
    const links = [link(1, 2), link(2, 3), link(4, 5)];
    const out = computeVisibleSet(nodes, links, mapOf(nodes), new Set(), new Set());
    expect(out.nodes.map(n => n.id).sort()).toEqual([1, 2, 3]);
    // and no link may point at a dropped node — physics would pull on a ghost
    for (const l of out.links) {
      expect(out.nodes.some(n => n.id === l.source)).toBe(true);
      expect(out.nodes.some(n => n.id === l.target)).toBe(true);
    }
  });

  it('never hands links back when nothing is visible', () => {
    const out = computeVisibleSet([], [link(1, 2)], new Map(), new Set(), new Set());
    expect(out.nodes).toHaveLength(0);
    expect(out.links).toHaveLength(0);
  });
});

describe('memoVisibleSet', () => {
  const nodes = [node(1, 'note'), node(2, 'note')];
  const links = [link(1, 2)];
  const map = mapOf(nodes);

  it('reuses the same answer while the four inputs are unchanged', () => {
    const cache = createVisibleSetCache();
    const hidden = new Set<string>();
    const hiddenV = new Set<string>();
    const first = memoVisibleSet(cache, nodes, links, map, hidden, hiddenV);
    const second = memoVisibleSet(cache, nodes, links, map, hidden, hiddenV);
    expect(second.nodes).toBe(first.nodes);
  });

  it('recomputes when a legend toggle REPLACES the hidden set', () => {
    const cache = createVisibleSetCache();
    const before = memoVisibleSet(cache, nodes, links, map, new Set(), new Set());
    expect(before.nodes).toHaveLength(2);
    // A toggle assigns a new Set — identity is what the memo watches.
    const after = memoVisibleSet(cache, nodes, links, map, new Set(['NOTE']), new Set());
    expect(after.nodes).toHaveLength(0);
  });

  it('recomputes when a streaming batch REPLACES the node array', () => {
    const cache = createVisibleSetCache();
    memoVisibleSet(cache, nodes, links, map, new Set(), new Set());
    const grown = [...nodes, node(3, 'note')];
    const grownLinks = [...links, link(2, 3)];
    const after = memoVisibleSet(cache, grown, grownLinks, mapOf(grown), new Set(), new Set());
    expect(after.nodes).toHaveLength(3);
  });

  it('gives each instance its own answer (backdrop vs widget)', () => {
    const backdrop = createVisibleSetCache();
    const widget = createVisibleSetCache();
    const all = memoVisibleSet(backdrop, nodes, links, map, new Set(), new Set());
    const filtered = memoVisibleSet(widget, nodes, links, map, new Set(['NOTE']), new Set());
    expect(all.nodes).toHaveLength(2);
    expect(filtered.nodes).toHaveLength(0);
  });
});

describe('neuralVisibleSet — the constellation keeps every component', () => {
  // A triangle (1-2-3) and two separate pairs (4-5, 6-7): three components.
  const nodes = [1, 2, 3, 4, 5, 6, 7].map(i => node(i, 'NOTE'));
  const links = [link(1, 2), link(2, 3), link(3, 1), link(4, 5), link(6, 7)];

  it('keeps only the largest component for a figure', () => {
    const v = computeVisibleSet(nodes, links, mapOf(nodes), new Set(), new Set());
    expect(v.nodes.map(n => n.id)).toEqual([1, 2, 3]);
    expect(v.links).toHaveLength(3);
  });

  it('keeps every component, and every link between visible nodes, for a constellation', () => {
    const v = computeVisibleSet(nodes, links, mapOf(nodes), new Set(), new Set(), true);
    expect(v.nodes).toHaveLength(7);
    expect(v.links).toHaveLength(5);
  });

  it('hides a hidden spine without the cascade, so a memory with no drawn link stays on its island', () => {
    // 1, 2, 4 are NOTE, 3 a hidden CODE. 1-4 is a visible link; 2's only link
    // lands on 3. The figure cascades 2 away; the constellation keeps it.
    const mixed = [node(1, 'NOTE'), node(2, 'NOTE'), node(3, 'CODE'), node(4, 'NOTE')];
    const links2 = [link(1, 4), link(2, 3)];
    const figure = computeVisibleSet(mixed, links2, mapOf(mixed), new Set(['CODE']), new Set());
    const constellation = computeVisibleSet(mixed, links2, mapOf(mixed), new Set(['CODE']), new Set(), true);
    expect(figure.nodes.map(n => n.id)).toEqual([1, 4]);
    expect(constellation.nodes.map(n => n.id)).toEqual([1, 2, 4]);
    expect(constellation.links).toHaveLength(1);
  });

  it('recomputes when the option changes, with the same inputs', () => {
    const cache = createVisibleSetCache();
    const hidden = new Set<string>();
    const hiddenV = new Set<string>();
    const figure = memoVisibleSet(cache, nodes, links, mapOf(nodes), hidden, hiddenV, false);
    const constellation = memoVisibleSet(cache, nodes, links, mapOf(nodes), hidden, hiddenV, true);
    expect(figure.nodes).toHaveLength(3);
    expect(constellation.nodes).toHaveLength(7);
  });
});

describe('isShownOnMap — what the search and the far view leave off', () => {
  const none = { hiddenVaults: new Set<string>(), hiddenSpines: new Set<string>(), vaultWeights: {} };
  const named = (id: number, vaultName: string) => ({ ...node(id, 'note'), vaultName }) as GraphNode;

  it('shows a memory nothing took off', () => {
    expect(isShownOnMap(named(1, 'A'), none)).toBe(true);
  });

  it('hides a vault turned off, by its id', () => {
    expect(isShownOnMap(node(1, 'note', 'off'), { ...none, hiddenVaults: new Set(['off']) })).toBe(false);
  });

  it('hides a vault the attention muted, by its NAME, and reads a missing weight as 100', () => {
    expect(isShownOnMap(named(1, 'Muted'), { ...none, vaultWeights: { Muted: 0 } })).toBe(false);
    expect(isShownOnMap(named(1, 'Low'), { ...none, vaultWeights: { Low: 5 } })).toBe(true);
    expect(isShownOnMap(named(1, 'Unlisted'), { ...none, vaultWeights: { Other: 0 } })).toBe(true);
  });

  it('hides a kind of memory on its NORMALIZED type', () => {
    expect(isShownOnMap(node(1, 'note'), { ...none, hiddenSpines: new Set(['NOTE']) })).toBe(false);
    expect(isShownOnMap(node(1, 'note'), { ...none, hiddenSpines: new Set(['note']) })).toBe(true);
  });

  it('hides what the atlas did not place, and ignores placement where there is none', () => {
    const placed = new Map([[1, { x: 0, y: 0 }]]);
    expect(isShownOnMap(node(1, 'note'), { ...none, placed })).toBe(true);
    expect(isShownOnMap(node(2, 'note'), { ...none, placed })).toBe(false);
    expect(isShownOnMap(node(2, 'note'), { ...none, placed: undefined })).toBe(true);
  });
});
