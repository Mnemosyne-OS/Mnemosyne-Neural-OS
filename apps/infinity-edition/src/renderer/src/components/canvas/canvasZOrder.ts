// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * canvasZOrder — who is on top of the canvas, and the ceiling that keeps them
 * under the shell.
 *
 * The counter lives HERE and nowhere else. It is module state, so a second copy
 * in another file would be a second stack: widgets opened through one path
 * would silently ignore the order set by the other. Everything that raises a
 * widget goes through `nextZ()`.
 *
 * Widgets must stay below the shell chrome (the NavBar sits at 11000, its menus
 * and tooltips above that). The counter only ever grows and the layout persists
 * it across sessions, so without a ceiling — and without the compaction that
 * follows it — enough focus switches would climb past the shell and cover the
 * nav rail.
 */
import type { WidgetState } from './CanvasWidgets';

let zCounter = 10;

export const WIDGET_Z_CEILING = 9000;

/** The next z-index, and the new top of the stack. */
export function nextZ(): number {
  zCounter += 1;
  return zCounter;
}

/** The current top, without raising anything. */
export function currentZ(): number {
  return zCounter;
}

/** Force the counter (layout restore, compaction). */
export function setZCounter(v: number): void {
  zCounter = v;
}

/**
 * Windows kept on top (doc 156) are drawn just above the plane's ceiling,
 * under the cockpit cards (9150) and the shell chrome (11000).
 */
export const ON_TOP_Z_BASE = WIDGET_Z_CEILING + 1;

/**
 * The z a window is DRAWN at. A window kept on top sits above every other
 * window of the plane, ordered among its peers by its own zIndex. The stored
 * zIndex is never touched: letting go gives the window back the place it had.
 */
export function drawnZ(w: Pick<WidgetState, 'zIndex' | 'onTop'>, all: ReadonlyArray<Pick<WidgetState, 'zIndex' | 'onTop'>>): number {
  if (!w.onTop) return w.zIndex;
  let rank = 0;
  for (const o of all) if (o.onTop && o.zIndex < w.zIndex) rank++;
  return ON_TOP_Z_BASE + rank;
}

/** Remap widget zIndexes to a compact 1..N (same order) and resync the counter. */
export function compactZ(list: WidgetState[]): WidgetState[] {
  const rank = new Map(
    [...list].sort((a, b) => a.zIndex - b.zIndex).map((w, i) => [w.id, i + 1])
  );
  zCounter = list.length;
  return list.map(w => ({ ...w, zIndex: rank.get(w.id) ?? w.zIndex }));
}

/**
 * The z the fullscreen window is drawn at, or null when there is none on this
 * board (no id, or a window that is closed or not here). Windows drawn below it
 * hide their panel while it is fullscreen (widgetHost, `fullscreenZ`).
 */
export function fullscreenDrawnZ(
  list: ReadonlyArray<Pick<WidgetState, 'id' | 'visible' | 'zIndex' | 'onTop'>>,
  maximizedId: string | null | undefined,
): number | null {
  if (!maximizedId) return null;
  const w = list.find(o => o.id === maximizedId && o.visible);
  return w ? drawnZ(w, list) : null;
}
