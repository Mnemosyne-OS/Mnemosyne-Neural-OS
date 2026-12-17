// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Canonical vault-panel types — the ONE shape the shared panel reads.
 *
 * Both hosts feed it the same runtime payload (`vault:scanTree` /
 * `vault:getManifest`); what differed was only how much of that payload each side
 * had bothered to type. The Pad declared a narrow view in
 * `components/widgets/vaultTypes.ts` and the settings page a wider one — and the
 * two panels drifted apart under cover of those two types, which is the whole
 * defect this folder exists to end.
 *
 * @module components/vault/vaultPanelTypes
 */
import { isKnowledgePack } from '../widgets/vaultTypes';

/** A DocWatch source declared on a vault. */
export interface VaultWatchTarget {
  path: string;
  enabled: boolean;
  extensions?: string[];
  depth?: number;
  lastSyncAt?: string | null;
  description?: string;
  customSpine?: string;
  ignore?: string[];
  /** [POLICY] Standing auto-approve rule (globs relative to `path`). */
  autoApprove?: { patterns: string[]; quarantineHours?: number };
  /** [GIT-ONLY] Feeds the git motor only, no file watched (doc 204 §3.4). */
  gitOnly?: boolean;
}

/** Vault manifest as the panel needs it. */
export interface PanelVaultManifest {
  id: string;
  displayName: string;
  type: string;
  color?: string;
  icon?: string;
  description?: string;
  absolutePath: string;
  parentId?: string | null;
  permissions: {
    protection: string;
    mixableWith?: string[];
    multiWindow?: boolean;
    visibleInNeuralMap?: boolean;
  };
  /** Present when this vault is a Memory Pack (doc 135 §6.6). */
  knowledgePack?: { appId: string; pack: string; createdAt?: string };
  /** A demo vault an agent set up (doc 149 §21): walled, with no promotion. */
  demo?: { createdAt: string; createdBy: string };
  /** Present when this vault is the walled-off sandbox of an app (doc 58). */
  appSandbox?: {
    appId: string;
    createdAt?: string;
    /** Set by the human via vault:unlockSandbox — mixing + neural map allowed. */
    permanenceUnlockedAt?: string;
    tile?: { icon?: string; metrics?: { label: string; spine?: string }[] };
  };
  /** Present when the human created this vault as a provisional scratch space. */
  provisional?: {
    createdAt?: string;
    /** Set when the human promoted it to permanent memory. */
    promotedAt?: string;
  };
  /**
   * [LEXICAL-ONLY] Indexed by words alone — no vector is ever computed for what
   * enters it, and it answers through the lexical channel (doc 84 §17). Absent
   * = the ordinary hybrid vault.
   */
  lexicalOnly?: boolean;
  /** [DREAM-OPT-OUT] Switched out of the dream layer by the human (doc 193 §6). */
  dreamExcluded?: boolean;
  docWatchTargets: VaultWatchTarget[];
  spineMotors?: string[];
  snapshots?: { id: string; label: string; createdAt: string }[];
  createdAt?: string;
  updatedAt?: string;
}

/** The manifest fields that decide whether a vault is still provisional. */
export interface ProvisionalMarkers {
  appSandbox?: { permanenceUnlockedAt?: string };
  provisional?: { promotedAt?: string };
  knowledgePack?: { appId?: string; pack?: string };
  /** A demo vault an agent set up (main/vault/demoVaultMarker). */
  demo?: { createdAt?: string; createdBy?: string };
}

/**
 * Whether this is a DEMO vault an agent set up for a demo (doc 149 §21):
 * mirrors `isDemoVault` in main/vault/demoVaultMarker. Walled like a pack,
 * with no promotion: its documents are fiction.
 */
export function isDemoVault(vault: ProvisionalMarkers): boolean {
  return !!vault.demo && typeof vault.demo.createdAt === 'string' && typeof vault.demo.createdBy === 'string';
}

/**
 * Whether this vault is still PROVISIONAL — mirrors `isStillProvisional` in
 * `main/vault/vaultGovernance.ts`, which is what actually enforces the walls.
 *
 * Kept as one exported predicate rather than inline conditions so the tile's
 * dashed border, the status card, the promote button, the empty action and the
 * sources warning can never disagree about what "provisional" means on screen —
 * and so a drift test has a single function to point at.
 *
 * Structural on purpose: the Pad's narrow manifest type and the panel's wider one
 * both satisfy it, so neither surface needs a cast to ask the question.
 */
