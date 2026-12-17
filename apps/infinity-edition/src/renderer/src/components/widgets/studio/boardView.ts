// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * boardView — where the eye is on the board.
 *
 * Its own module so both the board and one plane can name it without importing
 * each other: the board renders the planes, and a plane needs the view to place
 * itself. A type-only cycle is harmless, and a module that is only a type is
 * clearer than a cycle nobody has to think about.
 *
 * @module studio/boardView
 */

/**
 * Pan in screen px, the zoom the world is drawn at, and the angle the whole
 * working plane is turned by.
 *
 * `rot` turns the PLANE, never the pictures on it: a plane's own `rot` is a
 * property of that picture and survives an export, this one is where the head
 * is tilted and changes nothing that leaves the studio.
 *
 * Absent on a view stored before it existed, which reads as 0.
 */
export interface BoardView { x: number; y: number; zoom: number; rot?: number }

/** Turning the plane by a quarter is the gesture; the free angle is the slider. */
export const VIEW_TURN_STEP = 90;

/**
 * How far a plane may be zoomed out, and in.
 *
 * Wide on purpose (field 2026-09-30, « débloquer le zoom, plus de
 * profondeur »): out far enough to see a board of a hundred tries at once, in
 * far enough to see a picture's own pixels. The stored view is read back
 * within the SAME bounds (studioDocs), or a deep zoom snaps back on reload.
 */
export const ZOOM_MIN = 0.02;
export const ZOOM_MAX = 20;
/**
 * From this many screen pixels per picture pixel, a picture is drawn with its
 * pixels square instead of blurred between them: zoomed that deep, the person
 * is looking AT the pixels. Measured on the picture's own width, not on the
 * board's zoom alone (a 4 000 px photo at ×4 is still far from its pixels).
 */
export const PIXEL_SCALE = 3;

/** Whether a picture shown at this width is deep enough in to draw its pixels square. */
export function showsPixels(shownWidth: number, naturalWidth: number): boolean {
  return naturalWidth > 0 && shownWidth / naturalWidth >= PIXEL_SCALE;
}

/** A rectangle on the board, in world units. */
export interface WorldBox { x: number; y: number; w: number; h: number }

/**
 * The view that puts these boxes in the middle of a viewport, as large as fits.
 *
 * `rot` is left out on purpose: the board turns around the centre of the
 * viewport, so a box centred there stays centred whatever the tilt, and the
 * caller keeps the human's own angle. null for no boxes, or a viewport that
 * has not been laid out yet (a zoom computed on a 0 px box is not a zoom).
 */
export function frameBoxes(
  boxes: readonly WorldBox[], vw: number, vh: number,
  { pad = 80, maxZoom = 1.5 }: { pad?: number; maxZoom?: number } = {},
): Omit<BoardView, 'rot'> | null {
  if (boxes.length === 0 || !(vw > 0) || !(vh > 0)) return null;
  const minX = Math.min(...boxes.map(b => b.x));
  const minY = Math.min(...boxes.map(b => b.y));
  const maxX = Math.max(...boxes.map(b => b.x + b.w));
  const maxY = Math.max(...boxes.map(b => b.y + b.h));
  const zoom = Math.max(ZOOM_MIN, Math.min(maxZoom, Math.min(vw / (maxX - minX + pad), vh / (maxY - minY + pad))));
  return {
    zoom,
    x: vw / 2 - ((minX + maxX) / 2) * zoom,
    y: vh / 2 - ((minY + maxY) / 2) * zoom,
  };
}

/** How tall the floating text bar is, and how far it keeps from the text (screen px). */
export const TEXT_BAR_H = 38;
const TEXT_BAR_GAP = 8;
/** A width the bar is assumed to need when clamping it inside the board. */
export const TEXT_BAR_W = 420;

/**
 * Where the text bar floats (doc 92 §22.1): just ABOVE the text on screen,
 * below it when the text touches the top of the board, and never outside the
 * board. `box` is the text plane on screen, `room` the board's size.
 */
export function textBarSpot(
  box: { left: number; top: number; bottom: number }, room: { w: number; h: number },
): { left: number; top: number } {
  const above = box.top - TEXT_BAR_H - TEXT_BAR_GAP;
  const top = above >= 4 ? above : Math.min(box.bottom + TEXT_BAR_GAP, Math.max(4, room.h - TEXT_BAR_H - 4));
  const left = Math.max(4, Math.min(box.left, room.w - TEXT_BAR_W - 4));
  return { left: Math.round(left), top: Math.round(top) };
}
