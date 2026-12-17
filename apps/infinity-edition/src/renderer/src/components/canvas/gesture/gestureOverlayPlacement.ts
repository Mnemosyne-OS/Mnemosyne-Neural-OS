// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * gestureOverlayPlacement — keeping the gesture overlays off the nav rail.
 *
 * The cheat-sheet and the quick button are `position: fixed` on the WINDOW,
 * while the rail is a 52 px band the shell lays out on one edge. Measured
 * from the window edge, they landed on top of it (Tony's capture, 2026-10-01:
 * the cheat-sheet over the desktop pills of a bottom rail).
 *
 * The rail's thickness is counted even while it is collapsed: it slides back
 * over that band on hover, and a panel slightly further in costs nothing.
 *
 * @module components/canvas/gesture/gestureOverlayPlacement
 */
import { NAV_RAIL_PX } from '../../shell/shellCardStackTop';
import type { NavSide } from '../../../theme/useNavSide';

/** Distance between the cheat-sheet and the edges it sits against. */
export const HUD_MARGIN_PX = 24;

/** Space the rail takes on `edge`: its thickness there, nothing elsewhere. */
export function railInset(side: NavSide, edge: NavSide): number {
  return side === edge ? NAV_RAIL_PX : 0;
}

/** Where the bottom-left cheat-sheet sits, given where the rail is docked. */
export function hudCorner(side: NavSide): { left: number; bottom: number } {
  return {
    left: HUD_MARGIN_PX + railInset(side, 'left'),
    bottom: HUD_MARGIN_PX + railInset(side, 'bottom'),
  };
}
