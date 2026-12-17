// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * twoFingerGesture.test.ts — the pose itself (handObservation.twoFingersOf)
 * and what moving it means: the V scrolls, nothing else.
 */
import { describe, it, expect } from 'vitest';
import type { NormalizedLandmark } from '@mediapipe/tasks-vision';
import { twoFingersOf } from './handObservation';
import {
  stepTwoFinger, initialTwoFingerState, SCROLL_START, UNKNOWN_GRACE_FRAMES, SCROLL_DEADZONE,
  type TwoFingerState, type TwoFingerIntent, SCROLL_CLUTCH_MS, scrollClutched,
} from './twoFingerGesture';
import type { HandObservation } from './gestureIntent';

// ── The pose ────────────────────────────────────────────────────────────────

/** A hand pointing up: wrist at (0.5, 0.8), each finger's PIP 0.15 above the
 *  wrist, its tip at `ext` × that distance (≥ 1.25 extended, ≤ 1.05 folded). */
function hand(ext: { index: number; middle: number; ring: number; pinky: number }, scale = 1): NormalizedLandmark[] {
  const lm: NormalizedLandmark[] = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.8, z: 0, visibility: 1 }));
  const put = (pip: number, tip: number, x: number, r: number) => {
    lm[pip] = { x, y: 0.8 - 0.15 * scale, z: 0, visibility: 1 };
    lm[tip] = { x, y: 0.8 - 0.15 * scale * r, z: 0, visibility: 1 };
  };
  put(6, 8, 0.5, ext.index);
  put(10, 12, 0.5, ext.middle);
  put(14, 16, 0.5, ext.ring);
  put(18, 20, 0.5, ext.pinky);
  return lm;
}
const V = { index: 1.5, middle: 1.5, ring: 0.9, pinky: 0.9 };

describe('the two-fingers pose', () => {
  it('index and middle out, ring and pinky curled', () => {
    expect(twoFingersOf(hand(V))).toBe(true);
  });

  it('does not depend on the distance to the camera', () => {
    expect(twoFingersOf(hand(V, 0.4))).toBe(true);
    expect(twoFingersOf(hand(V, 2))).toBe(true);
  });

  it('an open hand, a fist, a pointing index are not it', () => {
    expect(twoFingersOf(hand({ index: 1.5, middle: 1.5, ring: 1.5, pinky: 1.5 }))).toBe(false);
    expect(twoFingersOf(hand({ index: 0.9, middle: 0.9, ring: 0.9, pinky: 0.9 }))).toBe(false);
    expect(twoFingersOf(hand({ index: 1.5, middle: 0.9, ring: 0.9, pinky: 0.9 }))).toBe(false);
  });

  it('a ring finger out alone is enough to rule it out', () => {
    expect(twoFingersOf(hand({ ...V, ring: 1.5 }))).toBe(false);
  });

  it('a half-bent finger is an unknown, never a guess', () => {
    expect(twoFingersOf(hand({ ...V, ring: 1.15 }))).toBeNull();
  });

  it('a certain « no » beats an unknown', () => {
    expect(twoFingersOf(hand({ ...V, ring: 1.15, pinky: 1.5 }))).toBe(false);
  });

  it('a missing joint is an unknown', () => {
    const lm = hand(V);
    lm[16] = { x: NaN, y: NaN, z: 0, visibility: 0 };
    expect(twoFingersOf(lm)).toBeNull();
  });
});

// ── Held or moved ───────────────────────────────────────────────────────────

const frame = (t: number, y: number, twoFingers: boolean | null): HandObservation => ({
  t, hands: [{ x: 0.5, y, confidence: 0.9, pinch: 0.2, twoFingers }],
});

function run(frames: HandObservation[]): { state: TwoFingerState; intents: TwoFingerIntent[] } {
  let state = initialTwoFingerState();
  const intents: TwoFingerIntent[] = [];
  for (const f of frames) {
    const r = stepTwoFinger(state, f, 0.5);
    state = r.state;
    intents.push(r.intent);
  }
  return { state, intents };
}
/** Just past the start distance (avoids a floating-point tie on the threshold). */
const PAST = SCROLL_START + 0.001;
const kinds = (xs: TwoFingerIntent[]) => xs.map(i => i.kind);

describe('held still, the V waits and opens nothing', () => {
  it('a still V sends nothing at all, however long it is held', () => {
    const frames = Array.from({ length: 60 }, (_, i) => frame(i * 50, 0.5, true));
    const { intents, state } = run(frames);
    expect(intents.every(i => i.kind === 'none')).toBe(true);
    // It still owns the hand while it waits.
    expect(state.anchorY).not.toBeNull();
  });

  it('a V raised, held a second, then moved still scrolls (the lost scroll of 2026-10-01)', () => {
    const frames = Array.from({ length: 21 }, (_, i) => frame(i * 50, 0.5, true));
    frames.push(frame(1100, 0.5 - PAST, true));
    expect(kinds(run(frames).intents)).toContain('scroll');
  });
});

