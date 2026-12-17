// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * dockLens — the dock's icons swell under the pointer, the way a macOS dock
 * does (doc 59 §8.1).
 *
 * Pure, no DOM: given where each dock entry sits at rest along the rail and
 * where the pointer is, it says how much each entry grows and how far it
 * slides. `useDockLens` measures and paints; every decision is here.
 *
 * Two constraints set every number below:
 *
 * - **The icon swells INSIDE the rail.** The rail is 52 px thick and a button
 *   36 px. The dock scroller scrolls along the rail and clips across it (CSS
 *   cannot keep `visible` on one axis while the other scrolls), so an icon that
 *   leaves the rail the way Apple's does would be cut in half. 36 × 1.35 ≈ 48.6
 *   px leaves under 2 px on each side.
 * - **Neighbours make room by SLIDING, never by resizing.** A width change in
 *   the scroller moves every hit target under the pointer, so the icon you aim
 *   at runs away, and it can toggle the scrollbar. A transform moves the paint
 *   and the hit box together and leaves the layout alone.
 */

/** Largest scale, reached right under the pointer: 36 px → 48.6 px. */
export const LENS_MAX_SCALE = 1.35;

/** Ceiling of a lens boosted for distance ({@link lensMaxForZoom}), whatever the zoom. */
export const LENS_FAR_MAX_SCALE = 2.4;

/**
 * At or above this zoom the board counts as 100 %. A box's layout size is a
 * whole number of px and its painted size is not, so a board at 100 % can
 * measure 0.999: without this band it would count as zoomed out.
 */
export const LENS_ZOOM_FULL = 0.97;

/** Whether a measured zoom is a board zoomed out, past the 100 % band. A zoom that cannot be read is 100 %. */
export function isLensFar(zoom: number): boolean {
  return Number.isFinite(zoom) && zoom > 0 && zoom < LENS_ZOOM_FULL;
}

/**
 * The largest scale of a lens drawn ON the board (the Settings list), at the
 * zoom the board draws it (1 = 100 %): `base / zoom`, so the entry under the
 * pointer is seen on screen at the size `base` gives it at 100 %, however far
 * the board is zoomed out (doc 59 §8.2).
 *
 * Continuous, never a step at the far-view threshold (LOD_FAR_ENTER): a
 * maximum that jumped while the wheel hesitated around 70 % would make every
 * swollen entry jump with it. Never below `base`, never above `cap`; a zoom
 * that cannot be read is 100 %.
 */
export function lensMaxForZoom(zoom: number, base: number = LENS_MAX_SCALE, cap: number = LENS_FAR_MAX_SCALE): number {
  if (!isLensFar(zoom)) return base;
  return Math.max(base, Math.min(cap, base / zoom));
}

/**
 * How far along the rail the swell reaches, in px from the pointer. A button
 * and its gap are 40 px, so the two neighbours on each side grow too, the
 * second one barely: the bump reads as a wave, not as one icon jumping.
 */
export const LENS_RADIUS_PX = 110;

/**
 * Time constant of the follow, in ms. The poses chase their target with an
 * exponential ease instead of a CSS transition: a CSS transition on
 * `transform` would make the painted pose differ from the one `useDockLens`
 * knows it wrote, and the rest position it derives from it would drift.
 */
export const LENS_FOLLOW_MS = 45;

/** One dock entry at rest, along the rail's axis (px, same origin as the pointer). */
export interface LensSlot {
  center: number;
  size: number;
}

/**
 * How one entry is drawn: its scale, its slide along the rail in px, and the
 * two optional effects (Settings › Appearance › Style, Icons card): its blur in px and its
 * halo from 0 to 1. The effects never touch the entry's box, only its paint.
 */
export interface LensPose {
  scale: number;
  shift: number;
  blur: number;
  glow: number;
}

/** The pose of an entry nobody hovers: the target a released dock returns to, painted as no transform and no filter. */
export const LENS_REST: LensPose = Object.freeze({ scale: 1, shift: 0, blur: 0, glow: 0 });

/** The optional effects, ticked in Settings › Appearance › Style, Icons card. */
export interface LensEffects {
  /** Icons away from the pointer go soft, the ones under it stay sharp. */
  blur?: boolean;
  /** The icon under the pointer glows in the app accent. */
  halo?: boolean;
}

/**
 * Blur of an icon far from the pointer, in px. Enough to read as depth, little
 * enough that every icon is still recognised before the pointer reaches it.
 */
export const LENS_BLUR_MAX_PX = 1.4;

