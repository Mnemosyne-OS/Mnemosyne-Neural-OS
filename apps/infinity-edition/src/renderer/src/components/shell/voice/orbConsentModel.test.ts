// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbConsentModel — the rules of the orb's consent (doc 184 §4).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  ORB_CONSENT_EVENT, ORB_CONSENT_KEY, ORB_CONSENT_VERSION,
  forgetSessionConsent, orbConsentDue, readOrbConsent, recordOrbConsent, type ConsentStore,
} from './orbConsentModel';

function memStore(): ConsentStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: k => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } };
}

const broken: ConsentStore = {
  getItem: () => { throw new Error('denied'); },
  setItem: () => { throw new Error('denied'); },
};

beforeEach(() => {
  forgetSessionConsent();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('orbConsentModel', () => {
  it('is due the first time', () => {
    expect(orbConsentDue(memStore())).toBe(true);
  });

  it('is not due after an acceptance, and records the moment, the version and the language', () => {
    const s = memStore();
    const now = new Date('2026-10-27T22:15:00.000Z');
    const { consent, saved } = recordOrbConsent('fr', now, s);
    expect(saved).toBe(true);
    expect(consent).toEqual({ version: ORB_CONSENT_VERSION, acceptedAt: '2026-10-27T22:15:00.000Z', lang: 'fr' });
    forgetSessionConsent(); // read from the store, as a new launch would
    expect(orbConsentDue(s)).toBe(false);
    expect(readOrbConsent(s)).toEqual(consent);
  });

  it('is due again when the text version was raised after the acceptance', () => {
    const s = memStore();
    s.setItem(ORB_CONSENT_KEY, JSON.stringify({ version: ORB_CONSENT_VERSION - 1, acceptedAt: '2026-01-01T00:00:00.000Z', lang: 'fr' }));
    expect(orbConsentDue(s)).toBe(true);
  });

  it('a store that cannot be read is due', () => {
    expect(orbConsentDue(broken)).toBe(true);
  });

  it('a record that is not an acceptance is due', () => {
    const s = memStore();
    s.setItem(ORB_CONSENT_KEY, '{"version":1}');
    expect(orbConsentDue(s)).toBe(true);
    s.setItem(ORB_CONSENT_KEY, 'not json');
    expect(orbConsentDue(s)).toBe(true);
    s.setItem(ORB_CONSENT_KEY, JSON.stringify({ version: ORB_CONSENT_VERSION, acceptedAt: 'yesterday', lang: 'fr' }));
    expect(orbConsentDue(s)).toBe(true);
  });

  it('an acceptance whose write is refused holds for the session, and says it was not saved', () => {
    const { saved } = recordOrbConsent('fr', new Date(), broken);
    expect(saved).toBe(false);
    expect(orbConsentDue(broken)).toBe(false);
    forgetSessionConsent();
    expect(orbConsentDue(broken)).toBe(true);
  });

  it('tells the window after an acceptance', () => {
    const seen = vi.fn();
    window.addEventListener(ORB_CONSENT_EVENT, seen);
    recordOrbConsent('en', new Date(), memStore());
    window.removeEventListener(ORB_CONSENT_EVENT, seen);
    expect(seen).toHaveBeenCalledTimes(1);
  });
});
