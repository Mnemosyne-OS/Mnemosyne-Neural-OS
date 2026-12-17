// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * imageViewerModel.ts — what one image read came back with, and the view it
 * deserves. Pure, so the two surfaces of the viewer (the main pane and the
 * filmstrip) cannot disagree, and so a cache entry keeps the WHOLE verdict:
 * caching only the URL collapsed "no longer on disk" into "could not read"
 * the moment the human stepped away and back (review 2026-09-02).
 */

/** The pixels, or why there are none. */
export interface ReadResult {
  url: string | null;
  /** The file is no longer where memory says it is (moved or deleted). */
  missing: boolean;
}

export type ViewerView =
  | { state: 'loading' }
  | { state: 'error' }
  | { state: 'missing' }
  | { state: 'ok'; url: string };

/**
 * The main process answers `dialog:readFile` with this exact sentence when the
 * path is not on disk (`main/ipc/displayHandlers.ts`). Matched on the message
 * because the channel carries no code; a different refusal (a path outside the
 * home directory, an extension the bridge does not read) is NOT a missing
 * file and must not be reported as one.
 */
export const READ_FILE_NOT_FOUND = /does not exist|ENOENT/i;

/** What the canvas reader (stickers:imageData) serves: main's STICKER_EXTENSIONS. */
const CANVAS_READER_EXT = /\.(png|webp|gif|svg|jpe?g|apng|avif|bmp)$/i;

/** Displayable images are read through the canvas reader, which is not
 *  fenced to the home folder: a vault can watch a folder on another drive. */
export function usesCanvasReader(path: string): boolean {
  return CANVAS_READER_EXT.test(path);
}

export function classifyRefusal(error: string | undefined): ReadResult {
  return { url: null, missing: READ_FILE_NOT_FOUND.test(error ?? '') };
}

/** The view for a read — `undefined` (not read yet) is still loading. */
export function viewFromRead(r: ReadResult | undefined): ViewerView {
  if (r === undefined) return { state: 'loading' };
  if (r.url) return { state: 'ok', url: r.url };
  return r.missing ? { state: 'missing' } : { state: 'error' };
}

// ── Wheel zoom ──────────────────────────────────────────────────────────────
/*
 * Lived in ImageViewerWidget.tsx, which also exports a component — the pairing
 * React Fast Refresh refuses, so every save above it reloaded the whole import
 * tree instead of the one widget (the StudioPalette incident, see
 * studio/fastRefreshSafety.test.ts). It is arithmetic, so it belongs in the
 * module of arithmetic; the code below is the block as it stood.
 */
/** Wheel-zoom state: scale + the translate that keeps the cursor's point fixed. */
export interface ZoomState { s: number; ox: number; oy: number }
export const ZOOM_MIN = 1;
export const ZOOM_MAX = 8;
const ZOOM_STEP = 1.15;

/**
 * Pure wheel-zoom math (cursor-centric): the world point under the cursor
 * stays under the cursor. `px/py` are cursor coords relative to the stage's
 * top-left; the layer uses `translate(ox,oy) scale(s)` with origin 0 0.
 * Zooming back to 1 snaps the pan home — a fitted image has nowhere to pan.
 */
export function applyWheelZoom(prev: ZoomState, deltaY: number, px: number, py: number): ZoomState {
  const next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, prev.s * (deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP)));
  if (next === prev.s) return prev;
  if (next === ZOOM_MIN) return { s: ZOOM_MIN, ox: 0, oy: 0 };
  const k = next / prev.s;
  return { s: next, ox: px - k * (px - prev.ox), oy: py - k * (py - prev.oy) };
}