/**
 * Radius of the halo, in px. The halo is painted OUTSIDE the button and the
 * dock scroller cuts across the rail 1.7 px past a fully swollen button, so a
 * wide glow would end in a straight line: it stays tight around the icon.
 */
export const LENS_GLOW_RADIUS_PX = 3;

/**
 * The band across the rail a swelling icon may fill, in px: the 52 px rail
 * minus the one border line on its board side (NavBar). The dock scroller
 * cuts what goes past it, and the Settings preview strip is given the same band.
 */
export const LENS_RAIL_BAND_PX = 51;

/**
 * The elastic motion: a spring per pose value, mass 1. Natural frequency
 * √200 ≈ 14.1 rad/s (a 0.44 s period), damping ratio 8.5 / (2 × 14.1) = 0.3.
 *
 * 2026-11-17 (field report: elastic and magnify looked the same): the
 * first spring (420, 20.5, ζ = 0.5) overshot by 16 % of the swell, 2 px, and
 * settled in 150 ms, under the smooth motion's own lag. At ζ = 0.3 a swell
 * overshoots by e^(−ζπ/√(1−ζ²)) ≈ 37 %, bounces back below its target and
 * once more, and a released icon dips under its rest size: a wobble one sees.
 *
 * 🚨 The overshoot is bounded by the rail's 51 px band
 * ({@link LENS_RAIL_BAND_PX}): 37 % over a full ×1.35 swell would peak at
 * ×1.48, 53 px, cut. So the elastic swells to {@link LENS_ELASTIC_MAX_SCALE}
 * and its bounce carries it to the band, never past it. Never clamp one
 * button's scale to hide an overshoot: the gaps hold only while every button
 * follows the same linear dynamics.
 */
export const LENS_SPRING = Object.freeze({ stiffness: 200, damping: 8.5 });

/**
 * The elastic motion's target swell: smaller than the magnify's
 * ({@link LENS_MAX_SCALE}) so that its 37 % overshoot peaks inside the band.
 */
export const LENS_ELASTIC_MAX_SCALE = 1.26;

/**
 * The elastic target for a magnify maximum `max`: the same share of the swell
 * as the rail's ×1.26 for ×1.35, so the bounce's peak lands near `max`, never
 * 37 % past it. Without it the Settings list, whose far-boosted maximum
 * reaches ×2.4 (§8.2), bounced to ×2.9 and dipped to ×0.5 on release, past the
 * 260 px it is given over the page (verifier, 2026-11-17).
 */
export function lensElasticMax(max: number): number {
  if (max === LENS_MAX_SCALE) return LENS_ELASTIC_MAX_SCALE;
  return 1 + (max - 1) * ((LENS_ELASTIC_MAX_SCALE - 1) / (LENS_MAX_SCALE - 1));
}

/**
 * Longest frame a step integrates, in ms. A hidden window pauses
 * requestAnimationFrame, and the first frame back can claim seconds: fed to a
 * spring as one step, that throws every icon across the rail.
 */
export const LENS_MAX_FRAME_MS = 64;

/** The spring is integrated in substeps no longer than this, in ms. */
const SPRING_SUBSTEP_MS = 8;

/**
 * Room the elastic motion keeps back at each end of the dock, in px. Its slide
 * overshoots like its swell, and at rest the first icon may already use all
 * 12 px before the edge: at the first spring's 16-20 % the bounce carried it
 * 2.2 px past the scroller's edge and 3 px held it. The softer spring
 * overshoots by 37 % (2026-11-17), so 5 px.
 */
export const LENS_ELASTIC_ROOM_PX = 5;

/** The rooms an elastic dock may use: each finite one minus its bounce margin. */
export function elasticRooms(rooms: { roomStart: number; roomEnd: number }): { roomStart: number; roomEnd: number } {
  return {
    roomStart: Number.isFinite(rooms.roomStart) ? Math.max(0, rooms.roomStart - LENS_ELASTIC_ROOM_PX) : rooms.roomStart,
    roomEnd: Number.isFinite(rooms.roomEnd) ? Math.max(0, rooms.roomEnd - LENS_ELASTIC_ROOM_PX) : rooms.roomEnd,
  };
}

/**
 * The CSS transition of a dock button: colours only. 🚨 Never `all`: the lens
 * writes `transform` and `filter` every frame and reads the painted box back
 * to find the rest position, so a transition on either would smear the motion
 * and the transform one would make that reading wrong. Lives here, not in
 * NavButton.tsx, because a component file that also exports a constant loses
 * Fast Refresh.
 */
export const NAV_BUTTON_TRANSITION = 'background 200ms ease-out, color 200ms ease-out, border-color 200ms ease-out, box-shadow 200ms ease-out';

