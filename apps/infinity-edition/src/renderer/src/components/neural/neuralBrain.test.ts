// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * neuralBrain — the brain figure, and the one promise it makes that no other
 * topology does: a vault is a LOBE, and every one of its nodes is on it.
 *
 * The shape itself is judged by eye in the app. What a test can hold is the
 * contract underneath the shape: the fissure exists where the maths says it
 * does, the two hemispheres are mirror images, a region never leaks across the
 * midline, the ranking of vaults is stable whatever order the nodes came in,
 * and the eighteen other figures did not move by a single unit when the
 * `region` option was added to the shared signature.
 */
import { describe, it, expect } from 'vitest';
import { brainSurface, brainPoint, regionsByVault, LOBE_SITES } from './neuralBrain';
import { calculateTopologyPosition, initializeCoordinates } from './neuralMath';
import { TOPOLOGY_OPTIONS } from './controlsUtils';

const finite = (p: { x: number; y: number; z: number }) =>
  Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);

describe('brainSurface', () => {
  it('sinks the crown along the midline — the longitudinal fissure', () => {
    const onFissure = brainSurface(0, 1, 0);
    const besideIt = brainSurface(0.3, 1, 0);
    expect(onFissure.y).toBeLessThan(besideIt.y);
  });

  it('is a mirror image across the midline', () => {
    for (const [nx, ny, nz] of [[0.4, 0.3, 0.6], [0.8, -0.4, 0.1], [0.2, 0.9, -0.3], [0.6, -0.2, -0.7]]) {
      const right = brainSurface(nx!, ny!, nz!);
      const left = brainSurface(-nx!, ny!, nz!);
      expect(left.x).toBeCloseTo(-right.x, 10);
      expect(left.y).toBeCloseTo(right.y, 10);
      expect(left.z).toBeCloseTo(right.z, 10);
    }
  });

  it('leaves a gap between the hemispheres', () => {
    // Just off the midline on either side, the surface is still apart.
    expect(brainSurface(0.01, 0.2, 0.3).x).toBeGreaterThan(0.03);
    expect(brainSurface(-0.01, 0.2, 0.3).x).toBeLessThan(-0.03);
  });
});

describe('regionsByVault', () => {
  it('is undefined for every node when there is a single vault', () => {
    const regions = regionsByVault([{ vaultId: 'a' }, { vaultId: 'a' }, { vaultId: 'a' }]);
    expect(regions).toEqual([undefined, undefined, undefined]);
  });

  it('ranks vaults by population, largest first, and numbers each vault\'s nodes in order', () => {
    const nodes = [
      { vaultId: 'small' }, { vaultId: 'big' }, { vaultId: 'big' }, { vaultId: 'mid' },
      { vaultId: 'big' }, { vaultId: 'mid' },
    ];
    const regions = regionsByVault(nodes);
    expect(regions.map(r => r?.index)).toEqual([2, 0, 0, 1, 0, 1]);
    expect(regions.map(r => r?.localIndex)).toEqual([0, 0, 1, 0, 2, 1]);
    expect(regions.map(r => r?.localTotal)).toEqual([1, 3, 3, 2, 3, 2]);
    expect(regions[0]?.count).toBe(3);
  });

  it('breaks a tie by id, so the arrival order of the nodes cannot swap two lobes', () => {
    const a = regionsByVault([{ vaultId: 'zeta' }, { vaultId: 'alpha' }]);
    const b = regionsByVault([{ vaultId: 'alpha' }, { vaultId: 'zeta' }]);
    // alpha ranks 0 in both, whichever node came first.
    expect(a[1]?.index).toBe(0);
    expect(b[0]?.index).toBe(0);
  });
});

