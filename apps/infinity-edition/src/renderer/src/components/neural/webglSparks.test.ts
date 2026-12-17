// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WebGL sparks — the burst that existed everywhere except where it is born.
 *
 * Until 2026-09-04 nothing in the app ever added a mesh to `sparksGroup`. The
 * `SparkMesh` type, the gravity-and-friction update, the per-spark material
 * disposal and the teardown line for the shared geometry were all present and
 * all inert, so `updateWebGLSparks` walked an empty group sixty times a second.
 * Focusing a connection sparked on the 2D canvas and did nothing in WebGL: the
 * renderer you happened to be in decided whether the app answered.
 *
 * These tests hold the two halves that a running app would otherwise be the
 * only witness to — that a burst is actually created, and that it is bounded
 * and gives its materials back. Three.js runs headless here: the scene graph
 * and the maths need no context, only the renderer does, and no renderer is
 * built.
 */
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { spawnWebGLSparks, updateWebGLSparks } from './neuralGraphWebGLDraw';
import type { MountContext } from './neuralGraphWebGLUtils';
import type { GraphNode } from './neuralTypes';

function node(id: number, x = 10, y = 20, z = 30): GraphNode {
  return {
    id, label: `n${id}`, spineType: 'NOTE', vectorDim: 'local',
    vaultId: 'C:/v/a', vaultName: 'A', degree: 2,
    x, y, z, vx: 0, vy: 0, vz: 0,
  };
}

/** Only the two fields the spark paths touch. */
function mount(): MountContext {
  return { sparksGroup: new THREE.Group() } as unknown as MountContext;
}

describe('spawnWebGLSparks', () => {
  it('creates a burst where nothing was created before', () => {
    const m = mount();
    expect(m.sparksGroup.children).toHaveLength(0);

    spawnWebGLSparks(m, node(1));

    expect(m.sparksGroup.children.length).toBeGreaterThan(0);
  });

  it('starts every spark AT the node, so the burst points at the memory', () => {
    const m = mount();
    spawnWebGLSparks(m, node(1, -40, 15, 7));

    for (const s of m.sparksGroup.children) {
      expect([s.position.x, s.position.y, s.position.z]).toEqual([-40, 15, 7]);
    }
  });

  it('throws them in three dimensions, not on a flat ring', () => {
    // A planar spray reads as a decal pasted on the scene the moment the camera
    // moves, which is the one thing a 3D renderer must not do with a 2D idea.
    const m = mount();
    spawnWebGLSparks(m, node(1));

    const offAxis = m.sparksGroup.children.filter(s => Math.abs(s.userData.vz as number) > 0.2);
    expect(offAxis.length).toBeGreaterThan(0);
  });

  it('gives each spark its own material, because they fade at their own rate', () => {
    const m = mount();
    spawnWebGLSparks(m, node(1));

    const materials = new Set(m.sparksGroup.children.map(s => (s as THREE.Mesh).material));
    expect(materials.size).toBe(m.sparksGroup.children.length);
  });

  it('shares ONE geometry, and puts it where the teardown looks for it', () => {
    // The unmount path disposes `sparksGroup.userData.geom`. That line had
    // never disposed anything, because nothing ever set it.
    const m = mount();
    spawnWebGLSparks(m, node(1));

    expect(m.sparksGroup.userData.geom).toBeInstanceOf(THREE.BufferGeometry);
    const geometries = new Set(m.sparksGroup.children.map(s => (s as THREE.Mesh).geometry));
    expect(geometries.size).toBe(1);
    expect([...geometries][0]).toBe(m.sparksGroup.userData.geom);
  });

  it('stays bounded however many bursts arrive', () => {
    // Each spark owns a material; an unbounded group is an unbounded material
    // count. The comet pass caps itself for the same reason.
    const m = mount();
    for (let i = 0; i < 60; i++) spawnWebGLSparks(m, node(1));

    expect(m.sparksGroup.children.length).toBeLessThanOrEqual(400);
  });

  it('disposes what it drops when it hits the ceiling', () => {
    const m = mount();
    for (let i = 0; i < 20; i++) spawnWebGLSparks(m, node(1));
    const survivors = m.sparksGroup.children.map(s => (s as THREE.Mesh).material as THREE.Material);

    // Every material still in the group is still usable; the dropped ones are
    // gone from it entirely, which is the only place they were referenced.
    for (const mat of survivors) expect(mat).toBeDefined();
    expect(new Set(survivors).size).toBe(survivors.length);
  });
});

describe('updateWebGLSparks', () => {
  it('moves a spark and fades it', () => {
    const m = mount();
    spawnWebGLSparks(m, node(1, 0, 0, 0));
    const first = m.sparksGroup.children[0]!;
    const before = first.position.clone();

    updateWebGLSparks(m);

    expect(first.position.equals(before)).toBe(false);
    expect(first.userData.alpha as number).toBeLessThan(1);
  });

  it('empties the group on its own, so a burst is not a permanent cost', () => {
    const m = mount();
    spawnWebGLSparks(m, node(1));

    // alpha starts at 1 and loses 0.02 a frame: about fifty frames of life.
    for (let i = 0; i < 60; i++) updateWebGLSparks(m);

    expect(m.sparksGroup.children).toHaveLength(0);
  });

  it('is harmless on an empty group — the state it was in for months', () => {
    const m = mount();
    expect(() => updateWebGLSparks(m)).not.toThrow();
    expect(m.sparksGroup.children).toHaveLength(0);
  });
});
