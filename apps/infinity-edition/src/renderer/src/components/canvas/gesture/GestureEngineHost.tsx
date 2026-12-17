// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureEngineHost — mounts the camera loop for the whole app, exactly once.
 *
 * Same rule as FeedbackNudge/GiftHost/WhatsNewHost (lib/shellWindow.ts): the
 * same `index.html` loads in the main shell, a copy on a second display, and
 * a standalone cartridge window. A camera opened once per window would be a
 * camera light staying on because of a display the human is not even looking
 * at, so this renders only in the PRIMARY window (App.tsx gates it, same as
 * its three siblings).
 *
 * Owns nothing visual — {@link GestureEngine} is the loop, this component is
 * only the bridge between "what the human decided" (gesture:get, pushed live
 * by gesture:settingsChanged) and "what is running".
 *
 * @module components/canvas/gesture/GestureEngineHost
 */
import { useEffect, useState } from 'react';
import { GestureEngine } from './gestureEngine';
import { getGestureEngineStatus, GESTURE_RETRY_EVENT } from './gestureEngineStatus';

/**
 * Starts, restarts and stops the one camera loop to match the settings in
 * force (read at boot, then pushed by main). Renders nothing.
 */
export default function GestureEngineHost() {
  // Lazy initializer — one engine for the component's whole lifetime, built
  // without a ref-plus-non-null-assertion pair.
  const [engine] = useState(() => new GestureEngine());

  useEffect(() => {
    let alive = true;
    let current: GestureSettings | null = null;

    const apply = (next: GestureSettings) => {
      if (!alive) return;
      const prev = current;
      current = next;

      if (!next.enabled) {
        if (engine.isLive) engine.stop();
        return;
      }
      // A running engine only needs a restart when WHAT it opens changed
      // (camera device); sensitivity, the pose remap, and a pinch calibration
      // all apply live, with no camera flicker, and re-enabling an
      // already-enabled switch is a no-op.
      if (engine.isLive && prev?.cameraId === next.cameraId) {
        engine.setSensitivity(next.sensitivity);
        engine.setAssignments(next.assignments);
        engine.setCalibration(next.calibration);
        engine.setPadHoldMs(next.padHoldMs);
        engine.setAimScale(next.handOverlay ? next.handOverlayScale : 1);
        engine.setLearned(next.learned ?? {});
        return;
      }
      if (engine.isLive) engine.stop();
      engine.setAimScale(next.handOverlay ? next.handOverlayScale : 1);
      // The taught poses, for the front app's own actions (doc 106 §32).
      engine.setLearned(next.learned ?? {});
      void engine.start({
        cameraId: next.cameraId, sensitivity: next.sensitivity,
        assignments: next.assignments, calibration: next.calibration,
        padHoldMs: next.padHoldMs,
      });
    };

    window.mnemo.gesture.get()
      .then(res => { if (res?.success && res.data) apply(res.data); })
      .catch(err => console.error('[GESTURE ENGINE] could not read settings at boot:', err));

    const unsubscribe = window.mnemo.gesture.onSettingsChanged(apply);

    // 🚨 A camera that failed comes back on its own when it can. Before this,
    // replugging a webcam left "the camera could not be opened" on screen
    // until some setting was moved. Two triggers, one rule: retry only while
    // the switch is ON, the engine is NOT running, and its last word was a
    // failure — never a camera the human did not allow, never a restart of a
    // camera that works.
    const retry = (why: string) => {
      if (!alive || !current?.enabled || engine.isLive) return;
      const kind = getGestureEngineStatus().kind;
      if (kind !== 'camera-error' && kind !== 'load-error') return;
      console.info(`[GESTURE ENGINE] retrying the camera (${why}).`);
      void engine.start({
        cameraId: current.cameraId, sensitivity: current.sensitivity,
        assignments: current.assignments, calibration: current.calibration,
        padHoldMs: current.padHoldMs,
      });
    };
    const onDeviceChange = () => retry('a camera was plugged or unplugged');
    const onRetry = () => retry('asked from Settings');
    const devices = navigator.mediaDevices;
    devices?.addEventListener?.('devicechange', onDeviceChange);
    window.addEventListener(GESTURE_RETRY_EVENT, onRetry);

    return () => {
      alive = false;
      unsubscribe();
      devices?.removeEventListener?.('devicechange', onDeviceChange);
      window.removeEventListener(GESTURE_RETRY_EVENT, onRetry);
      // Rule 10: the camera must not survive the component that opened it —
      // this host lives for the app's whole lifetime, so in practice this
      // only fires on the (untested) path of the primary flag itself changing.
      if (engine.isLive) engine.stop();
    };
  }, [engine]);

  return null;
}
