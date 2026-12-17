// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The registry holds the guard of the page on screen. When pages swap, the
 * leaving page's cleanup may run AFTER the arriving page registered; it must
 * not wipe the newcomer, or the next page would leave without asking.
 */
import { describe, it, expect } from 'vitest';
import { createLeaveGuardRegistry } from './settingsLeaveGuard';
import { mailFormDirty, sameMailAccount } from './pages/mailFormModel';

const save = async () => true;

describe('createLeaveGuardRegistry', () => {
  it('a late unregister from the previous page leaves the current guard in place', () => {
    const { registry, current } = createLeaveGuardRegistry();
    const first = { dirty: false, save };
    const second = { dirty: true, save };
    const offFirst = registry.register(first);
    const offSecond = registry.register(second);
    offFirst();
    expect(current()).toBe(second);
    offSecond();
    expect(current()).toBeNull();
  });
});

describe('mailFormDirty', () => {
  const base = {
    preset: 'gmail' as const, imap: { host: 'imap.gmail.com', port: 993, security: 'tls' as const }, smtp: { host: 'smtp.gmail.com', port: 465, security: 'tls' as const },
    user: 'a@b.c', inBriefing: false,
  };
  it('an absent display name and an empty one are the same', () => {
    expect(sameMailAccount(base, { ...base, fromName: '' })).toBe(true);
    expect(mailFormDirty({ ...base, fromName: '' }, base, '')).toBe(false);
  });
  it('a typed password is always a change', () => {
    expect(mailFormDirty(base, base, 'x')).toBe(true);
  });
});
