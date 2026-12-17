// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WidgetOnTopBridge — the canvas's end of « keep this window on top » (doc 156
 * lot 2). Receives the request, flips the window's `onTop`, marks the layout
 * dirty so it survives a reload, and publishes which windows are on top.
 *
 * A child of SpatialCanvas so the canvas gains no hook. Renders nothing.
 */
import { useEffect, type Dispatch, type SetStateAction } from 'react';
import type { WidgetState } from './CanvasWidgets';
import { WIDGET_ON_TOP_EVENT, publishOnTop, widgetOnTopFromEvent } from './widgetOnTop';

export default function WidgetOnTopBridge({ widgets, setWidgets, markDirty }: {
  widgets: readonly WidgetState[];
  setWidgets: Dispatch<SetStateAction<WidgetState[]>>;
  markDirty: () => void;
}) {
  useEffect(() => {
    const on = (e: Event) => {
      const d = widgetOnTopFromEvent(e);
      if (!d) return;
      setWidgets(prev => prev.map(w => (w.id === d.id ? { ...w, onTop: d.onTop || undefined } : w)));
      markDirty();
    };
    window.addEventListener(WIDGET_ON_TOP_EVENT, on);
    return () => window.removeEventListener(WIDGET_ON_TOP_EVENT, on);
  }, [setWidgets, markDirty]);

  useEffect(() => {
    publishOnTop(widgets.filter(w => w.onTop).map(w => w.id));
  }, [widgets]);

  return null;
}
