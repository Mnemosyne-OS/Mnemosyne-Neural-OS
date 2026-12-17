// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * starPilot — flying the 2D constellation from the keyboard, like a game.
 *
 * A small ship moves over the map (arrows, or the four letters under the left
 * hand — read by PHYSICAL key, so WASD on QWERTY and ZQSD on AZERTY are the
 * same keys). The camera follows it; the star nearest to it is LOCKED and its
 * tooltip shows, Enter opens it. Digits 1 to 9 fly to the islands (the vaults,
 * largest first, numbered on the map while piloting), Tab follows a cord from
 * the locked star to its next neighbour.
 *
 * Everything here is pure: the hook (useStarPilot) owns the keys, the loop and
 * the refs. The ship lives in VIEW coordinates and the camera is
 * `screen = offset + view × scale`. View = world on the flat constellation, and
 * the isometric projection of the world in the arcade's isometric view
 * (`toView` / `fromView`): steering stays screen-aligned in both.
 */
import type { GraphLink } from './neuralTypes';
import type { ProjectedNode } from './canvasGraphTypes';
import type { VaultSpot } from './neuralGraphFrame';

/** The flat camera: `screen = offset + view × scale`. */
export interface Camera { x: number; y: number; scale: number }

/**
 * The isometric projection (2:1, the classic game one): a world axis turned 45°
 * and the vertical halved. Linear, so it commutes with the camera's scale.
 */
export const ISO = { c: Math.SQRT1_2, s: Math.SQRT1_2 / 2 } as const;

/**
 * How the arcade looks at the map: from above (the constellation as it is),
 * isometric, or third person (a chase camera behind the ship). Outside the
 * arcade it is always from above.
 */
export type ViewMode = 'top' | 'iso' | 'chase';
export const VIEW_MODES: ReadonlyArray<ViewMode> = ['top', 'iso', 'chase'];

/**
 * A point in view coordinates → where it is on screen, and how much bigger
 * than on the flat map it looks (`k`), or null when it is not in front of the
 * camera. The flat and isometric views never return null.
 */
export type Projector = (x: number, y: number, z?: number) => { sx: number; sy: number; k: number; depth: number } | null;

/** screen = offset + view × scale. */
export function flatProjector(cam: Camera): Projector {
  return (x, y) => ({ sx: cam.x + x * cam.scale, sy: cam.y + y * cam.scale, k: 1, depth: 0 });
}

/**
 * The third-person camera, flying IN the memory: every star has an altitude
 * (`altitudeOf`), the ship has one too, and the camera sits `back` behind it
 * and `height` above it along its own axes, so looking up or down tilts the
 * whole view. World units; the flat camera's zoom does not apply here.
 */
export const CHASE = {
  back: 34,
  height: 10,
  /** Where the camera's line of sight crosses the screen, as a fraction of its height. */
  centreAt: 0.46,
  /** Focal length, as a fraction of the screen height. */
  focal: 0.95,
  /** Closer than this in front of the camera = not drawn. */
  near: 4,
  /** Further than this = not drawn (the far field is a wall of dots otherwise). */
  far: 1400,
  /** Radians per frame for the arrow keys, left and right. */
  turn: 0.045,
  /** Radians per pixel of mouse movement. */
  mouse: 0.0028,
  /** The nose never points closer than this to straight up or down. */
  maxPitch: 1.35,
  /** A star never grows past this factor, however close. */
  maxK: 6,
  /**
   * Speeds in this view are the pilot's, as at this zoom: the camera is close,
   * and the top view's speeds would cross the map in a second.
   */
  scale: 2.5,
  /** Island altitudes spread over ± this. */
  islandSpread: 140,
  /** Each star sits within ± this of its island's altitude. */
  starSpread: 32,
} as const;

