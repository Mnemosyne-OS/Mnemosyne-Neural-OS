// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * brainCues — the brain backdrop answering what the person just did (doc 173 §8).
 *
 * Two cues reach it: windows opened on the board, and an answer that was given
 * memory. This module decides what each one does, pure so the tests read it:
 *  - a TURN: the brain swings the short way to face the region of the window
 *    that opened, then the tour carries on FROM that region (no turning back
 *    to where it was: the tour clock is moved to that region's stop, lit);
 *  - a PULSE: the region flashes brighter than the tour ever lights it, then
 *    settles;
 *  - the COMET volleys to send, planned here and flown by brainComets.
 *
 * Every cue comes from a gesture: a window opened, a question asked. A board
 * restored or a desktop switched sends nothing (SpatialCanvas reseeds its diff
 * first), so the brain never moves on its own beyond its slow tour.
 *
 * @module components/canvas/brain/brainCues
 */
import { ENGINE_COUNT, REGION_VIEWS } from '@mnemosyne_os/avatar/brainCloud';
import { TOUR_LIGHT_RAMP, TOUR_STEP_S, lerp, tourView, type TourView } from '@mnemosyne_os/avatar/brainBackdropModel';
import { engineOfWindow, regionOfEngine } from './brainEngines';

/** Seconds the brain takes to swing to a region. */
export const TURN_S = 0.9;
/** Seconds a pulse lasts, its rise included. */
export const PULSE_S = 1.8;
const PULSE_RISE_S = 0.12;
/** Extra light at the top of a pulse, on top of what the tour gives. */
export const PULSE_PEAK = 0.6;
/** The most light a region takes: past it the points only grow, they say nothing more. */
export const ACT_MAX = 1.6;
/** With reduced motion: seconds the cued region stays lit on the still picture. */
export const STILL_CUE_S = 3;

/** At most this many windows of one change get comets; the others only light. */
export const MAX_COMET_WINDOWS = 3;
/** Comets per opened window. */
export const OPEN_VOLLEY_COMETS = 7;
/** At most this many comets for one answer, one per source served. */
export const MAX_SOURCE_COMETS = 12;
/** At most this many for the images of one answer. */
export const MAX_IMAGE_COMETS = 6;

const TAU = Math.PI * 2;
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
/** Ease in and out, steeper than the tour's: a turn is a gesture, the tour a drift. */
const easeTurn = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Where a swing lands: the rotation it turns to, and the tour clock that holds it. */
export interface TurnTarget {
  /** The rotation, the short way from where the swing starts. */
  toRy: number;
  /** The tilt and the camera distance of the region's framing. */
  toRx: number;
  toCam: number;
  /** The tour clock the brain lands on: the region's stop, already lit. */
  toTour: number;
}

/** A swing in progress: from the picture shown when it started, to a stop of the tour. */
export interface Turn extends TurnTarget {
  from: TourView;
  /** Life seconds when it started. */
  start: number;
}

/**
 * The stop of `region` closest to `fromRy`: at most half a turn away. A
 * region's stops sit one lap (TAU) apart, so the closest is a rounding.
 *
 * The rotation and the clock are kept apart on purpose. The tour clock cannot
 * go below its start (tourView clamps there), and the short way can lead
 * behind it: the first version clamped the LAP, so after a swing that landed on
 * the first lap the next one could take the long way round (304° measured by
 * the verifier, 2026-10-23). Here the rotation always takes the short way, and
 * the clock holds the same stop on a lap that exists. The two differ by whole
 * turns: the same picture, so the hand-over to the tour does not show.
 */
export function turnTarget(
  fromRy: number,
  region: number,
  views: ReadonlyArray<{ ry: number; rx: number; cam: number }> = REGION_VIEWS,
): TurnTarget {
  const v = views[region] ?? views[0] ?? { ry: 0, rx: 0, cam: 5.3 };
  const lap = Math.round((v.ry - fromRy) / TAU);
  return {
    toRy: v.ry - TAU * lap,
    toRx: v.rx,
    toCam: v.cam,
    toTour: (Math.max(0, lap) * ENGINE_COUNT + region + TOUR_LIGHT_RAMP) * TOUR_STEP_S,
  };
}

/** A swing to `region`, starting from the picture on screen now. */
export function startTurn(
  from: TourView,
  region: number,
  now: number,
  views?: ReadonlyArray<{ ry: number; rx: number; cam: number }>,
): Turn {
  return { from, start: now, ...turnTarget(from.ry, region, views) };
}

/**
 * The picture at `now` during a turn. At its start it is the picture it
 * started from (no jump); at its end the tour's at `toTour`, its rotation
 * whole turns away at most (no visible jump when the tour takes over).
 */
export function turnFrame(turn: Turn, now: number): { view: TourView; done: boolean } {
  const p = clamp01((now - turn.start) / TURN_S);
  const e = easeTurn(p);
  const to = tourView(turn.toTour);
  const act = to.act.map((a, i) => lerp(turn.from.act[i] ?? 0, a, e));
  return {
    view: { ry: lerp(turn.from.ry, turn.toRy, e), rx: lerp(turn.from.rx, turn.toRx, e), cam: lerp(turn.from.cam, turn.toCam, e), act },
    done: p >= 1,
  };
}

/** A region flashing, from `start` (life seconds). */
export interface Pulse {
  region: number;
  start: number;
}

/** The extra light of each region at `now`: a quick rise, then a slow fall. */
export function pulseLight(pulses: readonly Pulse[], now: number): number[] {
  const light = new Array<number>(ENGINE_COUNT).fill(0);
  for (const p of pulses) {
    const age = now - p.start;
    if (age < 0 || age >= PULSE_S || p.region < 0 || p.region >= ENGINE_COUNT) continue;
    const k = age < PULSE_RISE_S ? age / PULSE_RISE_S : Math.pow(1 - (age - PULSE_RISE_S) / (PULSE_S - PULSE_RISE_S), 2);
    light[p.region] = Math.max(light[p.region] ?? 0, PULSE_PEAK * k);
  }
  return light;
}

/** The pulses still lighting something at `now`. */
export function livePulses(pulses: readonly Pulse[], now: number): Pulse[] {
  return pulses.filter(p => now - p.start < PULSE_S);
}

/** A picture with extra light added, capped at {@link ACT_MAX}. */
export function withLight(view: TourView, light: readonly number[]): TourView {
  return { ...view, act: view.act.map((a, i) => Math.min(ACT_MAX, a + (light[i] ?? 0))) };
}

/** One volley of comets to fly: from a region, to a window, how many. */
export interface VolleyPlan {
  region: number;
  target: string;
  count: number;
}

/** What one cue does. Empty everywhere = nothing happens. */
export interface CuePlan {
  /** The region to swing to, or null to stay on the tour. */
  turnTo: number | null;
  /** Regions to flash. */
  pulse: number[];
  volleys: VolleyPlan[];
}

const NOTHING: CuePlan = { turnTo: null, pulse: [], volleys: [] };

/**
 * Windows opened in one change. Only windows with a declared engine count.
 * They all point to one region (one app, even with several windows): the brain
 * swings to it. They point to several (several apps at once): no swing, which
 * one would it be — each region flashes instead.
 */
export function planOpenCue(opened: ReadonlyArray<{ id: string; pluginId?: string }>): CuePlan {
  const mapped: Array<{ id: string; region: number }> = [];
  for (const w of opened) {
    const engine = engineOfWindow(w.id, w.pluginId);
    if (engine) mapped.push({ id: w.id, region: regionOfEngine(engine) });
  }
  if (mapped.length === 0) return NOTHING;
  const regions = [...new Set(mapped.map(m => m.region))];
  return {
    turnTo: regions.length === 1 ? regions[0] ?? null : null,
    pulse: regions,
    volleys: mapped.slice(0, MAX_COMET_WINDOWS).map(m => ({ region: m.region, target: m.id, count: OPEN_VOLLEY_COMETS })),
  };
}

/**
 * An answer given memory: one comet per text source from the memory region,
 * one per image from vision, to the answer's window. No swing: an answer comes
 * while the person reads, and the brain is not where they are looking.
 */
export function planMemoryCue(served: { widgetId: string; memory: number; images: number }): CuePlan {
  const memory = Math.min(MAX_SOURCE_COMETS, Math.max(0, Math.floor(served.memory) || 0));
  const images = Math.min(MAX_IMAGE_COMETS, Math.max(0, Math.floor(served.images) || 0));
  if (!served.widgetId || (memory === 0 && images === 0)) return NOTHING;
  const volleys: VolleyPlan[] = [];
  const pulse: number[] = [];
  if (memory > 0) { const r = regionOfEngine('memory'); pulse.push(r); volleys.push({ region: r, target: served.widgetId, count: memory }); }
  if (images > 0) { const r = regionOfEngine('vision'); pulse.push(r); volleys.push({ region: r, target: served.widgetId, count: images }); }
  return { turnTo: null, pulse, volleys };
}

/** The still picture's light with cued regions lit fully (reduced motion). */
export function stillLight(regions: readonly number[]): number[] {
  const act = new Array<number>(ENGINE_COUNT).fill(0);
  for (const r of regions) if (r >= 0 && r < ENGINE_COUNT) act[r] = 1;
  return act;
}

/*
 * ── At rest (Tony, 2026-10-24) ─────────────────────────────────────────────
 * The tour lit a region every ten seconds, so a cue looked like one more step
 * of it: « it does not react ». At rest the brain now only drifts, unlit, and
 * looks towards the pointer; a region lights only when something asked for it.
 */

/*
 * The rest pose, the pointer gaze and the easing live in the avatar package
 * (they move the face too); re-exported here so the board keeps one door.
 */
export { FRONT, FRONT_RETURN_S, frontNear, settle, GAZE_RY, GAZE_RX, GAZE_FOLLOW_S, gazeTarget, follow, lookGoalAt } from '@mnemosyne_os/avatar/motion';

/** The comets of a swing leave once it is this far through: turn, light, then comets. */
export const COMETS_AFTER_TURN = 0.75;
/** The steady light of a region whose window is open on the board: connected, alive. */
export const CONNECTED_LIGHT = 0.45;

/** A region held lit: rises, holds, then fades. */
export interface Hold {
  region: number;
  start: number;
  /** Seconds at full light between the rise and the fall. */
  hold: number;
}

const HOLD_RISE_S = 0.35;
const HOLD_FALL_S = 1.4;
/** Seconds a region stays lit after a window of its engine opened. */
export const CUE_HOLD_S = 3.5;
/** The click wave: each region in turn, briefly. */
export const WAVE_STEP_S = 0.12;
export const WAVE_HOLD_S = 0.25;

/** The light of each region from its holds at `now`, 0..1. */
export function holdLight(holds: readonly Hold[], now: number): number[] {
  const light = new Array<number>(ENGINE_COUNT).fill(0);
  for (const h of holds) {
    const age = now - h.start;
    if (age < 0 || h.region < 0 || h.region >= ENGINE_COUNT) continue;
    let k: number;
    if (age < HOLD_RISE_S) k = age / HOLD_RISE_S;
    else if (age < HOLD_RISE_S + h.hold) k = 1;
    else k = 1 - (age - HOLD_RISE_S - h.hold) / HOLD_FALL_S;
    if (k > 0) light[h.region] = Math.max(light[h.region] ?? 0, k);
  }
  return light;
}

/** The holds still lighting something at `now`. */
export function liveHolds(holds: readonly Hold[], now: number): Hold[] {
  return holds.filter(h => now - h.start < HOLD_RISE_S + h.hold + HOLD_FALL_S);
}

/** A click on the plane: a wave through every region, one after the other. */
export function waveHolds(now: number): Hold[] {
  return Array.from({ length: ENGINE_COUNT }, (_, region) => ({ region, start: now + region * WAVE_STEP_S, hold: WAVE_HOLD_S }));
}

/**
 * What a click on the empty plane does (doc 180 §36): on a figure, a wave of light through its
 * regions, each click; on a face, the regions' colours mean nothing any more, so nothing on a
 * click and a grimace on the second click of a double click.
 */
export function planeClickCue(face: boolean, double: boolean): 'wave' | 'grimace' | null {
  if (!face) return 'wave';
  return double ? 'grimace' : null;
}

/** Two presses this close and this quick are a click, not a pan of the plane. */
export const CLICK_MAX_PX = 6;
export const CLICK_MAX_MS = 400;

/**
 * A window that arrived is read where it is this long after (the canvas measures a new window two frames
 * on); not found by then, it is looked for again each frame. Past the second, it is let go, found or
 * not: the board stops its loop under reduced motion or hidden, and a window that arrived meanwhile is
 * no new thing when it comes back.
 */
export const ORIENT_READ_MS = 120, ORIENT_GIVE_UP_MS = 1500;

/** Where a window that arrived is, for the face's orienting (doc 180 §47); one per backdrop. */
export interface OrientReader {
  /** A window arrived (its id, and when, in the clock `step` is given). The newest replaces one still unread. */
  arrived(id: string, at: number): void;
  /**
   * Once a frame. `place` reads the layout (null while the window is not there or has no size); it is
   * called only while a window waits to be read and its delay has passed, so one read per arrival
   * once it is laid out. Returns the last window read (its `at` is its arrival: a new one is a new
   * thing for the face), or null.
   */
  step(now: number, place: (id: string) => { x: number; y: number } | null): { x: number; y: number; at: number } | null;
}

/** A new reader: nothing arrived yet. */
export function createOrientReader(): OrientReader {
  let pending: { id: string; at: number } | null = null;
  let read: { x: number; y: number; at: number } | null = null;
  return {
    arrived(id, at) { pending = { id, at }; },
    step(now, place) {
      if (pending && now - pending.at >= ORIENT_READ_MS) {
        if (now - pending.at > ORIENT_GIVE_UP_MS) pending = null;
        else {
          const where = place(pending.id);
          if (where) { read = { x: where.x, y: where.y, at: pending.at }; pending = null; }
        }
      }
      return read;
    },
  };
}
