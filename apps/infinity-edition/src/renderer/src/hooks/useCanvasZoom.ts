// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCanvasZoom — the committed canvas zoom, as React state.
 *
 * The zoom lives in a module singleton (canvasPan) because placement code needs
 * it outside the render loop; anything that must RE-RENDER when it changes
 * subscribes here instead of duplicating the listener. Event-driven at commit
 * time, and the event is already coalesced to one dispatch per frame, so a long
 * wheel scroll costs one re-render per painted frame — not one per tick.
 */
import { useState, useEffect } from 'react';
import { getCanvasZoom, CANVAS_ZOOM_EVENT, CANVAS_VIEW_EVENT } from '../components/canvas/canvasPan';

export function useCanvasZoom(): number {
  const [zoom, setZoom] = useState(() => getCanvasZoom());
  useEffect(() => {
    const sync = () => setZoom(getCanvasZoom());
    // Read once on mount: the widget may have opened while the canvas was
    // already zoomed, and no event will fire to tell it so.
    sync();
    // 🪤 The view event too: a window going fullscreen makes getCanvasZoom
    // answer 1 without any scale change, and that is announced as a VIEW
    // change only (canvasPan.setCanvasNeutralized). Without it a cartridge
    // zoomed out to its distance view stayed in it once maximized. A pan-only
    // view change reads the same number, and React skips the same state.
    window.addEventListener(CANVAS_ZOOM_EVENT, sync);
    window.addEventListener(CANVAS_VIEW_EVENT, sync);
    return () => {
      window.removeEventListener(CANVAS_ZOOM_EVENT, sync);
      window.removeEventListener(CANVAS_VIEW_EVENT, sync);
    };
  }, []);
  return zoom;
}
