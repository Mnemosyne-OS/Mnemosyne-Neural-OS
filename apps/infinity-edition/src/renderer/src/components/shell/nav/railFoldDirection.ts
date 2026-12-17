// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * railFoldDirection — which way a fold arrow of the rail points.
 *
 * The rail carries two groups that fold: the desktop chips (pinned to the
 * rail's START, their switch trailing) and the system tools (pinned to the
 * rail's END, since the dock between them takes all the free room, their
 * toggle leading). Before 2026-11-17 each drew its own glyph by its own rule:
 * `»`/`«` for the chips, `⋯` then a chevron for the tools, and on a row that
 * chevron pointed TOWARD the tools while on a column it pointed away from them.
 *
 * One rule now, for both: **the arrow points the way the group will move.**
 * Folded, it points where the group grows when unfolded; open, it points back
 * the way it folds. A group pinned to the start grows toward the end, a group
 * pinned to the end grows toward the start. So on a row both unfold arrows
 * point at the dock, the room they will take.
 *
 * Only the rail's AXIS matters, not its edge: the rail lays its content out in
 * the same order on all four sides (never `row-reverse`), so a top rail and a
 * bottom rail fold the same way, and so do a left one and a right one.
 *
 * The third arrow of the rail, the button that hides the rail itself, is the
 * one place where the EDGE counts (`railCollapseDirection`, `railEdgeAngle`):
 * until 2026-11-17 it drew `PanelLeftClose` on all four edges, so an arrow
 * pointing left on a rail that hides upward.
 */
import type { NavSide } from '../../../theme/useNavSide';

/** Where an arrow points on screen. */
export type FoldDirection = 'left' | 'right' | 'up' | 'down';

/** Which end of the rail a folding group is pinned to. */
export type FoldAnchor = 'start' | 'end';

export interface FoldArrowInput {
  /** The rail is a column (docked left or right). */
  vertical: boolean;
  /** Which end of the rail the group sits at. */
  anchor: FoldAnchor;
  /** The group is unfolded right now. */
  open: boolean;
}

/** The arrow of a rail fold control. See the module comment for the rule. */
export function railFoldDirection({ vertical, anchor, open }: FoldArrowInput): FoldDirection {
  const towardEnd: FoldDirection = vertical ? 'down' : 'right';
  const towardStart: FoldDirection = vertical ? 'up' : 'left';
  const grows = anchor === 'start' ? towardEnd : towardStart;
  if (!open) return grows;
  return grows === towardEnd ? towardStart : towardEnd;
}

/**
 * The arrow of the button that hides the whole rail. Unlike the two groups
 * above, here the EDGE matters: the rail slides off its own edge, so "collapse"
 * points at that edge and "expand" points away from it, into the board.
 */
export function railCollapseDirection(side: NavSide, collapsed: boolean): FoldDirection {
  const edge: FoldDirection = side === 'top' ? 'up' : side === 'bottom' ? 'down' : side;
  if (!collapsed) return edge;
  switch (edge) {
    case 'left': return 'right';
    case 'right': return 'left';
    case 'up': return 'down';
    case 'down': return 'up';
  }
}

/**
 * The rotation that turns an icon drawn for a LEFT rail (the pack's
 * `PanelLeftClose` / `PanelLeftOpen`, the `«` / `»` and ◀️ / ▶️ fallbacks) into
 * the same icon for `side`: the panel bar lands on the rail's edge and the
 * arrow turns with it, in every icon pack at once.
 */
export function railEdgeAngle(side: NavSide): number {
  switch (side) {
    case 'left': return 0;
    case 'top': return 90;
    case 'right': return 180;
    case 'bottom': return -90;
  }
}

/**
 * The rotation that turns a right-pointing drawing toward `dir`, in degrees.
 * Up is -90 rather than 270 so that every fold (right↔left, down↔up) turns a
 * half turn, the chevron rotation of doc 59 §1.6.
 */
export function foldDirectionAngle(dir: FoldDirection): number {
  switch (dir) {
    case 'right': return 0;
    case 'down': return 90;
    case 'left': return 180;
    case 'up': return -90;
  }
}
