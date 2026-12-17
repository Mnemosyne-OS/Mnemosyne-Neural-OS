// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * railMenuSurface — the one surface every menu and panel opened from the rail
 * wears (doc 59 §8.4, §8.5, §8.8): the windows' own, so under Glass it is
 * glass like them (half-strength panel colour, blurred), opaque under the
 * other themes and in light mode (globals.css drops the blur there).
 *
 * One object, spread into each menu's style: the folder popup, the screens
 * and presets panels, the desktops list and menu, the dock's right-click
 * menu. Before it, each painted its own ground (--bg-menu, --bg-panel, a
 * blur(20px) of its own, a black shadow), and three stayed opaque beside glass
 * windows (field 2026-11-17).
 */
import type { CSSProperties } from 'react';

export const RAIL_MENU_SURFACE: Readonly<CSSProperties> = Object.freeze({
  background: 'var(--widget-panel-bg)',
  backdropFilter: 'var(--widget-backdrop)',
  WebkitBackdropFilter: 'var(--widget-backdrop)',
  boxShadow: 'var(--shadow-widget)',
});