/** A stable number in [0, 1) from a string: the same vault is at the same altitude every time. */
function hash01(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // FNV alone barely moves the HIGH bits for names that differ in their last
  // character ("a" to "f" landed within 8 units of each other): the islands
  // were all at one altitude. A finaliser spreads every bit.
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** The altitude of a vault's island in the third-person view. */
export function islandAltitude(vaultId: string): number {
  return (hash01(`island:${vaultId}`) * 2 - 1) * CHASE.islandSpread;
}

/**
 * A star's altitude in the third-person view: its island's, plus a stable
 * offset of its own. Derived, never stored: the map itself stays flat, this is
 * only how the chase camera spreads it out.
 */
export function altitudeOf(n: { id: number; vaultId: string }): number {
  return islandAltitude(n.vaultId) + (hash01(`star:${n.id}`) * 2 - 1) * CHASE.starSpread;
}

/** How far the wheel can move the chase camera: this close, this far (× CHASE.back). */
export const CHASE_ZOOM_MIN = 0.5;
export const CHASE_ZOOM_MAX = 2.5;

/** The chase camera's distance after a wheel turn (down = further), kept in range. */
export function chaseZoomBy(zoom: number, deltaY: number): number {
  return Math.max(CHASE_ZOOM_MIN, Math.min(CHASE_ZOOM_MAX, zoom * Math.exp(deltaY * 0.0015)));
}

/** The chase camera's axes for a heading (yaw) and a pitch, z up. */
export function chaseAxes(heading: number, pitch: number) {
  const ch = Math.cos(heading), sh = Math.sin(heading);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  return {
    // Where the nose points.
    f: { x: ch * cp, y: sh * cp, z: sp },
    // Right of the nose, on a map whose y points down (level: pitch does not tilt it).
    r: { x: -sh, y: ch, z: 0 },
    // The camera's up.
    u: { x: -ch * sp, y: -sh * sp, z: cp },
  };
}

/**
 * The chase camera behind `ship`, over a width × height screen. Takes WORLD
 * coordinates and an altitude (view = world in this mode).
 */
export function chaseProjector(
  ship: { x: number; y: number; z: number; heading: number; pitch: number; chaseZoom?: number }, width: number, height: number,
): Projector {
  const { f, r, u } = chaseAxes(ship.heading, ship.pitch);
  const zoom = ship.chaseZoom ?? 1;
  const back = CHASE.back * zoom, up0 = CHASE.height * zoom;
  const cx = ship.x - f.x * back + u.x * up0;
  const cy = ship.y - f.y * back + u.y * up0;
  const cz = ship.z - f.z * back + u.z * up0;
  const focal = CHASE.focal * height;
  const midY = CHASE.centreAt * height;
  return (x, y, z = 0) => {
    const dx = x - cx, dy = y - cy, dz = z - cz;
    const depth = dx * f.x + dy * f.y + dz * f.z;
    if (depth < CHASE.near || depth > CHASE.far) return null;
    const side = dx * r.x + dy * r.y;
    const up = dx * u.x + dy * u.y + dz * u.z;
    return {
      sx: width / 2 + (side * focal) / depth,
      sy: midY - (up * focal) / depth,
      k: Math.min(CHASE.maxK, back / depth),
      depth,
    };
  };
}

/** The keys of the third person: turn, forward / back, sideways, up / down. */
export interface ChaseInput {
  /** Arrows ←/→: turn. */
  turn: number;
  /** ↑ / W forward, ↓ / S back. */
  forward: number;
  /** A / D (Q / D on AZERTY): sideways. */
  strafe: number;
  /** E up, Q (A on AZERTY) down. */
  lift: number;
}

/** Held keys → the third person's input. Physical codes, like the top view. */
export function chaseInputOf(held: ReadonlySet<string>): ChaseInput {
  const on = (...codes: string[]) => (codes.some((c) => held.has(c)) ? 1 : 0);
  return {
    turn: on('ArrowRight') - on('ArrowLeft'),
    forward: on('ArrowUp', 'KeyW') - on('ArrowDown', 'KeyS'),
    strafe: on('KeyD') - on('KeyA'),
    lift: on('KeyE') - on('KeyQ'),
  };
}

/** The keys the third person claims on top of the top view's (up / down). */
export const CHASE_CODES: ReadonlySet<string> = new Set(['KeyE', 'KeyQ']);

/**
 * Turns the nose by a mouse movement (right = turn right, up = nose up) and
 * keeps it off the vertical.
 */
export function aimBy(s: PilotState, dx: number, dy: number): void {
  s.heading += dx * CHASE.mouse;
  s.pitch = Math.max(-CHASE.maxPitch, Math.min(CHASE.maxPitch, s.pitch - dy * CHASE.mouse));
}

/**
 * One frame of the ship in the third person: it flies where the nose points
 * (forward / back along it, sideways along the camera's right, up / down along
 * the camera's up), with the same inertia as the top view. Returns true while
 * it still moves or turns.
 */
export function stepChase(s: PilotState, input: ChaseInput, boost: boolean, dt: number, speedFactor = 1): boolean {
  const pushing = input.forward !== 0 || input.strafe !== 0 || input.lift !== 0;
  if (pushing || input.turn !== 0) s.flight = null;
  s.heading += input.turn * CHASE.turn * dt;
  const { f, r, u } = chaseAxes(s.heading, s.pitch);
  const sc = CHASE.scale;
  if (pushing) {
    const ax = f.x * input.forward + r.x * input.strafe + u.x * input.lift;
    const ay = f.y * input.forward + r.y * input.strafe + u.y * input.lift;
    const az = f.z * input.forward + r.z * input.strafe + u.z * input.lift;
    const len = Math.hypot(ax, ay, az) || 1;
    const a = (PILOT.accel / sc) * dt;
    s.vx += (ax / len) * a;
    s.vy += (ay / len) * a;
    s.vz += (az / len) * a;
  } else {
    const k = Math.pow(PILOT.friction, dt);
    s.vx *= k;
    s.vy *= k;
    s.vz *= k;
  }
  const max = (PILOT.maxSpeed * speedFactor * (boost ? PILOT.boost : 1)) / sc;
  const speed = Math.hypot(s.vx, s.vy, s.vz);
  if (speed > max) {
    s.vx *= max / speed;
    s.vy *= max / speed;
    s.vz *= max / speed;
  }
  if (!pushing && Math.hypot(s.vx, s.vy, s.vz) * sc < 0.05) {
    s.vx = 0;
    s.vy = 0;
    s.vz = 0;
  }
  s.x += s.vx * dt;
  s.y += s.vy * dt;
  s.z += s.vz * dt;
  return s.vx !== 0 || s.vy !== 0 || s.vz !== 0 || input.turn !== 0;
}

/** World → view. */
export function toView(x: number, y: number, iso: boolean): { x: number; y: number } {
  return iso ? { x: (x - y) * ISO.c, y: (x + y) * ISO.s } : { x, y };
}

/** View → world (the inverse of toView). */
export function fromView(u: number, v: number, iso: boolean): { x: number; y: number } {
  if (!iso) return { x: u, y: v };
  const a = u / ISO.c, b = v / ISO.s;
  return { x: (a + b) / 2, y: (b - a) / 2 };
}

/** Tuning, in SCREEN pixels per 60 Hz frame, so the ship feels the same at every zoom. */
export const PILOT = {
  accel: 0.9,
  maxSpeed: 9,
  /** Shift multiplies the top speed. */
  boost: 2.5,
  /** Velocity kept per frame with no key held. */
  friction: 0.86,
  /** A star within this many screen px of the ship is locked. */
  lockRadius: 40,
  /** Fraction of the remaining distance a flight covers per frame. */
  flightEase: 0.12,
  /** Fraction of the camera's lag caught up per frame. */
  follow: 0.18,
} as const;

/** Islands reachable by a digit key. */
export const MAX_ISLAND_KEYS = 9;

/** Where a flight (1-9, Tab, the minimap) takes the ship, and at what zoom and altitude. */
export interface Flight {
  x: number;
  y: number;
  /** Zoom to reach on arrival, or null to keep the current one. */
  scale: number | null;
  /** Altitude to reach, in the third person (absent = keep the current one). */
  z?: number;
}

/** The ship: where it is, how it moves, where it points, what it has locked. */
export interface PilotState {
  /** The ship, in VIEW coordinates (see toView). */
  x: number;
  y: number;
  /** Altitude, used by the third person only (the other views are flat). */
  z: number;
  /** Velocity, in world units per frame. */
  vx: number;
  vy: number;
  vz: number;
  /** Direction the ship points, radians (0 = right). */
  heading: number;
  /** Nose up (+) or down (−), radians; third person only. */
  pitch: number;
  /** How far the 3D ship leans into a turn (shipModel.bankFor); drawn, never steered. */
  bank: number;
  /** The chase camera's distance factor (the wheel, third person only; 1 = CHASE.back). */
  chaseZoom: number;
  /** The ship is shown and the camera follows it. */
  active: boolean;
  lockedId: number | null;
  flight: Flight | null;
}

/** A ship not yet shown, at the origin, pointing up. */
export function createPilot(): PilotState {
  return {
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, heading: -Math.PI / 2, pitch: 0, bank: 0, chaseZoom: 1,
    active: false, lockedId: null, flight: null,
  };
}

/** Held keys → a direction in [-1, 1]². Physical codes and arrows. */
export function thrustOf(held: ReadonlySet<string>): { ax: number; ay: number } {
  const on = (...codes: string[]) => codes.some((c) => held.has(c));
  const ax = (on('ArrowRight', 'KeyD') ? 1 : 0) - (on('ArrowLeft', 'KeyA') ? 1 : 0);
  const ay = (on('ArrowDown', 'KeyS') ? 1 : 0) - (on('ArrowUp', 'KeyW') ? 1 : 0);
  return { ax, ay };
}

/** The keys that steer (so the hook can claim them and nothing else). */
export const STEER_CODES: ReadonlySet<string> = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD',
]);

