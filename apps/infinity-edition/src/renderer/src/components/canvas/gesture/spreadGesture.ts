// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * spreadGesture — fingers spread wide, fast: the window in front goes full
 * screen (2026-10-01, Tony: « mettre une app ou un widget en plein écran en
 * écartant les doigts de la main »). The same move on a window already full
 * screen puts it back.
 *
 * Read on the hand's shape (shapeVector.ts): all four fingers out, and the
 * three gaps between neighbouring fingertips (over the palm) added up.
 *
 * 🚨 RELATIVE, not absolute (field report the same evening: « le plein écran
 * marche pas »). A first version asked « together » under a fixed sum and
 * « spread » over another: how wide fingers LOOK depends on how the hand is
 * turned to the camera, and fingers held together never read as together.
 * Now: the gaps grow to at least {@link SPREAD_RATIO} times their smallest
 * value of the last {@link SPREAD_WINDOW_MS}, and to at least
 * {@link SPREAD_MIN_WIDE}. An open hand that stays open never fires (no
 * growth), a fist that opens never fires (fingers not out until the end).
 *
 * Pure and deterministic: no DOM, no clock.
 *
 * @module components/canvas/gesture/spreadGesture
 */
import type { HandObservation } from './gestureIntent';
import { mostConfidentHand } from './poseHand';
import { FINGER_EXTENDED_RATIO } from './handObservation';

/**
 * How much the gaps must grow, against their smallest recent value. Lowered
 * from 1.7 (field report 2026-10-01: the gauge read « spread » and nothing
 * happened — fingers held together already read fairly wide on that hand,
 * so the growth never reached 1.7). The meter prints both numbers.
 */
export const SPREAD_RATIO = 1.38;
/** The gaps must end at least this wide (in palms): a tremble of fingers
 *  held tight can double a tiny gap without being a spread. */
export const SPREAD_MIN_WIDE = 0.9;
/** The growth must happen within this long. */
export const SPREAD_WINDOW_MS = 700;
/** Frames near the smallest gap before a growth counts: one frame is a blink. */
export const SPREAD_ARM_FRAMES = 2;
/**
 * Frames where the fingers cannot be read (blur mid-move, a finger hidden)
 * shorter than this keep the history (field report 2026-10-01, screenshot:
 * « il faut 2.00 » on a spread of 1.47 — the together frames had been
 * forgotten, the move was measured from the spread itself). A longer gap,
 * a real fold, starts over.
 */
export const SPREAD_UNREAD_GRACE_MS = 300;
/** After a spread, nothing for this long: one spread, one window. */
export const SPREAD_COOLDOWN_MS = 1200;

/** Kept for the meter: gaps under this read as « together » on screen. */
export const SPREAD_TOGETHER_HINT = 0.75;

export interface SpreadState {
  /** Recent readings, oldest first, all with the four fingers out. */
  samples: Array<{ t: number; gaps: number }>;
  quietUntil: number;
}

export type SpreadIntent = { kind: 'none' } | { kind: 'spread' };

export function initialSpreadState(): SpreadState {
  return { samples: [], quietUntil: 0 };
}

/** The three fingertip gaps added up, or null when the four fingers are not all out. */
export function fingerGaps(shape: readonly number[] | null | undefined): number | null {
  if (!shape || shape.length < 12) return null;
  for (let i = 0; i < 4; i++) {
    const ext = shape[i];
    if (ext === undefined || !Number.isFinite(ext) || ext < FINGER_EXTENDED_RATIO) return null;
  }
  const gaps = (shape[9] ?? NaN) + (shape[10] ?? NaN) + (shape[11] ?? NaN);
  return Number.isFinite(gaps) ? gaps : null;
}

/** Advance one frame. */
export function stepSpread(
  state: SpreadState,
  obs: HandObservation,
  minConfidence: number,
): { state: SpreadState; intent: SpreadIntent } {
  const gaps = fingerGaps(mostConfidentHand(obs, minConfidence)?.shape);
  // Fingers not all out (or unread): skipped. The history is only dropped
  // when the next readable frame comes after a long gap (below).
  if (gaps === null) return { state, intent: { kind: 'none' } };

  const last = state.samples[state.samples.length - 1];
  const kept = last && obs.t - last.t > SPREAD_UNREAD_GRACE_MS ? [] : state.samples;
  const recent = kept.filter(s => obs.t - s.t <= SPREAD_WINDOW_MS);
  if (recent.length > 0 && obs.t >= state.quietUntil) {
    const low = Math.min(...recent.map(s => s.gaps));
    // The low must have been held, not touched by one frame.
    const nearLow = recent.filter(s => s.gaps <= low * 1.15).length;
    if (nearLow >= SPREAD_ARM_FRAMES && gaps >= SPREAD_MIN_WIDE && gaps >= low * SPREAD_RATIO) {
      return { state: { samples: [], quietUntil: obs.t + SPREAD_COOLDOWN_MS }, intent: { kind: 'spread' } };
    }
  }
  const samples = [...recent, { t: obs.t, gaps }].slice(-30);
  return { state: { ...state, samples }, intent: { kind: 'none' } };
}
