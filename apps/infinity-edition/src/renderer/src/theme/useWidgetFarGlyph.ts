// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useWidgetFarGlyph.ts — the "big icon when you zoom out" switch.
 *
 * Below the far threshold a window with no distant layout of its own paints its
 * glyph big, washed over its body (WidgetFarGlyph). It answers a real question,
 * "which window is that from across the board", and it is also the most
 * intrusive thing the canvas does on its own: half the board turns into icons
 * the moment the wheel goes past 70%.
 *
 * So it becomes a choice, and the choice is OFF (field call 2026-08-28). A
 * board someone arranged themselves is already a place they know; the glyph is
 * help for the boards that are not, and help nobody asked for reads as a
 * malfunction. Turning it off changes nothing else: the widgets that build a
 * distant layout of their OWN (the chat orb, the Hub's tiles, the diagnostics
 * ring, the logs frame, the gallery) keep it, because that layout is content
 * for the distance rather than a wash over content.
 *
 * Persisted to localStorage under 'mnemo_widget_far_glyph' ('on' | 'off').
 * Same no-Context, storage-event-sync pattern as useWidgetViewportCap: the
 * Appearance toggle and every open WidgetShell see a change live, with no
 * reload and no remount.
 */

import { useState, useEffect, useCallback } from 'react';

const LS_KEY = 'mnemo_widget_far_glyph';
/** Same-window live-sync between hook instances. */
const CHANGE_EVENT = 'mnemo:widget-far-glyph-changed';

/**
 * Non-hook reader for module-level code.
 *
 * Absent means OFF. Only the exact string 'on' turns it on, so a key left over
 * from anything else cannot switch a feature on by accident.
 */
export function readWidgetFarGlyph(): boolean {
  try {
    return localStorage.getItem(LS_KEY) === 'on';
  } catch (err) {
    console.warn('[useWidgetFarGlyph] failed to read far-glyph flag:', err);
    return false;
  }
}

export function useWidgetFarGlyph() {
  const [farGlyph, setFarGlyphState] = useState<boolean>(readWidgetFarGlyph);

  // Cross-window (storage) + same-window (custom event) sync.
  useEffect(() => {
    const sync = () => setFarGlyphState(readWidgetFarGlyph());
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

  const setFarGlyph = useCallback((on: boolean) => {
    setFarGlyphState(on);
    try {
      localStorage.setItem(LS_KEY, on ? 'on' : 'off');
    } catch (err) {
      console.warn('[useWidgetFarGlyph] failed to persist far-glyph flag:', err);
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  return { farGlyph, setFarGlyph };
}
