// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, beforeEach } from 'vitest';
import {
  decideOffer, originOf, offerSource, readOfferMark, writeOfferMark, readOfferOrigin, writeOfferOrigin,
  LICENSE_OFFER_KEY, LICENSE_OFFER_ORIGIN_KEY,
} from './licenseOfferModel';

const status = (over: Partial<WhatsNewStatus>): WhatsNewStatus => ({
  version: '1.8.0', seenVersion: '1.7.0', show: false,
  page: null, pageVersion: null, pageLocale: null, folder: null,
  ...over,
} as WhatsNewStatus);

describe('originOf', () => {
  it('is an update when the notes come up', () => {
    expect(originOf(status({ show: true }))).toBe('update');
  });
  it('is a new profile once the running version is seen (fresh install, or a later launch)', () => {
    expect(originOf(status({ seenVersion: '1.8.0' }))).toBe('new-profile');
  });
  it('a version not seen but notes not showing (no notes) is not proven an update', () => {
    expect(originOf(status({ show: false, seenVersion: '1.6.0' }))).toBe('new-profile');
  });
});

describe('offerSource', () => {
  // Free text in the Console queue: the founder tells a tester from a newcomer.
  it('names where the request came from', () => {
    expect(offerSource('update')).toBe('Source: early-tester');
    expect(offerSource('new-profile')).toBe('Source: new-profile');
  });
});

describe('decideOffer', () => {
  const base = { active: true, mark: 'eligible' as const, verdict: 'inactive' as const, whatsNewGone: true, introUp: false };
  it('shows to an eligible, unlicensed install once the notes are gone', () => {
    expect(decideOffer(base)).toBe(true);
  });
  it('waits for the notes to close', () => {
    expect(decideOffer({ ...base, whatsNewGone: false })).toBe(false);
  });
  // A new profile meets the far view's introduction first: never both at once.
  it('waits for the far view introduction to close', () => {
    expect(decideOffer({ ...base, introUp: true })).toBe(false);
  });
  it('an unknown verdict does not hold it back', () => {
    expect(decideOffer({ ...base, verdict: 'unknown' })).toBe(true);
  });
  it('never shows to a licence holder', () => {
    expect(decideOffer({ ...base, verdict: 'active' })).toBe(false);
  });
  it('never shows once retired or before eligibility', () => {
    expect(decideOffer({ ...base, mark: 'retired' })).toBe(false);
    expect(decideOffer({ ...base, mark: null })).toBe(false);
  });
  it('the campaign switch turns it off for everyone', () => {
    expect(decideOffer({ ...base, active: false })).toBe(false);
  });
  // A new install meets it 15 minutes after its first board (Tony, 30/10).
  it('waits for the first launch quiet time, and an install without the clock is not held', () => {
    expect(decideOffer({ ...base, quietOver: false })).toBe(false);
    expect(decideOffer({ ...base, quietOver: true })).toBe(true);
  });
});

describe('offer mark', () => {
  beforeEach(() => localStorage.removeItem(LICENSE_OFFER_KEY));
  it('round-trips and reads garbage as nothing', () => {
    expect(readOfferMark()).toBeNull();
    writeOfferMark('eligible');
    expect(readOfferMark()).toBe('eligible');
    writeOfferMark('retired');
    expect(readOfferMark()).toBe('retired');
    localStorage.setItem(LICENSE_OFFER_KEY, 'yes');
    expect(readOfferMark()).toBeNull();
  });
});

describe('offer origin', () => {
  beforeEach(() => localStorage.removeItem(LICENSE_OFFER_ORIGIN_KEY));
  // Every mark written before 2026-10-23 came from an update and has no origin.
  it('reads an absent or unknown origin as an update', () => {
    expect(readOfferOrigin()).toBe('update');
    localStorage.setItem(LICENSE_OFFER_ORIGIN_KEY, 'whatever');
    expect(readOfferOrigin()).toBe('update');
  });
  it('round-trips a new profile', () => {
    writeOfferOrigin('new-profile');
    expect(readOfferOrigin()).toBe('new-profile');
    writeOfferOrigin('update');
    expect(readOfferOrigin()).toBe('update');
  });
});
