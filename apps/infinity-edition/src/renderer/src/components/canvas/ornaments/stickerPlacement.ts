// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * stickerPlacement — "where do you want it?", instead of deciding for the user.
 *
 * Dropping a generated picture on the board used to land it at the next spot in
 * a spiral, which is fine for a first sticker and wrong for every one after: the
 * board is a place the human arranged, and an image that appears somewhere they
 * did not choose has to be dragged before it is worth anything. So the gesture
 * ARMS a placement and the next click on the canvas decides the spot — the same
 * world-pixel maths a drop already uses (doc 87), reached from a button rather
 * than from a dragged file.
 *
 * A module store with a window event, the ornaments idiom: the arming site (a
 * widget) and the overlay (the canvas) have no common ancestor to hold state
 * for them, and routing this through React context would put a canvas concern
 * in everyone's tree.
 */
import type { ImageKind } from './useOrnaments';

/** What is waiting to be placed. */
export interface PendingPlacement {
  kind: ImageKind;
  /** The file, as the ornament store will reference it. */
  path: string;
  /** Its bytes, so the ghost under the cursor is the real picture. Optional:
   *  a placement without a preview still works, it just follows a plain mark. */
  previewUrl?: string;
  /** Shown while aiming, so the user knows WHAT they are placing. */
  label?: string;
}

export const PLACEMENT_EVENT = 'mnemo:sticker-placement';

let pending: PendingPlacement | null = null;

function notify(): void {
  window.dispatchEvent(new Event(PLACEMENT_EVENT));
}

/** Arms a placement. Replacing one that was already armed is deliberate: the
 *  last thing the human asked for is the one they are aiming. */
export function armPlacement(item: PendingPlacement): void {
  pending = item;
  notify();
}

export function cancelPlacement(): void {
  if (!pending) return;
  pending = null;
  notify();
}

export function getPendingPlacement(): PendingPlacement | null {
  return pending;
}

/**
 * Screen point → world point, for a canvas of a given rect, pan and zoom.
 *
 * Pure and exported so the rule is testable without a DOM: screen =
 * world * zoom + pan, inverted. The same line lives in the drop handler; it is
 * short enough that sharing it as a function is the only way to be sure both
 * gestures land in the same place.
 */
export function screenToWorld(
  point: { x: number; y: number },
  rect: { left: number; top: number },
  pan: { x: number; y: number },
  zoom: number,
): { x: number; y: number } {
  const z = zoom > 0 ? zoom : 1;
  return {
    x: (point.x - rect.left - pan.x) / z,
    y: (point.y - rect.top - pan.y) / z,
  };
}
