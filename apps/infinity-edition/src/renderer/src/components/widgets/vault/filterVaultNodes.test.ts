// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * filterVaultNodes.test.ts — the Pad's search by name keeps the matches, the
 * parents that lead to them, and unfolds exactly those parents.
 */
import { describe, it, expect } from 'vitest';
import { filterVaultNodes, normalizeForSearch } from './filterVaultNodes';
import type { VaultNode, VaultManifest } from '../vaultTypes';

function node(id: string, displayName: string, children: VaultNode[] = [], extra: Partial<VaultManifest> = {}): VaultNode {
  return {
    manifest: { id, displayName, type: 'CUSTOM', absolutePath: `/v/${id}`, ...extra } as unknown as VaultManifest,
    children,
    depth: 0,
  };
}

const tree: VaultNode[] = [
  node('a', 'Recherche', [node('a1', 'Écrits anciens'), node('a2', 'Photos')]),
  node('b', 'Journal'),
  node('c', 'Code', [node('c1', 'Mnemosyne', [node('c11', 'Notes de code')])]),
];

describe('filterVaultNodes', () => {
  it('an empty query gives the tree back as it is, nothing to unfold', () => {
    const r = filterVaultNodes(tree, '   ', {});
    expect(r.nodes).toBe(tree);
    expect(r.expandIds.size).toBe(0);
    expect(r.matchCount).toBe(0);
  });

  it('ignores case and accents', () => {
    expect(normalizeForSearch("  L'ÉCRIT-2 ")).toBe('lecrit2');
    const r = filterVaultNodes(tree, 'ecrit', {});
    expect(r.nodes.map(n => n.manifest.id)).toEqual(['a']);
    expect(r.nodes[0]!.children.map(n => n.manifest.id)).toEqual(['a1']);
    expect(r.matchCount).toBe(1);
  });

  it('a deep match keeps its whole path and unfolds every parent on it', () => {
    const r = filterVaultNodes(tree, 'notes', {});
    expect(r.nodes.map(n => n.manifest.id)).toEqual(['c']);
    expect(r.nodes[0]!.children[0]!.children.map(n => n.manifest.id)).toEqual(['c11']);
    expect([...r.expandIds].sort()).toEqual(['c', 'c1']);
  });

  it('a parent that matches alone keeps its children, folded', () => {
    const r = filterVaultNodes(tree, 'recherche', {});
    expect(r.nodes[0]!.children.map(n => n.manifest.id)).toEqual(['a1', 'a2']);
    expect(r.expandIds.has('a')).toBe(false);
  });

  it('searches the name the tile shows, not the folder id', () => {
    const app = node('APP-mnemolaw', 'APP-mnemolaw', [], { appSandbox: { appId: 'mnemolaw' } } as Partial<VaultManifest>);
    const r = filterVaultNodes([app], 'Droit', { mnemolaw: 'Droit Pro' });
    expect(r.matchCount).toBe(1);
  });

  it('finds an app by its id and its folder, letters joined', () => {
    const crm = node('uuid-1', 'x', [], { appSandbox: { appId: 'mnemo-crm' }, absolutePath: 'C:\\v\\APP-mnemo-crm' } as Partial<VaultManifest>);
    const archipel = node('APP-mnemo-archipel', 'x', [], { appSandbox: { appId: 'mnemo-archipel' } } as Partial<VaultManifest>);
    const appNames = { 'mnemo-crm': 'Clients', 'mnemo-archipel': "L'Archipel CRM" };
    expect(filterVaultNodes([crm, archipel], 'CRM', appNames).matchCount).toBe(2);
    expect(filterVaultNodes([crm, archipel], 'mnemocrm', appNames).matchCount).toBe(1);
    expect(filterVaultNodes([crm, archipel], 'larchipel', appNames).matchCount).toBe(1);
  });

  it('several words must all be found, in any order', () => {
    expect(filterVaultNodes(tree, 'anciens ecrits', {}).matchCount).toBe(1);
    expect(filterVaultNodes(tree, 'anciens photos', {}).matchCount).toBe(0);
  });

  it('no match gives an empty tree', () => {
    const r = filterVaultNodes(tree, 'zzz', {});
    expect(r.nodes).toEqual([]);
    expect(r.matchCount).toBe(0);
  });
});
