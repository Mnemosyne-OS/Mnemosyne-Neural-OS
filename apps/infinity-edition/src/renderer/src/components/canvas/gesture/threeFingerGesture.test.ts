// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * threeFingerGesture.test.ts — the pose (handObservation.threeFingersOf) and
 * holding it still to toggle the app pad.
 */
import { describe, it, expect } from 'vitest';
import type { NormalizedLandmark } from '@mediapipe/tasks-vision';
import { threeFingersOf, twoFingersOf } from './handObservation';
import {
  stepThreeFinger, initialThreeFingerState, threeFingerActive,
  PAD_HOLD_MS, PAD_STILL_TRAVEL, UNKNOWN_GRACE_FRAMES,
  type ThreeFingerState, type ThreeFingerIntent,
} from './threeFingerGesture';
import type { HandObservation } from './gestureIntent';

// ── The pose ────────────────────────────────────────────────────────────────

/** A hand pointing up, same geometry as twoFingerGesture.test.ts: each tip at
 *  `ext` × its PIP's distance from the wrist (≥ 1.25 out, ≤ 1.05 curled). */
function hand(ext: { index: number; middle: number; ring: number; pinky: number }, scale = 1): NormalizedLandmark[] {
  const lm: NormalizedLandmark[] = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.8, z: 0, visibility: 1 }));
  const put = (pip: number, tip: number, r: number) => {
    lm[pip] = { x: 0.5, y: 0.8 - 0.15 * scale, z: 0, visibility: 1 };
    lm[tip] = { x: 0.5, y: 0.8 - 0.15 * scale * r, z: 0, visibility: 1 };
  };
  put(6, 8, ext.index);
  put(10, 12, ext.middle);
  put(14, 16, ext.ring);
  put(18, 20, ext.pinky);
  return lm;
}
const THREE = { index: 1.5, middle: 1.5, ring: 1.5, pinky: 0.9 };
const V = { index: 1.5, middle: 1.5, ring: 0.9, pinky: 0.9 };
const OPEN = { index: 1.5, middle: 1.5, ring: 1.5, pinky: 1.5 };

describe('the three-fingers pose', () => {
  it('index, middle and ring out, pinky curled', () => {
    expect(threeFingersOf(hand(THREE))).toBe(true);
  });

  it('does not depend on the distance to the camera', () => {
    expect(threeFingersOf(hand(THREE, 0.4))).toBe(true);
    expect(threeFingersOf(hand(THREE, 2))).toBe(true);
  });

  it('is never the V, and the V is never it (the ring finger decides)', () => {
    expect(threeFingersOf(hand(V))).toBe(false);
    expect(twoFingersOf(hand(THREE))).toBe(false);
  });

  it('an open hand is not it (the pinky decides)', () => {
    expect(threeFingersOf(hand(OPEN))).toBe(false);
  });

  it('a fist is not it', () => {
    expect(threeFingersOf(hand({ index: 0.9, middle: 0.9, ring: 0.9, pinky: 0.9 }))).toBe(false);
  });

  it('a half-bent finger is an unknown, and a certain « no » beats it', () => {
    expect(threeFingersOf(hand({ ...THREE, ring: 1.15 }))).toBeNull();
    expect(threeFingersOf(hand({ ...THREE, ring: 1.15, pinky: 1.5 }))).toBe(false);
  });
});

// ── Held still ──────────────────────────────────────────────────────────────

const frame = (t: number, x: number, y: number, threeFingers: boolean | null): HandObservation => ({
  t, hands: [{ x, y, confidence: 0.9, pinch: 0.2, threeFingers }],
});

function run(frames: HandObservation[]): { state: ThreeFingerState; intents: ThreeFingerIntent[] } {
  let state = initialThreeFingerState();
  const intents: ThreeFingerIntent[] = [];
  for (const f of frames) {
    const r = stepThreeFinger(state, f, 0.5);
    state = r.state;
    intents.push(r.intent);
  }
  return { state, intents };
}
const pads = (xs: ThreeFingerIntent[]) => xs.filter(i => i.kind === 'pad').length;

describe('held still, three fingers toggle the pad, once', () => {
  it('fires once after the hold, never again while the pose lasts', () => {
    const frames = Array.from({ length: 40 }, (_, i) => frame(i * 50, 0.5, 0.5, true));
    const { intents } = run(frames);
    expect(pads(intents)).toBe(1);
    expect(intents.findIndex(i => i.kind === 'pad') * 50).toBeGreaterThanOrEqual(PAD_HOLD_MS);
  });

  it('nothing before the hold time', () => {
    const frames = Array.from({ length: PAD_HOLD_MS / 50 }, (_, i) => frame(i * 50, 0.5, 0.5, true));
    expect(pads(run(frames).intents)).toBe(0);
  });

  it('a new pose after a break toggles again', () => {
    const still = (from: number) => Array.from({ length: 20 }, (_, i) => frame(from + i * 50, 0.5, 0.5, true));
    expect(pads(run([...still(0), frame(1000, 0.5, 0.5, false), ...still(1050)]).intents)).toBe(2);
  });

  it('a hand moving through the pose restarts the hold', () => {
    const frames: HandObservation[] = [];
    // Travels a little more than the stillness allowance every 400 ms.
    for (let i = 0; i < 30; i++) frames.push(frame(i * 50, 0.5 + Math.floor(i / 8) * (PAD_STILL_TRAVEL + 0.01), 0.5, true));
    expect(pads(run(frames).intents)).toBe(0);
  });

  it('owns the hand from the first frame, and lets go with the pose', () => {
    const { state } = run([frame(0, 0.5, 0.5, true)]);
    expect(threeFingerActive(state)).toBe(true);
    const after = stepThreeFinger(state, frame(50, 0.5, 0.5, false), 0.5);
    expect(threeFingerActive(after.state)).toBe(false);
  });
});

describe('an unknown frame is the tracker blinking', () => {
  it('a few unknown frames keep the hold', () => {
    const frames = [frame(0, 0.5, 0.5, true)];
    for (let i = 1; i <= UNKNOWN_GRACE_FRAMES; i++) frames.push(frame(i * 50, 0.5, 0.5, null));
    frames.push(frame(PAD_HOLD_MS + 50, 0.5, 0.5, true));
    expect(pads(run(frames).intents)).toBe(1);
  });

  it('too many end it', () => {
    const frames = [frame(0, 0.5, 0.5, true)];
    for (let i = 1; i <= UNKNOWN_GRACE_FRAMES + 1; i++) frames.push(frame(i * 50, 0.5, 0.5, null));
    expect(threeFingerActive(run(frames).state)).toBe(false);
  });

  it('an unknown never starts a pose', () => {
    expect(threeFingerActive(run([frame(0, 0.5, 0.5, null), frame(700, 0.5, 0.5, null)]).state)).toBe(false);
  });
});
