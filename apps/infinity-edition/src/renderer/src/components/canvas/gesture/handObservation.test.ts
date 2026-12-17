// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * handObservation.test.ts — the translator, exercised with fake MediaPipe
 * output. No camera, no WASM: a `HandLandmarkerResult`-shaped literal is
 * enough, which is the entire point of keeping this file's only dependency
 * on `@mediapipe/tasks-vision` a type-only one.
 */
import { describe, it, expect } from 'vitest';
import type { HandLandmarkerResult, NormalizedLandmark, Category } from '@mediapipe/tasks-vision';
import { observationFromResult, REFERENCE_HAND_SCALE, fistOf, faceOverlap, FACE_OVERLAP_DROP } from './handObservation';

const LM = (x: number, y: number): NormalizedLandmark => ({ x, y, z: 0, visibility: 1 });

/**
 * 21 landmarks, all at the wrist except the three this module reads plus the
 * middle knuckle — the palm reference the pinch is divided by.
 *
 * ⚠️ The knuckle defaults to exactly REFERENCE_HAND_SCALE below the wrist, so
 * a hand built with no explicit palm reads at the reference distance and its
 * pinch comes back as the RAW distance. That is what makes the expectations
 * below readable; a test that left the knuckle at the origin would be
 * measuring a hand whose palm spans most of the frame.
 */
function hand(
  wrist: [number, number],
  thumbTip: [number, number],
  indexTip: [number, number],
  palm: number = REFERENCE_HAND_SCALE,
): NormalizedLandmark[] {
  const lm = Array.from({ length: 21 }, () => LM(wrist[0], wrist[1]));
  lm[0] = LM(...wrist);
  lm[4] = LM(...thumbTip);
  lm[8] = LM(...indexTip);
  lm[9] = LM(wrist[0], wrist[1] + palm);   // middle-finger MCP
  return lm;
}

const handedness = (score: number): Category[] => [{ score, index: 0, categoryName: 'Right', displayName: 'Right' }];

function result(landmarks: NormalizedLandmark[][], handednesses: Category[][]): HandLandmarkerResult {
  return { landmarks, worldLandmarks: [], handedness: handednesses, handednesses };
}

