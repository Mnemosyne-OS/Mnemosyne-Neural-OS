// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Shared vault tree types for the Vaults widget family
 * (VaultWidget grid, VaultTile, VaultPanel, DetailTab).
 */
import { isKnowledgePack } from '../../../../shared/vault/vaultLabelModel';

export interface VaultManifest {
  id: string;
  displayName: string;
  type: string;
  absolutePath: string;
  permissions: { protection: string };
  /** Present when this vault is the walled-off sandbox of an external app/cartridge (doc 58). */
  appSandbox?: {
    appId: string;
    createdAt?: string;
    /** Set by the human via vault:unlockSandbox — mixing + neural map allowed. */
    permanenceUnlockedAt?: string;
    /** Declarative tile descriptor (vault.sandbox.describeTile) — host-computed metrics. */
    tile?: {
      icon?: string;
      metrics?: { label: string; spine?: string }[];
    };
  };
  /** Present when this vault is a Memory Pack (doc 135 §6.6): public knowledge, not memory. */
  knowledgePack?: { appId: string; pack: string; createdAt?: string };
  /** Present when the human created this vault as a provisional scratch space. */
  provisional?: {
    createdAt?: string;
    /** Set by the human via vault:promoteProvisional — it is real memory now. */
    promotedAt?: string;
  };
  docWatchTargets: {
    path: string;
    enabled: boolean;
    description?: string;
    customSpine?: string;
  }[];
}

/**
 * Vault families, in the order both hosts list them; anything else is CUSTOM.
 *
 * Lived twice — once in the Pad's groups, once in the Settings list — as two
 * identical arrays nothing kept in step.
 */
export const VAULT_TYPE_ORDER = ['DEV', 'PERSONAL', 'RESEARCH', 'SOCIAL', 'CREATIVE', 'DREAM', 'CUSTOM'];

/**
 * Which family group holds a vault's tile.
 *
 * Shared because revealing a vault means unfolding the family it landed in: a
 * second copy of this rule would drift the day a type is added, and the reveal
 * would then unfold the wrong group — or none.
 *
 * @param manifest - The vault to place
 * @returns The group key ('apps', a VAULT_TYPE_ORDER type, or 'CUSTOM')
 */
export function vaultGroupKey(manifest: { type: string; appSandbox?: unknown }): string {
  if (manifest.appSandbox) return 'apps';
  return VAULT_TYPE_ORDER.includes(manifest.type) ? manifest.type : 'CUSTOM';
}

/** What naming a vault reads: a whole manifest, or a row that carries the same markers. */
export type VaultNameSource = Pick<VaultManifest, 'displayName' | 'appSandbox' | 'knowledgePack'>;

/**
 * The labels live in main's pure module, so the lists main builds (capture
 * destinations, gallery, remote agents) and the pad name a vault the same way.
 */
export {
  appNamesFrom, appSandboxLabel, isKnowledgePack, knowledgePackLabel, vaultLabel,
} from '../../../../shared/vault/vaultLabelModel';

/** The three kinds of vault (doc 135 §6.4), each shown as its own family. */
export interface VaultKinds<T> {
  /** An app's own sandbox. */
  apps: T[];
  /** Memory Packs: public knowledge, never the person's memory. */
  knowledge: T[];
  /** Everything the person made. */
  human: T[];
}

/**
 * Splits vaults by kind. One rule for the pad, Settings and the chat's scope:
 * the day a fourth kind appears, three hand-copied filters would file it three
 * ways. A pack is never filed as a personal vault.
 */
export function splitVaultKinds<T>(
  items: readonly T[],
  manifestOf: (item: T) => { appSandbox?: unknown; knowledgePack?: unknown } | null | undefined,
): VaultKinds<T> {
  const out: VaultKinds<T> = { apps: [], knowledge: [], human: [] };
  for (const item of items) {
    const m = manifestOf(item);
    if (m?.appSandbox) out.apps.push(item);
    else if (isKnowledgePack(m)) out.knowledge.push(item);
    else out.human.push(item);
  }
  return out;
}

/** One row of vault:spineStats — chronicles of a spine, and how many carry a vector. */
export interface SpineStatRow {
  spine_type: string;
  total: number;
  vectorized: number;
}

/**
 * Share of a vault's chronicles that carry an embedding, as a 0–100 percentage.
 *
 * This is the vault's *indexing* progress: a chronicle without a vector exists on
 * disk but is invisible to RAG, so a vault sitting below 100% silently answers
 * with less than it holds. null when stats are absent (unmounted vault, boot) or
 * the vault is empty — an empty vault is not "0% done", it has nothing to do.
 */
export function indexedPct(stats: SpineStatRow[] | undefined): number | null {
  if (!stats || stats.length === 0) return null;
  const total = stats.reduce((sum, s) => sum + s.total, 0);
  if (total === 0) return null;
  const vectorized = stats.reduce((sum, s) => sum + (s.vectorized ?? 0), 0);
  // Floor, not round: 99.6% must not read as a finished 100% while the last
  // chronicles are still invisible to RAG.
  return Math.min(100, Math.floor((vectorized / total) * 100));
}

/** Total chronicles held by a vault. null while stats are absent. */
export function chronicleTotal(stats: SpineStatRow[] | undefined): number | null {
  if (!stats) return null;
  return stats.reduce((sum, s) => sum + s.total, 0);
}

/** One tile metric with its host-computed value (null while stats are loading). */
export interface ResolvedTileMetric {
  label: string;
  value: number | null;
}

/**
 * Resolves an app tile's declared metrics against the vault's spine stats.
 * A metric with a `spine` counts that spine's chronicles; without, all of them.
 */
export function resolveTileMetrics(
  m: VaultManifest,
  spineStats: SpineStatRow[] | undefined,
): ResolvedTileMetric[] {
  const declared = m.appSandbox?.tile?.metrics ?? [];
  return declared.map(d => {
    if (!spineStats) return { label: d.label, value: null };
    const value = d.spine
      ? spineStats.find(s => s.spine_type === d.spine)?.total ?? 0
      : spineStats.reduce((sum, s) => sum + s.total, 0);
    return { label: d.label, value };
  });
}

export interface VaultNode {
  manifest: VaultManifest;
  children: VaultNode[];
  depth: number;
}