describe('brainPoint', () => {
  it('places every node of a whole-brain layout at a finite, distinct point', () => {
    const total = 300;
    const pts = Array.from({ length: total }, (_, i) =>
      brainPoint({ i, total, azimuth: i * 2.399963, radius: 200 }));
    expect(pts.every(finite)).toBe(true);
    const keys = new Set(pts.map(p => `${p.x.toFixed(3)}|${p.y.toFixed(3)}|${p.z.toFixed(3)}`));
    expect(keys.size).toBe(total);
  });

  it('is deterministic — the widget and the backdrop must agree', () => {
    const a = brainPoint({ i: 42, total: 500, azimuth: 1.234, radius: 200 });
    const b = brainPoint({ i: 42, total: 500, azimuth: 1.234, radius: 200 });
    expect(a).toEqual(b);
  });

  it('keeps every node of a lobe on its own hemisphere', () => {
    // In the graph frame, z carries the anatomical left/right: the lobes listed
    // with a negative pole.x are left lobes and must come out with z < 0.
    const total = 600;
    const perLobe = Math.floor(total / 8);
    for (let k = 0; k < 8; k++) {
      const site = LOBE_SITES[k];
      if (!site) throw new Error('eight cortical lobes expected');
      const hemi = site.pole.x < 0 ? -1 : 1;
      for (let j = 0; j < perLobe; j++) {
        const p = brainPoint({
          i: k * perLobe + j, total, azimuth: j * 2.399963, radius: 200,
          region: { index: k, count: 8, localIndex: j, localTotal: perLobe },
        });
        expect(finite(p)).toBe(true);
        expect(Math.sign(p.z), `lobe ${k} node ${j} crossed the midline`).toBe(hemi);
      }
    }
  });

  it('puts the frontal lobes in front and the occipital lobes at the back', () => {
    // The profile faces the camera with the frontal lobe on the LEFT: front is
    // -x in the graph frame.
    const at = (index: number) => brainPoint({
      i: 0, total: 100, azimuth: 0, radius: 200,
      region: { index, count: 8, localIndex: 0, localTotal: 12 },
    });
    expect(at(0).x).toBeLessThan(0); // frontal, left
    expect(at(1).x).toBeLessThan(0); // frontal, right
    expect(at(6).x).toBeGreaterThan(0); // occipital, left
    expect(at(7).x).toBeGreaterThan(0); // occipital, right
  });

  it('gives a bigger vault a wider lobe', () => {
    const spread = (localTotal: number) => {
      const pts = Array.from({ length: localTotal }, (_, j) => brainPoint({
        i: j, total: 1000, azimuth: j * 2.399963, radius: 200,
        region: { index: 0, count: 2, localIndex: j, localTotal },
      }));
      const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
      const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
      const cz = pts.reduce((s, p) => s + p.z, 0) / pts.length;
      return Math.max(...pts.map(p => Math.hypot(p.x - cx, p.y - cy, p.z - cz)));
    };
    expect(spread(600)).toBeGreaterThan(spread(60));
  });
});

describe('calculateTopologyPosition — the shared signature', () => {
  it('routes "brain" to the brain figure', () => {
    const viaTopology = calculateTopologyPosition({ i: 7, total: 50, spiralAngle: 0.5, radius: 200, topology: 'brain' });
    const direct = brainPoint({ i: 7, total: 50, azimuth: 0.5, radius: 200 });
    expect(viaTopology).toEqual(direct);
  });

  it('lets every other figure ignore the region — not one of them moved', () => {
    const region = { index: 1, count: 3, localIndex: 4, localTotal: 10 };
    // `flat` is the one figure with a Math.random() term and cannot be compared
    // with itself; every deterministic figure must be byte-identical.
    for (const topology of TOPOLOGY_OPTIONS.filter(o => o !== 'brain' && o !== 'flat')) {
      for (const i of [0, 3, 17, 44]) {
        const without = calculateTopologyPosition({ i, total: 50, spiralAngle: i * 2.399963, radius: 200, topology });
        const withRegion = calculateTopologyPosition({ i, total: 50, spiralAngle: i * 2.399963, radius: 200, topology, region });
        expect(withRegion, `${topology} moved when a region was given`).toEqual(without);
      }
    }
  });
});

describe('initializeCoordinates — vaults become lobes', () => {
  const node = (id: number, vaultId: string) => ({
    id, label: `n${id}`, spineType: 'NOTE', vectorDim: 'local' as const, vaultId, vaultName: vaultId,
  });

  it('keeps each vault on one hemisphere under the brain topology', () => {
    const nodes = [
      ...Array.from({ length: 40 }, (_, i) => node(i, 'Notes')),
      ...Array.from({ length: 30 }, (_, i) => node(100 + i, 'Code')),
      ...Array.from({ length: 20 }, (_, i) => node(200 + i, 'Journal')),
    ];
    const laid = initializeCoordinates({
      nodes, cx: 0, cy: 0, radius: 200, degreeMap: new Map(),
      primeSeed: 1, primeFamily: 'standard', topology: 'brain', disablePrimes: false,
    });
    const sides = new Map<string, Set<number>>();
    for (const n of laid) {
      const set = sides.get(n.vaultId) ?? new Set<number>();
      set.add(Math.sign(n.z));
      sides.set(n.vaultId, set);
    }
    // Notes is the largest → left frontal; Code → right frontal; Journal → left parietal.
    expect([...sides.get('Notes')!]).toEqual([-1]);
    expect([...sides.get('Code')!]).toEqual([1]);
    expect([...sides.get('Journal')!]).toEqual([-1]);
  });
});
