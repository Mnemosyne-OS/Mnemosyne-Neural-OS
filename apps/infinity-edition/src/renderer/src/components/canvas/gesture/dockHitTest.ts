// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * dockHitTest — where the gesture cursor is, translated into "which dock icon
 * is that", and nothing else.
 *
 * 🚨 This is the ENTIRE reason a gesture-driven click stays safe (doc 106
 * §11, and the CANVAS_NUDGE_EVENT header before it — a synthetic pointer
 * event was rejected outright because it could land on anything). This
 * module never dispatches a click, never touches `elementFromPoint`'s result
 * beyond reading one attribute, and returns null for every element that is
 * not a dock button — a dock icon is `NavButton.tsx`'s own `data-nav-item`,
 * the SAME handle its E2E tests use, not a new contract invented for this.
 *
 * @module components/canvas/gesture/dockHitTest
 */
import { isGestureStudioOpen } from './gestureStudioStatus';

/** MediaPipe's frame-normalised (x, y) → real screen pixels.
 *
 * 🎭 A plain linear map across the WHOLE camera frame — the crudest thing
 * that could work, and it has not been calibrated against a real webcam's
 * field of view (doc 106: nothing in this channel has). Good enough to find
 * a dock icon at the edge of the screen; wrong by construction for anything
 * needing sub-icon precision. */
export function handToScreenPoint(x: number, y: number): { x: number; y: number } {
  return { x: x * window.innerWidth, y: y * window.innerHeight };
}

/**
 * The id the tutorial's practice target answers with. The full-screen
 * walkthrough covers the dock, so its « select » step offers a target of its
 * own; holding on it runs the REAL select gesture to the end, and the engine
 * announces a practice instead of launching anything. Not a dock id: no dock
 * item can be named this.
 */
export const PRACTICE_TARGET_ID = '__gesture-practice__';

/**
 * @returns The dock item id under (screenX, screenY), {@link PRACTICE_TARGET_ID}
 *   over the tutorial's practice target, or null — no element
 *   there, or an element that is not a dock button.
 */
export function hitTestDockItem(screenX: number, screenY: number): string | null {
  // The gesture studio aims its own buttons and practice target
  // (gestureEngine.stepStudioAim); the dock is under its black-out.
  if (isGestureStudioOpen()) return null;
  const el = document.elementFromPoint(screenX, screenY);
  if (!el) return null;
  if (el.closest('[data-gesture-practice]')) return PRACTICE_TARGET_ID;
  const button = el.closest('[data-nav-item]');
  const id = button?.getAttribute('data-nav-item');
  return id && id.length > 0 ? id : null;
}
