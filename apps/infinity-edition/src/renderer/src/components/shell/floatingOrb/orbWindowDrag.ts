// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbWindowDrag — moves the floating orb's own window with the pointer (doc 156).
 *
 * Field 2026-10-14: the ring was a native drag region (`-webkit-app-region:
 * drag`) and it never took in this window, the only transparent one of the
 * app: the cursor changed, the window did not move. So the page follows the
 * pointer itself and main places the window (`orb:float:drag`).
 *
 *  - Each `move` carries the pointer's travel since the press, read on the
 *    SCREEN (`screenX`), which does not move with the window under it. A lost
 *    or late message then costs one frame, never a drift.
 *  - At most one `move` per animation frame: the pointer can report several
 *    times per frame, the window cannot be painted faster than that.
 *  - The release sends the last position then `end`, which saves the place.
 *
 * @module floatingOrb/orbWindowDrag
 */

/** What the drag hands to main, one step at a time. */
export type OrbDragSend = (step: { phase: 'start' } | { phase: 'move'; dx: number; dy: number } | { phase: 'end' }) => void;

/** The part of a pointer event the drag reads. */
export interface OrbDragPress {
  button: number;
  pointerId: number;
  screenX: number;
  screenY: number;
  currentTarget: EventTarget | null;
  preventDefault(): void;
}

/**
 * Starts moving the window from a press on its handle. Returns the function
 * that ends the drag early (unmount): idempotent, and it still sends `end` so
 * the place is saved. A press that is not the main button starts nothing.
 */
export function startOrbWindowDrag(e: OrbDragPress, send: OrbDragSend): () => void {
  if (e.button !== 0) return () => {};
  e.preventDefault();
  const startX = e.screenX;
  const startY = e.screenY;
  const handle = e.currentTarget instanceof Element ? e.currentTarget : null;
  try {
    if (typeof handle?.setPointerCapture === 'function') handle.setPointerCapture(e.pointerId);
  } catch (err) {
    // Without capture the drag still follows the window's own pointer events.
    console.warn('[orb] pointer capture refused:', err instanceof Error ? err.message : err);
  }
  send({ phase: 'start' });

  let pending: { dx: number; dy: number } | null = null;
  let frame: number | null = null;
  let done = false;

  const flush = (): void => {
    frame = null;
    if (!pending) return;
    send({ phase: 'move', dx: pending.dx, dy: pending.dy });
    pending = null;
  };

  const move = (ev: PointerEvent): void => {
    if (ev.pointerId !== e.pointerId) return;
    pending = { dx: ev.screenX - startX, dy: ev.screenY - startY };
    if (frame === null) frame = requestAnimationFrame(flush);
  };

  const finish = (): void => {
    if (done) return;
    done = true;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', release);
    window.removeEventListener('pointercancel', release);
    if (frame !== null) { cancelAnimationFrame(frame); frame = null; }
    flush();
    send({ phase: 'end' });
  };

  const release = (ev: PointerEvent): void => {
    if (ev.pointerId !== e.pointerId) return;
    if (ev.type === 'pointerup') pending = { dx: ev.screenX - startX, dy: ev.screenY - startY };
    finish();
  };

  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  return finish;
}
