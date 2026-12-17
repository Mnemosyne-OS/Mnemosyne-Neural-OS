// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaPeekModel — where the chip's card goes on screen.
 *
 * Pure, out of the component file (a .tsx exporting a function next to a
 * component is the pair React Fast Refresh refuses), so the placement rule
 * can be asserted without a layout engine.
 *
 * @module widgets/agenda/agendaPeekModel
 */

export const PEEK_WIDTH = 300;
export const PEEK_SCREEN_MARGIN = 12;
/** Enough for a full card; the card scrolls past it rather than leaving the screen. */
export const PEEK_MAX_HEIGHT = 420;

/**
 * Where the card goes: under the chip, flush with its left edge, pushed back
 * inside the screen — and above the chip when there is no room below. Pure,
 * so the rule is testable without a layout engine.
 */
export function placePopover(
  anchor: { left: number; top: number; bottom: number },
  screen: { w: number; h: number },
  height: number,
): { left: number; top: number } {
  const left = Math.max(PEEK_SCREEN_MARGIN, Math.min(anchor.left, screen.w - PEEK_WIDTH - PEEK_SCREEN_MARGIN));
  const below = anchor.bottom + 6;
  const fitsBelow = below + height <= screen.h - PEEK_SCREEN_MARGIN;
  const above = anchor.top - 6 - height;
  const top = fitsBelow ? below : Math.max(PEEK_SCREEN_MARGIN, above);
  return { left, top };
}
