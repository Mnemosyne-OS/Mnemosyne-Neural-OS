// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * shipModel — the ship as a small 3D model, for the third-person view.
 *
 * The top and isometric views draw a flat chevron (starPilot.drawShip). Under
 * the chase camera a flat shape pinned to the screen reads as a sticker, not a
 * ship (terrain, 2026-09-29: « il est sur le plan, pas en 3ᵉ personne »). Here
 * each ship is a handful of triangles in its own axes, placed in the world
 * with the pilot's heading, pitch and a visual BANK, projected by the same
 * chase camera as the stars, shaded by a fixed light and drawn back to front.
 *
 * Local axes: a = forward (the nose), b = right, c = up. World units: the
 * camera sits 34 behind and 10 above, so a ship is about 10 long.
 */
import { chaseAxes, type Projector } from './starPilot';
import type { ShipId } from './arcadeGame';

type V = readonly [number, number, number];
/** A triangle, and how much lighter (+) or darker (−) than the ship's colour it is painted. */
export interface Face { p: readonly [V, V, V]; tint: number }

function ring(n: number, r: number, c: number): V[] {
  return Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2;
    return [Math.cos(t) * r, Math.sin(t) * r, c] as V;
  });
}

function dart(): Face[] {
  const nose: V = [6, 0, 0], l: V = [-3, -4.2, 0], r: V = [-3, 4.2, 0];
  const top: V = [-2, 0, 1.4], bot: V = [-2, 0, -0.6];
  const finTop: V = [-3.2, 0, 3], finFront: V = [-1, 0, 1.2];
  return [
    { p: [nose, l, top], tint: 0.1 },
    { p: [nose, top, r], tint: 0.1 },
    { p: [nose, bot, l], tint: -0.3 },
    { p: [nose, r, bot], tint: -0.3 },
    { p: [l, bot, top], tint: -0.15 },
    { p: [r, top, bot], tint: -0.15 },
    { p: [finFront, [-3.2, 0, 1.2], finTop], tint: 0.25 },
  ];
}

function saucer(): Face[] {
  const rim = ring(12, 4.2, 0);
  const dome: V = [0.4, 0, 1.6], belly: V = [0, 0, -0.9];
  const faces: Face[] = [];
  for (let i = 0; i < rim.length; i++) {
    const a = rim[i], b = rim[(i + 1) % rim.length];
    if (!a || !b) continue;
    faces.push({ p: [dome, a, b], tint: i % 2 === 0 ? 0.15 : 0.05 });
    faces.push({ p: [belly, b, a], tint: -0.35 });
  }
  // The cockpit points forward, so the saucer still shows where it goes.
  faces.push({ p: [[4.6, 0, 0.3], [2.6, -0.9, 0.9], [2.6, 0.9, 0.9]], tint: 0.4 });
  return faces;
}

function hornet(): Face[] {
  const nose: V = [7, 0, 0.2], tail: V = [-4.5, 0, 0.4];
  const sl: V = [-3, -0.9, 0.3], sr: V = [-3, 0.9, 0.3], keel: V = [-2, 0, -0.5];
  return [
    { p: [nose, sl, [0, 0, 1]], tint: 0.15 },
    { p: [nose, [0, 0, 1], sr], tint: 0.15 },
    { p: [nose, keel, sl], tint: -0.3 },
    { p: [nose, sr, keel], tint: -0.3 },
    { p: [sl, tail, sr], tint: -0.1 },
    // Two swept wings.
    { p: [[1, -0.6, 0.2], [-3.5, -6, 0], [-2, -0.8, 0.2]], tint: 0 },
    { p: [[1, 0.6, 0.2], [-2, 0.8, 0.2], [-3.5, 6, 0]], tint: 0 },
    // Twin fins.
    { p: [[-2.5, -0.8, 0.3], [-4.2, -1.2, 0.3], [-4.4, -1.6, 2.2]], tint: 0.25 },
    { p: [[-2.5, 0.8, 0.3], [-4.4, 1.6, 2.2], [-4.2, 1.2, 0.3]], tint: 0.25 },
  ];
}

/** Each ship's 3D model: its faces in its own axes (nose, right, up). */
export const SHIP_MESHES: Readonly<Record<ShipId, ReadonlyArray<Face>>> = {
  dart: dart(),
  saucer: saucer(),
  hornet: hornet(),
};

/** Where the engine glows, in local axes (the back of each ship). */
export const ENGINE: Readonly<Record<ShipId, V>> = {
  dart: [-2.8, 0, 0.3],
  saucer: [-3.6, 0, -0.2],
  hornet: [-4.6, 0, 0.4],
};

/** The bank the ship leans to at most, in radians. */
export const MAX_BANK = 0.65;

/**
 * The bank to lean to for a turn rate (radians per frame): a right turn dips
 * the right wing. Clamped, so a flick of the mouse does not roll the ship over.
 */
export function bankFor(turnRate: number): number {
  return Math.max(-MAX_BANK, Math.min(MAX_BANK, turnRate * 14));
}

