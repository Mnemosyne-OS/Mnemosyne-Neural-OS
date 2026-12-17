// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * widgetShellStyles — the one style VALUE shared by every surface raised inside
 * a window (VaultPanel's dense Pad, the title bar lens, MnemoHub's overlay
 * pages, the translator's drop overlay).
 *
 * It lives beside WidgetShell.tsx and not inside it because WidgetShell is the
 * most-imported component file of the renderer, and a component file that also
 * exports a value is a Fast Refresh boundary: every save above it reloaded
 * the whole canvas ([[fast-refresh-mixed-exports]], sweep G10).
 *
 * @module widgets/widgetShellStyles
 */

/**
 * The panel colour, opaque (Glass: opaque but for a hair), for a surface laid
 * over a window's own content. The detached window itself (WidgetShell with
 * `opaque`) paints `--widget-panel-solid` instead: it is the shell, not a
 * surface raised inside one.
 *
 * It reads `--widget-raised-bg`, resolved on <html> (globals.css), never
 * `--bg-panel` on the element: Glass rescopes `--bg-panel` and `--bg-void`
 * inside a window to faint washes, and the old composite of the two let the
 * window's text read straight through (vault detail pane, 2026-11-06). The
 * token is the panel colour (custom body colour included) in every theme,
 * and Glass keeps 93% of it.
 */
export const OPAQUE_PANEL_BG = 'var(--widget-raised-bg)';
