// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * handObservation — the missing piece doc 106 §7 named: MediaPipe landmarks
 * turned into {@link HandObservation}. Everything upstream of this file
 * (gestureIntent's state machine, canvasPan's nudge channel) was written and
 * tested before a camera ever ran; this is the one place that actually reads
 * a tracker's output, and it does nothing but translate. No decision lives
 * here — see gestureIntent.ts for why that split matters.
 *
 * Kept free of the `@mediapipe/tasks-vision` VALUE import (type-only), so this
 * module costs nothing to reach statically — the actual library is loaded by
 * gestureEngine.ts through a dynamic `import()`, the moment a human turns the
 * camera on and not one frame before.
 *
 * @module components/canvas/gesture/handObservation
 */
import type { HandLandmarkerResult, Category, NormalizedLandmark } from '@mediapipe/tasks-vision';
import type { HandObservation, HandSample, HandPoint } from './gestureIntent';
import { shapeOf } from './shapeVector';

/** Standard 21-point hand landmark indices this module reads by name. */
const WRIST = 0;
const THUMB_TIP = 4;
const INDEX_FINGER_TIP = 8;
const MIDDLE_FINGER_TIP = 12;
/** Middle-finger MCP — the knuckle. Wrist→here is the PALM, a rigid bone
 *  span that does not change when the fingers move, which is the whole
 *  reason it is the scale reference (see {@link REFERENCE_HAND_SCALE}). */
const MIDDLE_FINGER_MCP = 9;

/** PIP joint and tip of the four long fingers, in landmark order. */
const FINGERS = {
  index: { pip: 6, tip: 8 },
  middle: { pip: 10, tip: 12 },
  ring: { pip: 14, tip: 16 },
  pinky: { pip: 18, tip: 20 },
} as const;

/**
 * A finger is EXTENDED when its tip is clearly further from the wrist than
 * its middle joint, FOLDED when it is not. A ratio of two distances on the
 * same hand: it does not move with the distance to the camera, nor with the
 * hand turning in the image plane. Between the two thresholds is « could not
 * tell », never a guess.
 *
 * 🎭 Reasoned, not measured, like every constant of this channel (§9): a
 * straight finger puts its tip about 1.4 to 1.6 times as far from the wrist
 * as its PIP joint, a curled one about 0.8 to 1.0. The test screen is where a
 * human sees whether these hold for their hand.
 */
export const FINGER_EXTENDED_RATIO = 1.25;
export const FINGER_FOLDED_RATIO = 1.05;

type FingerState = 'extended' | 'folded' | null;

function fingerState(landmarks: NormalizedLandmark[], wrist: NormalizedLandmark, pip: number, tip: number): FingerState {
  const p = landmarks[pip];
  const t = landmarks[tip];
  if (!finite(p) || !finite(t)) return null;
  const toPip = Math.hypot(p.x - wrist.x, p.y - wrist.y);
  if (toPip < MIN_HAND_SCALE) return null;
  const ratio = Math.hypot(t.x - wrist.x, t.y - wrist.y) / toPip;
  if (ratio >= FINGER_EXTENDED_RATIO) return 'extended';
  if (ratio <= FINGER_FOLDED_RATIO) return 'folded';
  return null;
}

/**
 * The « two fingers » pose: index and middle extended, ring and pinky folded.
 * Any finger that cannot be told makes the answer `null` unless another
 * finger already rules the pose out — a certain « no » beats an unknown.
 */
export function twoFingersOf(landmarks: NormalizedLandmark[]): boolean | null {
  const wrist = landmarks[WRIST];
  if (!finite(wrist)) return null;
  const index = fingerState(landmarks, wrist, FINGERS.index.pip, FINGERS.index.tip);
  const middle = fingerState(landmarks, wrist, FINGERS.middle.pip, FINGERS.middle.tip);
  const ring = fingerState(landmarks, wrist, FINGERS.ring.pip, FINGERS.ring.tip);
  const pinky = fingerState(landmarks, wrist, FINGERS.pinky.pip, FINGERS.pinky.tip);
  if (index === 'folded' || middle === 'folded' || ring === 'extended' || pinky === 'extended') return false;
  if (index === null || middle === null || ring === null || pinky === null) return null;
  return true;
}

