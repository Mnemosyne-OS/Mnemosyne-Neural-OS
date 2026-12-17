// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * brainSpin — the brain turning on its own axis, inside its scene (doc 192 §3):
 * fast at first like a gyro, slowing to a rest that keeps turning gently.
 * Added to the heading the frame shows, never to the frame itself (Tony, 29/10:
 * tilting the canvas turned the scene's dark ground, not the brain).
 *
 * Pure: the backdrop's frame loop asks for the offset at its own clock.
 *
 * @module components/canvas/brain/brainSpin
 */

export interface BrainSpin {
  /** Whole turns made while slowing down: whole, so the spin ends facing the person. */
  turns: number;
  /** How long the slowing down lasts. */
  seconds: number;
  /** The gentle turn kept afterwards, in radians per second (0 = rest facing the person). */
  idle: number;
}

/** The gyro of the onboarding's arrival. */
export const ARRIVAL_SPIN: BrainSpin = { turns: 4, seconds: 3.6, idle: 0.18 };

/** How far the brain has turned at `t` seconds: yaw added to its heading, and a tilt that settles. */
export function spinOffset(spin: BrainSpin, t: number): { ry: number; rx: number } {
  const time = Math.max(0, t);
  const p = spin.seconds > 0 ? Math.min(1, time / spin.seconds) : 1;
  const left = 1 - p;
  // Ease-out cubic: the speed is highest at the start and falls to zero at `seconds`.
  const slowing = spin.turns * 2 * Math.PI * (1 - left * left * left);
  const resting = spin.idle * Math.max(0, time - spin.seconds);
  // A gyro leans while it spins fast, and straightens as it slows.
  return { ry: slowing + resting, rx: 0.35 * left * left };
}
