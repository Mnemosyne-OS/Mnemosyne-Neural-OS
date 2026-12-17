// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * focusLinkTargets — and the guard that both renderers still listen for the
 * event it decodes.
 *
 * The sparks were absent from the WebGL graph for months not because anything
 * was wrong with them, but because nothing ever asked. So the two things worth
 * pinning are the DECISION (which nodes a focus event is about) and the NAME it
 * arrives under — a handler listening for the wrong string would be the same
 * dead feature in new clothes, and it would look perfectly correct.
 *
 * The name is checked as text rather than by mounting the WebGL component:
 * three's module graph and vitest's mock hoisting fight each other around
 * `OrbitControls`, and a guard that reads the source is the house pattern for
 * exactly this (see `dismissEventDrift`, `vaultAttentionDrift`).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { focusLinkTargets } from './focusLinkTargets';
import type { GraphNode } from './neuralTypes';

function node(id: number): GraphNode {
  return {
    id, label: `n${id}`, spineType: 'NOTE', vectorDim: 'local',
    vaultId: 'C:/v/a', vaultName: 'A', degree: 1,
    x: id * 10, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
  };
}

const NODES = [node(0), node(1), node(2), node(7)];
const ids = (d: unknown) => focusLinkTargets(d as never, NODES).map(n => n.id);

describe('focusLinkTargets', () => {
  it('names both ends, in the order the event gave them', () => {
    expect(ids({ sourceId: 2, targetId: 1 })).toEqual([2, 1]);
  });

  it('accepts ids as strings, which is how they cross a CustomEvent', () => {
    expect(ids({ sourceId: '1', targetId: '7' })).toEqual([1, 7]);
  });

  it('drops an end the graph does not hold, and keeps the one it does', () => {
    // Half a burst is right: the other end is not on screen to burst from.
    expect(ids({ sourceId: 1, targetId: 9999 })).toEqual([1]);
  });

  it('returns nothing for two unknown ends', () => {
    expect(ids({ sourceId: 4242, targetId: 9999 })).toEqual([]);
  });

  it('returns nothing for a missing or malformed payload', () => {
    expect(focusLinkTargets(undefined, NODES)).toEqual([]);
    expect(ids({})).toEqual([]);
    expect(ids({ sourceId: 'not-an-id', targetId: {} })).toEqual([]);
  });

  it('does NOT let an absent id resolve to the node whose id is zero', () => {
    // `Number(null)`, `Number('')` and `Number(false)` are all 0, and this
    // graph has a node 0. An id nobody sent must select nothing — the same
    // rule as everywhere else here: absent is not zero.
    expect(ids({ sourceId: null, targetId: undefined })).toEqual([]);
    expect(ids({ sourceId: '', targetId: '' })).toEqual([]);
    expect(ids({ sourceId: 0, targetId: 1 }), 'a real 0 is still a real id').toEqual([0, 1]);
  });

  it('reads a node from the list it is given, never a copy', () => {
    const [found] = focusLinkTargets({ sourceId: 7 }, NODES);
    expect(found).toBe(NODES[3]);
  });
});

describe('focusLinkTargets — chronicle ids repeat across vaults', () => {
  // Map ids are unique; the chronicle ids (what the Epiphany widget sends)
  // repeat: chronicle 5 exists in vault A and in vault B.
  const twin = (id: number, chronicleId: number, vaultName: string): GraphNode =>
    ({ ...node(id), chronicleId, vaultName, vaultId: `ws-${vaultName}` });
  const MAP = [twin(1, 5, 'A'), twin(2, 5, 'B'), twin(3, 9, 'B'), twin(4, 9, 'A')];

  it('resolves each end on its chronicle id AND its vault name', () => {
    const got = focusLinkTargets({ sourceId: 5, sourceVault: 'B', targetId: 9, targetVault: 'A' }, MAP);
    expect(got.map(n => n.id)).toEqual([2, 4]);
  });

  it('matches the chronicle id, not the map id', () => {
    // Map id 1 exists; chronicle 1 does not — no end.
    expect(focusLinkTargets({ sourceId: 1, targetId: 3 }, MAP)).toEqual([]);
  });

  it('without a vault name, takes the first node that holds the chronicle', () => {
    expect(focusLinkTargets({ sourceId: 9, targetId: 5 }, MAP).map(n => n.id)).toEqual([3, 1]);
  });
});

describe('both renderers still answer the event', () => {
  const here = (f: string) => readFileSync(join(__dirname, f), 'utf8');

  /**
   * The name has to appear in a REGISTRATION, not merely in the file.
   *
   * 🪤 The first version of this guard asked for the string anywhere in the
   * source. A mutant that misspelled the listener by one letter passed it —
   * because the correct spelling was still sitting in the comment right above
   * the broken line, explaining what the listener was for. A guard that a
   * comment can satisfy checks nothing.
   */
  const listensFor = (src: string, event: string) =>
    new RegExp(String.raw`addEventListener\(\s*'${event}'`).test(src);

  it('the WebGL graph REGISTERS a listener for mnemo:focus-link', () => {
    const src = here('NeuralGraphWebGL.tsx');
    expect(listensFor(src, 'mnemo:focus-link')).toBe(true);
    expect(src, 'and takes it off again — a listener into a disposed scene')
      .toMatch(/removeEventListener\(\s*'mnemo:focus-link'/);
    expect(src, 'listening without spawning is the state this fixed')
      .toContain('spawnWebGLSparks');
  });

  it('the 2D graph registers one for the same event', () => {
    expect(listensFor(here('useGraphInteraction.ts'), 'mnemo:focus-link')).toBe(true);
  });

  it('and it is still the name the Epiphany widget raises', () => {
    // The emitter lives in another folder; if it is renamed, both renderers go
    // quiet at once and nothing else would notice.
    const emitter = readFileSync(
      join(__dirname, '..', 'widgets', 'EpiphanyWidget.tsx'), 'utf8');
    expect(emitter).toContain("'mnemo:focus-link'");
    expect(emitter).toMatch(/sourceId/);
    expect(emitter).toMatch(/targetId/);
  });
});
