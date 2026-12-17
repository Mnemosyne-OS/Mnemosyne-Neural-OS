// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * widgetShellInteraction — the POINTER layer of WidgetShell: dragging a widget
 * by its header (with snap + clamp) and resizing it from any of its eight edges.
 *
 * Both hooks are self-contained window-level pointer machines: they own their own
 * listeners, their own cleanup ref, and they talk to the shell only through the
 * callbacks they are handed. Nothing here reads shell state or renders anything,
 * which is why they can live outside the 800-line component that used to carry
 * them. `HEADER_H` and `setBodyInteracting` come along because they belong to the
 * interaction, not to the panel's look — the drag clamp needs the header height,
 * and the body flag exists to pause backdrop animation DURING a drag/resize.
 */
import { useEffect, useCallback, useRef, type RefObject } from 'react';
import type { MotionValue } from 'framer-motion';
import { computeSnap, type WidgetRect } from '../../utils/snapUtils';
import { getCanvasZoom, HEADER_H } from '../canvas/canvasPan';

// ── Types ─────────────────────────────────────────────────────────────────────

export type ResizeDirection = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

// ── Hook: drag with clamp + snap ─────────────────────────────────────────────

/** Pointer travel (px) before a header press counts as a drag rather than a click. */
const DRAG_THRESHOLD_PX = 3;

