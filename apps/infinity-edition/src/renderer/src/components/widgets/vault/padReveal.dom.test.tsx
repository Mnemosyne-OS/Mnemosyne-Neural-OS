// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * padReveal.dom.test — the reveal reaches the right tile, and only that one.
 *
 * planReveal.test covers the DECISION (scroll vs blink). This covers the other
 * half: the blink lands on the vault that was just created, the tile carries the
 * marker the pad's scroll code looks for, and the family holding it is the one
 * the widget will unfold.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import VaultPadGroups from './VaultPadGroups';
import VaultManagerGroups from '../../settings/pages/vault/VaultManagerGroups';
import { vaultGroupKey, type VaultNode, type VaultManifest } from '../vaultTypes';

const manifest = (over: Partial<VaultManifest> = {}): VaultManifest => ({
  id: 'uuid-notes',
  displayName: 'Notes',
  type: 'CUSTOM',
  color: '#8e8e93',
  absolutePath: 'C:/vaults/notes',
  permissions: { protection: 'NORMAL' },
  docWatchTargets: [],
  ...over,
} as VaultManifest);

const node = (m: VaultManifest, children: VaultNode[] = []): VaultNode =>
  ({ manifest: m, children } as VaultNode);

function renderPad(nodes: VaultNode[], flashId: string | null) {
  return render(
    <VaultPadGroups
      nodes={nodes}
      weights={{}}
      expandedIds={new Set()}
      foldedGroups={new Set()}
      onToggleGroup={vi.fn()}
      onToggleExpand={vi.fn()}
      onToggleMute={vi.fn()}
      onSelect={vi.fn()}
      onLaunchApp={vi.fn()}
      metricsFor={() => []}
      memBytesFor={() => undefined}
      spineStatsByVault={{}}
      appNames={{}}
      selected={null}
      miniPad={false}
      flashId={flashId}
      appSandboxTint="rgba(124,77,255,1)"
      t={(k: string) => k}
    />,
  );
}

const tiles = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>('[data-tile]')];

describe('the blink lands on the new vault', () => {
  const nodes = [
    node(manifest()),
    node(manifest({ id: 'uuid-fresh', displayName: 'Fresh', type: 'RESEARCH' })),
  ];

  it('marks the revealed tile, and no other', () => {
    const { container } = renderPad(nodes, 'uuid-fresh');
    const flashing = tiles(container).filter(el => el.className.includes('vault-tile-flash'));
    expect(flashing.map(el => el.dataset.tile)).toEqual(['uuid-fresh']);
  });

  it('marks nothing when no reveal is pending', () => {
    const { container } = renderPad(nodes, null);
    expect(tiles(container).some(el => el.className.includes('vault-tile-flash'))).toBe(false);
  });

  it('every tile carries the marker the pad scrolls by', () => {
    // The scroll step finds its tile through data-tile; a tile without it is
    // invisible to the reveal even though the user can see it.
    const { container } = renderPad(nodes, null);
    expect(tiles(container).map(el => el.dataset.tile).sort()).toEqual(['uuid-fresh', 'uuid-notes']);
    expect(screen.getByText('Fresh')).toBeTruthy();
  });
});

describe('vaultGroupKey — the family the reveal must unfold', () => {
  it('puts a vault in its own type family', () => {
    expect(vaultGroupKey(manifest({ type: 'RESEARCH' }))).toBe('RESEARCH');
  });

  it('falls back to CUSTOM for a type with no family', () => {
    expect(vaultGroupKey(manifest({ type: 'WHATEVER' }))).toBe('CUSTOM');
  });

  it('puts an app sandbox in the apps family', () => {
    expect(vaultGroupKey(manifest({ type: 'DEV', appSandbox: { appId: 'crm' } }))).toBe('apps');
  });

  it('is the rule BOTH hosts render by — one source, no drift', () => {
    // The two lists used to carry their own identical copy of this; the reveal
    // is what makes a drift bite (it would unfold a family the tile is not in).
    for (const file of ['VaultPadGroups.tsx', '../../settings/pages/vault/VaultManagerGroups.tsx']) {
      expect(readFileSync(resolve(__dirname, file), 'utf8'), file)
        .toContain('vaultGroupKey(n.manifest)');
    }
  });
});

