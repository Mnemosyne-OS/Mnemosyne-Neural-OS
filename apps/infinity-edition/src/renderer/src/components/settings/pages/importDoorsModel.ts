// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * importDoorsModel — the pure half of Settings › Vaults › Import.
 *
 * Which vaults may receive a folder linked from the Import tab (an Obsidian
 * vault, any folder of notes). Kept out of ImportDoorCards.tsx: a .tsx that
 * exports a function AND a component is the pair React Fast Refresh refuses.
 *
 * @module settings/pages/importDoorsModel
 */
import type { VaultManifest, VaultTreeNode } from './vault/vaultTypes';

/** A vault offered in the « link a folder » picker. */
export interface LinkableVault {
  id: string;
  name: string;
  manifest: VaultManifest;
}

/**
 * Every vault of the tree that a person may point a folder at, in tree order
 * (a parent before its sub-vaults).
 *
 * Left out:
 *   - an app sandbox (doc 58): its app writes there, and its permanence is a
 *     separate human gesture in the Vault Manager;
 *   - a Memory Pack (doc 135): its cartridge fills it from a public source,
 *     and a personal folder mixed into it would be read back as that source.
 */
export function linkableVaults(nodes: readonly VaultTreeNode[]): LinkableVault[] {
  const out: LinkableVault[] = [];
  const walk = (list: readonly VaultTreeNode[]) => {
    for (const node of list) {
      const m = node.manifest;
      if (!m.appSandbox && !m.knowledgePack) out.push({ id: m.id, name: m.displayName, manifest: m });
      walk(node.children ?? []);
    }
  };
  walk(nodes);
  return out;
}