/**
 * The « three fingers » pose: index, middle and ring extended, pinky folded.
 * The thumb is not read (people tuck it or not). It opens the app pad, and
 * it is a pose of its own so the V can stay a scroll (field report
 * 2026-10-01: one pose for both, told apart by a timer, lost the scroll).
 *
 * 🚨 The ring finger is what separates it from the V (ring folded there),
 * and the pinky from an open hand (pinky extended there). A certain « no »
 * on any finger beats an unknown on another, same rule as the V.
 */
export function threeFingersOf(landmarks: NormalizedLandmark[]): boolean | null {
  const wrist = landmarks[WRIST];
  if (!finite(wrist)) return null;
  const index = fingerState(landmarks, wrist, FINGERS.index.pip, FINGERS.index.tip);
  const middle = fingerState(landmarks, wrist, FINGERS.middle.pip, FINGERS.middle.tip);
  const ring = fingerState(landmarks, wrist, FINGERS.ring.pip, FINGERS.ring.tip);
  const pinky = fingerState(landmarks, wrist, FINGERS.pinky.pip, FINGERS.pinky.tip);
  if (index === 'folded' || middle === 'folded' || ring === 'folded' || pinky === 'extended') return false;
  if (index === null || middle === null || ring === null || pinky === null) return null;
  return true;
}

/**
 * The closed fist: index, middle, ring and pinky all folded. Held still, it
 * closes the window in front (fistGesture.ts, 2026-10-01: the finger snap
 * was never seen by the camera). The thumb is not read: people tuck it in
 * or lay it across. A certain « no » on any finger beats an unknown.
 */
export function fistOf(landmarks: NormalizedLandmark[]): boolean | null {
  const wrist = landmarks[WRIST];
  if (!finite(wrist)) return null;
  const fingers = [FINGERS.index, FINGERS.middle, FINGERS.ring, FINGERS.pinky]
    .map(f => fingerState(landmarks, wrist, f.pip, f.tip));
  if (fingers.some(f => f === 'extended')) return false;
  if (fingers.some(f => f === null)) return null;
  return true;
}

/**
 * 🚨 THE PINCH USED TO SHRINK WHEN YOU LEANED BACK.
 *
 * MediaPipe reports normalised IMAGE coordinates, so every distance it
 * hands back is measured in fractions of the frame — and a hand twice as
 * far from the camera fills half as much frame. The raw thumb-to-index
 * distance therefore halves too, for a hand doing exactly the same thing.
 * Read against a FIXED threshold (`pinchClose`), that meant an open hand
 * sitting a little further back registered as permanently PINCHED: the
 * second hand resting in frame read as closed, the two-hand cluster took
 * the frame, and a pan turned into a zoom — the field report this constant
 * exists to answer.
 *
 * The fix is to divide by something that scales the SAME way with distance
 * and does not change with what the fingers are doing: the palm, wrist to
 * middle knuckle. `pinch` below is that ratio, rescaled by this reference so
 * it lands back in the units `DEFAULT_GESTURE_CONFIG` and every
 * `gestures.json` calibration already speak — thresholds and saved
 * measurements keep their meaning, they just stop drifting with distance.
 *
 * 🎭 REASONED, NOT MEASURED, exactly like every other constant in this
 * channel (doc 106 §9 makes the same admission about SMOOTH_RATE): an adult
 * palm is ~9.5 cm, and a webcam at desk distance sees roughly 70 cm across,
 * which puts the palm near 0.14 of the frame horizontally and near 0.18
 * vertically on a 4:3 sensor. 0.16 is the middle of that, and it is a guess
 * about a typical desk, not a reading from anyone's camera.
 *
 * Which is why `handScale` travels on every {@link HandSample} and the test
 * screen prints it: the number that would correct this constant is on
 * screen, measured, the moment a human opens Settings → Gestures. A personal
 * calibration (doc 106 §20) removes the guess entirely for that human.
 */
export const REFERENCE_HAND_SCALE = 0.16;

/** Below this the palm span is not a measurement — a hand collapsed to a
 *  point is the tracker failing, and dividing by it would manufacture an
 *  enormous pinch out of nothing. */
const MIN_HAND_SCALE = 1e-4;

function finite(p: NormalizedLandmark | undefined): p is NormalizedLandmark {
  return !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
}

/** A landmark's depth, or 0 when the tracker gave none. */
function depth(p: NormalizedLandmark): number {
  return typeof p.z === 'number' && Number.isFinite(p.z) ? p.z : 0;
}

