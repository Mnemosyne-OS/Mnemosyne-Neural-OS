// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCartridgeWindowMode — a cartridge asks for its OWN window fullscreen, or back.
 *
 * Seen from far away, a cartridge draws a distance view (MascotStudio's
 * StudioFar): a double-click on one of its screens means "take me there, whole
 * screen". The mode belongs to the window shell, so the cartridge cannot set
 * it; it posts `{ type: 'MNEMO_WINDOW_MODE', pluginId, mode }` to its parent,
 * and this hook takes the same path as a click on the shell's own button
 * (lib/keybindings.requestWidgetMode).
 *
 * SECURITY: only this window's own iframe is heard, never a co-embedded frame,
 * and a cartridge can only ever move its own window, between 'normal' and 'max'.
 *
 * @module hooks/useCartridgeWindowMode
 */
import { useEffect, type RefObject } from 'react';
import { requestWidgetMode } from '../lib/keybindings';

/** The message a cartridge posts to its parent. */
export const CARTRIDGE_WINDOW_MODE_MESSAGE = 'MNEMO_WINDOW_MODE';

export function useCartridgeWindowMode(
  widgetId: string,
  pluginId: string,
  iframeRef: RefObject<HTMLIFrameElement>,
): void {
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const d = event.data as { type?: unknown; pluginId?: unknown; mode?: unknown } | null;
      if (!d || d.type !== CARTRIDGE_WINDOW_MODE_MESSAGE || d.pluginId !== pluginId) return;
      if (event.source !== iframeRef.current?.contentWindow) return;
      if (d.mode !== 'max' && d.mode !== 'normal') {
        console.warn(`[CARTRIDGE-WINDOW] ${pluginId}: unknown mode ${String(d.mode)}, ignored`);
        return;
      }
      requestWidgetMode(widgetId, d.mode);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [widgetId, pluginId, iframeRef]);
}