/**
 * The scale of an entry whose centre is `distance` px from the pointer.
 *
 * A raised cosine: flat on top, so the icon under the pointer does not
 * flicker between two sizes, and zero slope at the edge, so the swell fades in
 * instead of starting with a step. Anything unreadable gets no lens.
 */
export function lensScale(
  distance: number,
  radius: number = LENS_RADIUS_PX,
  max: number = LENS_MAX_SCALE,
): number {
  if (!Number.isFinite(distance) || !(radius > 0) || !(max > 1)) return 1;
  const d = Math.abs(distance);
  if (d >= radius) return 1;
  return 1 + (max - 1) * (Math.cos((Math.PI * d) / radius) + 1) / 2;
}

export interface LensOptions {
  /**
   * Free px between the first entry at rest and the edge where the dock
   * scroller clips (its leading padding plus the first drop zone). Infinity
   * (the default) = no edge to respect, e.g. the first entry is scrolled away.
   */
  roomStart?: number;
  /** Same at the far end. Past it a painted box also grows the scroll area. */
  roomEnd?: number;
  radius?: number;
  max?: number;
  effects?: LensEffects;
}

/**
 * Every entry's pose for a pointer at `pointer` along the rail (`null` = the
 * pointer is not on the dock: everything at rest).
 *
 * `slots` are in DOM order, which is the rail's order (the dock is a plain
 * flex row or column, never reversed).
 *
 * Each entry grows around its own centre, and that growth pushes the entries
 * after it by half its extra size and the entries before it by the other
 * half. Two neighbours then move apart by exactly what they grew, so the gap
 * between them never closes, and the entry under the pointer, with as much
 * growth on each side, barely moves: the icon you aim at stays under the
 * pointer.
 *
 * 🪤 The ends pay for it: the first entry is pushed out by HALF the whole
 * dock's growth, 17.4 px once the swell is whole, and the dock has 12 px
 * before its first icon. Past that edge the scroller cuts the icon. So the
 * whole dock slides back by what the ends lack (`roomStart` / `roomEnd`); on a
 * bottom rail the aimed icon then drifts ~5 px, inside a 48 px icon: the
 * price of an uncut edge.
 *
 * 🪤 And when BOTH ends are tight (a dock that just fits its rail), sliding
 * cannot help: the growth itself is more than the room. It is then scaled down
 * to the room, so the dock swells less instead of being cut at one end and
 * growing a scrollbar at the other.
 *
 * The effects follow the same bell, read before any reduction: `focus` is 1
 * under the pointer and 0 past the radius. Blur grows as focus falls, so the
 * aimed icon is sharp and the far ones soft; the halo is focus squared, so it
 * sits on the aimed icon and barely touches its neighbours.
 */
export function lensPoses(
  slots: readonly LensSlot[],
  pointer: number | null,
  opts: LensOptions = {},
): LensPose[] {
  const { roomStart = Infinity, roomEnd = Infinity, radius = LENS_RADIUS_PX, max = LENS_MAX_SCALE, effects = {} } = opts;
  if (pointer === null || !Number.isFinite(pointer)) return slots.map(() => ({ ...LENS_REST }));
  const parts = slots.map(s => {
    const scale = lensScale(pointer - s.center, radius, max);
    const extra = Number.isFinite(s.size) && s.size > 0 ? s.size * (scale - 1) : 0;
    const focus = max > 1 ? (scale - 1) / (max - 1) : 0;
    return {
      scale, extra,
      blur: effects.blur ? LENS_BLUR_MAX_PX * (1 - focus) : 0,
      glow: effects.halo ? focus * focus : 0,
    };
  });
  let total = parts.reduce((sum, p) => sum + p.extra, 0);
  if (Number.isFinite(roomStart) && Number.isFinite(roomEnd)) {
    const room = Math.max(0, roomStart) + Math.max(0, roomEnd);
    if (total > room) {
      const f = room / total;
      for (const p of parts) { p.scale = 1 + (p.scale - 1) * f; p.extra *= f; }
      total = room;
    }
  }
  // The first entry's painted start moves out by total/2, the last one's end too.
  const lackStart = Number.isFinite(roomStart) ? Math.max(0, total / 2 - Math.max(0, roomStart)) : 0;
  const lackEnd = Number.isFinite(roomEnd) ? Math.max(0, total / 2 - Math.max(0, roomEnd)) : 0;
  const offset = lackStart - lackEnd;
  let before = 0;
  return parts.map(p => {
    const after = total - before - p.extra;
    const shift = (before - after) / 2 + offset;
    before += p.extra;
    return { scale: p.scale, shift, blur: p.blur, glow: p.glow };
  });
}