/**
 * One hand, as MediaPipe reports it, translated to one {@link HandSample}.
 *
 * 🚨 x is MIRRORED here, once, so nothing downstream has to guess. A raw
 * getUserMedia frame is a security-camera view, not a mirror: a hand moving to
 * the user's own right moves LEFT in the unmirrored image (x decreasing).
 * gestureIntent's contract requires the opposite — "moving the hand right
 * moves the intent right" — so `1 - landmark.x` is applied here, at the one
 * point in the pipeline that knows the frame was never mirrored for display.
 *
 * 🎭 Confidence is the handedness classifier's own score. The JS API does not
 * expose a separate "hand presence" score at this level — handedness is the
 * only per-hand confidence MediaPipe hands back — so this is what `minConfidence`
 * is measured against. Not perfect, but it is a real number the model
 * computed, never a fabricated one.
 *
 * Pinch is the thumb-to-index distance divided by the palm span and rescaled
 * to {@link REFERENCE_HAND_SCALE} — depth-invariant, in the same units the
 * thresholds have always used. A palm the tracker could not measure makes the
 * pinch `null` (UNKNOWN), never the raw distance quietly substituted: a
 * number in the wrong units is worse than no number, because everything
 * downstream would act on it.
 *
 * Returns null when the landmarks this needs are missing — a partial detection
 * is not a hand this module can report on.
 */
function toHandSample(
  landmarks: NormalizedLandmark[],
  handedness: Category[] | undefined,
  withLandmarks: boolean,
): HandSample | null {
  const wrist = landmarks[WRIST];
  if (!finite(wrist)) return null;

  const thumb = landmarks[THUMB_TIP];
  const index = landmarks[INDEX_FINGER_TIP];
  const knuckle = landmarks[MIDDLE_FINGER_MCP];

  const confidence = handedness?.[0]?.score;

  // 🚨 The palm in 3D, depth included (field report 2026-10-01: « le
  // changement d'angle de la main fait décrocher »). A hand tilted toward or
  // away from the camera shortens wrist-to-knuckle on the image, so the
  // pinch divided by it grew past « open » with the fingers still closed,
  // and the grab let go mid-move. MediaPipe's z is on roughly the same scale
  // as x; a missing z counts as flat, which is the old 2D reading.
  const handScale = finite(knuckle)
    ? Math.hypot(knuckle.x - wrist.x, knuckle.y - wrist.y, depth(knuckle) - depth(wrist))
    : null;
  const rawPinch = finite(thumb) && finite(index)
    ? Math.hypot(thumb.x - index.x, thumb.y - index.y)
    : null;
  // 🎭 Either half missing — or a palm too small to divide by — is an
  // UNKNOWN. gestureIntent's own rule: an unknown never starts a grab and
  // never ends one, so it is the only safe answer here.
  const pinch = rawPinch !== null && handScale !== null && handScale >= MIN_HAND_SCALE
    ? (rawPinch / handScale) * REFERENCE_HAND_SCALE
    : null;
  // Thumb to MIDDLE fingertip, same units as `pinch`, printed by the test
  // screen. Same unknown rule.
  const middle = landmarks[MIDDLE_FINGER_TIP];
  const middlePinch = finite(thumb) && finite(middle) && handScale !== null && handScale >= MIN_HAND_SCALE
    ? (Math.hypot(thumb.x - middle.x, thumb.y - middle.y) / handScale) * REFERENCE_HAND_SCALE
    : null;

  return {
    x: 1 - wrist.x,
    y: wrist.y,
    confidence: typeof confidence === 'number' && Number.isFinite(confidence) ? confidence : 0,
    pinch,
    rawPinch,
    handScale,
    twoFingers: twoFingersOf(landmarks),
    threeFingers: threeFingersOf(landmarks),
    fist: fistOf(landmarks),
    tip: finite(index) ? { x: 1 - index.x, y: index.y } : null,
    middlePinch,
    shape: shapeOf(landmarks),
    ...(withLandmarks ? { landmarks: mirrorLandmarks(landmarks) } : {}),
  };
}

/** The whole skeleton, mirrored the same way the wrist is, for the surfaces
 *  that DRAW a hand (the immersive tutorial's overlay). Computed only when
 *  someone is watching — see `withLandmarks`. */
