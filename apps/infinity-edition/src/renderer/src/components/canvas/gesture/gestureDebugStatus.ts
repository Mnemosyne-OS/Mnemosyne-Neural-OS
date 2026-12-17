// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * gestureDebugStatus — what the RUNNING engine actually sees, for the one
 * surface that needs to show it: the test/calibration screen (Settings →
 * Gestures). Written the night Tony asked to see why the gestures felt
 * "compliqué" instead of being told to trust the numbers.
 *
 * 🚨 Deliberately NOT a second camera. `GestureEngine` already owns the one
 * `getUserMedia` stream this channel is allowed to open (doc 106 §5); this
 * module shares that SAME `MediaStream` object with whatever `<video>`
 * element wants to display it (a `MediaStream` can back more than one video
 * element at once — no second permission prompt, no second camera light).
 * The test screen is a WINDOW onto the live engine, never a rival to it.
 *
 * Same idiom as gestureEngineStatus.ts / gestureCursorStatus.ts /
 * canvasPan.ts: a module singleton plus a `window` event. The frame event
 * fires every analysed camera frame (≈ camera rate, not display rate) —
 * fine for a debug view nobody has open by default, wrong for anything on
 * the always-mounted HUD, which is why this stays a separate module.
 *
 * @module components/canvas/gesture/gestureDebugStatus
 */
import type { HandSample } from './gestureIntent';

export const GESTURE_DEBUG_STREAM_EVENT = 'mnemo:gesture-debug-stream';
export const GESTURE_DEBUG_FRAME_EVENT = 'mnemo:gesture-debug-frame';

export interface GestureDebugFrame {
  t: number;
  hands: HandSample[];
  /** Hands the face filter threw away this frame; absent when no face
   *  detector ran. Shown on the test screen so « my hand vanished » can be
   *  told apart from « the filter took it for my face ». */
  droppedByFace?: number;
  /**
   * The pinch thresholds ACTUALLY IN FORCE this frame — the built-in
   * defaults, or this human's own calibration when they have one.
   *
   * 🚨 Carried rather than re-imported by the readers: `GestureLiveView` used
   * to label a pinch "closed"/"open" against `DEFAULT_GESTURE_CONFIG`, which
   * silently ignored calibration. A human who had measured their own pinch
   * was shown a verdict the engine did not share — the screen explaining the
   * engine has to be reading the engine.
   */
  pinchClose: number;
  pinchOpen: number;
}

let currentStream: MediaStream | null = null;
let landmarkReaders = 0;

/**
 * Ref-counted: the engine builds the full 21-point skeleton for a frame only
 * while at least one surface is drawing hands (the immersive tutorial).
 *
 * ⚖️ A count, not a boolean — two overlays mounted at once, the second
 * unmounting, must not switch the first one off. Every `acquire` is paired
 * with a `release` in the same effect's cleanup.
 */
export function acquireGestureLandmarks(): void {
  landmarkReaders++;
}

export function releaseGestureLandmarks(): void {
  landmarkReaders = Math.max(0, landmarkReaders - 1);
}

export function gestureLandmarksWanted(): boolean {
  return landmarkReaders > 0;
}

/** Published once per `start()`/`stop()` — a mode change, not a per-frame value. */
export function publishGestureDebugStream(stream: MediaStream | null): void {
  currentStream = stream;
  window.dispatchEvent(new CustomEvent(GESTURE_DEBUG_STREAM_EVENT, { detail: stream }));
}

/** For a panel that mounts AFTER the engine already started — the stream
 *  that was live before this reader existed must not read as "no camera". */
export function getGestureDebugStream(): MediaStream | null {
  return currentStream;
}

export function publishGestureDebugFrame(frame: GestureDebugFrame): void {
  window.dispatchEvent(new CustomEvent(GESTURE_DEBUG_FRAME_EVENT, { detail: frame }));
}
