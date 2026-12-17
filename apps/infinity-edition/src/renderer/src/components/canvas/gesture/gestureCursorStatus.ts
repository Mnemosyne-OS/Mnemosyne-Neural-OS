// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * gestureCursorStatus — where the "point at something" hand is, on SCREEN,
 * published for the one thing that needs to draw it.
 *
 * Same idiom as gestureEngineStatus.ts and canvasPan.ts: a module singleton
 * plus a `window` event. Separate from gestureEngineStatus on purpose — that
 * one is a coarse MODE (idle/tracking/grabbing/…), published on mode changes
 * only; this one is a continuous position, published every analysed frame a
 * single hand is visible, and folding the two together would make the
 * Settings page re-render on every hand movement for a value it never reads.
 *
 * @module components/canvas/gesture/gestureCursorStatus
 */

export interface GestureCursor {
  visible: boolean;
  screenX: number;
  screenY: number;
  /** A dock item id, when the cursor is currently over one — null otherwise. */
  hoverTargetId: string | null;
  /** 0..1 — how far into a dock-select hold this frame is. 0 outside a hold. */
  holdProgress: number;
  /** Where a window grip aims: the drawn fingertip. Absent = the cursor point. */
  aimX?: number;
  aimY?: number;
}

const HIDDEN: GestureCursor = { visible: false, screenX: 0, screenY: 0, hoverTargetId: null, holdProgress: 0 };

let cursor: GestureCursor = HIDDEN;

export const GESTURE_CURSOR_EVENT = 'mnemo:gesture-cursor';

export function setGestureCursor(next: GestureCursor): void {
  cursor = next;
  window.dispatchEvent(new CustomEvent(GESTURE_CURSOR_EVENT, { detail: next }));
}

export function hideGestureCursor(): void {
  setGestureCursor(HIDDEN);
}

export function getGestureCursor(): GestureCursor {
  return cursor;
}
