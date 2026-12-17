// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * codeGraphView — readable first (doc 208 §5.12): one starting point, its
 * neighbours, a cap, and the count of what the cap or main left out.
 */
import { describe, expect, it } from 'vitest';
import {
  MAX_NODES,
  MIN_GAP,
  expandNode,
  isGuessed,
  nodeKind,
  startFromGods,
  startFromNode,
  visibleIds,
} from './codeGraphView';

const n = (id: string, degree = 1, extra: Partial<CodeGraphNode> = {}): CodeGraphNode => ({
  id, label: `${id}()`, file: `src/${id}.ts`, line: 1, community: 0, communityName: 'Community 0',
  fileType: 'code', isFile: false, external: false, degree, ...extra,
});
const l = (source: string, target: string, confidence: CodeGraphLink['confidence'] = 'EXTRACTED'): CodeGraphLink => ({ source, target, relations: ['calls'], confidence });
const fan = (center: string, count: number, degree = (i: number) => count - i) =>
  Array.from({ length: count }, (_, i) => n(`${center}${i}`, degree(i)));

describe('startFromNode', () => {
  it('🚨 the node and its neighbours, never more than MAX_NODES', () => {
    const many = fan('x', MAX_NODES + 30);
    const s = startFromNode(n('c', 200), many, 200, many.map((m) => l('c', m.id)));
    expect(s.nodes.size).toBe(MAX_NODES);
    expect(s.capRefused).toBe(31);
  });

  it('🚨 says how many neighbours are not shown: what main kept back plus what the cap refused', () => {
    const sent = fan('x', 24);
    const s = startFromNode(n('c', 172), sent, 172, sent.map((m) => l('c', m.id)));
    expect(s.nodes.get('c')?.hidden).toBe(172 - 24);
  });

  it('when the cap is reached, the most connected neighbours are the ones shown', () => {
    const sent = [n('small', 1), n('big', 50), n('mid', 10)];
    const s = expandNode(startFromNode(n('c', 3), [], 3, []), 'c', sent, 3, sent.map((m) => l('c', m.id)));
    // startFromNode already opened c: opening it again changes nothing.
    expect(s.nodes.size).toBe(1);
    const fresh = startFromGods([n('c', 3)], []);
    const capped = expandNode(fresh, 'c', sent, 3, sent.map((m) => l('c', m.id)), 3);
    expect([...capped.nodes.keys()].sort()).toEqual(['big', 'c', 'mid']);
    expect(capped.nodes.get('c')?.hidden).toBe(1);
    expect(capped.capRefused).toBe(1);
  });
});

describe('expandNode', () => {
  const gods = startFromGods([n('a', 9), n('b', 8), n('c', 7)], [l('a', 'b')]);

  it('🚨 opening a node twice changes nothing (same state, main not asked again)', () => {
    const sent = fan('x', 4);
    const once = expandNode(gods, 'a', sent, 4, sent.map((m) => l('a', m.id)));
    expect(expandNode(once, 'a', fan('y', 4), 4, [])).toBe(once);
  });

  it('a node already shown never moves when another one opens', () => {
    const before = new Map([...gods.nodes].map(([k, v]) => [k, { x: v.x, y: v.y }]));
    const sent = fan('x', 12);
    const after = expandNode(gods, 'b', sent, 12, sent.map((m) => l('b', m.id)));
    for (const [k, p] of before) expect(after.nodes.get(k)).toMatchObject(p);
    // and the state it came from is left as it was
    expect(gods.nodes.has('x0')).toBe(false);
  });

  it('🚨 a node already shown never moves, even when a new one lands right next to it', () => {
    // A tight ring: opening one of its nodes fans new nodes back toward its neighbours.
    const ring = fan('r', 12);
    const start = startFromNode(n('c', 99), ring, 12, ring.map((m) => l('c', m.id)));
    const before = new Map([...start.nodes].map(([k, v]) => [k, { x: v.x, y: v.y }]));
    const more = fan('x', 20);
    const after = expandNode(start, 'r0', more, 20, more.map((m) => l('r0', m.id)));
    for (const [k, p] of before) expect(after.nodes.get(k)).toMatchObject(p);
  });

  it('a neighbour already on screen is joined, not added twice, and counts as shown', () => {
    const after = expandNode(gods, 'a', [n('b', 8), n('x', 1)], 2, [l('a', 'b'), l('x', 'a')]);
    expect(after.nodes.size).toBe(4);
    expect(after.nodes.get('a')?.hidden).toBe(0);
    // one link per pair, whichever way main wrote it
    expect([...after.links.keys()].sort()).toEqual(['a>b', 'x>a']);
  });

  it('a link whose other end is not shown is not kept', () => {
    const after = expandNode(gods, 'c', [n('x', 1)], 1, [l('c', 'x'), l('x', 'ghost')]);
    expect([...after.links.keys()]).not.toContain('x>ghost');
  });

  it('new nodes are spread out: none sits on top of another', () => {
    const sent = fan('x', 24);
    const after = expandNode(gods, 'a', sent, 24, sent.map((m) => l('a', m.id)));
    const all = [...after.nodes.values()];
    let closest = Infinity;
    for (const p of all) for (const q of all) if (p !== q) closest = Math.min(closest, Math.hypot(p.x - q.x, p.y - q.y));
    expect(closest).toBeGreaterThan(MIN_GAP * 0.6);
  });

  it('the same clicks draw the same picture', () => {
    const sent = fan('x', 10);
    const a = expandNode(gods, 'a', sent, 10, sent.map((m) => l('a', m.id)));
    const b = expandNode(gods, 'a', sent, 10, sent.map((m) => l('a', m.id)));
    expect([...a.nodes.values()].map((v) => [v.id, v.x, v.y])).toEqual([...b.nodes.values()].map((v) => [v.id, v.x, v.y]));
  });
});

describe('startFromGods', () => {
  it('nothing opened yet: the hidden count is unknown (null), never 0', () => {
    const s = startFromGods([n('a', 9), n('b', 8)], []);
    expect([...s.nodes.values()].map((v) => v.hidden)).toEqual([null, null]);
    expect(visibleIds(s)).toEqual(['a', 'b']);
  });
});

describe('what a node is', () => {
  it('a guessed link is INFERRED or AMBIGUOUS, a found one EXTRACTED', () => {
    expect(isGuessed(l('a', 'b', 'EXTRACTED'))).toBe(false);
    expect(isGuessed(l('a', 'b', 'INFERRED'))).toBe(true);
    expect(isGuessed(l('a', 'b', 'AMBIGUOUS'))).toBe(true);
  });

  it('a file, a dependency and a NOTE have no call chain', () => {
    expect(nodeKind(n('a', 1, { isFile: true }))).toBe('file');
    expect(nodeKind(n('a', 1, { fileType: 'concept' }))).toBe('dependency');
    expect(nodeKind(n('a', 1, { external: true }))).toBe('dependency');
    expect(nodeKind(n('a', 1, { fileType: 'rationale' }))).toBe('note');
    expect(nodeKind(n('a'))).toBe('symbol');
  });
});
