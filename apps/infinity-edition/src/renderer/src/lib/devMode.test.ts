// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  isDevMode, setDevMode, getDevFlag, setDevFlag, DEV_FLAG_UNLICENSED, DEV_MODE_TAPS,
} from './devMode';

beforeEach(() => {
  localStorage.clear();
});

describe('devMode', () => {
  it('is off by default and toggles on/off', () => {
    expect(isDevMode()).toBe(false);
    setDevMode(true);
    expect(isDevMode()).toBe(true);
    setDevMode(false);
    expect(isDevMode()).toBe(false);
    // Off must clear the key, not store '0' (isDevMode is a strict '1' check).
    expect(localStorage.getItem('mnemo:dev_mode')).toBeNull();
  });

  it('unlock threshold is the Android build-number 8', () => {
    expect(DEV_MODE_TAPS).toBe(8);
  });

  it('generic flags round-trip independently', () => {
    expect(getDevFlag(DEV_FLAG_UNLICENSED)).toBe(false);
    setDevFlag(DEV_FLAG_UNLICENSED, true);
    expect(getDevFlag(DEV_FLAG_UNLICENSED)).toBe(true);
    // A flag is independent of dev mode itself.
    expect(isDevMode()).toBe(false);
    setDevFlag(DEV_FLAG_UNLICENSED, false);
    expect(getDevFlag(DEV_FLAG_UNLICENSED)).toBe(false);
  });

  it('notifies same-window listeners on every change (live UI updates)', () => {
    const handler = vi.fn();
    window.addEventListener('mnemo:devmode-changed', handler);
    setDevMode(true);
    setDevFlag(DEV_FLAG_UNLICENSED, true);
    window.removeEventListener('mnemo:devmode-changed', handler);
    expect(handler).toHaveBeenCalledTimes(2);
  });
});
