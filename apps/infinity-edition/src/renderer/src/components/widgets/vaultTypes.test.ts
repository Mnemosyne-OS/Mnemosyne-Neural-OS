// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * vaultTypes.test.ts — the app-sandbox tile label, and the vault-card readouts.
 *
 * The label is the ONLY prettified surface: the manifest displayName stays the
 * lowercase folder slug because the SDK's custom-vault map is keyed on it
 * (appSandboxVault.ts). These tests pin that separation.
 */
import { describe, it, expect } from 'vitest';
import {
  appSandboxLabel,
  appNamesFrom,
  vaultLabel,
  knowledgePackLabel,
  isKnowledgePack,
  splitVaultKinds,
  chronicleTotal,
  indexedPct,
  type SpineStatRow,
  type VaultManifest,
} from './vaultTypes';

const asVault = (appId: string, displayName = 'app-fallback'): VaultManifest =>
  ({ displayName, appSandbox: { appId, createdAt: '' } }) as unknown as VaultManifest;

describe('appSandboxLabel', () => {
  it('prefers the name the app declares, so the Pad agrees with MnemoHub', () => {
    const names = {
      '@mnemosyne-plugins/bmad-2': 'BMAD 2.0',
      '@mnemosyne-plugins/mnemo-reader': 'MnemoReader',
      '@mnemosyne-plugins/restaurant-manager': 'Restaurant & Client Manager',
      '@mnemosyne-plugins/archipel': "L'Archipel CRM",
    };
    expect(appSandboxLabel(asVault('@mnemosyne-plugins/bmad-2'), names)).toBe('BMAD 2.0');
    expect(appSandboxLabel(asVault('@mnemosyne-plugins/mnemo-reader'), names)).toBe('MnemoReader');
    expect(appSandboxLabel(asVault('@mnemosyne-plugins/restaurant-manager'), names)).toBe('Restaurant & Client Manager');
    expect(appSandboxLabel(asVault('@mnemosyne-plugins/archipel'), names)).toBe("L'Archipel CRM");
  });

  it('falls back to the title-cased slug when the app is gone or declares nothing', () => {
    // The tile must outlive an uninstall (doc 58 §4) — no empty label, ever.
    expect(appSandboxLabel(asVault('@mnemosyne-plugins/bmad-2'), {})).toBe('Bmad 2');
    expect(appSandboxLabel(asVault('@mnemosyne-plugins/bmad-2'), { '@mnemosyne-plugins/bmad-2': '   ' })).toBe('Bmad 2');
  });

  it('title-cases the appId last segment for the Pad', () => {
    expect(appSandboxLabel(asVault('@mnemosyne-plugins/archipel'))).toBe('Archipel');
    expect(appSandboxLabel(asVault('@mnemosyne-plugins/translator'))).toBe('Translator');
    expect(appSandboxLabel(asVault('@mnemosyne-plugins/restaurant-manager'))).toBe('Restaurant Manager');
    expect(appSandboxLabel(asVault('@mnemosyne-plugins/founders-console'))).toBe('Founders Console');
    expect(appSandboxLabel(asVault('@mnemosyne-plugins/bmad-2'))).toBe('Bmad 2');
  });

  it('preserves intentional inner casing instead of lowercasing it', () => {
    expect(appSandboxLabel(asVault('@mnemosyne-plugins/MnemoReader'))).toBe('MnemoReader');
  });

  it('handles underscores and an unscoped appId', () => {
    expect(appSandboxLabel(asVault('social_engine'))).toBe('Social Engine');
  });

  it('falls back to the displayName when there is no appId', () => {
    expect(appSandboxLabel(asVault('', 'app-orphan'))).toBe('App Orphan');
  });
});

const row = (spine_type: string, total: number, vectorized: number): SpineStatRow =>
  ({ spine_type, total, vectorized });

