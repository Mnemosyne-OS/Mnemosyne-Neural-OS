// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * mouthWatch — hand-to-mouth CONTACTS read from the gesture camera, for the
 * cartridges that asked (doc 139 §5, the Ember cartridge).
 *
 * The host is the sensor, the cartridge is the judge. This module only says
 * "a hand stayed at the mouth from t for N ms". Whether three of those in
 * five minutes are a cigarette, a coffee or a thoughtful chin is the
 * cartridge's call, confirmed by the person.
 *
 * 🚨 It reads the frame BEFORE `observationFromResult` drops hands that
 * overlap the face (FACE_OVERLAP_DROP, handObservation.ts). That filter
 * exists because MediaPipe fits a hand onto a head; it also removes exactly
 * the hand this module looks for. The navigation gestures keep the filter.
 *
 * Cost: nothing at all while no cartridge listens (`feedMouthFrame` returns
 * on its first line). The camera itself runs only while the person turned it
 * on in Settings › Gestures; this module never opens it.
 *
 * Coordinates: raw MediaPipe, normalised 0..1, NOT mirrored, the same frame
 * as the face boxes. The distance is measured in face sizes (x by the face's
 * width, y by its height), so it holds near or far from the camera.
 *
 * @module components/canvas/gesture/mouthWatch
 */
import type { FaceBox } from './handObservation';

/** A point of a hand, as MediaPipe gives it. */
export interface HandPoint3 { x: number; y: number; z?: number }

/** Thumb tip, index and middle (tips, MCP, PIP): where a cigarette is held. */
const HOLDING_POINTS = [4, 5, 6, 8, 9, 10, 12] as const;
/** At the mouth: closest holding point within this many face sizes. */
export const NEAR_FACE_UNITS = 0.55;
/** A contact shorter than this is a hand passing by. */
export const MIN_CONTACT_MS = 600;
/** Longer than this is a chin resting on a hand, not a puff. */
export const MAX_CONTACT_MS = 8000;
/** Away for this long ends a contact (one missed frame does not). */
export const RELEASE_MS = 350;

/** The mouth: the detector's keypoint when it gave one, else an estimate. */
export function mouthOf(face: FaceBox): { x: number; y: number } {
  return face.mouth ?? { x: face.x + face.w / 2, y: face.y + face.h * 0.78 };
}

/** Distance from the mouth to the closest holding point, in face sizes. */
export function mouthDistance(hand: readonly HandPoint3[], face: FaceBox): number {
  if (!(face.w > 0 && face.h > 0)) return Infinity;
  const m = mouthOf(face);
  let best = Infinity;
  for (const i of HOLDING_POINTS) {
    const p = hand[i];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const d = Math.hypot((p.x - m.x) / face.w, (p.y - m.y) / face.h);
    if (d < best) best = d;
  }
  return best;
}

/** Any hand at any face's mouth in this frame. */
export function handAtMouth(hands: readonly (readonly HandPoint3[])[] | undefined, faces: readonly FaceBox[] | undefined): boolean {
  if (!hands?.length || !faces?.length) return false;
  for (const h of hands) for (const f of faces) if (mouthDistance(h, f) <= NEAR_FACE_UNITS) return true;
  return false;
}

export interface ContactState {
  /** Frame time the current contact began, or null when none. */
  since: number | null;
  /** Last frame time the hand was seen at the mouth. */
  lastNear: number;
}

export function initialContactState(): ContactState {
  return { since: null, lastNear: 0 };
}

/**
 * One frame. Returns the next state and, when a contact just ended and had
 * the length of a puff, its start (frame time) and duration.
 */
export function stepContact(s: ContactState, t: number, near: boolean): { state: ContactState; ended: { since: number; ms: number } | null } {
  if (near) return { state: { since: s.since ?? t, lastNear: t }, ended: null };
  if (s.since === null || t - s.lastNear < RELEASE_MS) return { state: s, ended: null };
  const ms = s.lastNear - s.since;
  const ended = ms >= MIN_CONTACT_MS && ms <= MAX_CONTACT_MS ? { since: s.since, ms } : null;
  return { state: initialContactState(), ended };
}

// ── Observers ──────────────────────────────────────────────────────────────

export interface MouthContact { at: number; ms: number }

const observers = new Map<string, (c: MouthContact) => void>();
let state = initialContactState();

/** Register a listener (one per cartridge window). Returns its removal. */
export function registerMouthObserver(id: string, cb: (c: MouthContact) => void): () => void {
  observers.set(id, cb);
  return () => {
    if (observers.get(id) === cb) observers.delete(id);
    if (observers.size === 0) state = initialContactState();
  };
}

export function mouthObserverCount(): number {
  return observers.size;
}

/**
 * Called by the engine once per camera frame, with the raw hands and this
 * frame's faces. `t` is the frame's performance.now() time.
 */
export function feedMouthFrame(t: number, hands: readonly (readonly HandPoint3[])[] | undefined, faces: readonly FaceBox[] | undefined): void {
  if (observers.size === 0) return;
  const step = stepContact(state, t, handAtMouth(hands, faces));
  state = step.state;
  if (!step.ended) return;
  // Frame time → wall clock: the cartridge logs real instants.
  const contact = { at: Math.round(Date.now() - (performance.now() - step.ended.since)), ms: Math.round(step.ended.ms) };
  for (const cb of [...observers.values()]) {
    try { cb(contact); } catch (err) { console.error('[MOUTH WATCH] an observer threw:', err); }
  }
}
