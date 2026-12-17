// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { localizedDescription, mapCatalogApp, isNewerVersion, isSecurityCritical, type CatalogApp } from './appCatalog';

// The store's ONLY update trigger: the cyan AppCard chip, the "N updates"
// banner + batch update, and the dev "catalog vX" hint all key off this
// comparison — a false negative silently strands users on old versions.
describe('isNewerVersion (update-available badge trigger)', () => {
  it('flags a newer catalog version (the real 1.0.0 → 1.0.1 update path)', () => {
    expect(isNewerVersion('1.0.1', '1.0.0')).toBe(true);
    expect(isNewerVersion('2.0.0', '1.9.9')).toBe(true);
  });

  it('compares numerically, not lexicographically', () => {
    expect(isNewerVersion('1.10.0', '1.9.9')).toBe(true);
    expect(isNewerVersion('1.9.9', '1.10.0')).toBe(false);
  });

  it('is false for equal or older catalog versions', () => {
    expect(isNewerVersion('1.0.0', '1.0.0')).toBe(false);
    expect(isNewerVersion('1.0.0', '1.0.1')).toBe(false);
  });

  it('tolerates a v prefix and missing segments', () => {
    expect(isNewerVersion('v1.0.1', '1.0.0')).toBe(true);
    expect(isNewerVersion('1.0.1', 'v1.0.1')).toBe(false);
    expect(isNewerVersion('1.1', '1.0.9')).toBe(true);
    expect(isNewerVersion('1.0', '1.0.0')).toBe(false);
  });

  it('never fires on unparseable input (empty/garbage → treated as 0)', () => {
    expect(isNewerVersion('', '1.0.0')).toBe(false);
    expect(isNewerVersion('garbage', '1.0.0')).toBe(false);
    expect(isNewerVersion('1.0.1', '')).toBe(true); // empty installed = 0.0.0
  });
});

const BASE: CatalogApp = {
  id: '@mnemosyne-plugins/demo',
  name: 'demo',
  displayName: 'Demo',
  developer: 'yaka',
  version: '1.0.0',
  description: 'An organic personal CRM.',
  category: 'Productivity',
  target: 'widget',
  tier: 'free',
};

describe('localizedDescription', () => {
  const app = {
    description: 'An organic personal CRM.',
    descriptionI18n: { fr: 'Un CRM personnel organique.', es: 'Un CRM personal orgánico.' },
  };

  it('returns the exact-language override when present', () => {
    expect(localizedDescription(app, 'fr')).toBe('Un CRM personnel organique.');
    expect(localizedDescription(app, 'es')).toBe('Un CRM personal orgánico.');
  });

  it('falls back to the default description for missing or unknown languages', () => {
    expect(localizedDescription(app, 'en')).toBe('An organic personal CRM.'); // no en override
    expect(localizedDescription(app, 'de')).toBe('An organic personal CRM.'); // unsupported lang
    expect(localizedDescription({ description: 'Only default.' }, 'fr')).toBe('Only default.'); // pre-i18n entry
  });

  it('tolerates regioned language codes (fr-FR)', () => {
    expect(localizedDescription(app, 'fr-FR')).toBe('Un CRM personnel organique.');
  });
});

describe('mapCatalogApp (i18n pass-through)', () => {
  it('carries descriptionI18n from the signed catalog into the AppItem', () => {
    const item = mapCatalogApp({ ...BASE, descriptionI18n: { fr: 'FR.' } });
    expect(item.description).toBe('An organic personal CRM.');
    expect(item.descriptionI18n).toEqual({ fr: 'FR.' });
  });

  it('leaves descriptionI18n undefined for pre-i18n catalog entries', () => {
    expect(mapCatalogApp(BASE).descriptionI18n).toBeUndefined();
  });
});

// The DURABLE half of the security signal (doc 39 §8). The shell card speaks
// once and can be answered forever; this marker is what keeps the truth
// reachable on the store card afterwards.
describe('isSecurityCritical (the store card marker)', () => {
  it('marks an installed version below criticalSince', () => {
    expect(isSecurityCritical({ criticalSince: '2.0.0', installedVersion: '1.9.0' })).toBe(true);
  });

  it('stops at the fix, and stays quiet above it', () => {
    expect(isSecurityCritical({ criticalSince: '2.0.0', installedVersion: '2.0.0' })).toBe(false);
    expect(isSecurityCritical({ criticalSince: '2.0.0', installedVersion: '2.4.0' })).toBe(false);
  });

  it('says nothing about an app with no flag, or one that is not installed', () => {
    expect(isSecurityCritical({ installedVersion: '1.0.0' })).toBe(false);
    // Not installed → no installedVersion → the marker is about what is HERE.
    expect(isSecurityCritical({ criticalSince: '2.0.0' })).toBe(false);
  });

  it('leaves a dev install alone — nothing here could update it anyway', () => {
    expect(isSecurityCritical({ criticalSince: '2.0.0', installedVersion: '1.0.0', isDev: true })).toBe(false);
  });
});

describe('mapCatalogApp (criticalSince pass-through)', () => {
  it('carries criticalSince from the signed catalog into the AppItem', () => {
    expect(mapCatalogApp({ ...BASE, criticalSince: '2.0.0' }).criticalSince).toBe('2.0.0');
  });

  it('leaves it undefined for an ordinary entry — the common case is no flag', () => {
    expect(mapCatalogApp(BASE).criticalSince).toBeUndefined();
  });
});