/**
 * One frame of the ship. `dt` is in 60 Hz frames (1 at 60 fps), capped by the
 * caller. A key press cancels a flight: the human took the controls back.
 * Returns true while something still moves (the loop can sleep otherwise).
 */
export function stepPilot(
  s: PilotState, thrust: { ax: number; ay: number }, boost: boolean, dt: number, scale: number,
  speedFactor = 1,
): boolean {
  const steering = thrust.ax !== 0 || thrust.ay !== 0;
  if (steering) s.flight = null;
  if (s.flight) {
    const k = 1 - Math.pow(1 - PILOT.flightEase, dt);
    const dx = s.flight.x - s.x, dy = s.flight.y - s.y;
    s.x += dx * k;
    s.y += dy * k;
    s.vx = 0;
    s.vy = 0;
    if (Math.hypot(dx, dy) > 1e-9) s.heading = Math.atan2(dy, dx);
    // Arrived when the rest is under half a screen pixel.
    if (Math.hypot(dx, dy) * scale < 0.5) {
      s.x = s.flight.x;
      s.y = s.flight.y;
      s.flight = null;
    }
    return true;
  }
  const sc = scale > 0 ? scale : 1;
  if (steering) {
    const len = Math.hypot(thrust.ax, thrust.ay);
    s.vx += (thrust.ax / len) * (PILOT.accel / sc) * dt;
    s.vy += (thrust.ay / len) * (PILOT.accel / sc) * dt;
  } else {
    const f = Math.pow(PILOT.friction, dt);
    s.vx *= f;
    s.vy *= f;
  }
  const max = (PILOT.maxSpeed * speedFactor * (boost ? PILOT.boost : 1)) / sc;
  const speed = Math.hypot(s.vx, s.vy);
  if (speed > max) {
    s.vx *= max / speed;
    s.vy *= max / speed;
  }
  s.x += s.vx * dt;
  s.y += s.vy * dt;
  if (speed * sc > 0.05) s.heading = Math.atan2(s.vy, s.vx);
  // Still drifting while above a twentieth of a pixel per frame.
  if (!steering && Math.hypot(s.vx, s.vy) * sc < 0.05) {
    s.vx = 0;
    s.vy = 0;
    return false;
  }
  return true;
}

