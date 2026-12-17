// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * physicsMath.test.ts — the camera and the hand's spring, without a GPU.
 */
import { describe, it, expect } from 'vitest';
import {
  cameraPosition, cameraForward, orbitBy, zoomBy, rayPlane, matVec, matTVec,
  grabForce, grabTorque, depthStep, length, nearestDisc, addHeldBodyDrag, HELD_BODY_DRAG, HELD_BODY_LIFT, heldSpringMass, HELD_SPRING_MASS_FACTOR,
  ELEVATION_MIN, ELEVATION_MAX, DISTANCE_MIN, DISTANCE_MAX, GRAB_MAX_G,
  type Orbit, type Vec3,
} from './physicsMath';

const o: Orbit = { target: [0, 0, 1], azimuth: 0, elevation: 0, distance: 2 };
const close = (a: Vec3, b: Vec3) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 9));

describe('orbit camera', () => {
  it('sits at the distance from the target, z-up', () => {
    close(cameraPosition(o), [2, 0, 1]);
    close(cameraPosition({ ...o, elevation: Math.PI / 2 }), [0, 0, 3]);
  });

  it('looks at its target', () => {
    close(cameraForward(o), [-1, 0, 0]);
  });

  it('🚨 never goes under the floor nor straight overhead', () => {
    expect(orbitBy(o, 0, -1e6).elevation).toBe(ELEVATION_MIN);
    expect(orbitBy(o, 0, 1e6).elevation).toBe(ELEVATION_MAX);
  });

  it('a drag to the right turns the azimuth', () => {
    expect(orbitBy(o, 100, 0).azimuth).toBeLessThan(0);
  });

  it('a factor above 1 comes closer, and the distance stays bounded', () => {
    expect(zoomBy(o, 2).distance).toBe(1);
    expect(zoomBy(o, 1e9).distance).toBe(DISTANCE_MIN);
    expect(zoomBy(o, 1e-9).distance).toBe(DISTANCE_MAX);
  });

  it('🎭 an unreadable factor changes nothing', () => {
    expect(zoomBy(o, NaN)).toBe(o);
    expect(zoomBy(o, 0)).toBe(o);
    expect(zoomBy(o, -2)).toBe(o);
  });
});

describe('ray and plane', () => {
  it('meets a plane in front', () => {
    close(rayPlane([0, 0, 0], [1, 0, 0], [3, 5, 5], [1, 0, 0])!, [3, 0, 0]);
  });
  it('refuses a parallel ray and a plane behind', () => {
    expect(rayPlane([0, 0, 0], [0, 1, 0], [3, 0, 0], [1, 0, 0])).toBeNull();
    expect(rayPlane([0, 0, 0], [1, 0, 0], [-3, 0, 0], [1, 0, 0])).toBeNull();
  });
});

describe('body frame', () => {
  // 90° about z, row-major like MuJoCo's xmat.
  const rz: number[] = [0, -1, 0, 1, 0, 0, 0, 0, 1];
  it('rotates and un-rotates a point', () => {
    close(matVec(rz, [1, 0, 0]), [0, 1, 0]);
    close(matTVec(rz, matVec(rz, [0.3, -2, 5])), [0.3, -2, 5]);
  });
});

describe('the grab spring', () => {
  it('pulls toward the target and scales with the mass', () => {
    const light = grabForce([0.01, 0, 0], [0, 0, 0], [0, 0, 0], 1);
    const heavy = grabForce([0.01, 0, 0], [0, 0, 0], [0, 0, 0], 4);
    expect(light[0]).toBeGreaterThan(0);
    expect(heavy[0]).toBeCloseTo(light[0] * 4, 9);
  });

  it('brakes a point already moving toward the target', () => {
    const still = grabForce([0.1, 0, 0], [0, 0, 0], [0, 0, 0], 1);
    const moving = grabForce([0.1, 0, 0], [0, 0, 0], [1, 0, 0], 1);
    expect(moving[0]).toBeLessThan(still[0]);
  });

  it('🚨 is capped: a flick throws, it does not blow the solver up', () => {
    const f = grabForce([1000, 0, 0], [0, 0, 0], [0, 0, 0], 2);
    expect(length(f)).toBeCloseTo(GRAB_MAX_G * 2 * 9.81, 6);
  });

  it('🎭 a body with no readable mass gets no force', () => {
    expect(grabForce([1, 0, 0], [0, 0, 0], [0, 0, 0], 0)).toEqual([0, 0, 0]);
    expect(grabForce([1, 0, 0], [0, 0, 0], [0, 0, 0], NaN)).toEqual([0, 0, 0]);
  });

  it('a force off the centre of mass turns the body', () => {
    close(grabTorque([0, 1, 0], [0, 0, 0], [1, 0, 0]), [0, 0, -1]);
    close(grabTorque([0, 0, 0], [0, 0, 0], [1, 0, 0]), [0, 0, 0]);
  });
});

describe('depth while holding', () => {
  it('the hand coming closer pulls the held body toward the camera', () => {
    expect(depthStep(2, 1.2)).toBeLessThan(2);
    expect(depthStep(2, 1 / 1.2)).toBeGreaterThan(2);
    expect(depthStep(2, 1)).toBe(2);
  });
  it('never crosses the camera', () => {
    expect(depthStep(1, 1e12)).toBeGreaterThan(0);
  });
  it('🎭 an unreadable factor leaves the plane where it is', () => {
    expect(depthStep(2, NaN)).toBe(2);
  });
});

