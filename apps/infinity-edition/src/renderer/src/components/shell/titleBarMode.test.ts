// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * titleBarMode: words or icons in the title bar, chosen in Settings and
 * decided against the bar's own width under `auto`.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  TITLE_BAR_COMPACT_BELOW_PX, TITLE_BAR_MODE_KEY,
  getTitleBarMode, isTitleBarCompact, readTitleBarMode, reloadTitleBarMode, setTitleBarMode,
} from './titleBarMode';

beforeEach(() => {
  localStorage.clear();
  reloadTitleBarMode();
});

describe('isTitleBarCompact', () => {
  it('auto: icons below the threshold, words at and above it', () => {
    expect(isTitleBarCompact('auto', TITLE_BAR_COMPACT_BELOW_PX - 1)).toBe(true);
    expect(isTitleBarCompact('auto', TITLE_BAR_COMPACT_BELOW_PX)).toBe(false);
  });

  it('auto: an unmeasured bar (null or 0 px) keeps the words', () => {
    expect(isTitleBarCompact('auto', null)).toBe(false);
    expect(isTitleBarCompact('auto', 0)).toBe(false);
  });

  it('icons and text ignore the width', () => {
    expect(isTitleBarCompact('icons', 4000)).toBe(true);
    expect(isTitleBarCompact('icons', null)).toBe(true);
    expect(isTitleBarCompact('text', 200)).toBe(false);
  });
});

describe('the stored choice', () => {
  it('defaults to auto, and reads anything unknown as auto', () => {
    expect(getTitleBarMode()).toBe('auto');
    localStorage.setItem(TITLE_BAR_MODE_KEY, 'tiny');
    expect(readTitleBarMode(localStorage)).toBe('auto');
  });

  it('is saved and read back after a reload', () => {
    setTitleBarMode('icons');
    expect(localStorage.getItem(TITLE_BAR_MODE_KEY)).toBe('icons');
    reloadTitleBarMode();
    expect(getTitleBarMode()).toBe('icons');
  });

});
