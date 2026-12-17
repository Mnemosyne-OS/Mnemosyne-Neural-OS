// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Shared types, constants, and styles for the VaultManager settings page.
 * Types mirror packages' vault-manifest.ts shapes.
 */

/** Vault manifest as returned by vault:getManifest / vault:scanTree. */
export interface VaultManifest {
  id: string;
  displayName: string;
  type: string;
  color: string;
  icon: string;
  description: string;
  absolutePath: string;
  parentId: string | null;
  permissions: { protection: string; mixableWith: string[]; multiWindow: boolean; visibleInNeuralMap: boolean };
  /** Present when this vault is an app sandbox (created by an external app via the SDK). */
  appSandbox?: { appId: string; createdAt: string; permanenceUnlockedAt?: string };
  /** Present when this vault is a Memory Pack (doc 135 §6.6). */
  knowledgePack?: { appId: string; pack: string; createdAt?: string };
  /** [LEXICAL-ONLY] Indexed by words alone, no vectors (doc 84 §17). Absent = hybrid. */
  lexicalOnly?: boolean;
  docWatchTargets: {
    path: string;
    extensions: string[];
    depth: number;
    enabled: boolean;
    lastSyncAt: string | null;
    description?: string;
    customSpine?: string;
    ignore?: string[];
    /** [POLICY] Standing auto-approve rule (globs relative to `path`). */
    autoApprove?: { patterns: string[]; quarantineHours?: number };
  }[];
  spineMotors: string[];
  snapshots: { id: string; label: string; createdAt: string }[];
  createdAt: string;
  updatedAt: string;
}

/** A node of the vault tree (root or sub-vault) with its children. */
export interface VaultTreeNode {
  manifest: VaultManifest;
  children: VaultTreeNode[];
  depth: number;
}

/** Built-in vault categories. */
export type VaultType = 'DEV' | 'RESEARCH' | 'SOCIAL' | 'PERSONAL' | 'CREATIVE' | 'DREAM' | 'CUSTOM';

/** Icon + tint color per vault type. */
export const TYPE_META: Record<VaultType, { icon: string; color: string }> = {
  DEV:      { icon: '⚙️',  color: 'hsla(215,80%,60%,0.15)' },
  RESEARCH: { icon: '🔬',  color: 'hsla(265,70%,65%,0.15)' },
  SOCIAL:   { icon: '🌐',  color: 'hsla(190,70%,55%,0.15)' },
  PERSONAL: { icon: '🌙',  color: 'hsla(160,60%,50%,0.15)' },
  CREATIVE: { icon: '✨',  color: 'hsla(35,85%,60%,0.15)'  },
  DREAM:    { icon: '💭',  color: 'hsla(300,60%,60%,0.15)' },
  CUSTOM:   { icon: '📦',  color: 'hsla(0,0%,60%,0.10)'    },
};

/** Accent color per protection level. */
export const PROTECTION_COLORS: Record<string, string> = {
  MAXIMUM: 'hsla(0,70%,60%,0.8)',
  NORMAL:  'hsla(45,70%,55%,0.8)',
  OPEN:    'hsla(160,60%,55%,0.8)',
};

/** Card container style shared by all vault panels. */
export const card: React.CSSProperties = {
  background: 'var(--bg-surface)',
  border: '1px solid var(--border-subtle)',
  borderRadius: '12px',
  padding: '16px',
};

/** Text input style shared by vault forms. */
export const input: React.CSSProperties = {
  width: '100%', background: 'var(--bg-void)',
  border: '1px solid var(--border-subtle)', borderRadius: '8px',
  padding: '9px 12px', color: 'var(--text-primary)',
  fontSize: '13px', outline: 'none',
};

/**
 * Button style factory for vault forms.
 *
 * @param primary - Whether to render the emphasized variant
 * @returns Inline CSS for the button
 */
export const btn = (primary = false): React.CSSProperties => ({
  padding: '8px 16px', borderRadius: '8px', cursor: 'pointer', fontSize: '13px',
  background: primary ? 'rgba(245,240,232,0.08)' : 'transparent',
  border: '1px solid var(--border-subtle)',
  color: primary ? 'var(--text-primary)' : 'var(--text-muted)',
  transition: 'all 200ms',
});
