// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * creditRefusal — the packs are drawn only where buying Mnemosyne credits
 * fixes the refusal, read on the raw code.
 */
import { describe, it, expect } from 'vitest';
import { creditRefusalOf } from './creditRefusal';

describe('creditRefusalOf', () => {
  it('the text route: no grant, spent balance', () => {
    expect(creditRefusalOf('no_account')).toBe('no_account');
    expect(creditRefusalOf('CLOUD_CREDITS_EXHAUSTED')).toBe('exhausted');
  });

  it('the image route, with or without a detail', () => {
    expect(creditRefusalOf('CREDITS_NO_ACCOUNT')).toBe('no_account');
    expect(creditRefusalOf('CREDITS_EXHAUSTED')).toBe('exhausted');
    expect(creditRefusalOf('CREDITS_EXHAUSTED: balance 0')).toBe('exhausted');
  });

  it('what buying does not fix: none', () => {
    for (const code of [
      'CREDITS_SUSPENDED', 'suspended', 'CLOUD_QUOTA_EXHAUSTED', 'CREDITS_RATE_LIMITED',
      'CLOUD_AUTH_FAILED', 'NO_CREDIT', 'HTTP_402', 'WALLET_LOCKED', 'CREDITS_WALLET_LOCKED',
      'constructor', '', null, undefined,
    ]) expect(creditRefusalOf(code), String(code)).toBeNull();
  });
});
