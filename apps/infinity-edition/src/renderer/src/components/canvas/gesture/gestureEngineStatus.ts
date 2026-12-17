// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * gestureEngineStatus — what the tracker is doing right now, published so
 * Settings → Gestures can show it rather than state it.
 *
 * Same idiom as canvasPan.ts: a module singleton plus a `window` event, kept
 * out of React state because the publisher (gestureEngine.ts) and the reader
 * (GestureSettings.tsx) are not in the same part of the tree and neither
 * should know the other exists.
 *
 * 🎭 Rule 11, several times over: `idle` (switch is off, nothing is running —
 * not an error), `loading` (camera/model warming up), `tracking` (a hand is
 * being read right now — not just "the engine started"), `grabbing` and
 * `zooming` (which of the two gestures is actually live), and two named
 * failures. A page that only knew "on" and "off" would show "on" for several
 * seconds while a 7.8 MB model was still loading, which reads as a frozen
 * switch.
 *
 * @module components/canvas/gesture/gestureEngineStatus
 */

export type GestureEngineStatus =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'tracking' }
  /** A hand is being followed right now — distinct from `tracking` (camera
   *  running, nothing in frame) so the page can say "grabbed" truthfully. */
  | { kind: 'grabbing' }
  /** Both hands pinched, spreading or closing to scale the view — mutually
   *  exclusive with `grabbing` (gestureEngine.ts never runs both at once). */
  | { kind: 'zooming' }
  /** A pinch is parked over a dock icon, holding to confirm it — distinct
   *  from `grabbing` because nothing pans while this is happening. */
  | { kind: 'selecting' }
  /** Two fingers moving vertically: the front content scrolls (§29). */
  | { kind: 'scrolling' }
  | { kind: 'camera-error'; message: string }
  | { kind: 'load-error'; message: string };

let status: GestureEngineStatus = { kind: 'idle' };

export const GESTURE_ENGINE_STATUS_EVENT = 'mnemo:gesture-engine-status';

export function setGestureEngineStatus(next: GestureEngineStatus): void {
  status = next;
  window.dispatchEvent(new CustomEvent(GESTURE_ENGINE_STATUS_EVENT, { detail: next }));
}

export function getGestureEngineStatus(): GestureEngineStatus {
  return status;
}

/**
 * A ONE-SHOT action just fired (recenter, a desktop step, a dock launch).
 * None of these are a MODE — they happen and are over in the same frame,
 * so they do not belong in {@link GestureEngineStatus} (which only changes
 * on a mode transition, never every frame). This is an acknowledgment feed:
 * GestureHud.tsx shows the latest one briefly, so a gesture with no
 * continuous visual feedback (unlike pan/zoom, which move something on
 * screen the instant they work) does not read as "did that do anything?".
 */
export type GestureAction =
  /** `applied`: the canvas answered that it moved. A gesture can be
   *  recognised and still change nothing (a locked canvas, a single desktop),
   *  and the acknowledgment must not claim otherwise (doc 106 §28.7). */
  | { kind: 'recenter'; applied: boolean }
  | { kind: 'desktop-step'; direction: 1 | -1; applied: boolean }
  | { kind: 'launch'; id: string }
  /** The tutorial's practice target was held to the end: the full select
   *  gesture, recognised, with nothing launched (doc 106 §28.1). */
  | { kind: 'practice' }
  /** A scroll of the two-fingers pose: `applied` false when nothing in front
   *  could scroll (a cartridge, an empty window). Announced on the first
   *  answer of a pose and when it changes (§29.8). */
  | { kind: 'scroll'; applied: boolean }
  /** A finger snap closed the window in front: `label` names it. `applied`
   *  false when no window was open (the board answered « no target »). */
  | { kind: 'close'; applied: boolean; label?: string }
  /** Fingers spread: the window in front went full screen, or back to a
   *  window when it already was (`restored`). `applied` false when no window
   *  was open. */
  | { kind: 'fullscreen'; applied: boolean; restored: boolean; label?: string }
  /** A taught pose fired the front app's own action `id` (doc 106 §32). */
  | { kind: 'app-action'; id: string };

export const GESTURE_ACTION_EVENT = 'mnemo:gesture-action';

export function announceGestureAction(action: GestureAction): void {
  window.dispatchEvent(new CustomEvent(GESTURE_ACTION_EVENT, { detail: action }));
}

/**
 * How many hands the tracker can read right now: 0, 1 or 2, or `null` while
 * no camera runs. The first question in front of a webcam is « does it see
 * me? », and no gesture status answers it — `tracking` is the same word
 * with a hand in frame or none. Published only when the COUNT changes, never
 * per frame.
 */
export type HandsInView = 0 | 1 | 2 | null;

let handsInView: HandsInView = null;

export const GESTURE_HANDS_EVENT = 'mnemo:gesture-hands';

/** Publishes the readable hand count, only when it changed. */
export function setGestureHandsInView(next: HandsInView): void {
  if (next === handsInView) return;
  handsInView = next;
  window.dispatchEvent(new CustomEvent(GESTURE_HANDS_EVENT, { detail: next }));
}

/** The readable hand count right now, `null` while no camera runs. */
export function getGestureHandsInView(): HandsInView {
  return handsInView;
}

/**
 * Asks the host to try the camera again after a failure (the « Retry »
 * button). The host decides: it retries only while the switch is on and the
 * engine is not running, so a stray request never opens a camera nobody
 * allowed.
 */
export const GESTURE_RETRY_EVENT = 'mnemo:gesture-retry';

/** See {@link GESTURE_RETRY_EVENT}. */
export function requestGestureRetry(): void {
  window.dispatchEvent(new Event(GESTURE_RETRY_EVENT));
}