/**
 * The px the scroller keeps after its last entry for its own end padding. A
 * painted box past `viewport end − this` would also grow the scroll area, and
 * on a dock that just fits, that is a scrollbar appearing under the pointer.
 */
export const LENS_END_INSET_PX = 4;

/**
 * The room each end of the dock has, from the entries at rest and the
 * scroller's visible span along the rail (client px).
 *
 * An end that is scrolled out of view has no edge to respect (Infinity): its
 * entries are clipped by the scroll anyway, and holding the dock back for an
 * icon nobody can see would make the visible ones drift for nothing.
 */
export function lensRooms(
  slots: readonly LensSlot[],
  viewportStart: number,
  viewportEnd: number,
  endInset: number = LENS_END_INSET_PX,
): { roomStart: number; roomEnd: number } {
  const first = slots[0];
  const last = slots[slots.length - 1];
  if (!first || !last) return { roomStart: Infinity, roomEnd: Infinity };
  const firstStart = first.center - first.size / 2;
  const lastEnd = last.center + last.size / 2;
  // Half a px of slack: a box exactly on the edge is on it, not past it.
  return {
    roomStart: firstStart >= viewportStart - 0.5 ? firstStart - viewportStart : Infinity,
    roomEnd: lastEnd <= viewportEnd + 0.5 ? viewportEnd - endInset - lastEnd : Infinity,
  };
}

/**
 * The share of the remaining distance a pose covers in a frame `dtMs` long.
 * Frame-rate independent: a 144 Hz screen and a 60 Hz one reach the target
 * at the same moment.
 */
export function followFactor(dtMs: number, tauMs: number = LENS_FOLLOW_MS): number {
  if (!Number.isFinite(dtMs) || dtMs <= 0) return 0;
  if (!(tauMs > 0)) return 1;
  return 1 - Math.exp(-dtMs / tauMs);
}

/** Below these, a pose value is at its target: the loop stops instead of chasing a pixel fraction. */
const EPSILON: LensPose = Object.freeze({ scale: 0.002, shift: 0.1, blur: 0.02, glow: 0.005 });
const KEYS = ['scale', 'shift', 'blur', 'glow'] as const;

function closeTo(a: LensPose, b: LensPose): boolean {
  return KEYS.every(key => Math.abs(a[key] - b[key]) < EPSILON[key]);
}

/**
 * One smooth step from `current` towards `target`: the same share `k` of the
 * way for every value, and nothing else. It never lands on the target by
 * itself: {@link stepDock} decides that for the whole dock at once.
 */
export function stepPose(current: LensPose, target: LensPose, k: number): LensPose {
  return {
    scale: current.scale + (target.scale - current.scale) * k,
    shift: current.shift + (target.shift - current.shift) * k,
    blur: current.blur + (target.blur - current.blur) * k,
    glow: current.glow + (target.glow - current.glow) * k,
  };
}

/** A pose and how fast each of its values moves, per second. */
export interface SpringState {
  pose: LensPose;
  velocity: LensPose;
}

/** A velocity of zero on every pose value: a spring at rest, and the smooth motion's velocity, which it never uses. */
export const SPRING_STILL: LensPose = Object.freeze({ scale: 0, shift: 0, blur: 0, glow: 0 });

/** Velocities under these (per second) count as still, once the pose is also at its target. */
const VELOCITY_EPSILON: LensPose = Object.freeze({ scale: 0.02, shift: 1, blur: 0.2, glow: 0.05 });

/**
 * One elastic step of `dtMs`: a damped spring towards `target` for every pose
 * value, integrated in substeps (semi-implicit Euler, stable at these rates).
 * The frame is capped at {@link LENS_MAX_FRAME_MS}. Linear, like
 * {@link stepPose}: it never lands on the target by itself ({@link stepDock}).
 */
export function springStep(state: SpringState, target: LensPose, dtMs: number): SpringState {
  const total = Math.min(Number.isFinite(dtMs) && dtMs > 0 ? dtMs : 0, LENS_MAX_FRAME_MS);
  const pose = { ...state.pose };
  const velocity = { ...state.velocity };
  const steps = Math.ceil(total / SPRING_SUBSTEP_MS);
  const h = steps > 0 ? total / steps / 1000 : 0;
  for (let s = 0; s < steps; s++) {
    for (const key of KEYS) {
      const accel = LENS_SPRING.stiffness * (target[key] - pose[key]) - LENS_SPRING.damping * velocity[key];
      velocity[key] += accel * h;
      pose[key] += velocity[key] * h;
    }
  }
  return { pose, velocity };
}

