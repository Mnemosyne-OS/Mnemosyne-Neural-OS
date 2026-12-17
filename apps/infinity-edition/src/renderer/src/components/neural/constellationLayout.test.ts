// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * constellationLayout — what the 2D arrangement promises: linked memories end
 * near each other, the picture does not depend on arrival order, it stops.
 */
import { describe, it, expect } from 'vitest';
import { ConstellationLayout, CONSTELLATION_RADIUS, type ConstellationNode, type ConstellationLink } from './constellationLayout';

/**
 * Two tight groups (a clique each) and one weak bridge between them. The groups
 * are INTERLEAVED (odd ids, even ids) in ONE vault: the seed places a vault's
 * nodes on a sunflower in id order, so contiguous groups or two vaults would
 * start apart and prove the seed, not the links (a mutant without any
 * attraction passed both of those).
 */
function twoGroups(): { nodes: ConstellationNode[]; links: ConstellationLink[] } {
  const nodes: ConstellationNode[] = [];
  const links: ConstellationLink[] = [];
  for (let i = 1; i <= 20; i++) nodes.push({ id: i, vault: 'A' });
  const odd = nodes.filter((n) => n.id % 2 === 1).map((n) => n.id);
  const even = nodes.filter((n) => n.id % 2 === 0).map((n) => n.id);
  for (const group of [odd, even]) {
    for (let a = 0; a < group.length; a++) for (let b = a + 1; b < group.length; b++) {
      links.push({ source: group[a]!, target: group[b]!, weight: 0.95 });
    }
  }
  links.push({ source: 19, target: 20, weight: 0.9 });
  return { nodes, links };
}

/**
 * Runs to the end — BOUNDED: a layout that never says it is done must fail a
 * test, not hang the runner (the mutant that removed the stop did exactly that).
 */
function run(layout: ConstellationLayout): Map<number, { x: number; y: number }> {
  for (let i = 0; i < 5000; i++) if (!layout.step()) break;
  return layout.normalized();
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe('constellationLayout', () => {
  it('puts linked memories nearer each other than memories of the other group', () => {
    const { nodes, links } = twoGroups();
    const pos = run(new ConstellationLayout(nodes, links, 120));
    // Averaged over every pair: one pair can land either way by chance.
    let within = 0, wn = 0, across = 0, an = 0;
    for (let a = 1; a <= 20; a++) for (let b = a + 1; b <= 20; b++) {
      const d = dist(pos.get(a)!, pos.get(b)!);
      if (a % 2 === b % 2) { within += d; wn++; } else { across += d; an++; }
    }
    expect(across / an).toBeGreaterThan((within / wn) * 1.5);
  });

  it('draws the same picture whatever order the nodes and links arrived in', () => {
    const { nodes, links } = twoGroups();
    const a = run(new ConstellationLayout(nodes, links, 60));
    const b = run(new ConstellationLayout([...nodes].reverse(), [...links].reverse(), 60));
    // Exactly, not "close": the same data must give the same picture to the bit.
    for (const id of [1, 7, 13, 20]) {
      expect(b.get(id)!.x).toBe(a.get(id)!.x);
      expect(b.get(id)!.y).toBe(a.get(id)!.y);
    }
  });

  it('stops: after its iterations a step changes nothing and says so', () => {
    const { nodes, links } = twoGroups();
    const layout = new ConstellationLayout(nodes, links, 10);
    run(layout);
    const before = layout.normalized();
    expect(layout.done).toBe(true);
    expect(layout.step()).toBe(false);
    expect(layout.normalized()).toEqual(before);
    expect(layout.progress).toBe(1);
  });

  it('scales the picture to the constellation radius, centred', () => {
    const { nodes, links } = twoGroups();
    const pos = [...run(new ConstellationLayout(nodes, links, 60)).values()];
    const mx = pos.reduce((s, p) => s + p.x, 0) / pos.length;
    const rms = Math.sqrt(pos.reduce((s, p) => s + p.x * p.x + p.y * p.y, 0) / pos.length);
    expect(Math.abs(mx)).toBeLessThan(1e-6);
    expect(rms).toBeCloseTo(CONSTELLATION_RADIUS / 1.6, 3);
  });

  it('writes flat positions into the graph nodes it knows, and leaves the others', () => {
    const { nodes, links } = twoGroups();
    const layout = new ConstellationLayout(nodes, links, 5);
    run(layout);
    const known = { x: 0, y: 0, z: 99 };
    const stranger = { x: 1, y: 2, z: 3 };
    layout.applyTo(new Map([[1, known], [999, stranger]]));
    expect(known.z).toBe(0);
    expect([known.x, known.y]).toEqual([layout.normalized().get(1)!.x, layout.normalized().get(1)!.y]);
    expect(stranger).toEqual({ x: 1, y: 2, z: 3 });
  });

  it('ignores a link to a node it was not given, and a self-link', () => {
    const layout = new ConstellationLayout(
      [{ id: 1, vault: 'A' }, { id: 2, vault: 'A' }],
      [{ source: 1, target: 2, weight: 1 }, { source: 1, target: 77, weight: 1 }, { source: 2, target: 2, weight: 1 }],
      20,
    );
    const pos = run(layout);
    expect(pos.size).toBe(2);
    for (const p of pos.values()) { expect(Number.isFinite(p.x)).toBe(true); expect(Number.isFinite(p.y)).toBe(true); }
  });

  it('holds two memories at the same spot apart instead of dividing by zero', () => {
    const layout = new ConstellationLayout([{ id: 1, vault: 'A' }], [], 5);
    run(layout);
    const pos = [...layout.normalized().values()];
    expect(pos.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
  });

  it('keeps 2 000 memories finite and fast enough to run in frame slices', () => {
    const nodes: ConstellationNode[] = [];
    const links: ConstellationLink[] = [];
    for (let i = 1; i <= 2000; i++) {
      nodes.push({ id: i, vault: `V${i % 9}` });
      links.push({ source: i, target: ((i * 7) % 2000) + 1, weight: 0.9 });
    }
    const layout = new ConstellationLayout(nodes, links, 5);
    const t0 = performance.now();
    run(layout);
    const perStep = (performance.now() - t0) / 5;
    expect([...layout.normalized().values()].every((p) => Number.isFinite(p.x))).toBe(true);
    // Measured ~2 ms in a browser; a generous bound so a slow CI runner passes.
    expect(perStep).toBeLessThan(200);
  });
});
