// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * widgetHost — what every widget shell needs to tell the canvas, without every
 * widget having to remember to forward it.
 *
 * `onModeChange` used to be a prop threaded through each widget component down
 * to its shell. Sixteen widgets, one of which actually forwarded it: every hub
 * app, chat, note and viewer silently dropped it, so the canvas never learned
 * they were maximized and never neutralized its pan/zoom. Their "fullscreen"
 * box then filled the TRANSFORMED plane instead of the viewport — with the view
 * panned 2 300px down, a maximized app rendered 2 300px below the fold, which
 * reads exactly like "it went to the bottom of the canvas".
 *
 * A prop that every widget must forward is a prop some widget will drop. The
 * host publishes it once, here, and the shell reads it — no widget in between.
 */
import { createContext, useContext } from 'react';

export type WidgetMode = 'normal' | 'mini' | 'max';

export interface WidgetHostValue {
  /** The canvas learns which widget went fullscreen (and which came back). */
  onModeChange?: (id: string, mode: WidgetMode) => void;
  /**
   * The z the fullscreen window is drawn at, or null when none is.
   *
   * A window drawn below it hides its panel (WidgetShell). Under Glass the
   * fullscreen panel is half transparent and blurred, so it showed the windows
   * that sit near the plane's origin, which the neutralized view brings on
   * screen: field 2026-12-10, two image viewers opened from the chat the day
   * before showed through every fullscreen app, reboot after reboot.
   */
  fullscreenZ?: number | null;
}

const WidgetHostContext = createContext<WidgetHostValue>({});

export const WidgetHostProvider = WidgetHostContext.Provider;

/** Empty outside a canvas (a widget rendered standalone still works). */
export function useWidgetHost(): WidgetHostValue {
  return useContext(WidgetHostContext);
}