export function useDrag(
  x: MotionValue<number>,
  y: MotionValue<number>,
  getSize: () => { w: number; h: number },
  canvasRef: RefObject<HTMLDivElement | null>,
  getOthers: () => WidgetRect[],
  onEnd: (x: number, y: number) => void,
  onGuide: (gx: number | null, gy: number | null) => void,
  onDraggingChange?: (dragging: boolean) => void,
  /** Unlocked (endless) canvas: keep widget-to-widget magnetism, drop every
   *  viewport clamp — the widget may be parked anywhere on the plane. */
  unbounded?: boolean,
): { onPointerDown: (e: React.PointerEvent) => void } {
  const dragging = useRef(false);
  const origin   = useRef({ mx: 0, my: 0, ex: 0, ey: 0 });
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      if (cleanupRef.current) cleanupRef.current();
    };
  }, []);

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, input, select, a')) return;
    e.preventDefault();
    // Capture the pointer so move/up keep firing even when the cursor passes over
    // another widget's iframe (e.g. a cartridge). Without this, the iframe swallows
    // the pointerup and the drag never ends — the widget stays glued to the cursor.
    const captureEl = e.currentTarget as HTMLElement;
    const pointerId = e.pointerId;
    try { captureEl.setPointerCapture(pointerId); } catch { /* capture unsupported */ }
    dragging.current = true;
    // Defer the "is dragging" flag (and its snap-on-release) until the pointer has
    // actually traveled. A press that doesn't move is a focus click, not a drag, so
    // it must NOT run computeSnap on release — that snapped the widget to the nearest
    // guide, making it jump on a mere click.
    let moved = false;
    origin.current = { mx: e.clientX, my: e.clientY, ex: x.get(), ey: y.get() };
    // Pointer deltas are SCREEN pixels; the widget lives on the world plane
    // (screen = world * zoom + pan), so a world move is the delta / zoom.
    // Locked canvas has zoom pinned at 1. Read once: zoom cannot change
    // mid-drag (the wheel only zooms over the empty pan surface).
    const zoom = unbounded ? getCanvasZoom() : 1;

    const clamp = (rawX: number, rawY: number) => {
      const { w, h } = getSize();
      if (unbounded) {
        // Endless canvas: no edges to clamp against. Huge dimensions keep the
        // right/bottom edge guides unreachable while widget-to-widget snapping
        // (and the world-origin guides at 0,0) still work.
        const s = computeSnap(rawX, rawY, w, h, 1e9, 1e9, getOthers());
        return { x: s.x, y: s.y, guideX: s.guideX, guideY: s.guideY };
      }
      const cW = canvasRef.current?.clientWidth  ?? 0;
      const cH = canvasRef.current?.clientHeight ?? 0;
      const s = computeSnap(rawX, rawY, w, h, cW || 9999, cH || 9999, getOthers());
      // Canvas not measured yet (0 during boot crossfade / embedding banner reflow /
      // mount cascade): clamping against 0 collapses the range to {0}, pinning every
      // widget to y=0 — draggable on the X axis only and shoved up under the shell
      // header. Skip the clamp until the canvas reports a real size.
      if (!cW || !cH) return { x: s.x, y: s.y, guideX: s.guideX, guideY: s.guideY };
      // A widget that fits stays fully in view → range [0, canvas - size] (unchanged).
      // A widget as tall/wide as the canvas would see that range collapse to {0} and
      // get locked to the top on a single axis. Fall back to "keep the grabbable
      // header on-screen" so it remains freely movable on BOTH axes.
      const maxX = w <= cW ? cW - w : cW - HEADER_H;
      const maxY = h <= cH ? cH - h : cH - HEADER_H;
      return {
        x: Math.max(0, Math.min(maxX, s.x)),
        y: Math.max(0, Math.min(maxY, s.y)),
        guideX: s.guideX,
        guideY: s.guideY,
      };
    };

    const onMove = (ev: PointerEvent) => {
      if (!dragging.current) return;
      if (!moved) {
        if (Math.hypot(ev.clientX - origin.current.mx, ev.clientY - origin.current.my) <= DRAG_THRESHOLD_PX) return;
        moved = true;
        onDraggingChange?.(true); // a real drag starts here (drops blur, shows overlay)
      }
      const rawX = origin.current.ex + (ev.clientX - origin.current.mx) / zoom;
      const rawY = origin.current.ey + (ev.clientY - origin.current.my) / zoom;
      const pos = clamp(rawX, rawY);
      x.set(pos.x); y.set(pos.y);
      onGuide(pos.guideX, pos.guideY);
    };

    /** Stop listening, drop the capture, forget the gesture. Shared by both ends. */
    const release = () => {
      dragging.current = false;
      try { captureEl.releasePointerCapture(pointerId); } catch { /* already released */ }
      if (cleanupRef.current) cleanupRef.current();
      cleanupRef.current = null;
    };

    const onUp = (ev: PointerEvent) => {
      release();
      // Pure click (no travel past the threshold): focus only — never snap/reposition.
      if (!moved) return;
      onDraggingChange?.(false);
      const rawX = origin.current.ex + (ev.clientX - origin.current.mx) / zoom;
      const rawY = origin.current.ey + (ev.clientY - origin.current.my) / zoom;
      const pos = clamp(rawX, rawY);
      x.set(pos.x); y.set(pos.y);
      onEnd(pos.x, pos.y); onGuide(null, null);
    };

    /**
     * 🚨 The browser TOOK the pointer back — a touch promoted to a scroll, the
     * window losing system focus, a `touch-action` giving way. There is no
     * `pointerup` after this, ever.
     *
     * A cancelled gesture is not a finished one, so this is NOT `onUp` under
     * another name: the window goes back where it was picked up and NOTHING is
     * committed. Aliasing the two would persist a position the human never
     * chose, through the same `onEnd` the sweep spent today keeping orphaned
     * handlers away from.
     */
    const onCancel = () => {
      release();
      if (!moved) return;
      x.set(origin.current.ex);
      y.set(origin.current.ey);
      onDraggingChange?.(false);
      onGuide(null, null);
    };

    // 🚨 One gesture at a time is what this single slot ASSUMES, and nothing
    // was making it true. A second press before the first release overwrote the
    // only closure, and the first gesture two window listeners became
    // unreachable: its `pointermove` keeps moving the window on every mouse
    // move for the rest of the session, its `pointerup` still commits a
    // position through `onEnd`, and both outlive the unmount effect above,
    // which can only call the one slot. Two fingers on a title bar is an
    // ordinary touch gesture; a missed `pointerup` has the same shape, which is
    // why `setPointerCapture` sits in a try/catch here.
    cleanupRef.current?.();

    cleanupRef.current = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }, [x, y, canvasRef, getSize, getOthers, onEnd, onGuide, onDraggingChange, unbounded]);

  return { onPointerDown };
}