/** The world axes of the ship: the camera's, rolled by the bank around the nose. */
export function shipAxes(heading: number, pitch: number, bank: number) {
  const { f, r, u } = chaseAxes(heading, pitch);
  const cb = Math.cos(bank), sb = Math.sin(bank);
  return {
    f,
    // Right wing down for a positive bank.
    r: { x: r.x * cb - u.x * sb, y: r.y * cb - u.y * sb, z: r.z * cb - u.z * sb },
    u: { x: u.x * cb + r.x * sb, y: u.y * cb + r.y * sb, z: u.z * cb + r.z * sb },
  };
}

/** Local (a, b, c) → world, for a ship at (x, y, z) with these axes. */
export function toWorld(
  ship: { x: number; y: number; z: number }, axes: ReturnType<typeof shipAxes>, v: V,
): { x: number; y: number; z: number } {
  const [a, b, c] = v;
  return {
    x: ship.x + axes.f.x * a + axes.r.x * b + axes.u.x * c,
    y: ship.y + axes.f.y * a + axes.r.y * b + axes.u.y * c,
    z: ship.z + axes.f.z * a + axes.r.z * b + axes.u.z * c,
  };
}

/** `#rrggbb` → [r, g, b]; anything else is the accent cyan, never black. */
function rgbOf(color: string): [number, number, number] {
  const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1];
  if (!hex) return [0, 229, 255];
  const n = parseInt(hex, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** One face of the ship on screen, with its fill. */
export interface ShipFace {
  pts: readonly [{ sx: number; sy: number }, { sx: number; sy: number }, { sx: number; sy: number }];
  depth: number;
  fill: string;
}

type ShipPose = { x: number; y: number; z: number; heading: number; pitch: number; bank: number };

/**
 * The ship's faces through the chase camera, lit by a fixed light above and
 * behind the camera, FAR FIRST (the order to paint them in). A face with a
 * corner behind the camera is left out.
 */
export function shipFaces(project: Projector, ship: ShipPose, shape: ShipId, color: string, scale = 1): ShipFace[] {
  const axes = shipAxes(ship.heading, ship.pitch, ship.bank);
  const cam = chaseAxes(ship.heading, ship.pitch);
  // The light comes from above the camera and a little to the right.
  const lx = cam.u.x * 0.8 - cam.f.x * 0.4 + cam.r.x * 0.3;
  const ly = cam.u.y * 0.8 - cam.f.y * 0.4 + cam.r.y * 0.3;
  const lz = cam.u.z * 0.8 - cam.f.z * 0.4 + cam.r.z * 0.3;
  const ll = Math.hypot(lx, ly, lz) || 1;
  const [cr, cg, cb] = rgbOf(color);
  const out: ShipFace[] = [];
  for (const face of SHIP_MESHES[shape]) {
    const sc = (v: readonly [number, number, number]) => [v[0] * scale, v[1] * scale, v[2] * scale] as const;
    const p0 = toWorld(ship, axes, sc(face.p[0]));
    const p1 = toWorld(ship, axes, sc(face.p[1]));
    const p2 = toWorld(ship, axes, sc(face.p[2]));
    const a0 = project(p0.x, p0.y, p0.z), a1 = project(p1.x, p1.y, p1.z), a2 = project(p2.x, p2.y, p2.z);
    if (!a0 || !a1 || !a2) continue;
    const ux = p1.x - p0.x, uy = p1.y - p0.y, uz = p1.z - p0.z;
    const vx = p2.x - p0.x, vy = p2.y - p0.y, vz = p2.z - p0.z;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    // Two-sided: a face is lit whichever way it happens to be wound.
    const lambert = Math.abs((nx * lx + ny * ly + nz * lz) / (nl * ll));
    const k = Math.max(0.2, Math.min(1.25, 0.35 + 0.75 * lambert + face.tint));
    const fill = `rgb(${Math.min(255, Math.round(cr * k))},${Math.min(255, Math.round(cg * k))},${Math.min(255, Math.round(cb * k))})`;
    out.push({ pts: [a0, a1, a2], depth: (a0.depth + a1.depth + a2.depth) / 3, fill });
  }
  return out.sort((a, b) => b.depth - a.depth);
}

/**
 * Paints the ship through the chase camera (shipFaces), and its engine while
 * `thrust`. Returns the number of faces drawn.
 */
export function drawShip3d(
  ctx: CanvasRenderingContext2D, project: Projector, ship: ShipPose, shape: ShipId, color: string, thrust: boolean,
  scale = 1,
): number {
  const faces = shipFaces(project, ship, shape, color, scale);
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.lineJoin = 'round';
  ctx.lineWidth = 0.8;
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  for (const f of faces) {
    const [q0, q1, q2] = f.pts;
    ctx.fillStyle = f.fill;
    ctx.beginPath();
    ctx.moveTo(q0.sx, q0.sy);
    ctx.lineTo(q1.sx, q1.sy);
    ctx.lineTo(q2.sx, q2.sy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  if (thrust) {
    const axes = shipAxes(ship.heading, ship.pitch, ship.bank);
    const e = toWorld(ship, axes, ENGINE[shape]);
    const at = project(e.x, e.y, e.z);
    if (at) {
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = '#ffb347';
      ctx.beginPath();
      ctx.arc(at.sx, at.sy, 2.5 + 2 * at.k, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
  return faces.length;
}