describe('observationFromResult', () => {
  it('reports no hands when MediaPipe saw none', () => {
    const obs = observationFromResult(result([], []), 100);
    expect(obs).toEqual({ t: 100, hands: [] });
  });

  it('mirrors x so a hand moving to the user\'s right reads as x increasing', () => {
    // Raw camera frame: hand near the LEFT edge (x=0.2) is the user's RIGHT.
    const r = result([hand([0.2, 0.5], [0.2, 0.5], [0.2, 0.5])], [handedness(0.9)]);
    const obs = observationFromResult(r, 0);
    expect(obs.hands[0]?.x).toBeCloseTo(0.8);
    expect(obs.hands[0]?.y).toBeCloseTo(0.5);
  });

  it('reads confidence off the handedness score', () => {
    const r = result([hand([0.5, 0.5], [0.5, 0.5], [0.5, 0.5])], [handedness(0.73)]);
    expect(observationFromResult(r, 0).hands[0]?.confidence).toBeCloseTo(0.73);
  });

  it('defaults confidence to 0 when handedness is missing', () => {
    const r = result([hand([0.5, 0.5], [0.5, 0.5], [0.5, 0.5])], [[]]);
    expect(observationFromResult(r, 0).hands[0]?.confidence).toBe(0);
  });

  it('reports the pinch in reference units — the raw distance for a reference-sized hand', () => {
    const r = result([hand([0.5, 0.5], [0.40, 0.50], [0.46, 0.50])], [handedness(1)]);
    // hypot(0.06, 0) = 0.06, palm at the reference scale = no rescale.
    expect(observationFromResult(r, 0).hands[0]?.pinch).toBeCloseTo(0.06);
  });

  it('🚨 reads the SAME pinch for the same gesture twice as far from the camera', () => {
    // Half the apparent size: palm and fingertip gap both halve. The raw
    // distance halves with it — which is the bug (a resting hand further
    // back read as PINCHED) — but the reported pinch must not move.
    const near = result([hand([0.5, 0.5], [0.40, 0.50], [0.46, 0.50])], [handedness(1)]);
    const far = result(
      [hand([0.5, 0.5], [0.47, 0.50], [0.50, 0.50], REFERENCE_HAND_SCALE / 2)],
      [handedness(1)],
    );
    const nearHand = observationFromResult(near, 0).hands[0];
    const farHand = observationFromResult(far, 0).hands[0];
    expect(farHand?.rawPinch).toBeCloseTo(0.03);          // halved, as measured
    expect(nearHand?.rawPinch).toBeCloseTo(0.06);
    expect(farHand?.pinch).toBeCloseTo(nearHand?.pinch as number, 5);   // unchanged
  });

  it('carries the raw distance and the palm span for the screen to print', () => {
    const r = result([hand([0.5, 0.5], [0.40, 0.50], [0.46, 0.50], 0.2)], [handedness(1)]);
    const h = observationFromResult(r, 0).hands[0];
    expect(h?.rawPinch).toBeCloseTo(0.06);
    expect(h?.handScale).toBeCloseTo(0.2);
    expect(h?.pinch).toBeCloseTo((0.06 / 0.2) * REFERENCE_HAND_SCALE);
  });

  it('a hand tilted away from the camera keeps its pinch: the palm is read in 3D (« ça décroche »)', () => {
    const flat = hand([0.5, 0.5], [0.40, 0.50], [0.41, 0.50], 0.2);
    // Same hand tilted: the knuckle looks twice closer on the image, the
    // missing length is in depth.
    const tilted = hand([0.5, 0.5], [0.40, 0.50], [0.41, 0.50], 0.1);
    tilted[9] = { ...(tilted[9] as NormalizedLandmark), z: -Math.sqrt(0.2 ** 2 - 0.1 ** 2) };
    const a = observationFromResult(result([flat], [handedness(1)]), 0).hands[0];
    const b = observationFromResult(result([tilted], [handedness(1)]), 0).hands[0];
    expect(b?.handScale).toBeCloseTo(0.2, 6);
    expect(b?.pinch).toBeCloseTo(a?.pinch as number, 6);
  });

  it('🎭 reports pinch as null when the palm cannot be measured, never the raw distance', () => {
    const lm = hand([0.5, 0.5], [0.40, 0.50], [0.46, 0.50]);
    lm[9] = LM(NaN, NaN);
    const h = observationFromResult(result([lm], [handedness(1)]), 0).hands[0];
    expect(h?.pinch).toBeNull();
    expect(h?.rawPinch).toBeCloseTo(0.06);   // still reported, still diagnostic
  });

  it('🎭 reports pinch as null for a palm collapsed to a point', () => {
    const lm = hand([0.5, 0.5], [0.40, 0.50], [0.46, 0.50], 0);
    expect(observationFromResult(result([lm], [handedness(1)]), 0).hands[0]?.pinch).toBeNull();
  });

  it('collects no landmarks unless asked', () => {
    const r = result([hand([0.5, 0.5], [0.40, 0.50], [0.46, 0.50])], [handedness(1)]);
    expect(observationFromResult(r, 0).hands[0]?.landmarks).toBeUndefined();
  });

  it('mirrors every landmark the same way the wrist is mirrored, when asked', () => {
    const r = result([hand([0.2, 0.5], [0.30, 0.50], [0.36, 0.50])], [handedness(1)]);
    const h = observationFromResult(r, 0, { withLandmarks: true }).hands[0];
    expect(h?.landmarks).toHaveLength(21);
    expect(h?.landmarks?.[0]?.x).toBeCloseTo(0.8);   // same as h.x
    expect(h?.landmarks?.[0]?.x).toBeCloseTo(h?.x as number);
    expect(h?.landmarks?.[4]?.x).toBeCloseTo(0.7);
    expect(h?.landmarks?.[8]?.y).toBeCloseTo(0.5);
  });

  it('reports pinch as null when a fingertip is non-finite (occluded)', () => {
    const lm = hand([0.5, 0.5], [0.5, 0.5], [0.5, 0.5]);
    lm[4] = LM(NaN, NaN);
    const r = result([lm], [handedness(0.9)]);
    expect(observationFromResult(r, 0).hands[0]?.pinch).toBeNull();
  });

  it('drops a hand whose wrist is non-finite rather than reporting a fabricated position', () => {
    const lm = hand([0.5, 0.5], [0.5, 0.5], [0.5, 0.5]);
    lm[0] = LM(NaN, 0.5);
    const r = result([lm], [handedness(0.9)]);
    expect(observationFromResult(r, 0).hands).toEqual([]);
  });

  it('translates every hand MediaPipe reports, in order', () => {
    const r = result(
      [hand([0.1, 0.1], [0.1, 0.1], [0.1, 0.1]), hand([0.9, 0.9], [0.9, 0.9], [0.9, 0.9])],
      [handedness(0.9), handedness(0.8)],
    );
    const obs = observationFromResult(r, 42);
    expect(obs.hands).toHaveLength(2);
    expect(obs.hands[0]?.x).toBeCloseTo(0.9);
    expect(obs.hands[1]?.x).toBeCloseTo(0.1);
    expect(obs.t).toBe(42);
  });
});

describe('the thumb-to-middle distance the snap reads (2026-10-01, mutant X43)', () => {
  it('is the same for the same gesture twice as far from the camera', () => {
    const near = hand([0.5, 0.5], [0.40, 0.50], [0.30, 0.50]);
    near[12] = LM(0.44, 0.50);                                   // 0.04 from the thumb
    const far = hand([0.5, 0.5], [0.45, 0.50], [0.40, 0.50], REFERENCE_HAND_SCALE / 2);
    far[12] = LM(0.47, 0.50);                                    // 0.02: half, as measured
    const n = observationFromResult(result([near], [handedness(1)]), 0).hands[0];
    const f = observationFromResult(result([far], [handedness(1)]), 0).hands[0];
    expect(n?.middlePinch).toBeCloseTo(0.04, 5);
    expect(f?.middlePinch).toBeCloseTo(n?.middlePinch as number, 5);
  });

  it('is null when the palm cannot be measured, never the raw distance', () => {
    const lm = hand([0.5, 0.5], [0.40, 0.50], [0.30, 0.50], 0);
    lm[12] = LM(0.44, 0.50);
    expect(observationFromResult(result([lm], [handedness(1)]), 0).hands[0]?.middlePinch).toBeNull();
  });
});

