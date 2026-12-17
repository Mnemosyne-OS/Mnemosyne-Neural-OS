// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureHandOverlay — your tracked hands drawn over the board, see-through,
 * as a pointer.
 *
 * Tony, 2026-10-01, after the gesture studio: « on va utiliser cette
 * représentation de main comme pointeur de souris sur le dashboard, mets une
 * transparence ; dans les settings on peut l'activer et modifier la
 * transparence, car ça aide vraiment à contrôler ». Off by default
 * (`handOverlay`), opacity `handOverlayOpacity` (Settings › Gestures › On the
 * canvas).
 *
 * 🚨 The camera frame is stretched over the WHOLE window, the mapping the
 * dock aim uses (dockHitTest.handToScreenPoint): the drawn hand sits where
 * the engine aims. A centred, undistorted frame (the studio's) would put the
 * drawing somewhere the aim is not.
 *
 * Never catches a click (pointer-events none). Draws nothing while the
 * studio is open: its stage draws the hands itself. The skeleton is asked of
 * the engine only while this draws (acquireGestureLandmarks), and the
 * animation loop runs only then (rule 13).
 *
 * Mounted next to GestureHud (App.tsx, primary window only).
 *
 * @module components/canvas/gesture/GestureHandOverlay
 */
import { useEffect, useRef, useState } from 'react';
import {
  getGestureEngineStatus, GESTURE_ENGINE_STATUS_EVENT, type GestureEngineStatus,
} from './gestureEngineStatus';
import {
  GESTURE_DEBUG_FRAME_EVENT, acquireGestureLandmarks, releaseGestureLandmarks,
  type GestureDebugFrame,
} from './gestureDebugStatus';
import { isGestureStudioOpen } from './gestureStudioStatus';
import { drawHands, prepareCanvas } from './handDraw';

/** Under the cheat-sheet (10999) and the engine's cursor (10998), over the board. */
const OVERLAY_Z = 10997;

/** Whether the engine is reading hands right now. */
function engineReads(s: GestureEngineStatus): boolean {
  return s.kind !== 'idle' && s.kind !== 'loading' && s.kind !== 'camera-error' && s.kind !== 'load-error';
}

/** Draws the hands over the board while the option is on and the engine reads. */
export default function GestureHandOverlay() {
  const [settings, setSettings] = useState<GestureSettings | null>(null);
  const [status, setStatus] = useState<GestureEngineStatus>(getGestureEngineStatus);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameRef = useRef<GestureDebugFrame | null>(null);

  useEffect(() => {
    let alive = true;
    window.mnemo.gesture.get()
      .then(res => { if (alive && res?.success && res.data) setSettings(res.data); })
      .catch(err => console.error('[GESTURE OVERLAY] could not read settings:', err));
    const unsubscribe = window.mnemo.gesture.onSettingsChanged(next => { if (alive) setSettings(next); });
    const onStatus = (e: Event) => setStatus((e as CustomEvent<GestureEngineStatus>).detail);
    window.addEventListener(GESTURE_ENGINE_STATUS_EVENT, onStatus);
    return () => {
      alive = false;
      unsubscribe();
      window.removeEventListener(GESTURE_ENGINE_STATUS_EVENT, onStatus);
    };
  }, []);

  const on = settings?.handOverlay === true && engineReads(status);
  const opacity = settings?.handOverlayOpacity ?? 0.35;
  const scale = settings?.handOverlayScale ?? 1;

  // Ask for the skeleton, follow the frames, and draw: only while on.
  useEffect(() => {
    if (!on) return;
    acquireGestureLandmarks();
    const onFrame = (e: Event) => { frameRef.current = (e as CustomEvent<GestureDebugFrame>).detail; };
    window.addEventListener(GESTURE_DEBUG_FRAME_EVENT, onFrame);
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;
      const { width, height } = prepareCanvas(canvas, ctx);
      if (isGestureStudioOpen() || width === 0 || height === 0) return;
      // aspect = the window's own: the frame stretched over all of it.
      drawHands(ctx, frameRef.current, { width, height, aspect: width / height, fit: 1 }, opacity, scale);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener(GESTURE_DEBUG_FRAME_EVENT, onFrame);
      releaseGestureLandmarks();
      frameRef.current = null;
    };
  }, [on, opacity, scale]);

  if (!on) return null;
  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-testid="gesture-hand-overlay"
      style={{ position: 'fixed', inset: 0, width: '100vw', height: '100vh', pointerEvents: 'none', zIndex: OVERLAY_Z }}
    />
  );
}
