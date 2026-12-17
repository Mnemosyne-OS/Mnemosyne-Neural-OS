// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * frameGate — how often the Neural Map's painters run.
 *
 * Both loops (the canvas painter in NeuralGraph, the WebGL renderer) asked the
 * same question in the same three lines: a map with the focus paints every
 * frame, one without it five times a second. One copy now, so the two cannot
 * drift apart.
 *
 * A map seen from across the board does not throttle: it stops (doc 59 §6.14).
 * That is the caller's guard, not a rate, because a loop that runs to do
 * nothing still wakes sixty times a second.
 */

/** How long an unfocused map waits between two frames, in ms. */
export const UNFOCUSED_FRAME_MS = 200;

/**
 * Whether a loop paints at `now`, having last painted at `last`.
 *
 * @param now - The frame's timestamp (requestAnimationFrame's argument)
 * @param last - When the loop last painted (0 before the first frame)
 * @param focused - Whether the map has the focus
 */
export function frameDue(now: number, last: number, focused: boolean): boolean {
  return focused || now - last >= UNFOCUSED_FRAME_MS;
}
