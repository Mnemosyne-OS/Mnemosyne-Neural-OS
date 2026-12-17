// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * placeOverlay.test — a panel you cannot read is a panel that is not there.
 *
 * The remark panel always opened BELOW the highlight and the colour bubble
 * always ABOVE the selection. Click a highlight near the bottom of the screen
 * and the panel opened under the taskbar; select the first line of a note and
 * the bubble covered the words it was about.
 */
import { describe, it, expect } from 'vitest';
import { placeOverlay } from './placeOverlay';

const VIEWPORT = { width: 1200, height: 800 };
const PANEL = { width: 260, height: 240 };

/** A highlight's box, at a given height on screen. */
const anchorAt = (top: number, left = 400) => ({ top, bottom: top + 18, left });

describe('placeOverlay', () => {
  it('keeps the preferred side when it fits', () => {
    const placed = placeOverlay({ anchor: anchorAt(100), panel: PANEL, viewport: VIEWPORT, prefer: 'below' });
    expect(placed.placement).toBe('below');
    expect(placed.top).toBe(124);   // 100 + 18 + 6
  });

  it('opens ABOVE when there is no room below', () => {
    // The case from the screenshot: the highlight sits near the taskbar.
    const placed = placeOverlay({ anchor: anchorAt(700), panel: PANEL, viewport: VIEWPORT, prefer: 'below' });
    expect(placed.placement).toBe('above');
    expect(placed.top).toBe(454);   // 700 - 240 - 6
    expect(placed.top + PANEL.height).toBeLessThan(700);   // clear of the anchor
  });

  it('opens BELOW when there is no room above', () => {
    const bubble = { width: 210, height: 34 };
    const placed = placeOverlay({ anchor: anchorAt(6), panel: bubble, viewport: VIEWPORT, prefer: 'above' });
    expect(placed.placement).toBe('below');
    expect(placed.top).toBeGreaterThan(6);
  });

  it('stays on screen when neither side fits', () => {
    // A panel taller than the window: it has to start somewhere visible.
    const huge = { width: 260, height: 900 };
    const placed = placeOverlay({ anchor: anchorAt(400), panel: huge, viewport: VIEWPORT, prefer: 'below' });
    expect(placed.top).toBe(8);
  });

  it('never runs past the right edge', () => {
    const placed = placeOverlay({ anchor: anchorAt(100, 1150), panel: PANEL, viewport: VIEWPORT, prefer: 'below' });
    expect(placed.left).toBe(VIEWPORT.width - PANEL.width - 8);
  });

  it('never runs past the left edge, centred or not', () => {
    const centred = placeOverlay({
      anchor: anchorAt(100, 20), panel: PANEL, viewport: VIEWPORT, prefer: 'below', align: 'center',
    });
    expect(centred.left).toBe(8);
  });

  it('centres on the anchor when asked to', () => {
    const placed = placeOverlay({
      anchor: anchorAt(100, 600), panel: PANEL, viewport: VIEWPORT, prefer: 'above', align: 'center',
    });
    expect(placed.left).toBe(600 - PANEL.width / 2);
  });
});