/**
 * The camera eased toward the one that puts the ship at the centre of a
 * width × height canvas (and toward `targetScale`, zooming about the centre).
 */
export function followCamera(
  cam: Camera, shipX: number, shipY: number, width: number, height: number,
  k: number, targetScale: number | null = null,
): Camera {
  const scale = targetScale === null ? cam.scale : cam.scale + (targetScale - cam.scale) * k;
  const tx = width / 2 - shipX * scale;
  const ty = height / 2 - shipY * scale;
  // The current camera re-expressed at the new scale, so a zoom does not throw the ship off-centre.
  const sx = cam.x + shipX * (cam.scale - scale);
  const sy = cam.y + shipY * (cam.scale - scale);
  return { scale, x: sx + (tx - sx) * k, y: sy + (ty - sy) * k };
}

/** The drawn star nearest to screen point (sx, sy) within `radius` px, or null. */
export function nearestStar(
  projMap: ReadonlyMap<number, { sx: number; sy: number }>, sx: number, sy: number, radius: number,
): number | null {
  let best: number | null = null;
  let bestD = radius * radius;
  for (const [id, p] of projMap) {
    const dx = p.sx - sx, dy = p.sy - sy;
    const d = dx * dx + dy * dy;
    if (d <= bestD) { bestD = d; best = id; }
  }
  return best;
}

