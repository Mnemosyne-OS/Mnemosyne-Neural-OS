// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * folderPopupPlacement — where a dock folder's popup opens: OUTSIDE the rail,
 * on its inner side, lined up with the folder (doc 59 §8.4).
 *
 * It used to open to the right of the button whatever the edge: right for a
 * rail on the left, but on a rail docked on top it opened over the rail
 * itself, covering the next icons (field 2026-11-17). Now:
 *   top    → below the rail, centred under the folder;
 *   bottom → above the rail;
 *   left   → right of the rail, centred on the folder;
 *   right  → left of the rail.
 * Then kept inside the window by the context menus' own clamp
 * (placeContextMenu), title bar included, and, on a top or bottom rail,
 * capped to the room on the board's side so a tall folder scrolls rather
 * than covering the rail.
 */
import type { NavSide } from '../../../theme/useNavSide';
import { placeContextMenu, VIEWPORT_MARGIN, type MenuBox } from '../../ui/contextMenuPlacement';

/** Room between the rail's edge and the popup, in px. */
export const FOLDER_POPUP_GAP = 6;

interface Box { left: number; top: number; right: number; bottom: number }

/** Where a folder's popup opens for a rail on `side`: off the rail, board side, inside the window. */
export function folderPopupPlacement({
  side, anchor, rail, width, height, viewportW, viewportH, viewportTop = 0,
}: {
  side: NavSide;
  /** The folder's slot (never the swollen button). */
  anchor: Box;
  /** The whole rail. */
  rail: Box;
  width: number;
  /** Measured height, or an estimate before the first paint. */
  height: number;
  viewportW: number;
  viewportH: number;
  /** The title bar's bottom edge: nothing clickable may sit above it. */
  viewportTop?: number;
}): MenuBox {
  const midX = (anchor.left + anchor.right) / 2;
  const midY = (anchor.top + anchor.bottom) / 2;
  const at = (() => {
    switch (side) {
      case 'top': return { x: midX - width / 2, y: rail.bottom + FOLDER_POPUP_GAP };
      case 'bottom': return { x: midX - width / 2, y: rail.top - FOLDER_POPUP_GAP - height };
      case 'right': return { x: rail.left - FOLDER_POPUP_GAP - width, y: midY - height / 2 };
      default: return { x: rail.right + FOLDER_POPUP_GAP, y: midY - height / 2 };
    }
  })();
  const box = placeContextMenu({ x: at.x, y: at.y, width, height, viewportW, viewportH, viewportTop });
  // The window clamp alone let a tall folder (18 rows in a 720 px window)
  // slide back over a top or bottom rail. On those edges the popup keeps to
  // the board's side of the rail and scrolls past the room there, as the
  // tools panels do (railPopupAnchor).
  if (side === 'top') {
    const top = rail.bottom + FOLDER_POPUP_GAP;
    return { left: box.left, top, maxHeight: Math.max(0, Math.min(box.maxHeight, viewportH - top - VIEWPORT_MARGIN)) };
  }
  if (side === 'bottom') {
    const room = Math.max(0, rail.top - FOLDER_POPUP_GAP - Math.max(viewportTop, 0) - VIEWPORT_MARGIN);
    const maxHeight = Math.min(box.maxHeight, room);
    return { left: box.left, top: rail.top - FOLDER_POPUP_GAP - Math.min(height, maxHeight), maxHeight };
  }
  return box;
}
