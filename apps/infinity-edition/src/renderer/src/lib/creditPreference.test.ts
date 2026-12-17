// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { isCreditOptOut, setCreditOptOut, CREDIT_PREFERENCE_EVENT } from './creditPreference';

describe('creditPreference', () => {
  beforeEach(() => localStorage.clear());

  it('defaults to opted-IN (the free rail is offered until refused)', () => {
    expect(isCreditOptOut()).toBe(false);
  });

  it('round-trips the declaration', () => {
    setCreditOptOut(true);
    expect(isCreditOptOut()).toBe(true);
    setCreditOptOut(false);
    expect(isCreditOptOut()).toBe(false);
  });

  // It is a preference, not a lock: whoever changes their mind gets the ask back.
  it('clears the key entirely when turned off', () => {
    setCreditOptOut(true);
    setCreditOptOut(false);
    expect(localStorage.getItem('mnemo:credits_opt_out')).toBeNull();
  });

  // The native 'storage' event only fires in OTHER windows, so same-window
  // surfaces (wallet checkbox ↔ quest HUD) rely on this custom one.
  it('notifies same-window listeners on every change', () => {
    const seen = vi.fn();
    window.addEventListener(CREDIT_PREFERENCE_EVENT, seen);
    setCreditOptOut(true);
    setCreditOptOut(false);
    window.removeEventListener(CREDIT_PREFERENCE_EVENT, seen);
    expect(seen).toHaveBeenCalledTimes(2);
  });
});
