// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * gesturePadStatus — whether the launch pad is open, and where the hand
 * points on it (doc 106 §29.4).
 *
 * 🚨 Why a pad at all: the dock-select gesture never once clicked an icon in
 * the field. The cursor follows the WRIST across the whole camera frame
 * stretched over the whole screen, so reaching a dock icon at the screen edge
 * means bringing the wrist to the frame edge, where the hand leaves the frame
 * and tracking drops. The pad puts large tiles in the middle of the screen and
 * reads the hand in a COMFORT ZONE of the frame ({@link PAD_ZONE}), so every
 * tile is reachable without the hand leaving the camera.
 *
 * Same idiom as gestureEngineStatus: a module value plus a window event, so
 * the engine (which decides) and the pad component (which draws) never import
 * each other.
 *
 * @module components/canvas/gesture/gesturePadStatus
 */
import type { DockConfig, DockItem } from '../../../lib/dockConfig';

export const GESTURE_PAD_EVENT = 'mnemo:gesture-pad';

/** The tile id that closes the pad without launching anything. Not a dock id. */
export const PAD_CLOSE_ID = '__gesture-pad-close__';

/**
 * How long the hand must rest on a tile to open it, until the settings say
 * otherwise (`padHoldMs` in gestures.json, Settings › Gestures › App pad).
 * Doubled from 700 ms on 2026-10-01: the hand opened apps it was crossing.
 */
export const PAD_SELECT_MS = 1400;

/**
 * The part of the camera frame that spans the whole pad, as fractions of the
 * frame. The hand moves inside the middle 60 %, comfortably in view, and
 * reaches every tile.
 */
export const PAD_ZONE = { x0: 0.2, x1: 0.8, y0: 0.2, y1: 0.8 } as const;

let open = false;

/** Opens or closes the pad. Announces only an actual change. */
export function setGesturePadOpen(next: boolean): void {
  if (next === open) return;
  open = next;
  window.dispatchEvent(new CustomEvent(GESTURE_PAD_EVENT, { detail: next }));
}

/** Whether the pad is open right now. */
export function isGesturePadOpen(): boolean {
  return open;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * A hand position in the frame (mirrored, 0..1) → a point on screen, through
 * the comfort zone. Outside the zone clamps to the edge, so a hand drifting
 * out keeps pointing at the nearest tile rather than at nothing.
 */
export function padPointFromHand(x: number, y: number, w: number, h: number): { x: number; y: number } {
  const nx = clamp01((x - PAD_ZONE.x0) / (PAD_ZONE.x1 - PAD_ZONE.x0));
  const ny = clamp01((y - PAD_ZONE.y0) / (PAD_ZONE.y1 - PAD_ZONE.y0));
  return { x: nx * w, y: ny * h };
}

/** The pad tile under a screen point, or null. Reads one attribute, like
 *  dockHitTest: nothing else on screen can be selected through the pad. */
export function hitTestPadItem(screenX: number, screenY: number): string | null {
  const el = document.elementFromPoint(screenX, screenY);
  const tile = el?.closest('[data-gesture-pad-item]');
  const id = tile?.getAttribute('data-gesture-pad-item');
  return id && id.length > 0 ? id : null;
}

/** The pad's tile size bounds and gaps, in CSS px. */
export const PAD_TILE_MAX = 132;
export const PAD_TILE_MIN = 72;
export const PAD_GAP = 14;
/** Room kept for the title above the grid and the margins around it. */
export const PAD_CHROME_H = 120;
export const PAD_MARGIN = 32;

/**
 * Columns and tile size so that EVERY tile is on screen: a dock of 20 apps
 * in 132 px tiles is taller than a 768 px window, and a tile cut by the
 * window edge cannot be reached by the hand. Picks the column count that
 * gives the largest tile, never above PAD_TILE_MAX; below PAD_TILE_MIN it
 * keeps the minimum and the grid may scroll (a mouse can still reach it).
 */
export function padGrid(count: number, w: number, h: number): { cols: number; tile: number } {
  const n = Math.max(1, count);
  const availW = Math.max(0, w - 2 * PAD_MARGIN);
  const availH = Math.max(0, h - PAD_CHROME_H - 2 * PAD_MARGIN);
  let best = { cols: Math.min(n, Math.max(2, Math.ceil(Math.sqrt(n)))), tile: PAD_TILE_MIN };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const byW = (availW - (cols - 1) * PAD_GAP) / cols;
    const byH = (availH - (rows - 1) * PAD_GAP) / rows;
    const tile = Math.min(PAD_TILE_MAX, Math.floor(Math.min(byW, byH)));
    if (tile > best.tile || (tile === best.tile && cols < best.cols && tile > PAD_TILE_MIN)) best = { cols, tile };
  }
  return { cols: best.cols, tile: Math.max(PAD_TILE_MIN, best.tile) };
}

/** The pad's tiles: every dock item, folders opened flat, in dock order.
 *  The same items NavBar answers by id (CANVAS_LAUNCH_EVENT finds them in
 *  folders too), so every tile launches. Duplicate ids keep their first place. */
export function padItems(config: DockConfig): DockItem[] {
  const out: DockItem[] = [];
  const seen = new Set<string>();
  const push = (item: DockItem) => {
    if (!item.id || seen.has(item.id)) return;
    seen.add(item.id);
    out.push(item);
  };
  for (const entry of config.entries) {
    if (entry.kind === 'item') push(entry.item);
    else for (const item of entry.folder.items) push(item);
  }
  return out;
}
