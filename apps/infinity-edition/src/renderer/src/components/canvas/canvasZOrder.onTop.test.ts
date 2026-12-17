// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * drawnZ — a window kept on top (doc 156 lot 2). Pinned: above every window of
 * the plane whatever their zIndex, ordered among its peers, under the cockpit
 * cards and the shell chrome; a window not kept on top is drawn at its own z.
 */
import { describe, it, expect } from 'vitest';
import { drawnZ, ON_TOP_Z_BASE, WIDGET_Z_CEILING } from './canvasZOrder';

describe('drawnZ', () => {
  it('draws an ordinary window at its own z', () => {
    expect(drawnZ({ zIndex: 7 }, [{ zIndex: 7 }])).toBe(7);
  });

  it('puts a window kept on top above every other window, even the highest', () => {
    const pinned = { zIndex: 3, onTop: true };
    expect(drawnZ(pinned, [pinned, { zIndex: WIDGET_Z_CEILING }])).toBeGreaterThan(WIDGET_Z_CEILING);
  });

  it('orders two windows kept on top by their own z, and stays under the cockpit cards', () => {
    const a = { zIndex: 40, onTop: true }, b = { zIndex: 12, onTop: true }, c = { zIndex: 90 };
    const all = [a, b, c];
    expect(drawnZ(b, all)).toBe(ON_TOP_Z_BASE);
    expect(drawnZ(a, all)).toBe(ON_TOP_Z_BASE + 1);
    expect(drawnZ(a, all)).toBeLessThan(9150);
  });
});
