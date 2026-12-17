// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * railPopupAnchor — where a panel opened from a rail button goes (the screens
 * picker, the presets): OUTSIDE the rail, on the board's side (doc 59 §8.5).
 *
 * Both panels used to grow UP from the button's bottom edge, beside it. Right
 * for a rail on the left; on a rail docked on top they rose over the title
 * bar, where Windows takes every click as « move the window » (field
 * 2026-11-17). Now:
 *   top    → under the rail, its right edge under the button's (the tools sit
 *            at the rail's end, so the panel opens towards the middle);
 *   bottom → above the rail, grown upwards;
 *   left   → right of the rail, grown up from the button's bottom (as before);
 *   right  → left of the rail, the same.
 * No height is needed: the panel is anchored by the edge that faces the rail
 * (`top`) or by its bottom (`bottom`), and capped by `maxHeight`.
 */
import type { NavSide } from '../../../theme/useNavSide';
import { VIEWPORT_MARGIN } from '../../ui/contextMenuPlacement';

/** Room between the rail and the panel, in px. */
export const RAIL_POPUP_GAP = 6;

interface Box { left: number; top: number; right: number; bottom: number }

/** A panel's fixed position: anchored by `top` (it hangs from it) or by `bottom` (it grows up), never both. */
export interface RailPopupPos {
  left: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

/** Where a panel opened from a rail button goes for a rail on `side`: off the rail, board side. */
export function railPopupAnchor({
  side, anchor, rail, width, viewportW, viewportH, viewportTop = 0,
}: {
  side: NavSide;
  anchor: Box;
  rail: Box;
  width: number;
  viewportW: number;
  viewportH: number;
  /** The title bar's bottom edge: nothing clickable may sit above it. */
  viewportTop?: number;
}): RailPopupPos {
  const m = VIEWPORT_MARGIN;
  const clampLeft = (x: number) => Math.max(m, Math.min(x, viewportW - width - m));
  switch (side) {
    case 'top': {
      const top = rail.bottom + RAIL_POPUP_GAP;
      return { left: clampLeft(anchor.right - width), top, maxHeight: Math.max(0, viewportH - top - m) };
    }
    case 'bottom': {
      const bottom = viewportH - rail.top + RAIL_POPUP_GAP;
      return { left: clampLeft(anchor.right - width), bottom, maxHeight: Math.max(0, viewportH - bottom - viewportTop - m) };
    }
    default: {
      const left = side === 'right' ? rail.left - RAIL_POPUP_GAP - width : rail.right + RAIL_POPUP_GAP;
      const bottom = Math.max(m, viewportH - anchor.bottom);
      return { left: clampLeft(left), bottom, maxHeight: Math.max(0, viewportH - bottom - viewportTop - m) };
    }
  }
}

/** Reads the live boxes for a button of the rail: the button, the rail it sits in. */
export function railPopupAnchorFor(button: HTMLElement, side: NavSide, width: number, viewportTop: number): RailPopupPos {
  const anchor = button.getBoundingClientRect();
  const railEl = button.closest<HTMLElement>('[data-testid="nav"]');
  const rail = railEl ? railEl.getBoundingClientRect() : anchor;
  return railPopupAnchor({ side, anchor, rail, width, viewportW: window.innerWidth, viewportH: window.innerHeight, viewportTop });
}