export function isProvisional(vault: ProvisionalMarkers): boolean {
  // A Memory Pack is outside the default memory too (doc 135 §6.4) and main's
  // twin says so: the tile must wear the same walled frame, or it reads as
  // admitted memory next to a chat that refuses it in « all ».
  if (isKnowledgePack(vault)) return true;
  if (isDemoVault(vault)) return true;
  if (vault.appSandbox && !vault.appSandbox.permanenceUnlockedAt) return true;
  if (vault.provisional && !vault.provisional.promotedAt) return true;
  return false;
}

/**
 * [LEXICAL-ONLY] Whether a vault is indexed by words alone (doc 84 §17).
 *
 * One predicate, exported, for the same reason as `isProvisional`: the header
 * chip and the toggle must never disagree, and a stored value that is not
 * exactly `true` (a legacy manifest, a string written by hand) reads as the
 * hybrid vault the engine treats it as — `=== true` is the engine's own test.
 */
export function isLexicalOnly(vault: { lexicalOnly?: unknown }): boolean {
  return vault.lexicalOnly === true;
}

/**
 * [DREAM-OPT-OUT] Whether the dream switch means anything for this vault.
 * A provisional vault, a Memory Pack, a MAXIMUM or a map-hidden vault is
 * already out of the dream (main's `isManifestExcludedFromDreams`): a switch
 * there would be a control that changes nothing.
 */
export function offersDreamSwitch(vault: PanelVaultManifest): boolean {
  if (isProvisional(vault)) return false;
  if (vault.permissions?.protection === 'MAXIMUM') return false;
  return vault.permissions?.visibleInNeuralMap !== false;
}

/**
 * The two protection levels the app actually implements.
 *
 * `OPEN` used to be offered as a third button. Nothing anywhere reads it: every
 * gate in main tests `=== 'MAXIMUM'`, so OPEN and NORMAL were the same vault with
 * two different labels — a choice presented to the user that changed nothing.
 * Manifests already carrying OPEN keep working: the selector renders them as
 * NORMAL, which is exactly how the engine has always treated them.
 */
export const PROTECTION_LEVELS = ['NORMAL', 'MAXIMUM'] as const;
export type ProtectionLevel = typeof PROTECTION_LEVELS[number];

/** The level to SHOW for a stored value (unknown/legacy → NORMAL). */
export function displayedProtection(stored: string | undefined): ProtectionLevel {
  return stored === 'MAXIMUM' ? 'MAXIMUM' : 'NORMAL';
}

/** A vault that goes with its parent when the parent is deleted. */
export interface VaultDescendant {
  id: string;
  /** The name the host shows for it. */
  name: string;
}

/** The minimum of a host's tree node this walk reads. */
interface DescendantNode {
  manifest: { id: string; displayName: string };
  children?: DescendantNode[];
}

/**
 * Every vault under `vaultId` in a host's tree, depth first.
 *
 * `vault:delete` unmounts and erases every vault whose folder sits under the
 * parent's (main/ipc/vaultHandlers.ts, deleteVaultAtPath): a sub-vault lives in
 * its parent's folder. The confirmation named the parent alone (audit VLT-05,
 * 2026-11-14), so the dialog is handed this list to name them all.
 *
 * @param nodes - The host's vault tree
 * @param vaultId - The vault about to be deleted
 * @param label - The name the host shows for a vault (an app's own name…)
 * @returns Its descendants, empty when it has none or is not in the tree
 */
export function descendantsOf<M extends { id: string; displayName: string }>(
  nodes: Array<{ manifest: M; children?: unknown[] }>,
  vaultId: string,
  label: (m: M) => string = m => m.displayName,
): VaultDescendant[] {
  const out: VaultDescendant[] = [];
  const collect = (list: Array<{ manifest: M; children?: unknown[] }>) => {
    for (const n of list) {
      out.push({ id: n.manifest.id, name: label(n.manifest) });
      collect((n.children ?? []) as Array<{ manifest: M; children?: unknown[] }>);
    }
  };
  const find = (list: DescendantNode[]): DescendantNode | null => {
    for (const n of list) {
      if (n.manifest.id === vaultId) return n;
      const hit = find(n.children ?? []);
      if (hit) return hit;
    }
    return null;
  };
  const self = find(nodes as unknown as DescendantNode[]);
  if (self) collect((self.children ?? []) as unknown as Array<{ manifest: M; children?: unknown[] }>);
  return out;
}