// ── Hook: resize ─────────────────────────────────────────────────────────────

export function useResize(
  x: MotionValue<number>,
  y: MotionValue<number>,
  width: MotionValue<number>,
  height: MotionValue<number>,
  minW: number, minH: number,
  canvasRef: RefObject<HTMLDivElement | null>,
  onResizeEnd: (w: number, h: number) => void,
  onDragEnd: (x: number, y: number) => void,
  onResizingChange?: (resizing: boolean) => void,
  onActiveDirChange?: (dir: ResizeDirection | null) => void,
  /** Unlocked (endless) canvas: the size caps must not depend on the widget's
   *  position — a widget parked at x=3000 would otherwise be stuck at minW. */
  unbounded?: boolean,
): { onPointerDown: (e: React.PointerEvent, dir: ResizeDirection) => void } {
  const resizing = useRef(false);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      if (cleanupRef.current) cleanupRef.current();
    };
  }, []);

  const onPointerDown = useCallback((e: React.PointerEvent, dir: ResizeDirection) => {
    e.stopPropagation(); e.preventDefault();
    // Capture the pointer so resize keeps tracking over iframes (cartridges) and
    // the pointerup is never swallowed — same fix as the header drag.
    const captureEl = e.currentTarget as HTMLElement;
    const pointerId = e.pointerId;
    try { captureEl.setPointerCapture(pointerId); } catch { /* capture unsupported */ }
    resizing.current = true;
    onResizingChange?.(true);
    onActiveDirChange?.(dir);

    const mx = e.clientX;
    const my = e.clientY;
    
    const startX = x.get();
    const startY = y.get();
    const startW = width.get();
    const startH = height.get();
    
    const rightEdge = startX + startW;
    const bottomEdge = startY + startH;
    
    const cW = canvasRef.current?.clientWidth ?? 9999;
    const cH = canvasRef.current?.clientHeight ?? 9999;
    // Same zoom rule as the drag: screen deltas → world units. Locked = 1.
    const zoom = unbounded ? getCanvasZoom() : 1;

    // Locked canvas: each direction is capped by the distance to the canvas
    // edge (positional). Unlocked: there are no edges — cap to the viewport
    // SIZE (in world units), so the cap never collapses for a widget parked
    // far away.
    const capW = (positional: number) => Math.max(minW, unbounded ? cW / zoom : positional);
    const capH = (positional: number) => Math.max(minH, unbounded ? cH / zoom : positional);

    const onMove = (ev: PointerEvent) => {
      if (!resizing.current) return;
      const dx = (ev.clientX - mx) / zoom;
      const dy = (ev.clientY - my) / zoom;

      let newW = startW;
      let newH = startH;
      let newX = startX;
      let newY = startY;

      // Horizontal resize
      if (dir.includes('w')) {
        const maxAllowedW = capW(rightEdge);
        newW = Math.min(maxAllowedW, Math.max(minW, startW - dx));
        newX = rightEdge - newW;
      } else if (dir.includes('e')) {
        const maxAllowedW = capW(cW - startX);
        newW = Math.min(maxAllowedW, Math.max(minW, startW + dx));
      }

      // Vertical resize
      if (dir.includes('n')) {
        const maxAllowedH = capH(bottomEdge);
        newH = Math.min(maxAllowedH, Math.max(minH, startH - dy));
        newY = bottomEdge - newH;
      } else if (dir.includes('s')) {
        const maxAllowedH = capH(cH - startY);
        newH = Math.min(maxAllowedH, Math.max(minH, startH + dy));
      }

      width.set(newW);
      height.set(newH);
      x.set(newX);
      y.set(newY);
    };

    /** Stop listening, drop the capture, forget the gesture. Shared by both ends. */
    const release = () => {
      resizing.current = false;
      onResizingChange?.(false);
      onActiveDirChange?.(null);
      try { captureEl.releasePointerCapture(pointerId); } catch { /* already released */ }
      if (cleanupRef.current) cleanupRef.current();
      cleanupRef.current = null;
    };

    /**
     * 🚨 The browser took the pointer back; no `pointerup` will follow. The
     * window returns to the size AND the corner it had, and neither
     * `onResizeEnd` nor `onDragEnd` is called — a cancelled resize must not
     * reach the layout file. Restoring x/y matters as much as w/h here: the
     * north and west handles move the origin as they resize.
     */
    const onCancel = () => {
      release();
      width.set(startW);
      height.set(startH);
      x.set(startX);
      y.set(startY);
    };

    const onUp = (ev: PointerEvent) => {
      release();

      const dx = (ev.clientX - mx) / zoom;
      const dy = (ev.clientY - my) / zoom;
      
      let newW = startW;
      let newH = startH;
      let newX = startX;
      let newY = startY;
      
      if (dir.includes('w')) {
        const maxAllowedW = capW(rightEdge);
        newW = Math.min(maxAllowedW, Math.max(minW, startW - dx));
        newX = rightEdge - newW;
      } else if (dir.includes('e')) {
        const maxAllowedW = capW(cW - startX);
        newW = Math.min(maxAllowedW, Math.max(minW, startW + dx));
      }
      
      if (dir.includes('n')) {
        const maxAllowedH = capH(bottomEdge);
        newH = Math.min(maxAllowedH, Math.max(minH, startH - dy));
        newY = bottomEdge - newH;
      } else if (dir.includes('s')) {
        const maxAllowedH = capH(cH - startY);
        newH = Math.min(maxAllowedH, Math.max(minH, startH + dy));
      }
      
      width.set(newW);
      height.set(newH);
      x.set(newX);
      y.set(newY);
      
      onResizeEnd(newW, newH);
      if (newX !== startX || newY !== startY) {
        onDragEnd(newX, newY);
      }
    };

    // 🚨 One gesture at a time is what this single slot ASSUMES, and nothing
    // was making it true. A second press before the first release overwrote the
    // only closure, and the first gesture two window listeners became
    // unreachable: its `pointermove` keeps moving the window on every mouse
    // move for the rest of the session, its `pointerup` still commits a
    // position through `onEnd`, and both outlive the unmount effect above,
    // which can only call the one slot. Two fingers on a title bar is an
    // ordinary touch gesture; a missed `pointerup` has the same shape, which is
    // why `setPointerCapture` sits in a try/catch here.
    cleanupRef.current?.();

    cleanupRef.current = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }, [x, y, width, height, minW, minH, canvasRef, onResizeEnd, onDragEnd, onResizingChange, onActiveDirChange, unbounded]);

  return { onPointerDown };
}

// ── Constants ────────────────────────────────────────────────────────────────

// Defined with the placement rules (canvasPan), which reason about the bar
// too; re-exported here, where every shell has always read it.
export { HEADER_H };

/**
 * Ref-counted body flag set while ANY widget is being dragged/resized. Lets the
 * decorative canvas backgrounds (CSS-animated ∞, rAF NeuralBackdrop) pause their
 * per-frame work so the compositor isn't re-painting an animated backdrop on every
 * interaction frame — which is what made resizing a heavy/blurred widget feel frozen.
 */
let interactingCount = 0;
export function setBodyInteracting(on: boolean): void {
  interactingCount = Math.max(0, interactingCount + (on ? 1 : -1));
  document.body.classList.toggle('mnemo-widget-interacting', interactingCount > 0);
}

export const getCursorForDir = (dir: ResizeDirection | null): string => {
  if (!dir) return 'auto';
  if (dir === 'n' || dir === 's') return 'ns-resize';
  if (dir === 'e' || dir === 'w') return 'ew-resize';
  if (dir === 'nw' || dir === 'se') return 'nwse-resize';
  if (dir === 'ne' || dir === 'sw') return 'nesw-resize';
  return 'auto';
};