describe('VaultPadGroups — the family header names a translated label', () => {
  // 🚨 `g.label` used to be the raw VAULT_TYPE_ORDER string ('RESEARCH',
  // 'CUSTOM'…), rendered straight into the header — the same English word in
  // every locale, while `vaultWidget.typeLabels.*` already exists for exactly
  // this (CreateVaultMini uses it for the same type names).
  it('asks t() for the family label instead of printing the raw type', () => {
    const nodes = [node(manifest({ id: 'uuid-r', type: 'RESEARCH' }))];
    render(
      <VaultPadGroups
        nodes={nodes}
        weights={{}}
        expandedIds={new Set()}
        foldedGroups={new Set()}
        onToggleGroup={vi.fn()}
        onToggleExpand={vi.fn()}
        onToggleMute={vi.fn()}
        onSelect={vi.fn()}
        onLaunchApp={vi.fn()}
        metricsFor={() => []}
        memBytesFor={() => undefined}
        spineStatsByVault={{}}
        appNames={{}}
        selected={null}
        miniPad={false}
        flashId={null}
        appSandboxTint="rgba(124,77,255,1)"
        t={(k: string) => (k === 'vaultWidget.typeLabels.RESEARCH' ? 'Recherche' : k)}
      />,
    );
    expect(screen.getByText('Recherche')).toBeTruthy();
    expect(screen.queryByText('RESEARCH')).toBeNull();
  });
});

describe('VaultManagerGroups — the family header names a translated label', () => {
  // Same bug as VaultPadGroups above, in the Settings › Vaults host: `g.label`
  // was the raw VAULT_TYPE_ORDER string, never run through t().
  it('asks t() for the family label instead of printing the raw type', () => {
    const nodes = [node(manifest({ id: 'uuid-r', type: 'RESEARCH' }))];
    render(
      <VaultManagerGroups
        nodes={nodes as never}
        weights={{}}
        expandedIds={new Set()}
        foldedGroups={new Set()}
        selected={null}
        memBytesById={{}}
        metricsFor={() => []}
        appNames={{}}
        onToggleGroup={vi.fn()}
        onToggleExpand={vi.fn()}
        onToggleMute={vi.fn()}
        onSelect={vi.fn()}
        flashId={null}
        t={(k: string) => (k === 'vaultWidget.typeLabels.RESEARCH' ? 'Recherche' : k)}
      />,
    );
    expect(screen.getByText('Recherche')).toBeTruthy();
    expect(screen.queryByText('RESEARCH')).toBeNull();
  });
});

describe('both hosts wire the reveal to creation', () => {
  const HOSTS: [string, string][] = [
    ['the Pad',      resolve(__dirname, '..', 'VaultWidget.tsx')],
    ['Settings',     resolve(__dirname, '../../settings/pages/VaultManager.tsx')],
  ];

  it.each(HOSTS)('%s reveals the vault its create dialog hands back', (_name, file) => {
    const src = readFileSync(file, 'utf8');
    expect(src).toContain('useVaultReveal');
    expect(src).toContain('if (vaultId) revealVault(vaultId);');
    expect(src).toContain('flashId={flashId}');
  });

  it('scrolls the list itself, never a parent canvas', () => {
    // scrollIntoView would walk up to every scrollable ancestor — including the
    // spatial canvas the Pad floats on. (The name appears in a comment in the
    // hook saying exactly that, so this looks for the CALL.)
    const hook = readFileSync(resolve(__dirname, 'useVaultReveal.ts'), 'utf8');
    expect(hook).not.toMatch(/\.scrollIntoView\(/);
    expect(hook).toContain('scroller.scrollTo({ top: plan.top');
  });

  it('the blink is a moment, and it is cleaned up', () => {
    const hook = readFileSync(resolve(__dirname, 'useVaultReveal.ts'), 'utf8');
    expect(hook).toMatch(/setTimeout\(\(\) => setFlashId\(null\)/);
    expect(hook).toContain('return () => clearTimeout(timer);');
  });
});
