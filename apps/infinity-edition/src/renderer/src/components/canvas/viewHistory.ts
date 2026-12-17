// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * viewHistory — where the camera was, before the last trip.
 *
 * The canvas moves the view on its own now: a window unfolded, opened, rolled
 * up or closed carries the camera with it. That is only pleasant while it is
 * reversible — a view you can be TAKEN to needs one gesture that gives the
 * previous one back, or the board becomes somewhere you can arrive and not
 * leave. So every deliberate trip leaves its origin here, and Alt+← walks back
 * through them.
 *
 * Deliberate is the whole word: the wheel and the drag commit a new view on
 * every tick, and remembering those would bury the one view worth returning to
 * under three hundred intermediate ones. Only the moves that JUMP are recorded.
 *
 * @module components/canvas/viewHistory
 */

/** A camera position: the plane's pan, and the zoom it was seen at. */
export interface CanvasView {
  x: number;
  y: number;
  zoom: number;
}

/**
 * How many trips back the view remembers. Deep enough to walk out of a run of
 * windows opening one after another, shallow enough to stay a gesture rather
 * than become a timeline nobody audits.
 */
export const VIEW_HISTORY_MAX = 20;

/** Pan tolerance, in screen px. Below this the eye sees no move at all. */
const SAME_PAN_PX = 1;
/** Zoom tolerance. The gesture settles on exact values; this absorbs the float. */
const SAME_ZOOM = 0.001;

/**
 * Whether two views are the same place, to the eye.
 *
 * The guard matters more than it looks: several trips end where they started
 * (framing everything when everything is already framed, focusing the window
 * already centred). Recording those would fill the stack with entries that go
 * nowhere, and "back" would need four presses to undo one visible move.
 */
export function sameView(a: CanvasView, b: CanvasView): boolean {
  return Math.abs(a.x - b.x) < SAME_PAN_PX
    && Math.abs(a.y - b.y) < SAME_PAN_PX
    && Math.abs(a.zoom - b.zoom) < SAME_ZOOM;
}

/**
 * Record `from` as somewhere to come back to, before the camera leaves for `to`.
 *
 * Returns a NEW stack — the caller holds it in a ref and the immutability is
 * what makes this testable. Oldest entries fall off the bottom at the cap: a
 * board explored for an hour must not grow an unbounded list of positions.
 */
export function rememberView(stack: readonly CanvasView[], from: CanvasView, to: CanvasView): CanvasView[] {
  // A view we cannot read is not a place we can promise to return to.
  if (!Number.isFinite(from.x) || !Number.isFinite(from.y)) return [...stack];
  if (!Number.isFinite(from.zoom) || from.zoom <= 0) return [...stack];
  if (sameView(from, to)) return [...stack];
  const next = [...stack, from];
  return next.length > VIEW_HISTORY_MAX ? next.slice(next.length - VIEW_HISTORY_MAX) : next;
}
