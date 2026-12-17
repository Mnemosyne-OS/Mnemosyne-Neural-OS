// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { reconcileInstalled, type InstalledPluginLite } from './installedSync';
import type { AppItem } from './appCatalog';

const card = (over: Partial<AppItem> = {}): AppItem => ({
  id: '@x/app', name: 'app', displayName: 'App', developer: 'x', version: '2.0.0', icon: '◆',
  description: '', category: 'Productivity', type: 'widget', status: 'available', gitUrl: '', ...over,
});
const ctx = (installing: string[] = []) => ({
  installingIds: new Set(installing), localDeveloper: 'Local', repoCheck: () => undefined,
});

describe('reconcileInstalled', () => {
  it('marks a store install older than the catalog as updatable', () => {
    const [c] = reconcileInstalled([card()], [{ id: '@x/app', version: '1.0.0' }], ctx());
    expect(c).toMatchObject({ status: 'installed', installedVersion: '1.0.0', updateAvailable: true });
  });

  it('🚨 never offers a store update to a dev-workspace copy, nor over an unread version', () => {
    expect(reconcileInstalled([card()], [{ id: '@x/app', version: '1.0.0', dev: true }], ctx())[0]?.updateAvailable).toBe(false);
    expect(reconcileInstalled([card()], [{ id: '@x/app' }], ctx())[0]?.updateAvailable).toBe(false);
  });

  it('keeps a card that is installing as installing', () => {
    expect(reconcileInstalled([card()], [], ctx(['@x/app']))[0]?.status).toBe('installing');
  });

  it('builds a local card for a linked cartridge the catalog does not carry, with its own category', () => {
    const plugins: InstalledPluginLite[] = [
      { id: '@me/law', linked: true, dev: true, manifest: { displayName: 'Law', version: '0.9.0', category: 'Memory' } },
      { id: '@me/scan', dev: true }, // workspace scan: Widgets only (below)
    ];
    const out = reconcileInstalled([], plugins, ctx()).filter(c => !c.unpublished);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: '@me/law', local: true, category: 'Memory', developer: 'Local' });
  });
});

describe('a house cartridge of the workspace the catalog does not list', () => {
  it('🚨 is a house card marked unpublished', () => {
    const out = reconcileInstalled([], [{ id: '@mnemo/loop', dev: true, manifest: { displayName: 'Loop' } }], ctx());
    expect(out).toEqual([expect.objectContaining({ id: '@mnemo/loop', house: true, unpublished: true, status: 'installed' })]);
  });

  it('a workspace copy of a catalog app stays the catalog card, published', () => {
    const out = reconcileInstalled([card()], [{ id: '@x/app', dev: true, version: '2.0.0' }], ctx());
    expect(out).toHaveLength(1);
    expect(out[0]?.unpublished).toBeUndefined();
  });

  it('🚨 a folder linked by hand is never one, whatever its manifest claims', () => {
    const out = reconcileInstalled([], [{ id: '@x/claims', dev: true, linked: true, manifest: { vendor: 'Mnemosyne OS' } }], ctx());
    expect(out[0]).toMatchObject({ local: true });
    expect(out[0]?.unpublished).toBeUndefined();
    expect(out[0]?.house).toBeUndefined();
  });
});


describe('a local app the host locks', () => {
  it('carries the premium flag from main to its card, and a free one does not', () => {
    const cards = reconcileInstalled([], [
      { id: '@mnemosyne-plugins/loom', linked: true, dev: true, premium: true, manifest: { displayName: 'Loom' } },
      { id: '@mnemosyne-plugins/free', linked: true, dev: true, manifest: { displayName: 'Free' } },
    ], ctx());
    expect(cards.find((c) => c.id === '@mnemosyne-plugins/loom')?.requiresLicense).toBe(true);
    expect(cards.find((c) => c.id === '@mnemosyne-plugins/free')?.requiresLicense).toBe(false);
  });
});
