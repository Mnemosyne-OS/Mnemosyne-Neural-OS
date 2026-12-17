// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * licensePurchaseIntent.test.ts — a press on a license wall is a request with
 * a short life, taken once.
 *
 * Pins the two ways it could go wrong: a request that lingers would open the
 * purchase confirmation on some later, unrelated visit to the wallet, and a
 * request taken twice would open it twice.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  requestLicensePurchase, takeLicensePurchaseIntent, hasLicensePurchaseIntent,
  LICENSE_PURCHASE_EVENT, LICENSE_INTENT_TTL_MS,
} from './licensePurchaseIntent';

afterEach(() => { takeLicensePurchaseIntent(); });

describe('licensePurchaseIntent', () => {
  it('fronts the wallet, then asks for the purchase', () => {
    const seen: string[] = [];
    const spy = vi.spyOn(window, 'dispatchEvent').mockImplementation(e => { seen.push(e.type); return true; });
    requestLicensePurchase(1000);
    spy.mockRestore();
    expect(seen).toEqual(['mnemo:open-wallet', LICENSE_PURCHASE_EVENT]);
  });

  it('is taken once, then gone', () => {
    requestLicensePurchase(1000);
    expect(hasLicensePurchaseIntent(1001)).toBe(true);
    expect(takeLicensePurchaseIntent(1002)).toBe(true);
    expect(takeLicensePurchaseIntent(1003)).toBe(false);
  });

  it('expires instead of waiting for a later visit', () => {
    requestLicensePurchase(1000);
    expect(takeLicensePurchaseIntent(1000 + LICENSE_INTENT_TTL_MS + 1)).toBe(false);
  });

  it('is nothing without a press', () => {
    expect(takeLicensePurchaseIntent()).toBe(false);
  });
});
