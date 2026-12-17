// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * readWidgetFarGlyph — the default IS the feature here.
 *
 * The distant glyph shipped as unconditional behaviour and became a setting
 * that must arrive OFF (2026-08-28). A reader that ever returns true for an
 * absent, unreadable or unrecognised key silently turns the wash back on for
 * everyone who never asked for it, and it would do so on FIRST run, which is
 * the one run nobody is watching a diff of.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { readWidgetFarGlyph } from './useWidgetFarGlyph';

const KEY = 'mnemo_widget_far_glyph';

afterEach(() => {
  localStorage.removeItem(KEY);
  vi.restoreAllMocks();
});

describe('readWidgetFarGlyph', () => {
  it('is off when nothing was ever chosen', () => {
    expect(readWidgetFarGlyph()).toBe(false);
  });

  it('is on only for the exact stored word', () => {
    localStorage.setItem(KEY, 'on');
    expect(readWidgetFarGlyph()).toBe(true);
  });

  it('is off for an explicit off', () => {
    localStorage.setItem(KEY, 'off');
    expect(readWidgetFarGlyph()).toBe(false);
  });

  it('treats anything else as off rather than as "something is set"', () => {
    // A truthiness test here would read '1', 'true', even 'off' as ON.
    for (const junk of ['1', 'true', 'yes', 'ON', ' on', '{}']) {
      localStorage.setItem(KEY, junk);
      expect(readWidgetFarGlyph(), junk).toBe(false);
    }
  });

  it('stays off when storage itself throws', () => {
    // NOTE: test/setup.ts installs its own in-memory localStorage object on
    // `window` rather than jsdom's native Storage, so spying on
    // `Storage.prototype` here is a silent no-op — the assertion below would
    // pass unconditionally (readWidgetFarGlyph's normal default is already
    // false) whether or not the catch branch actually runs. Spy on the real
    // object the app reads.
    vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    expect(readWidgetFarGlyph()).toBe(false);
  });
});