/**
 * Settled: at the target, and, for the elastic motion, still. A spring
 * crossing its target at full speed is not done.
 */
export function poseSettled(state: SpringState, target: LensPose, motion: 'smooth' | 'elastic'): boolean {
  if (!closeTo(state.pose, target)) return false;
  return motion === 'smooth' || KEYS.every(key => Math.abs(state.velocity[key]) < VELOCITY_EPSILON[key]);
}

/**
 * One frame of the whole dock: every entry steps towards its target, and the
 * dock lands EXACTLY on its targets (no 1.0004 left behind, nothing painted at
 * rest) only once EVERY entry is settled, all in the same frame.
 *
 * 🚨 Never one entry alone. The targets keep each gap at 4 px, and a linear
 * step of the same factor for every value keeps it there in between. An icon
 * at the edge of the swell that landed on its target while its neighbour still
 * followed closed the gap to 3.2 px on a slow sweep at 144-240 Hz (logic
 * verifier, 2026-11-16).
 */
export function stepDock(
  states: readonly SpringState[],
  targets: readonly LensPose[],
  dtMs: number,
  motion: 'smooth' | 'elastic',
): { states: SpringState[]; moving: boolean } {
  // No cap here: a long frame only brings the smooth motion to its target.
  // The spring is the one a long frame throws, and springStep caps it.
  const k = followFactor(dtMs);
  const next = states.map((state, i) => {
    const target = targets[i] ?? LENS_REST;
    return motion === 'elastic'
      ? springStep(state, target, dtMs)
      : { pose: stepPose(state.pose, target, k), velocity: SPRING_STILL };
  });
  const settled = next.every((state, i) => poseSettled(state, targets[i] ?? LENS_REST, motion));
  if (!settled) return { states: next, moving: true };
  return {
    states: next.map((_, i) => ({ pose: { ...(targets[i] ?? LENS_REST) }, velocity: { ...SPRING_STILL } })),
    moving: false,
  };
}

/**
 * The CSS transform for a pose. Rest is the empty string, so a dock at rest
 * carries no transform at all (no compositing layer kept for nothing).
 * Translate first, then scale around the centre (the default origin): the
 * painted centre is then exactly the rest centre plus `shift`, which is how
 * `useDockLens` reads the rest position back.
 */
export function lensTransform(pose: LensPose, vertical: boolean): string {
  if (pose.scale === 1 && pose.shift === 0) return '';
  const shift = Math.round(pose.shift * 100) / 100;
  const scale = Math.round(pose.scale * 10000) / 10000;
  return `${vertical ? 'translateY' : 'translateX'}(${shift}px) scale(${scale})`;
}

/**
 * The CSS filter for a pose's effects: a blur, a halo in the app accent, both,
 * or the empty string, so a dock at rest carries no filter at all.
 *
 * ⚖️ style-cartouche §7 forbids an animated `filter` on a large surface (the
 * graphics card also draws the board's WebGL). This one is on 36-48 px buttons
 * only, never on the rail, and only while the pointer is on the dock.
 *
 * The halo is a `drop-shadow`, the one channel left free: `box-shadow` carries
 * the button's attention ring, `background` its own hover. Values are clamped
 * here, not in the motion: an elastic overshoot below 0 means no blur, not a
 * negative one.
 */
export function lensFilter(pose: LensPose): string {
  const parts: string[] = [];
  const blur = Math.min(LENS_BLUR_MAX_PX, Math.max(0, pose.blur));
  const glow = Math.min(1, Math.max(0, pose.glow));
  if (blur >= 0.01) parts.push(`blur(${Math.round(blur * 100) / 100}px)`);
  if (glow >= 0.01) {
    parts.push(`drop-shadow(0 0 ${LENS_GLOW_RADIUS_PX}px color-mix(in srgb, var(--accent) ${Math.round(glow * 90)}%, transparent))`);
  }
  return parts.join(' ');
}

/**
 * Where the pointer is along the rail, or `null` when it is off the dock
 * ACROSS the rail. Pointer events from anywhere inside the dock's DOM bubble
 * to the lens, folder popups included, so this keeps a pointer that has left
 * the rail's band from swelling the icons along it. (A popup that lies over
 * the rail itself is caught by its `data-dock-popup` mark, in useDockLens.)
 */
export function pointerOnAxis(
  client: { x: number; y: number },
  box: { left: number; right: number; top: number; bottom: number },
  vertical: boolean,
): number | null {
  if (vertical) return client.x >= box.left && client.x <= box.right ? client.y : null;
  return client.y >= box.top && client.y <= box.bottom ? client.x : null;
}