describe('chronicleTotal', () => {
  it('sums every spine', () => {
    expect(chronicleTotal([row('NOTE', 12, 12), row('DOC', 30, 4)])).toBe(42);
  });

  it('reports an empty vault as 0, but absent stats as unknown', () => {
    // The tile renders null as "…" and 0 as "0". A vault whose stats never
    // arrived (unmounted, still booting) must NOT claim it holds nothing.
    expect(chronicleTotal([])).toBe(0);
    expect(chronicleTotal(undefined)).toBeNull();
  });
});

describe('indexedPct', () => {
  it('is the share of chronicles carrying a vector, across all spines', () => {
    expect(indexedPct([row('NOTE', 50, 50), row('DOC', 50, 25)])).toBe(75);
    expect(indexedPct([row('NOTE', 10, 10)])).toBe(100);
  });

  it('floors, so a nearly-done vault never reads as finished', () => {
    // 999/1000 = 99.9% — rounding would print 100% while a chronicle is still
    // invisible to RAG, which is exactly the state the chip exists to reveal.
    expect(indexedPct([row('DOC', 1000, 999)])).toBe(99);
  });

  it('is unknown for an empty vault or absent stats, never 0%', () => {
    // "0% indexed" reads as a broken pipeline; an empty vault has nothing to do.
    expect(indexedPct([])).toBeNull();
    expect(indexedPct(undefined)).toBeNull();
    expect(indexedPct([row('NOTE', 0, 0)])).toBeNull();
  });

  it('treats a vault with vectors but none indexed as a real 0%', () => {
    expect(indexedPct([row('DOC', 20, 0)])).toBe(0);
  });
});

// Doc 135 §6.4: three kinds of vault, one rule for every screen.
describe('Memory Packs — kind and label', () => {
  const pack = (pack: string, appId = '@mnemosyne/plugins-mnemo-law'): VaultManifest =>
    ({ displayName: `kp-x-${pack}`, knowledgePack: { appId, pack } }) as unknown as VaultManifest;

  it('names a pack after its app and its pack, never by its kp- folder', () => {
    expect(knowledgePackLabel(pack('co'), { '@mnemosyne/plugins-mnemo-law': 'MnemoLaw' })).toBe('MnemoLaw · CO');
    expect(vaultLabel(pack('us-tx-austin'), { '@mnemosyne/plugins-mnemo-law': 'MnemoLaw' })).toBe('MnemoLaw · us-tx-austin');
    // App gone: the slug, title-cased, like a sandbox tile.
    expect(vaultLabel(pack('co'))).toBe('Plugins Mnemo Law · CO');
  });

  it('labels the other two kinds as before', () => {
    expect(vaultLabel({ displayName: 'Notes' } as unknown as VaultManifest)).toBe('Notes');
    expect(vaultLabel(asVault('@x/my-crm'))).toBe('My Crm');
  });

  it('🚨 splits sandboxes, packs and personal vaults, a pack never filed as personal', () => {
    const items = [
      { id: 'a', m: { appSandbox: { appId: 'x' } } },
      { id: 'k', m: { knowledgePack: { appId: 'x', pack: 'co' } } },
      { id: 'h', m: {} },
      // A half-written marker is not a pack.
      { id: 'h2', m: { knowledgePack: { appId: 'x' } } },
    ];
    const kinds = splitVaultKinds(items, i => i.m);
    expect(kinds.apps.map(i => i.id)).toEqual(['a']);
    expect(kinds.knowledge.map(i => i.id)).toEqual(['k']);
    expect(kinds.human.map(i => i.id)).toEqual(['h', 'h2']);
    expect(isKnowledgePack(null)).toBe(false);
  });
});

describe('appNamesFrom', () => {
  it('keeps the names the apps declare, trimmed, and leaves out the ones that declare none', () => {
    expect(appNamesFrom([
      { id: 'a/one', manifest: { displayName: '  MnemoClio ' } },
      { id: 'a/two', manifest: { displayName: '   ' } },
      { id: 'a/three', manifest: { displayName: 7 } },
      { id: 'a/four' },
    ])).toEqual({ 'a/one': 'MnemoClio' });
    expect(appNamesFrom(undefined)).toEqual({});
  });
});
