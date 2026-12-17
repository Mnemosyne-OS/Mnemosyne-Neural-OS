// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * handDepth — how much closer to the camera a holding hand came, frame to
 * frame (Tony, 2026-10-01: « ajoute la profondeur, pour récupérer l'axe z »).
 *
 * Read on the palm's span (handObservation.ts `handScale`, in 3D so a hand
 * that only turns does not read as coming closer): a palm that grows on the
 * image is a hand coming toward the camera. The span is noisy frame to frame,
 * so it is smoothed, and a change under {@link DEPTH_DEADBAND} is held back
 * until it adds up to one.
 *
 * Pure and deterministic: no DOM, no clock.
 *
 * @module components/canvas/gesture/handDepth
 */

/** Weight of a new reading in the smoothed span. */
export const DEPTH_SMOOTHING = 0.35;
/** A change of the smoothed span under this (log ratio) is noise, kept for later. */
export const DEPTH_DEADBAND = 0.004;
/** How much the view moves for the hand's move: the span's ratio to this power. */
export const DEPTH_GAIN = 2.5;

export interface HandDepthState {
  /** The smoothed span the last emitted factor was measured from. */
  anchor: number | null;
  /** The smoothed span now. */
  smoothed: number | null;
}

export function initialHandDepthState(): HandDepthState {
  return { anchor: null, smoothed: null };
}

/**
 * Advance one frame. `factor` > 1 = the hand came closer (the view should
 * come closer too), null = nothing to apply this frame. An unreadable span
 * keeps the state and applies nothing.
 */
export function stepHandDepth(
  state: HandDepthState,
  scale: number | null | undefined,
): { state: HandDepthState; factor: number | null } {
  if (typeof scale !== 'number' || !Number.isFinite(scale) || scale <= 0) return { state, factor: null };
  if (state.smoothed === null || state.anchor === null) {
    return { state: { anchor: scale, smoothed: scale }, factor: null };
  }
  const smoothed = state.smoothed + (scale - state.smoothed) * DEPTH_SMOOTHING;
  const change = Math.log(smoothed / state.anchor);
  if (Math.abs(change) < DEPTH_DEADBAND) return { state: { anchor: state.anchor, smoothed }, factor: null };
  return { state: { anchor: smoothed, smoothed }, factor: Math.exp(change * DEPTH_GAIN) };
}
