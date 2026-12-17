// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * shellCardStackTop.ts — where the card stack starts, given the chrome above it.
 *
 * Pulled out of `ShellCardStack.tsx` because a module that exports BOTH a
 * component and a plain value is the pair React Fast Refresh refuses: every
 * save to the component then reloads the whole tree instead of hot-swapping
 * that one module. The three constants travel WITH the function — they are its
 * only readers, and half a move leaves a number defined in one file and used in
 * another for no reason.
 *
 * Function and comments are unchanged.
 */

/** The draggable title bar's own height (`TitleBar.tsx`). */
const TITLE_BAR_PX = 36;

/** The nav rail's thickness on whichever edge it is docked to (`NavBar.tsx`).
 *  Exported for the gesture overlays, which sit on the window, not in the
 *  shell, and must step over the rail themselves. */
export const NAV_RAIL_PX = 52;

/** Breathing room between the chrome above and the first card. */
const GAP_PX = 10;

/**
 * How far down the stack starts, given where the human docked the nav rail.
 *
 * A collapsed rail leaves this 52px too generous rather than too tight: the
 * cards sit slightly lower than they could, which costs nothing, where the
 * opposite would hide the first card's own header behind the rail.
 */
export function stackTopPx(navSide: string): number {
  return TITLE_BAR_PX + (navSide === 'top' ? NAV_RAIL_PX : 0) + GAP_PX;
}