/**
 * The islands a digit key flies to, in the order the map numbers them (the
 * vault labels' order: largest first), in WORLD coordinates, with the zoom that
 * frames each island in about two thirds of the shorter side.
 */
export function islandTargets(
  spots: ReadonlyArray<VaultSpot>, cam: Camera, width: number, height: number,
): (Flight & { vaultId: string; name: string })[] {
  const sc = cam.scale > 0 ? cam.scale : 1;
  return spots.slice(0, MAX_ISLAND_KEYS).map((s) => {
    const worldSpread = s.spread / sc;
    const fit = worldSpread > 0 ? (Math.min(width, height) / 3) / (worldSpread * 1.5) : null;
    return {
      vaultId: s.vaultId, name: s.name,
      x: (s.x - cam.x) / sc, y: (s.y - cam.y) / sc,
      scale: fit === null ? null : clampScale(fit),
    };
  });
}

/** The zoom a flight may ask for: never so far out the stars merge, never so close one fills the view. */
export function clampScale(scale: number): number {
  return Math.max(0.35, Math.min(6, scale));
}

/**
 * The neighbours of `id` along the DRAWN cords, strongest first (ties by id,
 * so Tab walks them in the same order every time). Only neighbours that are on
 * screen: Tab must never fly to a star that is not drawn.
 */
export function cordNeighbours(
  id: number, links: ReadonlyArray<GraphLink>, drawn: ReadonlyMap<number, unknown>,
): number[] {
  const out: { id: number; w: number }[] = [];
  for (const l of links) {
    const other = l.source === id ? l.target : l.target === id ? l.source : null;
    if (other === null || other === id || !drawn.has(other)) continue;
    const seen = out.find((o) => o.id === other);
    if (seen) seen.w = Math.max(seen.w, l.weight);
    else out.push({ id: other, w: l.weight });
  }
  return out.sort((a, b) => b.w - a.w || a.id - b.id).map((o) => o.id);
}

// ── Drawing ───────────────────────────────────────────────────────────────────

/** The ship's outline, pointing right (+x), about 18 px long. */
export type ShipShape = 'dart' | 'saucer' | 'hornet';

function shipPath(ctx: CanvasRenderingContext2D, shape: ShipShape): void {
  ctx.beginPath();
  if (shape === 'saucer') {
    ctx.arc(0, 0, 7, 0, Math.PI * 2);
    ctx.moveTo(10, 0);
    ctx.lineTo(4, -3);
    ctx.lineTo(4, 3);
    ctx.closePath();
    return;
  }
  if (shape === 'hornet') {
    ctx.moveTo(11, 0);
    ctx.lineTo(-7, 7);
    ctx.lineTo(-2, 1.5);
    ctx.lineTo(-9, 0);
    ctx.lineTo(-2, -1.5);
    ctx.lineTo(-7, -7);
    ctx.closePath();
    return;
  }
  ctx.moveTo(9, 0);
  ctx.lineTo(-6, 6);
  ctx.lineTo(-3, 0);
  ctx.lineTo(-6, -6);
  ctx.closePath();
}