describe('picking with a margin', () => {
  const discs = [
    { id: 1, x: 100, y: 100, r: 10 },
    { id: 2, x: 200, y: 100, r: 40 },
  ];
  it('a point inside a piece picks it', () => {
    expect(nearestDisc(discs, 105, 100, 0)).toBe(1);
  });
  it('🚨 a near miss within the margin still picks the nearest edge', () => {
    // 15 px from disc 1's edge, 35 from disc 2's edge.
    expect(nearestDisc(discs, 125, 100, 50)).toBe(1);
    // 30 px from disc 1's edge, 20 from disc 2's: the nearer EDGE wins.
    expect(nearestDisc(discs, 140, 100, 50)).toBe(2);
    expect(nearestDisc(discs, 100, 150, 50)).toBe(1);
  });
  it('nothing beyond the margin', () => {
    expect(nearestDisc(discs, 100, 400, 50)).toBeNull();
  });
  it('a tie goes to the thinner piece', () => {
    const tie = [{ id: 7, x: 0, y: 0, r: 50 }, { id: 8, x: 0, y: 0, r: 5 }];
    expect(nearestDisc(tie, 1, 0, 10)).toBe(8);
  });
  it('🎭 an unreadable piece is skipped, never picked', () => {
    expect(nearestDisc([{ id: 3, x: NaN, y: 0, r: 5 }], 0, 0, 100)).toBeNull();
  });
});

describe('drag on the rest of a held body', () => {
  // Bodies: 0 world, 1 torso (root 1), 2 forearm (root 1, held), 3 a crate (root 3).
  const mass = [0, 10, 1, 2];
  const rootOf = [0, 1, 1, 3];
  const prev = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  // In one step of 0.1 s every body moved +0.1 m on x: 1 m/s.
  const now = [0, 0, 0, 0.1, 0, 0, 0.1, 0, 0, 0.1, 0, 0];

  it('brakes the rest of the held tree against the hand, and only that', () => {
    const xfrc = new Float64Array(4 * 6);
    addHeldBodyDrag(xfrc, now, prev, 0.1, mass, rootOf, 2, [0, 0, 0]);
    expect(xfrc[1 * 6]).toBeCloseTo(-HELD_BODY_DRAG * 10 * 1, 9); // the torso
    expect(xfrc[2 * 6]).toBe(0); // the held forearm: its own spring
    expect(xfrc[3 * 6]).toBe(0); // another tree
  });

  it('moving WITH the hand is not braked', () => {
    const xfrc = new Float64Array(4 * 6);
    addHeldBodyDrag(xfrc, now, prev, 0.1, mass, rootOf, 2, [1, 0, 0]);
    expect(xfrc[1 * 6]).toBeCloseTo(0, 9);
  });

  it('adds to what is already there, and does nothing without a previous step', () => {
    const xfrc = new Float64Array(4 * 6);
    xfrc[1 * 6] = 5;
    addHeldBodyDrag(xfrc, now, null, 0.1, mass, rootOf, 2, [0, 0, 0]);
    expect(xfrc[1 * 6]).toBe(5);
    addHeldBodyDrag(xfrc, now, prev, 0.1, mass, rootOf, 2, [0, 0, 0]);
    expect(xfrc[1 * 6]).toBeCloseTo(5 - HELD_BODY_DRAG * 10, 9);
  });
});

describe('the held piece of a free body', () => {
  it('🚨 the spring is sized on the piece held and what hangs off it, never the whole ragdoll', () => {
    // A 1.5 kg forearm of a 39 kg ragdoll: the spring that shook was 39 kg.
    expect(heldSpringMass(39, 1.5)).toBe(HELD_SPRING_MASS_FACTOR * 1.5);
    // Taken by the torso, the subtree IS the whole body.
    expect(heldSpringMass(39, 39)).toBe(39);
    // A crate is its own subtree: unchanged.
    expect(heldSpringMass(0.4, 0.4)).toBe(0.4);
  });

  it('🎭 an unreadable mass never builds a spring out of nothing', () => {
    expect(heldSpringMass(NaN, 1)).toBe(0);
    expect(heldSpringMass(0, 1)).toBe(0);
    expect(heldSpringMass(39, NaN)).toBe(39);
  });

  it('the rest of the body is relieved of part of its weight, upwards (z), the held piece is not', () => {
    const xfrc = new Float64Array(3 * 6);
    addHeldBodyDrag(xfrc, [0, 0, 0, 0, 0, 0, 0, 0, 0], null, 0.002, [0, 10, 1], [0, 1, 1], 2, [0, 0, 0]);
    expect(xfrc[1 * 6 + 2]).toBeCloseTo(HELD_BODY_LIFT * 10 * 9.81, 9);
    expect(xfrc[2 * 6 + 2]).toBe(0);
  });

  it('an anchored mechanism gets no lift when the caller passes 0', () => {
    const xfrc = new Float64Array(3 * 6);
    addHeldBodyDrag(xfrc, [0, 0, 0, 0, 0, 0, 0, 0, 0], null, 0.002, [0, 10, 1], [0, 1, 1], 2, [0, 0, 0], HELD_BODY_DRAG, 0);
    expect(xfrc[1 * 6 + 2]).toBe(0);
  });
});
