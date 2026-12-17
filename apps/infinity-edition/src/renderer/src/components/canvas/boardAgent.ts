// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * boardAgent — the pure half of the board on the agent door (doc 149 §11):
 * how a window and a desktop are named, listed and found from what an agent
 * says. BoardAgentActions.tsx runs the actions with the canvas' own calls.
 *
 * 🚨 A name that fits two windows or two desktops is REFUSED with the names,
 * never resolved to the first: an agent closing « the notes » must not close
 * the other notes window because it came first.
 *
 * @module components/canvas/boardAgent
 */
import { ALL_ACTIONS, WIDGET_ACTIONS } from '../../lib/keybindings';
import type { WidgetState } from './CanvasWidgets';

/** A window as the dock names it; a cartridge window by its app's name. */
export function windowLabel(w: Pick<WidgetState, 'id' | 'pluginName' | 'pluginId'>): string {
  const known = ALL_ACTIONS.find(a => a.id === w.id)?.label;
  if (known) return known;
  if (w.pluginName) return w.pluginName;
  // A cartridge window is `plugin-<appId>-<widget>`: name it by its app.
  const m = /^plugin-(.+)-[^-]+$/.exec(w.id);
  const appId = w.pluginId ?? m?.[1] ?? w.id;
  return appId.slice(appId.lastIndexOf('/') + 1);
}

export interface BoardWindow {
  id: string;
  label: string;
  /** The cartridge it belongs to; absent for a built-in window. */
  cartridgeId?: string;
  fullscreen: boolean;
}

/** The open windows, front first. */
export function listWindows(widgets: readonly WidgetState[], maximizedId: string | null): BoardWindow[] {
  return widgets
    .filter(w => w.visible)
    .sort((a, b) => b.zIndex - a.zIndex)
    .map(w => ({
      id: w.id,
      label: windowLabel(w),
      ...(w.isPlugin && w.pluginId ? { cartridgeId: w.pluginId } : {}),
      fullscreen: w.id === maximizedId,
    }));
}

/** The built-in windows an agent may open by id. */
export function openableWindows(): Array<{ id: string; label: string }> {
  return WIDGET_ACTIONS.map(a => ({ id: a.id, label: a.label ?? a.id }));
}

export type Found<T> = { ok: true; value: T } | { ok: false; error: string };

const fold = (s: string) => s.trim().toLowerCase();

/**
 * An open window from an id, a cartridge id, `cartridge:<id>`, or a name.
 * The exact id wins; every looser reading must name ONE window.
 */
export function findWindow(widgets: readonly WidgetState[], query: string): Found<WidgetState> {
  const visible = widgets.filter(w => w.visible);
  const q = query.trim().replace(/^cartridge:/, '');
  const exact = visible.find(w => w.id === q);
  if (exact) return { ok: true, value: exact };
  const want = fold(q);
  const hits = visible.filter(w =>
    (w.pluginId && fold(w.pluginId) === want)
    || fold(windowLabel(w)) === want
    || (w.pluginId && fold(w.pluginId.slice(w.pluginId.lastIndexOf('/') + 1)) === want));
  if (hits.length === 1 && hits[0]) return { ok: true, value: hits[0] };
  const open = visible.map(w => `${w.id} (${windowLabel(w)})`).join(', ') || 'none';
  if (hits.length > 1) return { ok: false, error: `AMBIGUOUS: "${query}" names ${hits.length} windows: ${hits.map(w => w.id).join(', ')}; call again with one id` };
  return { ok: false, error: `NOT_OPEN: no open window "${query}" on this desktop. Open windows: ${open}` };
}

export interface BoardDesktop { id: string; name: string; active: boolean; windows: number }

interface DesktopLike { id: string; name: string; widgets: ReadonlyArray<{ visible: boolean }> }

/** The desktops; the one on screen counts its live windows, never its stored record. */
export function listDesktops(desktops: readonly DesktopLike[], activeId: string, liveWindows: number): BoardDesktop[] {
  return desktops.map((d, i) => ({
    id: d.id,
    // An unnamed desktop is shown by its number in the pager: the same here.
    name: d.name.trim() || `#${i + 1}`,
    active: d.id === activeId,
    windows: d.id === activeId ? liveWindows : d.widgets.filter(w => w.visible).length,
  }));
}

/** A desktop from its id, its name, or its number as listed (`#2`). */
export function findDesktop<T extends DesktopLike>(desktops: readonly T[], query: string): Found<T> {
  const q = query.trim();
  const byId = desktops.find(d => d.id === q);
  if (byId) return { ok: true, value: byId };
  const want = fold(q);
  const hits = desktops.filter((d, i) => fold(d.name) === want || (!d.name.trim() && `#${i + 1}` === want));
  if (hits.length === 1 && hits[0]) return { ok: true, value: hits[0] };
  const names = desktops.map((d, i) => d.name.trim() || `#${i + 1}`).join(', ');
  if (hits.length > 1) return { ok: false, error: `AMBIGUOUS: ${hits.length} desktops are named "${query}"; call again with its id from desktops` };
  return { ok: false, error: `NO_DESKTOP: no desktop "${query}". Desktops: ${names}` };
}

/** Whether a name is already a desktop's (case and spaces ignored). */
export function desktopNameTaken(desktops: readonly DesktopLike[], name: string): boolean {
  const want = fold(name);
  return !!want && desktops.some(d => fold(d.name) === want);
}

export interface Rect { x: number; y: number; w: number; h: number }

const overlaps = (a: Rect, b: Rect, gap: number) =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/**
 * The first free spot of the view for a new decor item, scanned from the
 * top-left corner, row by row. Decor sits UNDER the windows by construction,
 * so an item placed where a window is cannot be seen (field, 2026-10-12: the
 * Tokyo clock landed behind the notes). Null when nothing is free: the caller
 * falls back to the store's own spot rather than inventing one off screen.
 *
 * @param view - What the screen shows, in world px.
 * @returns The item's TOP-LEFT corner, in world px.
 */
export function freeSpot(view: Rect, obstacles: readonly Rect[], w: number, h: number, step = 24): { x: number; y: number } | null {
  if (!(view.w > 0 && view.h > 0) || w > view.w || h > view.h) return null;
  const margin = Math.min(24, view.w / 20);
  for (let y = view.y + margin; y + h <= view.y + view.h - margin; y += step) {
    for (let x = view.x + margin; x + w <= view.x + view.w - margin; x += step) {
      const rect = { x, y, w, h };
      if (!obstacles.some(o => overlaps(rect, o, 8))) return { x, y };
    }
  }
  return null;
}
