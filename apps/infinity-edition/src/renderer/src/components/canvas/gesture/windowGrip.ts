// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * windowGrip — move ONE window by hand (doc 106, 2026-10-01).
 *
 * Tony: « quand le doigt passe près du coin gauche d'une app ou d'un widget,
 * une réaction circulaire apparaît qui verrouille le pincement, et là on ne
 * déplace pas le canvas mais uniquement la fenêtre ».
 *
 *  1. The aim comes within {@link GRIP_RADIUS} of a window's top-left corner:
 *     a ring appears there (the grip is offered).
 *  2. A pinch starting while the ring is up takes THAT window: the pan
 *     deltas move the window, the board stays put (the grip is locked).
 *  3. The pinch opens: the window is put down where it is, and saved.
 *
 * Status and requests travel as window events, like every other channel of
 * the gesture engine: the engine publishes, GestureCursor draws the ring,
 * WidgetShell moves itself. Pure helpers plus two tiny module values.
 *
 * @module components/canvas/gesture/windowGrip
 */

/** How close to a window's top-left corner the aim must come (screen px). */
export const GRIP_RADIUS = 44;

/** A window's top-left corner on screen. */
export interface GripCorner {
  id: string;
  x: number;
  y: number;
}

/** The nearest corner within {@link GRIP_RADIUS} of (x, y), or null. */
export function gripAt(x: number, y: number, corners: readonly GripCorner[]): GripCorner | null {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  let best: GripCorner | null = null;
  let bestD = GRIP_RADIUS;
  for (const c of corners) {
    const d = Math.hypot(c.x - x, c.y - y);
    if (d <= bestD) { best = c; bestD = d; }
  }
  return best;
}

/**
 * Once offered, the grip is kept out to this distance (screen px). Field
 * report 2026-10-01: « la prise des coins marche pas très bien ». Closing a
 * pinch pulls the fingertip toward the thumb, so the aim leaves the corner
 * in the very frames before the pinch counts, and the ring was gone by the
 * time it closed. Offer close, keep wide.
 */
export const GRIP_KEEP_RADIUS = 96;
/** The aim may leave even the keep radius this long (a blurred frame, the
 *  pinch closing) without dropping the grip. */
export const GRIP_GRACE_MS = 450;

/** The grip on offer, and when the aim last held it. */
export interface GripOffer {
  corner: GripCorner;
  seenT: number;
}

/**
 * Advance the offer one frame. A new corner within {@link GRIP_RADIUS} wins;
 * the corner already offered stays while the aim is within
 * {@link GRIP_KEEP_RADIUS}, or for {@link GRIP_GRACE_MS} after it left. The
 * kept corner is re-read from `corners`: a window that moved or closed is
 * followed or dropped, never offered where it was.
 */
export function stepGripOffer(
  prev: GripOffer | null,
  x: number,
  y: number,
  corners: readonly GripCorner[],
  t: number,
): GripOffer | null {
  const near = gripAt(x, y, corners);
  if (near) return { corner: near, seenT: t };
  if (!prev) return null;
  const corner = corners.find(c => c.id === prev.corner.id);
  if (!corner) return null;
  if (Number.isFinite(x) && Number.isFinite(y) && Math.hypot(corner.x - x, corner.y - y) <= GRIP_KEEP_RADIUS) {
    return { corner, seenT: t };
  }
  return t - prev.seenT <= GRIP_GRACE_MS ? { corner, seenT: prev.seenT } : null;
}

/**
 * The top-left corners of the visible windows on the board. A window under
 * another is still offered: its corner is a place the human can see.
 */
export function windowCorners(root: ParentNode = document): GripCorner[] {
  const out: GripCorner[] = [];
  for (const el of root.querySelectorAll<HTMLElement>('[data-widget-id]')) {
    if (el.style.display === 'none' || el.style.visibility === 'hidden') continue;
    const id = el.getAttribute('data-widget-id');
    const r = el.getBoundingClientRect();
    if (!id || r.width === 0 || r.height === 0) continue;
    out.push({ id, x: r.left, y: r.top });
  }
  return out;
}

/** What the ring shows: nothing, a grip offered, or a grip held. */
export interface WindowGripStatus {
  id: string | null;
  x: number;
  y: number;
  locked: boolean;
}

export const WINDOW_GRIP_EVENT = 'mnemo:gesture-window-grip';
const NONE: WindowGripStatus = { id: null, x: 0, y: 0, locked: false };
let grip: WindowGripStatus = NONE;

/** Publish the ring. Repeats of the same status are not re-sent. */
export function setWindowGrip(next: WindowGripStatus): void {
  if (next.id === grip.id && next.locked === grip.locked && next.x === grip.x && next.y === grip.y) return;
  grip = next;
  window.dispatchEvent(new CustomEvent<WindowGripStatus>(WINDOW_GRIP_EVENT, { detail: next }));
}

export function clearWindowGrip(): void {
  setWindowGrip(NONE);
}

export function getWindowGrip(): WindowGripStatus {
  return grip;
}

// The move request itself lives in canvasPan.ts, with the board's other
// requests: WidgetShell, which answers it, already imports that module.
export { GESTURE_WINDOW_MOVE_EVENT, requestWindowMove, type WindowMoveRequest } from '../canvasPan';
