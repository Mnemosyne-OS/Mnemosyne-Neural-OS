// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * widgetGeometryStore — remembers how big each widget was, and whether it was
 * rolled up, so a widget reopens the way it was left instead of snapping back to
 * the size hardcoded in its component.
 *
 * WHY a synchronous local store rather than the canvas layout: the layout is read
 * from disk over IPC and lands AFTER every shell has already mounted with its
 * `initW`/`initH` constants — so a shell cannot ask it for its size at the one
 * moment that matters. This store is read synchronously during the first render,
 * and the shell reports what it restored straight back to the canvas
 * (`onResizeEnd`), so the persisted layout converges on the same numbers at its
 * next autosave.
 *
 * Position is deliberately NOT stored here: the canvas already restores x/y
 * through `initialX`/`initialY`, and two writers for one value invites drift.
 *
 * @module widgets/widgetGeometryStore
 */

const KEY = 'mnemo:widget-geometry';

export interface WidgetGeometry {
  w: number;
  h: number;
  /**
   * Rolled up to its header bar (WidgetShell's "mini" mode). Omitted on write =
   * "I only know about the size", and the stored flag is kept — a caller that
   * carries sizes only (a layout preset) must not silently unroll the widget.
   */
  mini?: boolean;
  /**
   * Side of the square a window with its OWN rolled-up view is drawn at (the
   * chat's orb). Its own number, because rolling up and unrolling must not cost
   * the window the size it had open: one pair of w/h cannot remember both, and
   * a resize done on the orb would otherwise come back as the chat's new size.
   *
   * Undefined = this window has no rolled-up view, or has never been resized
   * while rolled up.
   */
  miniSize?: number;
}

type Store = Record<string, WidgetGeometry>;

function readStore(): Store {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? parsed as Store : {};
  } catch (err) {
    console.warn('[WIDGET-GEOM] Unreadable store, starting fresh:', err);
    return {};
  }
}

/** A usable size, or null — a garbage/absent record must fall back to the default. */
export function loadWidgetGeometry(id: string): WidgetGeometry | null {
  const entry = readStore()[id];
  if (!entry) return null;
  const { w, h } = entry;
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  const size = entry.miniSize;
  const miniSize = Number.isFinite(size) && (size as number) > 0 ? Math.round(size as number) : undefined;
  return { w, h, mini: entry.mini === true, ...(miniSize === undefined ? {} : { miniSize }) };
}

export function saveWidgetGeometry(id: string, geometry: WidgetGeometry): void {
  const { w, h } = geometry;
  // Mid-animation or pre-layout reads can hand us 0 / NaN; storing those would
  // reopen the widget as an invisible sliver.
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return;
  try {
    const store = readStore();
    // Same rule as `mini`: omitted means "I only know about the size", so a
    // caller carrying w/h alone never erases an orb size someone chose.
    const keptMiniSize = geometry.miniSize === undefined ? store[id]?.miniSize : geometry.miniSize;
    const miniSize = Number.isFinite(keptMiniSize) && (keptMiniSize as number) > 0
      ? Math.round(keptMiniSize as number)
      : undefined;
    store[id] = {
      w: Math.round(w),
      h: Math.round(h),
      mini: geometry.mini === undefined ? store[id]?.mini === true : geometry.mini,
      ...(miniSize === undefined ? {} : { miniSize }),
    };
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch (err) {
    // Persistence is a convenience; never break a resize over it.
    console.warn('[WIDGET-GEOM] Could not persist widget geometry:', err);
  }
}
