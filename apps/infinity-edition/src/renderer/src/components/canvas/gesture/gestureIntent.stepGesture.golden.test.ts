// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * stepGesture, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario threads the state through a scripted series of observations
 * (or starts from a state built by hand, for the rungs a live machine only
 * reaches by a path the others already cover). Recorded per step: the state,
 * the intent and the hand chosen. Covered: which hand is chosen (confidence,
 * ties by position, the nearest to a live grab, ties by confidence, hands
 * skipped as unmeasured or unsure), a hand missing (brief and long), a jump,
 * a stale grab, an unmeasurable pinch (brief and long), the pinch closing,
 * opening (brief and long), a move under and over the jitter floor.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it } from 'vitest';
import { join } from 'node:path';
import {
  stepGesture, initialGestureState, DEFAULT_GESTURE_CONFIG,
  type GestureConfig, type GestureState, type HandSample,
} from './gestureIntent';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

const CFG: GestureConfig = { ...DEFAULT_GESTURE_CONFIG, viewportW: 1000, viewportH: 800 };

const h = (x: number, y: number, pinch: number | null, confidence = 0.9): HandSample => ({ x, y, pinch, confidence });
const OPEN = 0.1, SHUT = 0.02;

interface Frame { t: number; hands: HandSample[] }
interface Scenario { name: string; cfg?: Partial<GestureConfig>; start?: GestureState; frames: Frame[] }

const grab = (t: number, x = 0.5, y = 0.5): Frame[] => [
  { t, hands: [h(x, y, OPEN)] },
  { t: t + 30, hands: [h(x, y, SHUT)] },
];

const SCENARIOS: Scenario[] = [
  { name: 'no hand at rest', frames: [{ t: 0, hands: [] }, { t: 30, hands: [] }] },
  {
    name: 'a pan: start, move, jitter, release brief then held',
    frames: [
      ...grab(0),
      { t: 60, hands: [h(0.55, 0.52, SHUT)] },
      { t: 90, hands: [h(0.5505, 0.5202, SHUT)] },
      { t: 120, hands: [h(0.6, 0.6, SHUT)] },
      { t: 150, hands: [h(0.6, 0.6, OPEN)] },
      { t: 180, hands: [h(0.6, 0.6, SHUT)] },
      { t: 210, hands: [h(0.6, 0.6, OPEN)] },
      { t: 340, hands: [h(0.6, 0.6, OPEN)] },
      { t: 370, hands: [h(0.6, 0.6, OPEN)] },
    ],
  },
  {
    name: 'a live grab loses its hand briefly, then for good',
    frames: [...grab(0), { t: 60, hands: [] }, { t: 90, hands: [h(0.5, 0.5, SHUT)] }, { t: 120, hands: [] }, { t: 200, hands: [] }, { t: 260, hands: [] }],
  },
  {
    name: 'a jump: adopted at rest, lost while grabbing',
    frames: [{ t: 0, hands: [h(0.1, 0.1, OPEN)] }, { t: 30, hands: [h(0.9, 0.9, OPEN)] }, ...grab(60, 0.9, 0.9), { t: 120, hands: [h(0.2, 0.2, SHUT)] }],
  },
  {
    name: 'a stale grab lets go',
    frames: [...grab(0), { t: 400, hands: [h(0.5, 0.5, SHUT)] }],
  },
  {
    name: 'an unmeasurable pinch: never starts, held briefly, then stale',
    frames: [
      { t: 0, hands: [h(0.5, 0.5, null)] },
      { t: 30, hands: [h(0.5, 0.5, Number.NaN)] },
      ...grab(60),
      { t: 120, hands: [h(0.5, 0.5, null)] },
      { t: 200, hands: [h(0.5, 0.5, null)] },
      { t: 300, hands: [h(0.5, 0.5, null)] },
      { t: 330, hands: [h(0.5, 0.5, null)] },
    ],
  },
  {
    name: 'which hand: confidence, ties by x then y, unmeasured and unsure skipped',
    frames: [
      { t: 0, hands: [h(0.3, 0.3, OPEN, 0.8), h(0.7, 0.7, OPEN, 0.95)] },
      { t: 30, hands: [h(0.7, 0.7, OPEN, 0.9), h(0.69, 0.71, OPEN, 0.9)] },
      { t: 60, hands: [h(0.69, 0.8, OPEN, 0.9), h(0.69, 0.75, OPEN, 0.9)] },
      { t: 90, hands: [h(Number.NaN, 0.7, OPEN), h(0.7, Number.POSITIVE_INFINITY, OPEN), h(0.68, 0.74, OPEN, 0.2)] },
      { t: 120, hands: [h(0.7, 0.74, OPEN, 0.4)] },
    ],
  },
  {
    name: 'a live grab follows the nearest hand, ties by confidence',
    frames: [
      ...grab(0),
      { t: 60, hands: [h(0.9, 0.9, OPEN, 0.99), h(0.51, 0.5, SHUT, 0.5)] },
      { t: 90, hands: [h(0.51, 0.52, SHUT, 0.6), h(0.51, 0.48, SHUT, 0.7)] },
      { t: 120, hands: [h(0.51, 0.46, SHUT, 0.7), h(0.51, 0.52, SHUT, 0.6)] },
    ],
  },
  {
    name: 'a grabbing state with no anchor (built by hand)',
    start: { grabbing: true, lastX: null, lastY: null, lastT: 0, unknownSinceT: null },
    frames: [{ t: 30, hands: [h(0.4, 0.4, SHUT)] }, { t: 60, hands: [h(0.45, 0.4, SHUT)] }],
  },
  {
    name: 'a grabbing state already open and missing a hand (built by hand)',
    start: { grabbing: true, lastX: 0.5, lastY: 0.5, lastT: 0, unknownSinceT: 10, openSinceT: 5 },
    frames: [{ t: 100, hands: [] }, { t: 130, hands: [] }],
  },
  {
    name: 'a gain and a tighter release, through calibration-like settings',
    cfg: { gain: 2.5, pinchClose: 0.03, pinchOpen: 0.05, releaseHoldMs: 0, jitterFloorPx: 0.5 },
    frames: [
      { t: 0, hands: [h(0.5, 0.5, 0.04)] },
      { t: 30, hands: [h(0.5, 0.5, 0.03)] },
      { t: 60, hands: [h(0.501, 0.5, 0.04)] },
      { t: 90, hands: [h(0.501, 0.5, 0.05)] },
    ],
  },
];

function play(s: Scenario): unknown {
  const cfg = { ...CFG, ...s.cfg };
  let state = s.start ? { ...s.start } : initialGestureState();
  return s.frames.map((f) => {
    const r = stepGesture(state, { t: f.t, hands: f.hands }, cfg);
    state = r.state;
    return r;
  });
}

describe('stepGesture (golden)', () => {
  it('replays the reference', async () => {
    const record = await playTwice(SCENARIOS, play);
    checkGolden(join(__dirname, 'gestureIntent.stepGesture.golden.json'), record);
  });
});
