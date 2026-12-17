// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * physicsMath — the pure arithmetic of the physics background (EXPERIMENTAL):
 * the orbit camera and the hand's spring.
 *
 * No three.js, no MuJoCo: plain arrays, so every rule here is tested without a
 * GPU or a wasm module. MuJoCo is z-up, and so is everything in this file.
 *
 * @module components/canvas/physics/physicsMath
 */

export type Vec3 = [number, number, number];

export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);

// ── Orbit camera ────────────────────────────────────────────────────────────

export interface Orbit {
  target: Vec3;
  /** Around z, radians. */
  azimuth: number;
  /** Above the floor, radians. */
  elevation: number;
  distance: number;
}

/** The camera never goes under the floor nor straight overhead (the up
 *  vector would flip and the view would spin). */
export const ELEVATION_MIN = 0.05;
export const ELEVATION_MAX = 1.45;
export const DISTANCE_MIN = 0.4;
export const DISTANCE_MAX = 12;

/** Radians of turn per pixel of drag. */
export const ORBIT_RAD_PER_PX = 0.006;

export function cameraPosition(o: Orbit): Vec3 {
  const ce = Math.cos(o.elevation);
  return [
    o.target[0] + o.distance * ce * Math.cos(o.azimuth),
    o.target[1] + o.distance * ce * Math.sin(o.azimuth),
    o.target[2] + o.distance * Math.sin(o.elevation),
  ];
}

/** A drag turns the camera; the elevation stays inside its bounds. */
export function orbitBy(o: Orbit, dx: number, dy: number): Orbit {
  const elevation = Math.min(ELEVATION_MAX, Math.max(ELEVATION_MIN, o.elevation + dy * ORBIT_RAD_PER_PX));
  return { ...o, azimuth: o.azimuth - dx * ORBIT_RAD_PER_PX, elevation };
}

/**
 * A zoom factor > 1 brings the camera closer (two hands spreading, a wheel
 * turned away). A factor that is not a finite positive number changes nothing.
 */
export function zoomBy(o: Orbit, factor: number): Orbit {
  if (!Number.isFinite(factor) || factor <= 0) return o;
  const distance = Math.min(DISTANCE_MAX, Math.max(DISTANCE_MIN, o.distance / factor));
  return { ...o, distance };
}

/** Unit vector from the camera toward its target. */
export function cameraForward(o: Orbit): Vec3 {
  const d = sub(o.target, cameraPosition(o));
  const n = length(d);
  return n > 0 ? scale(d, 1 / n) : [0, 0, -1];
}

// ── The grab: a ray, a plane, a spring ──────────────────────────────────────

/**
 * Where a ray meets the plane through `point` with normal `normal`, or null
 * when the ray runs parallel to it or the plane is behind the ray.
 */
export function rayPlane(origin: Vec3, dir: Vec3, point: Vec3, normal: Vec3): Vec3 | null {
  const denom = dot(dir, normal);
  if (Math.abs(denom) < 1e-9) return null;
  const t = dot(sub(point, origin), normal) / denom;
  if (t < 0) return null;
  return add(origin, scale(dir, t));
}

/** Row-major 3×3 (MuJoCo's xmat) times a vector. */
export function matVec(m: ArrayLike<number>, v: Vec3): Vec3 {
  return [
    (m[0] ?? 0) * v[0] + (m[1] ?? 0) * v[1] + (m[2] ?? 0) * v[2],
    (m[3] ?? 0) * v[0] + (m[4] ?? 0) * v[1] + (m[5] ?? 0) * v[2],
    (m[6] ?? 0) * v[0] + (m[7] ?? 0) * v[1] + (m[8] ?? 0) * v[2],
  ];
}

