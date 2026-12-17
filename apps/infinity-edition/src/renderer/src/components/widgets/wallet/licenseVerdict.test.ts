// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * licenseVerdict.test.ts — the third state is the whole point.
 *
 * `mnemo:wallet_license_status` is written only once the wallet has resolved a
 * DEFINITIVE verdict — token, then on-chain, then the offline grace. Its
 * absence therefore means "nobody has checked yet", and a reader that folds
 * that into "no licence" accuses someone of being unlicensed because they never
 * opened a widget.
 *
 * That mistake is now load-bearing: the pip on the voice orb and any future
 * nudge read this. Getting it wrong does not produce a wrong pixel, it produces
 * an accusation.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { readLicenseVerdict, LICENSE_STATUS_KEY } from './walletShared';

afterEach(() => {
  localStorage.removeItem(LICENSE_STATUS_KEY);
  vi.restoreAllMocks();
});

describe('readLicenseVerdict', () => {
  it('reports a definitive verdict either way', () => {
    localStorage.setItem(LICENSE_STATUS_KEY, 'active');
    expect(readLicenseVerdict()).toBe('active');
    localStorage.setItem(LICENSE_STATUS_KEY, 'inactive');
    expect(readLicenseVerdict()).toBe('inactive');
  });

  it('says unknown when nobody has ever checked', () => {
    // NOT 'inactive'. A fresh install where the wallet was never opened has no
    // verdict, and silence is the honest answer to a question not yet asked.
    expect(readLicenseVerdict()).toBe('unknown');
  });

  it('says unknown for anything it does not recognise', () => {
    // A half-written value, a leftover key, a value from an older shape: none
    // of them is a verdict, and the safe direction is the quiet one.
    for (const junk of ['', 'checking', 'true', '1', 'ACTIVE', 'null']) {
      localStorage.setItem(LICENSE_STATUS_KEY, junk);
      expect(readLicenseVerdict(), junk).toBe('unknown');
    }
  });

  it('says unknown when the store itself throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    expect(readLicenseVerdict()).toBe('unknown');
  });

  it('never returns "checking", which is a UI state and not a verdict', () => {
    // The wallet's own state machine has three values; this reader has three
    // too, and they are NOT the same three. Confusing them would make a widget
    // mid-check look like a widget that found nothing.
    localStorage.setItem(LICENSE_STATUS_KEY, 'checking');
    expect(readLicenseVerdict()).not.toBe('checking');
  });
});
