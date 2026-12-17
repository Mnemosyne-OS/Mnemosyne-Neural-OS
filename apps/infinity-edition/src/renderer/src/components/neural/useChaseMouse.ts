// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useChaseMouse — the mouse in the arcade (third person): it aims, its button
 * fires, the wheel moves the camera closer or further. Split out of
 * useStarPilot (2026-09-30), which keeps the keyboard, the flight and the game
 * loop; the rules below did not change.
 */
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { PilotOverlay } from './neuralGraphFrame';
import { aimBy, chaseZoomBy, type ViewMode } from './starPilot';

/** What the mouse needs from the pilot. */
export interface ChaseMouseInputs {
  active: boolean;
  canvasRef: MutableRefObject<HTMLCanvasElement | null>;
  pilotRef: MutableRefObject<PilotOverlay | null>;
  heldRef: MutableRefObject<Set<string>>;
  modeNow: () => ViewMode;
  wake: () => void;
  /** The insert-coin screen is up: a press there neither captures the mouse nor fires. */
  inLobby?: () => boolean;
}

/** The mouse's aim state (none / captured / free) and the map's press handler. */
export function useChaseMouse({ active, canvasRef, pilotRef, heldRef, modeNow, wake, inLobby }: ChaseMouseInputs): {
  mouseAim: 'none' | 'locked' | 'free';
  pressCanvas: (button: number) => boolean;
} {
  // Third person: the mouse aims and its button fires. `locked` = captured
  // (pointer lock, the cursor is hidden); `free` = the capture was REFUSED, so
  // the mouse aims by moving over the map with the cursor visible — a refusal
  // must never leave a mouse that does nothing (terrain, 2026-09-29: the app's
  // permission handler refused 'pointerLock', silently).
  const [mouseAim, setMouseAim] = useState<'none' | 'locked' | 'free'>('none');
  const freeAimRef = useRef(false);
  useEffect(() => {
    if (!active) return;
    const onMove = (e: MouseEvent) => {
      const canvas = canvasRef.current;
      const s = pilotRef.current?.state;
      if (!canvas || !s || modeNow() !== 'chase') return;
      const locked = document.pointerLockElement === canvas;
      if (!locked && !(freeAimRef.current && e.target === canvas)) return;
      aimBy(s, e.movementX, e.movementY);
      s.flight = null;
      wake();
    };
    const onUp = (e: MouseEvent) => {
      if (e.button === 0) heldRef.current.delete('Mouse');
    };
    const onLock = () => {
      const locked = document.pointerLockElement !== null && document.pointerLockElement === canvasRef.current;
      if (locked) freeAimRef.current = false;
      setMouseAim(locked ? 'locked' : freeAimRef.current ? 'free' : 'none');
      if (!locked) heldRef.current.delete('Mouse');
    };
    const onLockError = () => {
      console.warn('[arcade] the mouse could not be captured: it aims by moving over the map instead.');
      freeAimRef.current = true;
      setMouseAim('free');
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    document.addEventListener('pointerlockchange', onLock);
    document.addEventListener('pointerlockerror', onLockError);
    return () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.removeEventListener('pointerlockchange', onLock);
      document.removeEventListener('pointerlockerror', onLockError);
    };
  }, [active, canvasRef, pilotRef, heldRef, modeNow, wake]);

  // Third person: the wheel moves the chase camera closer or further. It is
  // taken before the map's own wheel (which would zoom the flat camera this
  // view does not use, and leave the top view at another zoom on the way back).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!active || !canvas) return;
    const onWheel = (e: WheelEvent) => {
      const s = pilotRef.current?.state;
      if (!s || modeNow() !== 'chase') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      s.chaseZoom = chaseZoomBy(s.chaseZoom, e.deltaY);
      wake();
    };
    canvas.addEventListener('wheel', onWheel, { capture: true, passive: false });
    return () => canvas.removeEventListener('wheel', onWheel, { capture: true });
  }, [active, canvasRef, pilotRef, modeNow, wake]);

  /**
   * A mouse press on the map. In the third person it is the game's: the first
   * press captures the mouse (to aim), the next ones fire. Returns true when
   * it took the press (the map must not pan under it).
   */
  const pressCanvas = useCallback((button: number): boolean => {
    if (!active || modeNow() !== 'chase' || button !== 0) return false;
    const canvas = canvasRef.current;
    if (!canvas) return false;
    // The choices are made with the cursor: taken (the map must not pan), nothing else.
    if (inLobby?.()) return true;
    if (document.pointerLockElement !== canvas && !freeAimRef.current) {
      // A refusal arrives as 'pointerlockerror' AND/OR a rejected promise
      // (Chromium versions differ): both switch to aiming without capture.
      const refused = () => {
        console.warn('[arcade] the mouse could not be captured: it aims by moving over the map instead.');
        freeAimRef.current = true;
        setMouseAim('free');
      };
      try {
        const asked = canvas.requestPointerLock?.() as unknown;
        if (asked instanceof Promise) asked.catch(refused);
        else if (typeof canvas.requestPointerLock !== 'function') refused();
      } catch {
        refused();
      }
      return true;
    }
    heldRef.current.add('Mouse');
    wake();
    return true;
  }, [active, modeNow, canvasRef, heldRef, wake, inLobby]);

  return { mouseAim, pressCanvas };
}