/** The transpose of a row-major 3×3 times a vector (the inverse rotation). */
export function matTVec(m: ArrayLike<number>, v: Vec3): Vec3 {
  return [
    (m[0] ?? 0) * v[0] + (m[3] ?? 0) * v[1] + (m[6] ?? 0) * v[2],
    (m[1] ?? 0) * v[0] + (m[4] ?? 0) * v[1] + (m[7] ?? 0) * v[2],
    (m[2] ?? 0) * v[0] + (m[5] ?? 0) * v[1] + (m[8] ?? 0) * v[2],
  ];
}

/**
 * Spring stiffness per kg (1/s²) and damping per kg (1/s), near-critical
 * (ω = 40 rad/s, ζ = 0.9). Field 2026-10-03: « comme au ralenti » at 400/30.
 * Measured, hand moving 0.5 m in 250 ms: a ragdoll's forearm came within 5 cm
 * at 554 ms, now 274 ms; a free block 500 → 290 ms (the caller also sizes the
 * spring on the whole articulated body, see PhysicsBackdrop).
 */
export const GRAB_STIFFNESS = 1600;
export const GRAB_DAMPING = 72;
/** The largest pull, in multiples of the body's weight: a fast flick throws,
 *  it does not tear the mechanism apart or blow up the solver. */
export const GRAB_MAX_G = 40;
const G = 9.81;

/**
 * The force the hand's spring puts on a held point: towards the target,
 * braked by the point's velocity, scaled by the mass so a heavy block and a
 * light ball answer the hand the same way, and capped.
 *
 * A mass that is not a finite positive number gives no force: a body MuJoCo
 * reports weightless cannot be pulled by a spring sized on its weight.
 */
export function grabForce(target: Vec3, point: Vec3, pointVel: Vec3, mass: number): Vec3 {
  if (!Number.isFinite(mass) || mass <= 0) return [0, 0, 0];
  const pull = sub(scale(sub(target, point), GRAB_STIFFNESS), scale(pointVel, GRAB_DAMPING));
  const f = scale(pull, mass);
  const cap = GRAB_MAX_G * mass * G;
  const n = length(f);
  return n > cap ? scale(f, cap / n) : f;
}

/**
 * Damping per kg (1/s) put on the REST of a held articulated body, against
 * its motion relative to the hand. Field 2026-10-04 (« le bonhomme »): held
 * by a forearm, the ragdoll swung like a pendulum long after the mouse
 * stopped. Measured on the ragdoll, mouse lifting 0.5 m and sliding 0.6 m in
 * 300 ms then holding: torso still moving 1.36 → 0.69 m/s on average over the
 * last second, the held hand's shake ±1.2 → ±0.4 cm, reaching the pointer
 * 30-60 ms later. 3 shook the hand more, 15 was no better.
 */
export const HELD_BODY_DRAG = 8;


/**
 * Share of its weight the rest of a held articulated body is relieved of
 * while held (MuJoCo is z-up). With the spring sized on the held piece
 * (heldSpringMass), the body would otherwise hang 5-10 cm under the pointer
 * when taken by an elbow. Measured: 0.5 keeps every grip within 5 cm; 0.8
 * overshot one grip by 71 %.
 */
export const HELD_BODY_LIFT = 0.5;

/**
 * Add to `xfrc` (MuJoCo's xfrc_applied, 6 per body) what makes the rest of a
 * held body follow the hand instead of swinging: on every body of the same
 * tree but the held one, −drag × its mass × (its velocity − the hand's), and
 * HELD_BODY_LIFT of its weight upwards, at its centre of mass. Velocities come
 * from two successive `xipos`; without a previous one (first substep) the drag
 * is not added, the lift is.
 */
