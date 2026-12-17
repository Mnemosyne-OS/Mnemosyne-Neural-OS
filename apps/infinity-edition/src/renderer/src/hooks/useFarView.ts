// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useFarView — whether THIS window should be drawing its distance layout.
 *
 * One hook, because there were eight copies of the same three lines
 * (`useState(isFarView) + useEffect(setFar)`) and they all had to learn the
 * same new thing at once: that coming back from the distance is aimed at one
 * window, not at the board.
 *
 * 🚨 It reads the canvas STORE, never the DOM. A camera trip commits its
 * destination the moment it starts while the plane animates towards it, so a
 * `getBoundingClientRect` taken then answers for the view being left.
 *
 * 🪤 The subscription is CANVAS_VIEW_EVENT (pan or zoom, coalesced to one
 * dispatch per painted frame), not CANVAS_ZOOM_EVENT: a trip that only pans
 * never changes the zoom, and a window panned into the middle of the screen has
 * to be able to wake up.
 *
 * @module hooks/useFarView
 */
import { useState, useEffect } from 'react';
import { CANVAS_VIEW_EVENT, WIDGET_CHROME_PRESS_EVENT, getCanvasZoom, widgetAttention } from '../components/canvas/canvasPan';
import { decideFarView, isFarView } from '../lib/canvasLod';

/**
 * @param id - The window's id, as the canvas knows it. Undefined for a panel
 *   rendered outside the board (the Dev Console): it then follows the zoom
 *   alone, which is all a window with no place on the plane can be asked.
 */
export function useFarView(id?: string): boolean {
  const [far, setFar] = useState(() => isFarView(getCanvasZoom(), false));

  useEffect(() => {
    const sync = () => setFar(prev => {
      const zoom = getCanvasZoom();
      return id === undefined
        ? isFarView(zoom, prev)
        : decideFarView(zoom, prev, widgetAttention(id));
    });
    // Read once on mount: the window may have opened while the canvas was
    // already zoomed out, and no event will fire to tell it so.
    sync();
    // A press on THIS window's chrome counts as looking at it, wherever it
    // sits: it wakes once the zoom is past the way back, and only then — far
    // away, grabbing a window to move it is not a request for its content.
    const onPress = (e: Event) => {
      if (id === undefined || (e as CustomEvent<{ id?: string }>).detail?.id !== id) return;
      setFar(prev => decideFarView(getCanvasZoom(), prev, 'attended'));
    };
    window.addEventListener(CANVAS_VIEW_EVENT, sync);
    window.addEventListener(WIDGET_CHROME_PRESS_EVENT, onPress);
    return () => {
      window.removeEventListener(CANVAS_VIEW_EVENT, sync);
      window.removeEventListener(WIDGET_CHROME_PRESS_EVENT, onPress);
    };
  }, [id]);

  return far;
}
