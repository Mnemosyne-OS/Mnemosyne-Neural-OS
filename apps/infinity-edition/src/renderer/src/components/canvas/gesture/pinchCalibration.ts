// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * pinchCalibration — turning two samples of a human's OWN pinch ("closed",
 * "open") into the two thresholds `gestureIntent.ts` actually steps
 * against. The other half of "apprentissage" (doc 106 §15, §18): §17
 * let a human choose WHICH pose triggers an action, this lets them correct
 * the ONE number every pose in this channel secretly depends on — how far
 * apart a thumb and index finger read as "pinched", which varies with hand
 * size and how far from the camera someone naturally sits.
 *
 * @module components/canvas/gesture/pinchCalibration
 */

/** The middle value of a sample set — robust to one stray frame in a
 *  capture window, unlike a mean. Sorts a COPY; never mutates the input. */
export function median(samples: readonly number[]): number | null {
  if (samples.length === 0) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2 : (sorted[mid] as number);
}

export interface PinchThresholds {
  pinchClose: number;
  pinchOpen: number;
  /** 🚨 Stamped, never inferred: these numbers are in the DEPTH-INVARIANT
   *  pinch's units (doc 106 §24.1), and the same two numbers taken against
   *  the older raw thumb-to-index distance would mean something else.
   *  `normaliseCalibration` drops an unmarked pair rather than guess. */
  space: 'palm';
}

/**
 * @param closedSample - Median pinch distance measured while the human held
 *   thumb and index together.
 * @param openSample - Median pinch distance measured while they held the
 *   hand open.
 * @returns The two thresholds, with the SAME hysteresis gap gestureIntent's
 *   own default carries (open strictly above close, never touching — a
 *   single shared threshold is what makes a pinch flicker at the boundary,
 *   the exact failure gestureIntent.ts's own docstring names) — or null when
 *   the samples cannot mean what they are supposed to (open not actually
 *   wider than closed: a human who did not follow the two steps, or a
 *   camera reading noise as signal). A refusal here is the honest answer;
 *   fabricating thresholds from an inverted pair would silently make every
 *   gesture in the app worse than the defaults it replaced.
 */
export function deriveThresholds(closedSample: number, openSample: number): PinchThresholds | null {
  if (!Number.isFinite(closedSample) || !Number.isFinite(openSample)) return null;
  if (closedSample < 0 || openSample < 0) return null;
  const span = openSample - closedSample;
  // A real pinch/open pair spans a meaningfully wide range — a span this
  // thin means the two samples were not actually different gestures.
  if (span < 0.01) return null;
  return {
    pinchClose: closedSample + span * 0.25,
    pinchOpen: closedSample + span * 0.55,
    space: 'palm',
  };
}
