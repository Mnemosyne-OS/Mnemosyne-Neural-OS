// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * titleBarBottom — where the clickable part of the window starts.
 *
 * The title bar is the window's native drag region: Windows answers every click
 * in it as "move the window" before the page sees one, whatever is painted on
 * top. A popup that must stay clickable starts below this edge. A window with
 * no title bar (the floating orb) gets 0.
 */
export function titleBarBottom(): number {
  const bar = document.querySelector('.titlebar-drag-region');
  return bar ? Math.max(0, bar.getBoundingClientRect().bottom) : 0;
}
