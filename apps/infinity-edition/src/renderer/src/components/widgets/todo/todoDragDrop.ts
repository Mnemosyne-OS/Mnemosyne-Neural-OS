// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoDragDrop — the plumbing every drag inside the todo widget shares.
 *
 * 🚨 THE DROP IS HANDLED NATIVELY, NOT WITH REACT'S onDrop.
 *
 * Two facts collide. The canvas root listens for dragover/drop to import files
 * (CanvasCapture), and React delegates its own events at the app ROOT, which
 * sits above the canvas. So on the way up, the canvas's native listener fires
 * BEFORE any React handler inside it: `stopPropagation()` in a row's onDrop is
 * already too late, and the capture dialog opens over a gesture that was about
 * ordering a list. Stopping the event on the ZONE keeps the canvas out of it,
 * and that also stops React from ever seeing it — hence one delegated native
 * listener per zone, which is what this hook is.
 *
 * The studio's layer panel learned this first (PlaneLayers): same fix, same
 * reason, written here once because the todo widget needs two of them (a
 * project's list, the list manager).
 *
 * 🪤 The zone is passed as an ELEMENT, not a ref: a project's list is
 * unmounted whenever another view or the manager is open, and an
 * effect keyed on a ref would never learn that the element it listened to is
 * gone (or that a new one arrived).
 */
import { useEffect, useRef } from 'react';

export interface DropAnchor {
  /** The row the pointer is over. */
  id: string;
  /** True when the drop aims at the gap ABOVE that row. */
  before: boolean;
}

/** The value of `attr` on the closest element under the pointer that carries
 *  it, or null when the pointer is not over one. */
export function valueAt(e: DragEvent, attr: string): string | null {
  const target = e.target as HTMLElement | null;
  const el = target?.closest?.(`[${attr}]`);
  if (!(el instanceof HTMLElement)) return null;
  return el.getAttribute(attr);
}

/**
 * Which gap of a vertical list the pointer is in.
 *
 * 🚨 A drop with no readable coordinate aims ABOVE the row it landed on. An
 * unknown position must not silently become "one lower" every single time,
 * which is what taking the midpoint of a zero-height box would do.
 */
export function anchorAt(e: DragEvent, attr: string): DropAnchor | null {
  const target = e.target as HTMLElement | null;
  const el = target?.closest?.(`[${attr}]`);
  if (!(el instanceof HTMLElement)) return null;
  const id = el.getAttribute(attr);
  if (!id) return null;
  const box = el.getBoundingClientRect();
  const y = Number.isFinite(e.clientY) ? e.clientY : box.top;
  return { id, before: y < box.top + box.height / 2 };
}

export interface DropZoneHandlers {
  /** Is one of OUR drags in flight? A file dragged in from the desktop must
   *  reach the canvas capture flow untouched. */
  enabled: () => boolean;
  onOver: (e: DragEvent) => void;
  onDrop: (e: DragEvent) => void;
  /** The pointer left the zone: drop any highlight it was drawing. */
  onLeave?: () => void;
  /**
   * Scroll the zone when the pointer nears its top or bottom edge.
   *
   * Without it, a task at the bottom of a long list cannot be dragged to the
   * top: a drag holds the pointer captive, the wheel is not an answer while a
   * row is in the air, and the destination is simply off screen.
   */
  autoScroll?: boolean;
}

/** How close to an edge the list starts moving, and the fastest it goes. */
const EDGE_PX = 52;
const MAX_STEP_PX = 16;

/**
 * Makes `el` a drop zone for the widget's own drags.
 *
 * The handlers are read through a ref, so a re-render does not detach and
 * re-attach the listeners mid-gesture.
 */
export function useDropZone(el: HTMLElement | null, handlers: DropZoneHandlers): void {
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    if (!el) return;

    // The edge scroll runs on its own frame loop rather than on dragover: the
    // pointer can sit perfectly still at the edge, and a list that only moves
    // while the mouse jitters is a list that does not move.
    let frame = 0;
    let speed = 0;

    const stepScroll = (): void => {
      frame = 0;
      if (!speed) return;
      el.scrollTop += speed;
      frame = requestAnimationFrame(stepScroll);
    };

    const setSpeed = (value: number): void => {
      speed = value;
      if (value && !frame) frame = requestAnimationFrame(stepScroll);
    };

    /** Project rule 13: the loop is cancelled on every exit, not just on drop. */
    const stopScroll = (): void => {
      speed = 0;
      if (frame) { cancelAnimationFrame(frame); frame = 0; }
    };

    const edgeScroll = (e: DragEvent): void => {
      if (!ref.current.autoScroll) return;
      const box = el.getBoundingClientRect();
      const y = e.clientY;
      // 🎭 No coordinate is not "at the top": an unreadable pointer must leave
      // the list exactly where the person put it.
      if (!Number.isFinite(y) || box.height <= 0) { stopScroll(); return; }
      const fromTop = y - box.top;
      const fromBottom = box.bottom - y;
      if (fromTop < EDGE_PX) setSpeed(-Math.ceil(MAX_STEP_PX * (1 - Math.max(0, fromTop) / EDGE_PX)));
      else if (fromBottom < EDGE_PX) setSpeed(Math.ceil(MAX_STEP_PX * (1 - Math.max(0, fromBottom) / EDGE_PX)));
      else stopScroll();
    };

    const onOver = (e: DragEvent): void => {
      if (!ref.current.enabled()) return;
      e.stopPropagation();
      // Without this the drop is never legal and nothing ever lands.
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      edgeScroll(e);
      ref.current.onOver(e);
    };

    const onDrop = (e: DragEvent): void => {
      stopScroll();
      if (!ref.current.enabled()) return;
      e.stopPropagation();
      e.preventDefault();
      ref.current.onDrop(e);
    };

    const onLeave = (e: DragEvent): void => {
      // Fires for every child too; only the one that actually leaves the zone
      // counts, or the highlight flickers off between two rows.
      const to = e.relatedTarget;
      if (to instanceof Node && el.contains(to)) return;
      stopScroll();
      ref.current.onLeave?.();
    };

    // A drag released anywhere (outside the zone, on another window, ESC) ends
    // here too: dragend is the only event that always arrives.
    const onEnd = (): void => stopScroll();

    el.addEventListener('dragover', onOver);
    el.addEventListener('drop', onDrop);
    el.addEventListener('dragleave', onLeave);
    document.addEventListener('dragend', onEnd);
    return () => {
      stopScroll();
      el.removeEventListener('dragover', onOver);
      el.removeEventListener('drop', onDrop);
      el.removeEventListener('dragleave', onLeave);
      document.removeEventListener('dragend', onEnd);
    };
  }, [el]);
}

/**
 * What a dragged row hands to the drag layer.
 *
 * Chromium refuses to start a drag with an empty payload, so something has to
 * be written even though the id itself travels in a ref (the dataTransfer is
 * unreadable during dragover, which is when the highlight has to be decided).
 */
export function startRowDrag(e: React.DragEvent, id: string): void {
  if (!e.dataTransfer) return;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', id);
}
