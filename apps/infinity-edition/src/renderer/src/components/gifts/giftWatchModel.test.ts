// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * giftWatchModel.test.ts — every assertion here is about NOT celebrating.
 *
 * A celebration that fires on a first reading tells someone they were given
 * something when all that happened is that the app looked. The two shapes of
 * that mistake, a reinstall and a wiped store, are the ones a real user hits.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  licenseArrived, creditsArrived, isPurchaseRecent,
  readLastLicense, writeLastLicense, readLastCredits, writeLastCredits,
  readPurchaseStamp, stampPurchase,
  LAST_LICENSE_KEY, LAST_CREDITS_KEY, PURCHASE_LICENSE_KEY, PURCHASE_WINDOW_MS,
} from './giftWatchModel';

const NOW = Date.parse('2026-09-10T10:00:00Z');

describe('a licence arriving', () => {
  it('fires when someone who had none now has one', () => {
    expect(licenseArrived({
      verdict: 'active', previous: 'inactive', purchaseOpenedAt: null, nowMs: NOW,
    })).toEqual({ kind: 'license', purchased: false });
  });

  it('says nothing when nobody had ever checked', () => {
    // 🚨 The reinstall. `unknown` means no verdict had been resolved, which is
    // the state of every fresh install: reading it as "they had no licence"
    // turns reinstalling on a licensed wallet into a gift that never happened.
    expect(licenseArrived({
      verdict: 'active', previous: 'unknown', purchaseOpenedAt: null, nowMs: NOW,
    })).toBeNull();
  });

  it('says nothing on the very first look', () => {
    expect(licenseArrived({
      verdict: 'active', previous: null, purchaseOpenedAt: null, nowMs: NOW,
    })).toBeNull();
  });

  it('says nothing when the licence was already there', () => {
    expect(licenseArrived({
      verdict: 'active', previous: 'active', purchaseOpenedAt: null, nowMs: NOW,
    })).toBeNull();
  });

  it('says nothing when there is still no licence', () => {
    for (const verdict of ['inactive', 'unknown'] as const) {
      expect(licenseArrived({
        verdict, previous: 'inactive', purchaseOpenedAt: null, nowMs: NOW,
      }), verdict).toBeNull();
    }
  });

  it('thanks a buyer when a checkout was opened recently', () => {
    expect(licenseArrived({
      verdict: 'active', previous: 'inactive',
      purchaseOpenedAt: NOW - 2 * 24 * 60 * 60 * 1000, nowMs: NOW,
    })).toEqual({ kind: 'license', purchased: true });
  });

  it('falls back to the neutral wording on a stale checkout', () => {
    // The safe direction: the app never claims a gift, it just stops claiming
    // a purchase it can no longer connect to this arrival.
    expect(licenseArrived({
      verdict: 'active', previous: 'inactive',
      purchaseOpenedAt: NOW - PURCHASE_WINDOW_MS - 1, nowMs: NOW,
    })).toEqual({ kind: 'license', purchased: false });
  });
});

describe('credits arriving', () => {
  it('fires on a rise, and carries the MEASURED delta', () => {
    expect(creditsArrived({
      grantedMicro: 8_000_000, previousMicro: 3_000_000, purchaseOpenedAt: null, nowMs: NOW,
    })).toEqual({ kind: 'credits', amountMicro: 5_000_000, purchased: false });
  });

  it('says nothing on the very first look, whatever the balance', () => {
    // 🎭 A balance nobody had written down says nothing about what just
    // happened to it. This is the wiped store and the reinstall.
    expect(creditsArrived({
      grantedMicro: 5_000_000, previousMicro: null, purchaseOpenedAt: null, nowMs: NOW,
    })).toBeNull();
  });

  it('says nothing when the total did not move', () => {
    expect(creditsArrived({
      grantedMicro: 5_000_000, previousMicro: 5_000_000, purchaseOpenedAt: null, nowMs: NOW,
    })).toBeNull();
  });

  it('says nothing when the total went down', () => {
    // The granted total should not fall, and if it does (a founder correction,
    // a removal) that is not something to congratulate anyone about.
    expect(creditsArrived({
      grantedMicro: 1_000_000, previousMicro: 5_000_000, purchaseOpenedAt: null, nowMs: NOW,
    })).toBeNull();
  });

  it('says nothing when the balance could not be read', () => {
    for (const granted of [null, Number.NaN]) {
      expect(creditsArrived({
        grantedMicro: granted, previousMicro: 1_000_000, purchaseOpenedAt: null, nowMs: NOW,
      }), String(granted)).toBeNull();
    }
  });

  it('thanks a buyer whose pack just landed', () => {
    expect(creditsArrived({
      grantedMicro: 15_000_000, previousMicro: 5_000_000,
      purchaseOpenedAt: NOW - 60_000, nowMs: NOW,
    })).toEqual({ kind: 'credits', amountMicro: 10_000_000, purchased: true });
  });
});

describe('the purchase stamp is an inference, and behaves like one', () => {
  it('counts only inside its window', () => {
    expect(isPurchaseRecent(NOW - 1000, NOW)).toBe(true);
    expect(isPurchaseRecent(NOW - PURCHASE_WINDOW_MS + 1, NOW)).toBe(true);
    expect(isPurchaseRecent(NOW - PURCHASE_WINDOW_MS, NOW)).toBe(false);
  });

  it('ignores a stamp from the future and a stamp that is not a number', () => {
    // A clock that moved is not a purchase.
    expect(isPurchaseRecent(NOW + 60_000, NOW)).toBe(false);
    expect(isPurchaseRecent(Number.NaN, NOW)).toBe(false);
    expect(isPurchaseRecent(null, NOW)).toBe(false);
  });
});

describe('the remembered side', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('round-trips a verdict and a balance', () => {
    expect(readLastLicense()).toBeNull();
    writeLastLicense('inactive');
    expect(readLastLicense()).toBe('inactive');

    expect(readLastCredits()).toBeNull();
    writeLastCredits(4_500_000);
    expect(readLastCredits()).toBe(4_500_000);
  });

  it('reads junk as a FIRST LOOK, never as a value', () => {
    // The safe direction: an unreadable memory celebrates nothing rather than
    // comparing against a number it invented.
    localStorage.setItem(LAST_LICENSE_KEY, 'whatever');
    expect(readLastLicense()).toBeNull();

    for (const junk of ['', 'abc', '-1', 'NaN']) {
      localStorage.setItem(LAST_CREDITS_KEY, junk);
      expect(readLastCredits(), junk).toBeNull();
    }
  });

  it('round-trips a purchase stamp', () => {
    expect(readPurchaseStamp(PURCHASE_LICENSE_KEY)).toBeNull();
    stampPurchase(PURCHASE_LICENSE_KEY, NOW);
    expect(readPurchaseStamp(PURCHASE_LICENSE_KEY)).toBe(NOW);
  });

  it('survives storage that throws on every call', () => {
    const dead = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
    };
    expect(readLastLicense(dead)).toBeNull();
    expect(readLastCredits(dead)).toBeNull();
    expect(readPurchaseStamp(PURCHASE_LICENSE_KEY, dead)).toBeNull();
    expect(() => writeLastLicense('active', dead)).not.toThrow();
    expect(() => writeLastCredits(1, dead)).not.toThrow();
    expect(() => stampPurchase(PURCHASE_LICENSE_KEY, NOW, dead)).not.toThrow();
  });

  it('does nothing at all when there is no storage', () => {
    expect(readLastLicense(null)).toBeNull();
    expect(readLastCredits(null)).toBeNull();
    expect(() => writeLastCredits(1, null)).not.toThrow();
  });
});