/**
 * The ship at screen point (x, y), pointing at `angle` (radians, screen), and
 * a bracket on the locked star.
 */
export function drawShip(
  ctx: CanvasRenderingContext2D, x: number, y: number, angle: number,
  locked: { sx: number; sy: number } | null, color: string, shape: ShipShape = 'dart', size = 1,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.95;
  ctx.translate(x, y);
  ctx.rotate(angle);
  if (size !== 1) ctx.scale?.(size, size);
  shipPath(ctx, shape);
  ctx.fill();
  ctx.restore();
  // The lock radius, faint: what "near" means.
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.18;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(x, y, PILOT.lockRadius, 0, Math.PI * 2);
  ctx.stroke();
  if (locked) {
    // Four corner brackets around the locked star.
    const r = 9, c = 4;
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      const bx = locked.sx + dx * r, by = locked.sy + dy * r;
      ctx.moveTo(bx, by - dy * c);
      ctx.lineTo(bx, by);
      ctx.lineTo(bx - dx * c, by);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** Size and margin of the minimap, in CSS px, bottom-left of the map. */
export const MINIMAP = { w: 168, h: 112, margin: 12, bottom: 34 } as const;

/** Where the minimap sits on a width × height canvas. */
export function minimapRect(width: number, height: number): { x: number; y: number; w: number; h: number } {
  return { x: MINIMAP.margin, y: height - MINIMAP.h - MINIMAP.bottom, w: MINIMAP.w, h: MINIMAP.h };
}

/** The minimap is drawn only on a map big enough to keep room for the stars. */
export function minimapShown(width: number, height: number): boolean {
  return height >= MINIMAP.h + MINIMAP.bottom + 60 && width >= MINIMAP.w + 60;
}

/** World bounds → minimap: the fit, with a margin, keeping the aspect ratio. */
export interface MinimapFit { ox: number; oy: number; k: number }

export function minimapFit(
  bounds: { minX: number; minY: number; maxX: number; maxY: number }, w: number, h: number,
): MinimapFit {
  const pad = 6;
  const bw = Math.max(bounds.maxX - bounds.minX, 1e-6);
  const bh = Math.max(bounds.maxY - bounds.minY, 1e-6);
  const k = Math.min((w - pad * 2) / bw, (h - pad * 2) / bh);
  return {
    k,
    ox: pad + ((w - pad * 2) - bw * k) / 2 - bounds.minX * k,
    oy: pad + ((h - pad * 2) - bh * k) / 2 - bounds.minY * k,
  };
}

/** The minimap point → world, for a press on it. */
export function minimapToWorld(fit: MinimapFit, mx: number, my: number): { x: number; y: number } {
  return { x: (mx - fit.ox) / fit.k, y: (my - fit.oy) / fit.k };
}

/** The drawn stars' world bounds, or null when nothing is drawn. */
export function worldBounds(
  projected: ReadonlyArray<ProjectedNode>,
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (projected.length === 0) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of projected) {
    const { x, y } = p.n;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

/**
 * The minimap: every drawn star as a dot, the part of the map on screen as a
 * rectangle, and the ship. The dots are painted into an image rebuilt at most
 * every REBUILD_MS (and when the number of stars changes) — at 10 000 stars,
 * redrawing them in the corner every frame would cost more than the map.
 */
export class MinimapPainter {
  static readonly REBUILD_MS = 500;
  /** The world → minimap fit of the last image, read by a press on the minimap. */
  fit: MinimapFit | null = null;
  private image: HTMLCanvasElement | null = null;
  private builtAt = -Infinity;
  private builtCount = -1;

  draw(
    ctx: CanvasRenderingContext2D,
    projected: ReadonlyArray<ProjectedNode>,
    cam: Camera,
    width: number,
    height: number,
    ship: PilotState | null,
    colorOf: (spine: string) => string,
    palette: { bg: string; frame: string; view: string; ship: string },
    now: number,
    mode: ViewMode = 'top',
  ): void {
    if (!minimapShown(width, height)) return;
    const r = minimapRect(width, height);
    if (now - this.builtAt > MinimapPainter.REBUILD_MS || projected.length !== this.builtCount) {
      this.rebuild(projected, r.w, r.h, colorOf);
      this.builtAt = now;
      this.builtCount = projected.length;
    }
    ctx.save();
    ctx.globalAlpha = 0.82;
    ctx.fillStyle = palette.bg;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = palette.frame;
    ctx.lineWidth = 1;
    ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
    if (this.image) ctx.drawImage(this.image, r.x, r.y);
    const fit = this.fit;
    if (fit) {
      ctx.beginPath();
      ctx.rect(r.x, r.y, r.w, r.h);
      ctx.clip?.();
      const sc = cam.scale > 0 ? cam.scale : 1;
      const iso = mode === 'iso';
      ctx.strokeStyle = palette.view;
      ctx.globalAlpha = 0.9;
      if (mode === 'chase' && ship) {
        // Third person: what is on screen is a wedge ahead of the ship.
        const mx = r.x + fit.ox + ship.x * fit.k, my = r.y + fit.oy + ship.y * fit.k;
        const reach = 26;
        ctx.beginPath();
        ctx.moveTo(mx + Math.cos(ship.heading - 0.5) * reach, my + Math.sin(ship.heading - 0.5) * reach);
        ctx.lineTo(mx, my);
        ctx.lineTo(mx + Math.cos(ship.heading + 0.5) * reach, my + Math.sin(ship.heading + 0.5) * reach);
        ctx.stroke();
      } else {
        // The screen's four corners, back to the world: a rectangle on the flat
        // map, a diamond under the isometric view. The minimap stays top-down.
        const corner = (px: number, py: number) => {
          const w = fromView((px - cam.x) / sc, (py - cam.y) / sc, iso);
          return [r.x + fit.ox + w.x * fit.k, r.y + fit.oy + w.y * fit.k] as const;
        };
        ctx.beginPath();
        const [q0, ...rest] = [corner(0, 0), corner(width, 0), corner(width, height), corner(0, height)];
        ctx.moveTo(q0[0], q0[1]);
        for (const [qx, qy] of rest) ctx.lineTo(qx, qy);
        ctx.closePath();
        ctx.stroke();
      }
      if (ship?.active) {
        const w = fromView(ship.x, ship.y, iso);
        ctx.fillStyle = palette.ship;
        ctx.beginPath();
        ctx.arc(r.x + fit.ox + w.x * fit.k, r.y + fit.oy + w.y * fit.k, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  private rebuild(
    projected: ReadonlyArray<ProjectedNode>, w: number, h: number, colorOf: (spine: string) => string,
  ): void {
    const bounds = worldBounds(projected);
    this.fit = bounds ? minimapFit(bounds, w, h) : null;
    if (typeof document === 'undefined') return;
    const img = this.image ?? document.createElement('canvas');
    img.width = w;
    img.height = h;
    const c = img.getContext('2d');
    this.image = c ? img : null;
    if (!c || !this.fit) return;
    const fit = this.fit;
    c.clearRect(0, 0, w, h);
    c.globalAlpha = 0.85;
    // One fill style per spine: grouped, so the style changes as rarely as possible.
    const bySpine = new Map<string, ProjectedNode[]>();
    for (const p of projected) {
      const list = bySpine.get(p.n.spineType);
      if (list) list.push(p);
      else bySpine.set(p.n.spineType, [p]);
    }
    for (const [spine, list] of bySpine) {
      c.fillStyle = colorOf(spine);
      for (const p of list) c.fillRect(fit.ox + p.n.x * fit.k - 0.75, fit.oy + p.n.y * fit.k - 0.75, 1.5, 1.5);
    }
  }
}