describe('fistOf (2026-10-01, the close gesture)', () => {
  const lm = (folded: boolean[]) => {
    const pts = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 }));
    pts[0] = { x: 0.5, y: 0.7, z: 0, visibility: 1 };
    [[6, 8], [10, 12], [14, 16], [18, 20]].forEach(([pip, tip], i) => {
      pts[pip!] = { x: 0.5, y: 0.55, z: 0, visibility: 1 };
      pts[tip!] = { x: 0.5, y: folded[i] ? 0.58 : 0.4, z: 0, visibility: 1 };
    });
    return pts;
  };
  it('all four fingers folded is a fist', () => {
    expect(fistOf(lm([true, true, true, true]))).toBe(true);
  });
  it('one finger out is not', () => {
    expect(fistOf(lm([true, true, true, false]))).toBe(false);
  });
  it('a finger the tracker cannot tell is an unknown, unless another rules it out', () => {
    const pts = lm([true, true, true, true]);
    pts[16] = { x: 0.5, y: 0.53, z: 0, visibility: 1 };   // ring between the thresholds (ratio 1.13)
    expect(fistOf(pts)).toBeNull();
    const out = lm([false, true, true, true]);
    out[16] = { x: 0.5, y: 0.53, z: 0, visibility: 1 };
    expect(fistOf(out)).toBe(false);
  });
});


describe('a hand fitted onto a face (field report 2026-10-02)', () => {
  // A hand whose landmark box spans x 0.4..0.6, y 0.3..0.5.
  const onFace = hand([0.4, 0.3], [0.6, 0.5], [0.5, 0.4], 0.1);
  const elsewhere = hand([0.8, 0.7], [0.9, 0.8], [0.85, 0.75], 0.05);
  const face = { x: 0.35, y: 0.25, w: 0.3, h: 0.3 };

  it('drops a hand lying inside a face box and keeps the one beside it', () => {
    const r = result([onFace, elsewhere], [handedness(0.95), handedness(0.95)]);
    const obs = observationFromResult(r, 0, { faces: [face] });
    expect(obs.hands).toHaveLength(1);
    expect(obs.hands[0]?.x).toBeCloseTo(1 - 0.8);
  });

  it('keeps every hand when no face detector ran (faces absent)', () => {
    const r = result([onFace, elsewhere], [handedness(0.95), handedness(0.95)]);
    expect(observationFromResult(r, 0).hands).toHaveLength(2);
    expect(observationFromResult(r, 0, { faces: [] }).hands).toHaveLength(2);
  });

  it('keeps a hand that only grazes the face box', () => {
    // Hand box x 0.4..0.6; a face covering only x 0.55..0.9 overlaps a quarter of it.
    const graze = { x: 0.55, y: 0.25, w: 0.35, h: 0.3 };
    expect(faceOverlap(onFace, graze)).toBeCloseTo(0.25);
    expect(faceOverlap(onFace, graze)).toBeLessThan(FACE_OVERLAP_DROP);
    const r = result([onFace], [handedness(0.95)]);
    expect(observationFromResult(r, 0, { faces: [graze] }).hands).toHaveLength(1);
  });
});

describe('the second hand behind a phantom face track (field report 2026-10-03)', () => {
  const onFace = hand([0.4, 0.3], [0.6, 0.5], [0.5, 0.4], 0.1);
  const left = hand([0.1, 0.7], [0.2, 0.8], [0.15, 0.75], 0.05);
  const right = hand([0.8, 0.7], [0.9, 0.8], [0.85, 0.75], 0.05);
  const face = { x: 0.35, y: 0.25, w: 0.3, h: 0.3 };

  it('keeps BOTH real hands when the third track is the face', () => {
    const r = result([onFace, left, right], [handedness(0.95), handedness(0.9), handedness(0.6)]);
    const obs = observationFromResult(r, 0, { faces: [face] });
    expect(obs.hands.map(h => h.x)).toEqual([expect.closeTo(1 - 0.1), expect.closeTo(1 - 0.8)]);
    expect(obs.droppedByFace).toBe(1);
  });

  it('keeps the two most confident when three real hands come back, in tracker order', () => {
    const r = result([left, onFace, right], [handedness(0.5), handedness(0.9), handedness(0.8)]);
    const obs = observationFromResult(r, 0);
    expect(obs.hands.map(h => h.confidence)).toEqual([0.9, 0.8]);
  });

  it('counts nothing when no face detector ran: droppedByFace is absent, never 0', () => {
    const r = result([left], [handedness(0.9)]);
    expect('droppedByFace' in observationFromResult(r, 0)).toBe(false);
    expect(observationFromResult(r, 0, { faces: [] }).droppedByFace).toBe(0);
  });
});
