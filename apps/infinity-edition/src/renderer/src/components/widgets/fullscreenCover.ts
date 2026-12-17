// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * fullscreenCover — what a window drawn below the fullscreen one does.
 *
 * Under Glass the fullscreen panel is half transparent and blurred, so it
 * showed the windows near the plane's origin, which the neutralized view
 * brings on screen (field 2026-12-10: two image viewers opened from the chat
 * the day before showed through every fullscreen app, reboot after reboot).
 *
 * A window drawn below it sets its panel to opacity 0. Not display:none and
 * not an unmount: the window keeps its state, and a cartridge frame keeps a
 * rendered box, without which Chromium drops its process to idle priority. A
 * window opened afterwards sits above the fullscreen one and stays visible.
 */
import type { CSSProperties } from 'react';

export interface FullscreenCover {
  /** Value of `data-widget-behind-fullscreen` on the panel. */
  attr: '' | undefined;
  /** Spread into the panel's style. */
  style: CSSProperties;
}

const SHOWN: FullscreenCover = { attr: undefined, style: {} };
const HIDDEN: FullscreenCover = { attr: '', style: { opacity: 0 } };

/** `fullscreenZ` is the drawn z of the fullscreen window (widgetHost), null when none. */
export function fullscreenCover(isMax: boolean, zIndex: number, fullscreenZ: number | null | undefined): FullscreenCover {
  if (isMax || fullscreenZ == null) return SHOWN;
  return zIndex < fullscreenZ ? HIDDEN : SHOWN;
}