describe('moved, the V scrolls', () => {
  it('turns into a scroll past the start distance, then follows the hand', () => {
    const { intents } = run([
      frame(0, 0.5, true),
      frame(50, 0.5 - PAST, true),
      frame(100, 0.5 - PAST - 0.02, true),
    ]);
    expect(intents[1]).toEqual({ kind: 'scroll', dy: expect.closeTo(PAST, 6) });
    expect(intents[2]).toEqual({ kind: 'scroll', dy: expect.closeTo(0.02, 6) });
  });

  it('starts at 2 % of the frame, not 4 %', () => {
    expect(SCROLL_START).toBe(0.02);
  });

  it('a hand going DOWN scrolls back up (negative)', () => {
    const { intents } = run([frame(0, 0.5, true), frame(50, 0.5 + PAST, true)]);
    expect(intents[1]).toMatchObject({ kind: 'scroll' });
    expect((intents[1] as { dy: number }).dy).toBeLessThan(0);
  });

  it('a pause in a scroll keeps the pose scrolling', () => {
    const frames = [frame(0, 0.5, true), frame(50, 0.5 - PAST, true)];
    for (let t = 100; t <= 2000; t += 50) frames.push(frame(t, 0.5 - PAST, true));
    frames.push(frame(2050, 0.5 - PAST - 0.02, true));
    expect(run(frames).intents.at(-1)).toMatchObject({ kind: 'scroll' });
  });
});

describe('an unknown frame is the tracker blinking, not a new pose', () => {
  it('a few unknown frames keep the pose', () => {
    const frames = [frame(0, 0.5, true)];
    for (let i = 1; i <= UNKNOWN_GRACE_FRAMES; i++) frames.push(frame(i * 50, 0.5, null));
    frames.push(frame(700, 0.5 - PAST, true));
    expect(kinds(run(frames).intents)).toContain('scroll');
  });

  it('too many end it', () => {
    const frames = [frame(0, 0.5, true)];
    for (let i = 1; i <= UNKNOWN_GRACE_FRAMES + 1; i++) frames.push(frame(i * 50, 0.5, null));
    expect(run(frames).state.anchorY).toBeNull();
  });

  it('an unknown never starts a pose', () => {
    expect(run([frame(0, 0.5, null), frame(700, 0.5, null)]).state.anchorY).toBeNull();
  });

  it('a hand below the confidence floor is no hand', () => {
    const weak: HandObservation = { t: 0, hands: [{ x: 0.5, y: 0.5, confidence: 0.1, pinch: 0.2, twoFingers: true }] };
    expect(stepTwoFinger(initialTwoFingerState(), weak, 0.5).state.anchorY).toBeNull();
  });
});

describe('the folded index and the dead zone', () => {
  it('a folded index rules the pose out even with the middle finger up', () => {
    expect(twoFingersOf(hand({ ...V, index: 0.9 }))).toBe(false);
  });

  it('a hand trembling under the dead zone scrolls nothing', () => {
    const frames = [frame(0, 0.5, true), frame(50, 0.5 - PAST, true)];
    let y = 0.5 - PAST;
    for (let t = 100; t <= 1000; t += 50) {
      y += (t / 50) % 2 === 0 ? SCROLL_DEADZONE / 2 : -SCROLL_DEADZONE / 2;
      frames.push(frame(t, y, true));
    }
    const scrolls = run(frames).intents.slice(2).filter(i => i.kind === 'scroll');
    expect(scrolls).toEqual([]);
  });

  it('slow travel under the dead zone per frame still adds up and scrolls', () => {
    const frames = [frame(0, 0.5, true), frame(50, 0.5 - PAST, true)];
    for (let i = 1; i <= 10; i++) frames.push(frame(50 + i * 50, 0.5 - PAST - i * (SCROLL_DEADZONE / 3), true));
    const total = run(frames).intents.slice(2).reduce((s, i) => s + (i.kind === 'scroll' ? i.dy : 0), 0);
    expect(total).toBeGreaterThan(SCROLL_DEADZONE);
  });
});

describe('the start distance (mutant X34)', () => {
  it('a V moving less than 2 % of the frame sends nothing, even past the dead zone', () => {
    const frames = [frame(0, 0.5, true)];
    for (let i = 1; i <= 4; i++) frames.push(frame(i * 50, 0.5 - i * 0.004, true));   // 1.6 % in all
    expect(kinds(run(frames).intents).every(k => k === 'none')).toBe(true);
  });
});

describe('the clutch: fold, come back, raise the V again (« un scroll long »)', () => {
  /** A scroll up, then the fingers folded while the hand comes back down. */
  const strokeThenFold = (foldMs: number): HandObservation[] => [
    frame(0, 0.6, true), frame(50, 0.55, true), frame(100, 0.5, true), frame(150, 0.45, true),
    frame(200, 0.5, false), frame(200 + foldMs / 2, 0.58, false), frame(200 + foldMs, 0.62, false),
  ];

  it('a V raised again soon after scrolls with its very first move, no start distance', () => {
    const frames = [...strokeThenFold(400), frame(650, 0.62, true), frame(700, 0.61, true)];
    const { intents } = run(frames);
    // The last frame moved 0.01, under SCROLL_START: only a resumed scroll sends it.
    expect(intents.at(-1)).toEqual({ kind: 'scroll', dy: expect.closeTo(0.01, 5) });
  });

  it('the fingers folding scroll nothing back while the hand returns', () => {
    const { intents } = run(strokeThenFold(400));
    expect(intents.slice(4).every(i => i.kind === 'none')).toBe(true);
  });

  it('after a pause past the clutch, a V waits for its start distance again', () => {
    const frames = [...strokeThenFold(SCROLL_CLUTCH_MS + 300), frame(SCROLL_CLUTCH_MS + 600, 0.62, true), frame(SCROLL_CLUTCH_MS + 650, 0.61, true)];
    expect(run(frames).intents.at(-1)).toEqual({ kind: 'none' });
  });

  it('says when the hand is clutched, and when it is not any more', () => {
    const { state } = run(strokeThenFold(400));
    expect(scrollClutched(state, 700)).toBe(true);
    expect(scrollClutched(state, 150 + SCROLL_CLUTCH_MS + 1)).toBe(false);
    expect(scrollClutched(initialTwoFingerState(), 0)).toBe(false);
  });
});

