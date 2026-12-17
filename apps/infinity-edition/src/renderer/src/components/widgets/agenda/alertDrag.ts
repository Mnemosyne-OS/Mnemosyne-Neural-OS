// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * alertDrag — dragging a ringing alert onto a day of the Agenda to put the
 * thing off: an appointment's card, or a task's.
 *
 * The alert rails are portalled to the screen and the Agenda lives on the
 * board's plane, so the two share no parent to pass a drop through. They meet
 * on the DOM instead: every place a day can be dropped on carries
 * `data-agenda-drop` and `data-date` (the week grid's columns and day headers,
 * the month grid's cells), and the drop is resolved from what lies under the
 * pointer when it is released.
 *
 * - `slot` (a week or day column): the day AND the hour under the pointer, read
 *   from the column's DISPLAYED rectangle, which already carries the board's
 *   zoom and the grid's scroll.
 * - `day` (a header, a month cell): the day only; the caller keeps the hour the
 *   thing already had.
 *
 * A release anywhere else is not a drop: nothing is written and the alert stays.
 *
 * @module widgets/agenda/alertDrag
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { dayKeyStart } from './agendaShared';

/** Screen pixels a press must travel before it is a drag rather than a click. */
const DRAG_THRESHOLD_PX = 5;
/** Dropped times land on the quarter hour, like the grid's own gestures. */
const SNAP_MINUTES = 15;
const DAY_MINUTES = 24 * 60;

export const AGENDA_DROP_ATTR = 'data-agenda-drop';

export interface AlertDropTarget {
  /** YYYY-MM-DD. */
  dayKey: string;
  /** Minute of the day under the pointer, or null when the target is a whole day. */
  minute: number | null;
}

/** What lies under this screen point that a day can be dropped on, or null. */
export function dropTargetAt(x: number, y: number, doc: Document = document): AlertDropTarget | null {
  if (typeof doc.elementsFromPoint !== 'function') return null;
  for (const el of doc.elementsFromPoint(x, y)) {
    const host = el.closest(`[${AGENDA_DROP_ATTR}]`);
    if (!host) continue;
    const key = host.getAttribute('data-date') ?? '';
    if (dayKeyStart(key) === null) continue;
    if (host.getAttribute(AGENDA_DROP_ATTR) !== 'slot') return { dayKey: key, minute: null };
    const rect = host.getBoundingClientRect();
    if (rect.height <= 0) return { dayKey: key, minute: null };
    const raw = ((y - rect.top) / rect.height) * DAY_MINUTES;
    const snapped = Math.round(raw / SNAP_MINUTES) * SNAP_MINUTES;
    return { dayKey: key, minute: Math.min(DAY_MINUTES - SNAP_MINUTES, Math.max(0, snapped)) };
  }
  return null;
}

/**
 * The instant a drop means: the target's day at the minute under the pointer,
 * or, on a whole-day target, at the hour `keepTimeOf` already had (09:00 when
 * it had none). Null when the day cannot be read.
 */
export function dropInstant(target: AlertDropTarget, keepTimeOf: number | null): number | null {
  const start = dayKeyStart(target.dayKey);
  if (start === null) return null;
  const d = new Date(start);
  let minute = target.minute;
  if (minute === null) {
    if (keepTimeOf !== null && Number.isFinite(keepTimeOf)) {
      const k = new Date(keepTimeOf);
      minute = k.getHours() * 60 + k.getMinutes();
    } else {
      minute = 9 * 60;
    }
  }
  // Built from calendar fields, so a day with a clock change keeps its hour.
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(minute / 60), minute % 60, 0, 0).getTime();
}

export interface AlertDragState<T> {
  payload: T;
  x: number;
  y: number;
  /** What the pointer is over right now; null = releasing here drops nothing. */
  target: AlertDropTarget | null;
}

export interface AlertDrag<T> {
  /** The drag in flight, for drawing its ghost; null when none. */
  drag: AlertDragState<T> | null;
  /** Put on the card: a press that travels becomes a drag of `payload`. */
  begin: (e: React.PointerEvent<HTMLElement>, payload: T) => void;
}

/**
 * Turns a press on an alert card into a drag towards the Agenda.
 *
 * `onStart` runs once, when the press becomes a drag (the rail opens the
 * Agenda on its week). `onDrop` runs when it is released over a day. A press on
 * one of the card's buttons is left alone, and so is a press that never moves.
 */
export function useAlertDrag<T>(onStart: (payload: T) => void, onDrop: (payload: T, target: AlertDropTarget) => void): AlertDrag<T> {
  const [drag, setDrag] = useState<AlertDragState<T> | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const onStartRef = useRef(onStart);
  const onDropRef = useRef(onDrop);
  onStartRef.current = onStart;
  onDropRef.current = onDrop;

  // A rail that unmounts mid-drag (the ring was answered elsewhere) must not
  // leave its listeners on the window.
  useEffect(() => () => { stopRef.current?.(); }, []);

  const begin = useCallback((e: React.PointerEvent<HTMLElement>, payload: T) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, [role="button"], input, select')) return;
    stopRef.current?.();
    const downX = e.clientX;
    const downY = e.clientY;
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      if (!moved) {
        if (Math.hypot(ev.clientX - downX, ev.clientY - downY) < DRAG_THRESHOLD_PX) return;
        moved = true;
        onStartRef.current(payload);
      }
      ev.preventDefault();
      setDrag({ payload, x: ev.clientX, y: ev.clientY, target: dropTargetAt(ev.clientX, ev.clientY) });
    };
    const stop = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      stopRef.current = null;
      setDrag(null);
    };
    const onUp = (ev: PointerEvent) => {
      const target = moved ? dropTargetAt(ev.clientX, ev.clientY) : null;
      stop();
      if (target) onDropRef.current(payload, target);
    };
    const onCancel = () => stop();

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    stopRef.current = stop;
  }, []);

  return { drag, begin };
}
