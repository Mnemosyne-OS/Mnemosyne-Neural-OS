// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * widgetOnTop — a window kept above every other window of the board (doc 156
 * lot 2), asked for from inside a window that does not own the board state.
 *
 * The request is an event the canvas answers (WidgetOnTopBridge flips the
 * window's `onTop` and marks the layout dirty, so the choice survives a
 * reload). The canvas publishes back which windows ARE on top, so a menu can
 * show the real state instead of remembering what it asked.
 *
 * @module canvas/widgetOnTop
 */
import { useEffect, useState } from 'react';

export const WIDGET_ON_TOP_EVENT = 'mnemo:widget-on-top';
const ON_TOP_CHANGED_EVENT = 'mnemo:widget-on-top-changed';

export interface WidgetOnTopDetail { id: string; onTop: boolean }

/** Asks the canvas to keep window `id` on top, or to let it go. */
export function requestWidgetOnTop(id: string, onTop: boolean): void {
  window.dispatchEvent(new CustomEvent<WidgetOnTopDetail>(WIDGET_ON_TOP_EVENT, { detail: { id, onTop } }));
}

/** The detail of a request, or null when it is not one. */
export function widgetOnTopFromEvent(e: Event): WidgetOnTopDetail | null {
  const d = (e as CustomEvent<Partial<WidgetOnTopDetail> | null>).detail;
  if (typeof d?.id !== 'string' || !d.id || typeof d.onTop !== 'boolean') return null;
  return { id: d.id, onTop: d.onTop };
}

let onTopIds: ReadonlySet<string> = new Set();

/** The canvas says which windows are on top now (no event when nothing changed). */
export function publishOnTop(ids: readonly string[]): void {
  const next = new Set(ids);
  if (next.size === onTopIds.size && [...next].every(id => onTopIds.has(id))) return;
  onTopIds = next;
  window.dispatchEvent(new CustomEvent(ON_TOP_CHANGED_EVENT));
}

/** Is this window kept on top, followed live. False for no window. */
export function useWidgetOnTop(id: string | undefined): boolean {
  const [on, setOn] = useState(() => (id ? onTopIds.has(id) : false));
  useEffect(() => {
    if (!id) return;
    const sync = () => setOn(onTopIds.has(id));
    sync();
    window.addEventListener(ON_TOP_CHANGED_EVENT, sync);
    return () => window.removeEventListener(ON_TOP_CHANGED_EVENT, sync);
  }, [id]);
  return on;
}
