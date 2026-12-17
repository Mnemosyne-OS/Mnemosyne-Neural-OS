// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { hudCorner, railInset, HUD_MARGIN_PX } from './gestureOverlayPlacement';
import { NAV_RAIL_PX } from '../../shell/shellCardStackTop';

describe('hudCorner', () => {
  it('sits above a rail docked at the bottom', () => {
    expect(hudCorner('bottom')).toEqual({ left: HUD_MARGIN_PX, bottom: HUD_MARGIN_PX + NAV_RAIL_PX });
  });

  it('sits right of a rail docked on the left', () => {
    expect(hudCorner('left')).toEqual({ left: HUD_MARGIN_PX + NAV_RAIL_PX, bottom: HUD_MARGIN_PX });
  });

  it('keeps the plain corner when the rail is on the top or right', () => {
    expect(hudCorner('top')).toEqual({ left: HUD_MARGIN_PX, bottom: HUD_MARGIN_PX });
    expect(hudCorner('right')).toEqual({ left: HUD_MARGIN_PX, bottom: HUD_MARGIN_PX });
  });
});

describe('railInset', () => {
  it('is the rail thickness on its own edge only', () => {
    expect(railInset('right', 'right')).toBe(NAV_RAIL_PX);
    expect(railInset('left', 'right')).toBe(0);
  });
});