function mirrorLandmarks(landmarks: NormalizedLandmark[]): HandPoint[] {
  const out: HandPoint[] = [];
  for (const p of landmarks) {
    // A non-finite point is dropped rather than drawn at a fabricated
    // coordinate — the same refusal `toHandSample` makes for the wrist.
    out.push(finite(p) ? { x: 1 - p.x, y: p.y } : { x: NaN, y: NaN });
  }
  return out;
}

/** A face the face detector found, in the tracker's own normalised image
 *  coordinates (0..1, NOT mirrored — the same frame the landmarks are in). */
export interface FaceBox {
  x: number;
  y: number;
  w: number;
  h: number;
  /** The detector's mouth-centre keypoint, same frame and units, when it gave
   *  one. Read by mouthWatch.ts only; the overlap filter ignores it. */
  mouth?: { x: number; y: number };
}

/**
 * 🚨 THE HEAD READ AS A HAND (field report 2026-10-02, twice: raising the
 * tracker's own confidence floors did not stop it). MediaPipe's hand model
 * fits a hand skeleton onto a face with a high score, so no threshold on its
 * own numbers can tell the two apart. A second model that only knows faces
 * can: a « hand » whose box lies mostly inside a face box is dropped.
 *
 * ⚖️ The price, accepted: a REAL hand held in front of the face is dropped
 * too. Gesturing over one's own face is rare; a phantom hand on every head
 * movement was the whole channel being unusable.
 */
export const FACE_OVERLAP_DROP = 0.5;

/** Hands one observation carries at most: the channel is a two-hand one. */
export const MAX_OBSERVED_HANDS = 2;

/** Share of the hand's landmark box that falls inside the face box (0..1). */
export function faceOverlap(landmarks: NormalizedLandmark[], face: FaceBox): number {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of landmarks) {
    if (!finite(p)) continue;
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const area = (maxX - minX) * (maxY - minY);
  if (!(area > 0)) return 0;
  const ix = Math.min(maxX, face.x + face.w) - Math.max(minX, face.x);
  const iy = Math.min(maxY, face.y + face.h) - Math.max(minY, face.y);
  if (ix <= 0 || iy <= 0) return 0;
  return (ix * iy) / area;
}

export interface ObservationOptions {
  /**
   * Faces found this frame. A hand mostly inside one is dropped (see
   * {@link FACE_OVERLAP_DROP}). Absent = no face detector ran (it failed to
   * load, or has not yet): every hand is kept, the behaviour before it existed.
   */
  faces?: FaceBox[];
  /**
   * Carry the full 21-point skeleton on each sample. OFF by default: the
   * gesture machines read four landmarks, and building 42 points per frame
   * for nobody would be work the detector loop pays for at camera rate.
   * `gestureEngine` turns it on exactly while a view that draws hands is
   * mounted.
   */
  withLandmarks?: boolean;
}

/**
 * One analysed video frame → one {@link HandObservation}.
 *
 * @param result - What `HandLandmarker.detectForVideo` returned this frame.
 * @param t - Monotonic ms (`performance.now()` at the call site, not read here
 *   — a pure function does not own the clock).
 */
export function observationFromResult(
  result: HandLandmarkerResult,
  t: number,
  opts: ObservationOptions = {},
): HandObservation {
  const hands: HandSample[] = [];
  let droppedByFace = 0;
  const perHand = result.landmarks ?? [];
  for (let i = 0; i < perHand.length; i++) {
    const landmarks = perHand[i];
    if (!landmarks) continue;
    if (opts.faces?.some(f => faceOverlap(landmarks, f) >= FACE_OVERLAP_DROP)) { droppedByFace++; continue; }
    const sample = toHandSample(
      landmarks,
      result.handedness?.[i] ?? result.handednesses?.[i],
      opts.withLandmarks === true,
    );
    if (sample) hands.push(sample);
  }
  // The tracker holds one slot more than the channel reads (TRACKER_MAX_HANDS
  // in gestureEngine.ts, the slot a phantom face may take). Two hands is the
  // channel: the two most confident are kept, in the tracker's order.
  const kept = hands.length > MAX_OBSERVED_HANDS
    ? hands
      .map((h, i) => ({ h, i }))
      .sort((a, b) => b.h.confidence - a.h.confidence)
      .slice(0, MAX_OBSERVED_HANDS)
      .sort((a, b) => a.i - b.i)
      .map(x => x.h)
    : hands;
  return opts.faces ? { t, hands: kept, droppedByFace } : { t, hands: kept };
}
