// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * gestureStudioStatus — whether the full-screen gesture studio is open.
 *
 * Tony, 2026-10-01: « j'ai eu une interaction avec le dashboard, faut vraiment
 * couper tout en arrière-plan ». While the studio is up, the engine still
 * RECOGNISES every gesture (the tutorial ticks its steps on that) but sends
 * nothing to the app behind: no pan, zoom, recentre, desktop switch, scroll,
 * pad, snap close or launch. Its own buttons are aimed by hand instead
 * (`data-gesture-button`, read by the engine's studio aim).
 *
 * A count, not a boolean: two stages mounted for a beat (a remount under
 * StrictMode) must not reopen the app when the first one leaves.
 *
 * @module components/canvas/gesture/gestureStudioStatus
 */

import { setGesturePadOpen } from './gesturePadStatus';

let openCount = 0;

/**
 * Called by a stage when it mounts. A real app pad left open closes: it
 * would sit invisible under the stage and own every frame (the engine gives
 * an open pad the frame whole, before the studio's aim).
 */
export function acquireGestureStudio(): void {
  openCount += 1;
  setGesturePadOpen(false);
}

/** Called by a stage when it unmounts. Never below zero. */
export function releaseGestureStudio(): void {
  openCount = Math.max(0, openCount - 1);
}

/** True while at least one studio stage is up. */
export function isGestureStudioOpen(): boolean {
  return openCount > 0;
}

/** The attribute a studio control carries to be aimed by hand. */
export const GESTURE_BUTTON_ATTR = 'data-gesture-button';

/**
 * What the board would have done, sent to the studio's own practice plane
 * instead (2026-10-01, Tony: « je veux quelque chose de visuel, un widget qui
 * se déplace sur le plan »). The tutorial's mini board moves, zooms,
 * recentres and switches desktops; the real board behind stays put.
 */
export type StudioPlaneOp =
  | { kind: 'pan'; dx: number; dy: number }
  | { kind: 'zoom'; factor: number }
  | { kind: 'recenter' }
  | { kind: 'desktop'; direction: 1 | -1 }
  /** The V scrolled the front content by `dy` px (positive = down). */
  | { kind: 'scroll'; dy: number }
  /** Three fingers toggled the app pad. */
  | { kind: 'pad' }
  /** A closed fist closed the front window. */
  | { kind: 'close' }
  /** Fingers spread: the front window full screen, or back. */
  | { kind: 'fullscreen' };

export const STUDIO_PLANE_EVENT = 'mnemo:gesture-studio-plane';

/** Hand one board operation to the studio's practice plane. */
export function sendToStudioPlane(op: StudioPlaneOp): void {
  window.dispatchEvent(new CustomEvent<StudioPlaneOp>(STUDIO_PLANE_EVENT, { detail: op }));
}
