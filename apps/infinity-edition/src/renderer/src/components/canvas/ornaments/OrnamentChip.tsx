// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrnamentChip — the draggable wrapper every canvas ornament sits in. Lives at
 * world coordinates on the canvas plane, converts pointer deltas through the
 * current zoom, and clamps to the viewport while the canvas is locked.
 *
 * `locked` freezes the chip in place: the press starts no drag at all (it is
 * not a drag that ends where it began — the pointer simply does nothing).
 *
 * WHO GETS THE PRESS (field 2026-08-28: a board with a dozen stickers could no
 * longer be panned at all). A chip only keeps a press while it is the one being
 * worked on — SELECTED, and not frozen. Every other press is handed back to the
 * plane, which pans, travels (double-click) and zooms through it as if the chip
 * were not there. One click selects — see OrnamentFrame, where selecting is
 * what a click does and not what a press does, so panning ACROSS a sticker
 * never leaves it selected behind.
 *
 * The middle button is nobody's: it always pans, from anywhere.
 *
 * It paints nothing: the card behind a text chip is OrnamentFrame's, drawn on
 * the same box that carries the rotation and the scale, so the frame and its
 * handles cannot drift apart.
 */
import { useState, useEffect, useRef, useCallback, type ReactNode } from 'react';
import { motion, useMotionValue } from 'framer-motion';
import { readCanvasUnlocked } from '../../../theme/useCanvasUnlock';
import { getCanvasViewport, getCanvasZoom, forwardPlanePress, wouldClosePlaneDouble } from '../canvasPan';
import { getSelectedOrnament } from './ornamentSelection';

/** Pointer travel (px) before a press counts as a drag — same as WidgetShell. */
export const DRAG_THRESHOLD_PX = 3;

export function OrnamentChip({ id, x, y, onMove, locked = false, children }: {
  /** Which ornament this is — the press rule reads the current selection. */
  id: string;
  x: number;
  y: number;
  onMove: (x: number, y: number) => void;
  locked?: boolean;
  children: ReactNode;
}) {
  const mx = useMotionValue(x);
  const my = useMotionValue(y);
  const [dragging, setDragging] = useState(false);
  const cleanupRef = useRef<(() => void) | null>(null);

  // Adopt store changes (another window, or the lock-transition reclaim).
  useEffect(() => { mx.set(x); }, [x, mx]);
  useEffect(() => { my.set(y); }, [y, my]);

  useEffect(() => () => { cleanupRef.current?.(); }, []);

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    // The middle button never belongs to a chip: hand it to the plane, which
    // pans from anywhere. (The canvas also claims it in the capture phase —
    // this keeps the chip honest if it is ever hosted somewhere else.)
    if (e.button === 1) { forwardPlanePress(e); return; }
    if (e.button !== 0) return;

    // Mine only while I am the one being worked on. A frozen chip is scenery;
    // so is an unselected one; and a press that closes a double-click is the
    // plane's travel gesture even when it lands on the selected chip — a
    // sticker must not be able to swallow the way OUT of the neighbourhood it
    // sits in.
    const mine = !locked
      && getSelectedOrnament() === id
      && !wouldClosePlaneDouble(e.clientX, e.clientY);
    // False = no plane took it: the canvas is locked, there is nothing to pan,
    // and the chip keeps its immediate drag rather than doing nothing at all.
    if (!mine && forwardPlanePress(e)) return;
    if (locked) return;
    e.preventDefault();
    e.stopPropagation();
    const captureEl = e.currentTarget as HTMLElement;
    const pointerId = e.pointerId;
    try { captureEl.setPointerCapture(pointerId); } catch { /* capture unsupported */ }
    const origin = { mxp: e.clientX, myp: e.clientY, ex: mx.get(), ey: my.get() };
    // Screen deltas → world units (the chip lives on the scaled plane). The
    // locked canvas has zoom pinned at 1. Read once — zoom cannot change
    // mid-drag (the wheel only zooms over the empty pan surface).
    const zoom = readCanvasUnlocked() ? getCanvasZoom() : 1;
    let moved = false;

    const clamp = (rx: number, ry: number) => {
      // Locked canvas: keep the chip reachable. Unlocked: the plane is endless.
      if (readCanvasUnlocked()) return { x: rx, y: ry };
      const { w, h } = getCanvasViewport();
      if (!w || !h) return { x: rx, y: ry };
      return { x: Math.max(8, Math.min(w - 170, rx)), y: Math.max(8, Math.min(h - 80, ry)) };
    };

    const onMoveEv = (ev: PointerEvent) => {
      if (!moved) {
        if (Math.hypot(ev.clientX - origin.mxp, ev.clientY - origin.myp) <= DRAG_THRESHOLD_PX) return;
        moved = true;
        setDragging(true);
      }
      const pos = clamp(
        origin.ex + (ev.clientX - origin.mxp) / zoom,
        origin.ey + (ev.clientY - origin.myp) / zoom,
      );
      mx.set(pos.x);
      my.set(pos.y);
    };
    const onUp = () => {
      try { captureEl.releasePointerCapture(pointerId); } catch { /* already released */ }
      cleanupRef.current?.();
      cleanupRef.current = null;
      if (!moved) return;
      setDragging(false);
      onMove(mx.get(), my.get());
    };
    /**
     * 🚨 The browser took the pointer back — no `pointerup` is coming. Not
     * `onUp` under another name: that one calls `onMove`, which WRITES the
     * position into the ornaments store. The sticker goes back where it was
     * picked up and nothing is persisted, which is what the comment below
     * already promised for every interrupted gesture on this canvas.
     */
    const onCancel = () => {
      try { captureEl.releasePointerCapture(pointerId); } catch { /* already released */ }
      cleanupRef.current?.();
      cleanupRef.current = null;
      if (!moved) return;
      setDragging(false);
      mx.set(origin.ex);
      my.set(origin.ey);
    };

    /**
     * 🚨 One drag at a time is what the single slot above ASSUMES, and nothing
     * was making it true — the same defect fixed in OrnamentFrame's
     * `startGesture`, in the file this one sits next to.
     *
     * A second press before the first `pointerup` overwrote the only cleanup
     * closure, and the first drag's two window listeners became unreachable:
     * its `pointermove` moved the sticker on every mouse move for the rest of
     * the session, and its `pointerup` fired again on EVERY click anywhere,
     * calling `onMove` — so the stranded drag did not just look wrong, it
     * WROTE that position into the ornaments store. It also outlived the
     * ornament's own unmount, which can only call the one slot.
     *
     * Two fingers on one sticker is an ordinary touch gesture, and a missed
     * `pointerup` on a mouse has the same shape (which is why
     * `setPointerCapture` sits in a try/catch above). Releasing the previous
     * drag makes the invariant true; like every other interrupted gesture on
     * this canvas it commits nothing.
     */
    cleanupRef.current?.();

    cleanupRef.current = () => {
      window.removeEventListener('pointermove', onMoveEv);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
    window.addEventListener('pointermove', onMoveEv);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }, [mx, my, onMove, locked, id]);

  return (
    <motion.div
      onPointerDown={onPointerDown}
      style={{
        position: 'absolute', top: 0, left: 0, x: mx, y: my,
        // Under the widgets (their z starts at 1); above the background.
        zIndex: 0,
        pointerEvents: 'auto',
        cursor: locked ? 'default' : dragging ? 'grabbing' : 'grab',
        userSelect: 'none',
        touchAction: 'none',
      }}
    >
      {children}
    </motion.div>
  );
}
