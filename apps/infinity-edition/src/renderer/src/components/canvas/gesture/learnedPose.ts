// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * learnedPose — may this taught pose be kept? (doc 106 §31.5-§31.6, lot 1)
 *
 * The learning screen asks this once, after the three repetitions, before
 * anything is written. Three refusals, each with its own sentence:
 *
 *  - `spread`: the three repetitions are too far apart. The human made three
 *    different poses, and their mean is a pose nobody made.
 *  - `reserved`: the pose is one the engine already reads for a gesture that
 *    stays (the pinch, the V, the open hand, the three fingers). Kept, it
 *    would fire both.
 *  - `near`: the pose is too close to one taught for another action. In use,
 *    the wrong action would go.
 *
 * The human meets the conflict while choosing, never three days later when
 * the wrong action fires (§31.6).
 *
 * 🎭 The reserved poses are judged with the ENGINE'S OWN thresholds
 * (FINGER_EXTENDED_RATIO, the pinch), on the extension ratios the shape
 * vector shares with handObservation. No reference vector is invented for
 * « a V »: the question is whether the engine would read this pose as one.
 * A finger between the two thresholds counts as « could be »: the check
 * leans toward refusal, like the whole of §31.5.
 *
 * ⚠️ RADIUS_FLOOR, SPREAD_MAX and SEPARATION_MARGIN are REASONED, not
 * measured. Lot 0's measure tab exists to replace them with numbers read on
 * a real hand (§31.9). Pure.
 *
 * @module components/canvas/gesture/learnedPose
 */
import { FINGER_EXTENDED_RATIO, FINGER_FOLDED_RATIO, REFERENCE_HAND_SCALE } from './handObservation';
import { shapeDistance } from './shapeVector';
import type { LearnedKey, LearnedGesture, LearnedGestures } from '../../../../../shared/gesture/gestureSettingsModel';

/**
 * The smallest radius a pose is given. Three near-identical repetitions give
 * a tiny radius that would recognise nothing in use.
 */
export const RADIUS_FLOOR = 0.15;
/** Above this radius the three repetitions are not one pose. */
export const SPREAD_MAX = 0.6;
/** Gap required between two taught poses, beyond their two radii. */
export const SEPARATION_MARGIN = 0.25;

/** The poses the engine keeps for its own gestures. */
export type ReservedPose = 'pinch' | 'twoFingers' | 'threeFingers' | 'openHand' | 'fist';

export type LearnVerdict =
  | { ok: true }
  | { ok: false; reason: 'spread' }
  | { ok: false; reason: 'reserved'; pose: ReservedPose }
  | { ok: false; reason: 'near'; action: LearnedKey };

type Finger = 'extended' | 'folded' | null;

/** Same rule as handObservation's fingerState, on the stored ratio. */
function fingerOf(ratio: number | undefined): Finger {
  if (ratio === undefined || !Number.isFinite(ratio)) return null;
  if (ratio >= FINGER_EXTENDED_RATIO) return 'extended';
  if (ratio <= FINGER_FOLDED_RATIO) return 'folded';
  return null;
}

/**
 * Whether a shape is a hand that may press a studio button: middle, ring
 * and pinky not out. The verifier pass of 2026-10-01 found an open hand
 * resting on « Next » pressed it in 1.4 s; a V or an open hand never press.
 *
 * 🚨 The INDEX is not read. Pointing at the screen points it at the camera,
 * which sees it end-on and short: it reads folded, and the pointing hand
 * read as « not pointing » (field report the same evening, « Next » did
 * nothing on the Close step). A fist presses too; on a button it closes a
 * practice window first (600 ms), then presses (1.4 s).
 *
 * An unreadable shape presses nothing: nothing is pressed on a guess.
 */
export function isPointingShape(vec: readonly number[] | null | undefined): boolean {
  if (!vec) return false;
  const [, middle, ring, pinky] = [0, 1, 2, 3].map(i => fingerOf(vec[i]));
  return middle !== 'extended' && ring !== 'extended' && pinky !== 'extended';
}

/**
 * The reserved pose this shape could be read as, or null.
 *
 * `pinchOpen` is the threshold in force (the human's calibration, or the
 * default): under it the engine already counts the hand as pinching. The
 * three-finger pose is left free for `pad`, the action it opens today.
 */
export function reservedPoseOf(vec: readonly number[], action: LearnedKey, pinchOpen: number): ReservedPose | null {
  const [index, middle, ring, pinky] = [0, 1, 2, 3].map(i => fingerOf(vec[i]));
  const thumbIndex = vec[5];
  if (thumbIndex !== undefined && Number.isFinite(thumbIndex) && thumbIndex * REFERENCE_HAND_SCALE <= pinchOpen) return 'pinch';
  // Each pose « could be » this one unless a finger rules it out for certain.
  if (!(index === 'folded' || middle === 'folded' || ring === 'folded' || pinky === 'folded')) return 'openHand';
  if (action !== 'pad' && !(index === 'folded' || middle === 'folded' || ring === 'folded' || pinky === 'extended')) return 'threeFingers';
  if (!(index === 'folded' || middle === 'folded' || ring === 'extended' || pinky === 'extended')) return 'twoFingers';
  if (action !== 'close' && !(index === 'extended' || middle === 'extended' || ring === 'extended' || pinky === 'extended')) return 'fist';
  return null;
}

/**
 * The verdict on a candidate pose for `action`, against every pose already
 * taught for the OTHER actions (re-teaching an action replaces its own).
 */
export function judgeLearned(
  candidate: LearnedGesture,
  action: LearnedKey,
  learned: LearnedGestures,
  pinchOpen: number,
): LearnVerdict {
  if (candidate.radius > SPREAD_MAX) return { ok: false, reason: 'spread' };
  for (const vec of [candidate.center, ...candidate.samples]) {
    const pose = reservedPoseOf(vec, action, pinchOpen);
    if (pose) return { ok: false, reason: 'reserved', pose };
  }
  const mine = Math.max(candidate.radius, RADIUS_FLOOR);
  for (const [other, g] of Object.entries(learned) as Array<[LearnedKey, LearnedGesture | undefined]>) {
    if (other === action || !g) continue;
    const d = shapeDistance(candidate.center, g.center);
    if (d === null) continue;
    if (d < mine + Math.max(g.radius, RADIUS_FLOOR) + SEPARATION_MARGIN) return { ok: false, reason: 'near', action: other };
  }
  return { ok: true };
}

/**
 * How far past its own radius a live hand may be and still be the pose.
 * The radius comes from three still repetitions; a hand in use moves more.
 */
export const MATCH_MARGIN = 0.1;

/**
 * The taught pose a live hand is making, among `keys`, or null (doc 106 §32,
 * lot 2). The nearest centre wins, and only within its radius (never under
 * {@link RADIUS_FLOOR}) plus {@link MATCH_MARGIN}. An unreadable hand matches
 * nothing: nothing fires on a guess.
 */
export function matchLearned(
  shape: readonly number[] | null | undefined,
  learned: LearnedGestures,
  keys: readonly LearnedKey[],
): LearnedKey | null {
  if (!shape) return null;
  let best: LearnedKey | null = null;
  let bestD = Infinity;
  for (const key of keys) {
    const g = learned[key];
    if (!g) continue;
    const d = shapeDistance(shape, g.center);
    if (d === null) continue;
    if (d <= Math.max(g.radius, RADIUS_FLOOR) + MATCH_MARGIN && d < bestD) { best = key; bestD = d; }
  }
  return best;
}