export function addHeldBodyDrag(
  xfrc: Float64Array, xipos: ArrayLike<number>, prevXipos: ArrayLike<number> | null, dt: number,
  bodyMass: ArrayLike<number>, rootOf: ArrayLike<number>, held: number, handVel: Vec3,
  drag = HELD_BODY_DRAG, lift = HELD_BODY_LIFT,
): void {
  const root = rootOf[held];
  const withDrag = !!prevXipos && dt > 0;
  for (let b = 1; b < rootOf.length; b++) {
    if (b === held || rootOf[b] !== root) continue;
    const mass = bodyMass[b] ?? 0;
    xfrc[b * 6 + 2] = (xfrc[b * 6 + 2] ?? 0) + lift * mass * G;
    if (!withDrag) continue;
    for (let k = 0; k < 3; k++) {
      const v = ((xipos[b * 3 + k] ?? 0) - (prevXipos?.[b * 3 + k] ?? 0)) / dt;
      xfrc[b * 6 + k] = (xfrc[b * 6 + k] ?? 0) - drag * mass * (v - (handVel[k] ?? 0));
    }
  }
}

/**
 * The mass the hand's spring is sized on: the held piece with what hangs off
 * it (its subtree), times HELD_SPRING_MASS_FACTOR, never more than the whole
 * articulated body.
 *
 * 🚨 Field 2026-10-04: « ça tremble quand je prends le bonhomme par une
 * extrémité ». The spring was sized on the WHOLE ragdoll (39 kg) and pulled
 * on a 1.5 kg forearm: the soft joint limits gave way and the solver fought
 * them. Measured, held by the hand: 16 cm from the pointer, the point jumping
 * up to 650 mm from one frame to the next. Factor 2: under 5 mm everywhere
 * (hand, foot, elbow, standing or lying); 1.5 sagged 12 cm, 4 and up shook
 * again (40 to 100 mm). A single free body is its own subtree: unchanged.
 */
export const HELD_SPRING_MASS_FACTOR = 2;
export function heldSpringMass(treeMass: number, heldSubtreeMass: number): number {
  if (!Number.isFinite(treeMass) || treeMass <= 0) return 0;
  if (!Number.isFinite(heldSubtreeMass) || heldSubtreeMass <= 0) return treeMass;
  return Math.min(treeMass, HELD_SPRING_MASS_FACTOR * heldSubtreeMass);
}

/** The torque of a force applied at `point` about the centre of mass. */
export function grabTorque(point: Vec3, com: Vec3, force: Vec3): Vec3 {
  return cross(sub(point, com), force);
}

/**
 * Depth while holding: the hand coming closer (`factor` > 1) pulls the held
 * body toward the camera along the view, moving away pushes it back. Each
 * step moves the grab plane by a share of the camera distance, bounded so
 * the plane never crosses the camera.
 */
export const DEPTH_SHARE = 0.6;
export function depthStep(planeDistance: number, factor: number): number {
  if (!Number.isFinite(factor) || factor <= 0) return planeDistance;
  const moved = planeDistance - Math.log(factor) * planeDistance * DEPTH_SHARE;
  return Math.max(DISTANCE_MIN * 0.5, Math.min(DISTANCE_MAX, moved));
}

// ── Picking with a margin ───────────────────────────────────────────────────

/** A drawn piece as seen on screen: its centre and its radius, in px. */
export interface ScreenDisc {
  id: number;
  x: number;
  y: number;
  r: number;
}

/**
 * The piece nearest a screen point, counting from its EDGE, if that edge is
 * within `marginPx`. A point inside a disc is at distance 0. Ties go to the
 * smaller disc (a thin rod in front of a big floor block is the one aimed at).
 * Discs with an unreadable centre or radius are skipped.
 */
export function nearestDisc(discs: readonly ScreenDisc[], x: number, y: number, marginPx: number): number | null {
  let best: ScreenDisc | null = null;
  let bestGap = Infinity;
  for (const d of discs) {
    if (![d.x, d.y, d.r].every(Number.isFinite)) continue;
    const gap = Math.max(0, Math.hypot(d.x - x, d.y - y) - d.r);
    if (gap > marginPx) continue;
    if (gap < bestGap || (gap === bestGap && best && d.r < best.r)) { best = d; bestGap = gap; }
  }
  return best ? best.id : null;
}
