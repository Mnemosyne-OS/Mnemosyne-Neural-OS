// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useWidgetViewportCap.ts — the "fit windows to the screen" switch.
 *
 * OFF (default): a window renders at exactly the size it was given. The zoom
 * never touches it — panning and zooming move the plane, they do not reshape
 * the windows sitting on it.
 * ON: a window is capped at what the view can SHOW (in world units on the
 * unlocked plane, so the ceiling follows the zoom). Its own scroll area then
 * takes over instead of the bottom rows running off the screen. The cap is
 * pure CSS: the STORED geometry is never rewritten either way.
 *
 * Persisted to localStorage under 'mnemo_widget_viewport_cap' ('on' | 'off').
 * Same no-Context, storage-event-sync pattern as useCanvasUnlock: the
 * Appearance toggle and every WidgetShell see a change live.
 */

import { useState, useEffect, useCallback } from 'react';

const LS_KEY = 'mnemo_widget_viewport_cap';
/** Same-window live-sync between hook instances. */
const CHANGE_EVENT = 'mnemo:widget-viewport-cap-changed';

/** Non-hook reader for module-level code. */
export function readWidgetViewportCap(): boolean {
  try {
    return localStorage.getItem(LS_KEY) === 'on';
  } catch (err) {
    console.warn('[useWidgetViewportCap] failed to read viewport-cap flag:', err);
    return false;
  }
}

export function useWidgetViewportCap() {
  const [capped, setCappedState] = useState<boolean>(readWidgetViewportCap);

  // Cross-window (storage) + same-window (custom event) sync.
  useEffect(() => {
    const sync = () => setCappedState(readWidgetViewportCap());
    const onStorage = (e: StorageEvent) => {
      if (e.key === LS_KEY) sync();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(CHANGE_EVENT, sync);
    };
  }, []);

  const setCapped = useCallback((on: boolean) => {
    setCappedState(on);
    try {
      localStorage.setItem(LS_KEY, on ? 'on' : 'off');
    } catch (err) {
      console.warn('[useWidgetViewportCap] failed to persist viewport-cap flag:', err);
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  return { capped, setCapped };
}
