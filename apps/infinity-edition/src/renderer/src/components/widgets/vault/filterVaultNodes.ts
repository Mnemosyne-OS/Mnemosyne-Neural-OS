// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * filterVaultNodes — the Pad's search by name.
 *
 * Thirty tiles in seven families, some nested three deep: finding one vault by
 * eye had become a hunt. The search keeps every vault whose shown name holds
 * the query, plus the parents that lead to it, and says which parents must be
 * unfolded so the match is on screen and not inside a closed band.
 *
 * A vault is searched by everything it is known under: the name its tile
 * shows (`vaultLabel`, « L'Archipel CRM »), its own name, its id, its folder
 * and the app that owns it (`mnemo-crm`). Letters are compared joined, without
 * spaces, dashes or apostrophes: « crm » finds `mnemo-crm`, « mnemocrm » finds
 * « Mnemo CRM ». Several words must all be found, in any order.
 */
import { vaultLabel, type VaultNode, type VaultManifest } from '../vaultTypes';

/** Lower case, accents dropped, letters joined: « L'Écrit 2 » → « lecrit2 ». */
export function normalizeForSearch(s: string): string {
  // NFD splits « É » into « E » + its accent; the accent then goes with the
  // spaces and dashes, as anything that is not a letter or a digit.
  return s.normalize('NFD').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/** Everything a vault is known under, joined into one searchable string. */
function haystackOf(m: VaultManifest, appNames: Record<string, string>): string {
  const folder = (m.absolutePath ?? '').split(/[\\/]/).filter(Boolean).pop() ?? '';
  return [
    vaultLabel(m, appNames), m.displayName, m.id, folder,
    m.appSandbox?.appId ?? '', m.knowledgePack?.appId ?? '',
  ].map(normalizeForSearch).join('|');
}

export interface VaultFilterResult {
  /** The tree cut down to the matches and their ancestors. */
  nodes: VaultNode[];
  /** Ancestors to unfold so every match is visible. */
  expandIds: Set<string>;
  /** How many vaults matched by their own name. */
  matchCount: number;
}

export function filterVaultNodes(
  nodes: VaultNode[],
  query: string,
  appNames: Record<string, string>,
): VaultFilterResult {
  const words = query.split(/\s+/).map(normalizeForSearch).filter(Boolean);
  const expandIds = new Set<string>();
  if (words.length === 0) return { nodes, expandIds, matchCount: 0 };

  let matchCount = 0;
  const walk = (list: VaultNode[]): VaultNode[] => {
    const out: VaultNode[] = [];
    for (const n of list) {
      const hay = haystackOf(n.manifest, appNames);
      const selfMatch = words.every(w => hay.includes(w));
      const children = walk(n.children);
      if (selfMatch) matchCount++;
      if (children.length > 0) {
        expandIds.add(n.manifest.id);
        out.push({ ...n, children });
      } else if (selfMatch) {
        // A match with no matching child keeps its own children, folded: the
        // count chip still says what is under it.
        out.push(n);
      }
    }
    return out;
  };
  return { nodes: walk(nodes), expandIds, matchCount };
}
