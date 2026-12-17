// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * padReveal — where the Pad must scroll to show a vault, and whether that
 * scroll will actually move anything.
 *
 * The rule, in one place because it is a rule and not a detail: point at the
 * vault by MOVING to it. Scrolling is the cue — a pad that visibly travels to a
 * tile has already said "here". Only when the tile is on screen already, and the
 * pad therefore stays perfectly still, does the tile need to blink instead.
 * Doing both would be noise; doing neither is the current defect (you create a
 * vault and then hunt for it among 27 tiles).
 *
 * Kept out of the widget so the decision can be tested without a layout engine —
 * jsdom reports every box as 0×0, which would make every case look like "nothing
 * moved".
 *
 * @module components/widgets/vault/padReveal
 */

/** Geometry the plan needs — a DOMRect-shaped subset, so tests can hand-write it. */
export interface RevealBox {
  top: number;
  height: number;
}

export interface RevealInput {
  /** The tile, in viewport coordinates. */
  tile: RevealBox;
  /** The scrolling body, in viewport coordinates. */
  body: RevealBox;
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
}

/** Scroll there, or blink because scrolling would change nothing. */
export type RevealPlan =
  | { kind: 'scroll'; top: number }
  | { kind: 'flash' };

/** Below this many pixels a scroll is invisible, so it is not a cue. */
const MIN_VISIBLE_SCROLL_PX = 1;

/**
 * Decides how to point at a tile.
 *
 * @param input - Tile and body geometry, plus the body's scroll state
 * @returns The scroll target, or a flash when the pad cannot move
 */
export function planReveal(input: RevealInput): RevealPlan {
  const { tile, body, scrollTop, clientHeight, scrollHeight } = input;
  // Where the body would have to be scrolled for the tile to sit in the middle.
  const centered = scrollTop + (tile.top - body.top) - (clientHeight - tile.height) / 2;
  // Clamped: near the ends of the list the tile cannot reach the middle, and
  // asking for it would scroll past the content and land nowhere.
  const target = Math.max(0, Math.min(centered, Math.max(0, scrollHeight - clientHeight)));
  return Math.abs(target - scrollTop) > MIN_VISIBLE_SCROLL_PX
    ? { kind: 'scroll', top: target }
    : { kind: 'flash' };
}
