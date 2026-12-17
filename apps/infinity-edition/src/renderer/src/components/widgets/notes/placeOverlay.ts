// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * placeOverlay — putting a floating panel where it can actually be read.
 *
 * Both note overlays are anchored to something inside the text: the remark
 * panel to the highlight you clicked, the colour bubble to the selection. Both
 * had a fixed side — below, and above — which is fine until the anchor is at
 * the bottom of the screen and the panel opens under the taskbar, or at the top
 * and it covers the words it is about.
 *
 * So the side is a preference, not a rule: keep it when it fits, flip when it
 * does not, and clamp inside the viewport as a last resort (a panel taller than
 * the window still has to start somewhere visible).
 *
 * @module components/widgets/notes/placeOverlay
 */

export interface PlaceOverlayInput {
  /** The anchor's box in viewport coordinates. */
  anchor: { top: number; bottom: number; left: number };
  /** The panel's own size, measured or estimated. */
  panel: { width: number; height: number };
  viewport: { width: number; height: number };
  /** Where the panel goes when there is room. */
  prefer: 'below' | 'above';
  /** Gap between the anchor and the panel. */
  gap?: number;
  /** How the `left` is read: the anchor's left edge, or its centre. */
  align?: 'start' | 'center';
}

export interface OverlayPosition {
  left: number;
  top: number;
  /** Where it ended up — the caller may want to point an arrow at the anchor. */
  placement: 'below' | 'above';
}

/** Kept away from the very edge; the window's own chrome starts there. */
const MARGIN = 8;

/**
 * Places a floating panel next to its anchor, inside the viewport.
 *
 * @param input - Anchor box, panel size, viewport and preferred side
 * @returns Viewport coordinates for the panel, and the side it took
 */
export function placeOverlay(input: PlaceOverlayInput): OverlayPosition {
  const { anchor, panel, viewport, prefer, gap = 6, align = 'start' } = input;

  const belowTop = anchor.bottom + gap;
  const aboveTop = anchor.top - panel.height - gap;
  const fitsBelow = belowTop + panel.height <= viewport.height - MARGIN;
  const fitsAbove = aboveTop >= MARGIN;

  let placement: 'below' | 'above' = prefer;
  if (prefer === 'below' && !fitsBelow && fitsAbove) placement = 'above';
  if (prefer === 'above' && !fitsAbove && fitsBelow) placement = 'below';

  const wanted = placement === 'below' ? belowTop : aboveTop;
  // Neither side fits (a panel taller than the window): show it from the top
  // rather than from wherever the anchor happens to be.
  const top = Math.max(MARGIN, Math.min(wanted, viewport.height - panel.height - MARGIN));

  const rawLeft = align === 'center' ? anchor.left - panel.width / 2 : anchor.left;
  const left = Math.max(MARGIN, Math.min(rawLeft, viewport.width - panel.width - MARGIN));

  return { left, top, placement };
}
