// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * readWidgetViewportCap — the "fit windows to the screen" switch, OFF by default.
 *
 * Same shape as useWidgetFarGlyph's contract: an absent, unreadable or
 * unrecognised key must never read as ON — the cap changes how every open
 * window's CSS scroll area behaves, so a spurious ON is a layout regression,
 * not a cosmetic one.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { readWidgetViewportCap } from './useWidgetViewportCap';

const KEY = 'mnemo_widget_viewport_cap';

afterEach(() => {
  localStorage.removeItem(KEY);
  vi.restoreAllMocks();
});

describe('readWidgetViewportCap', () => {
  it('is off when nothing was ever chosen', () => {
    expect(readWidgetViewportCap()).toBe(false);
  });

  it('is on only for the exact stored word', () => {
    localStorage.setItem(KEY, 'on');
    expect(readWidgetViewportCap()).toBe(true);
  });

  it('is off for an explicit off', () => {
    localStorage.setItem(KEY, 'off');
    expect(readWidgetViewportCap()).toBe(false);
  });

  it('treats anything else as off rather than as "something is set"', () => {
    for (const junk of ['1', 'true', 'yes', 'ON', ' on', '{}']) {
      localStorage.setItem(KEY, junk);
      expect(readWidgetViewportCap(), junk).toBe(false);
    }
  });

  it('stays off when storage itself throws', () => {
    // test/setup.ts installs its own in-memory localStorage object on
    // `window` rather than jsdom's native Storage — spy on that object, not
    // Storage.prototype, or the mock never engages.
    vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    expect(readWidgetViewportCap()).toBe(false);
  });
});
