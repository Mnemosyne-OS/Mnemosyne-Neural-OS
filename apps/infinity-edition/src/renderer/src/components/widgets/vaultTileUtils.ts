// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Pure helpers shared by VaultTile, VaultPanel and VaultWidget.
 *
 * They live outside VaultTile.tsx on purpose: a module that exports both a
 * component and a plain value is refused by React Fast Refresh, so every save
 * anywhere above it reloaded the whole Vault Pad instead of the one tile.
 */

/** Accent for app-sandbox tiles — the violet every sandbox vault is created with. */
export const APP_SANDBOX_TINT = 'rgba(139, 92, 246, 1)';

/** Family colour of the Memory Packs (doc 135 §6.4) — the sky blue a pack is born with. */
export const KNOWLEDGE_TINT = 'rgba(14, 165, 233, 1)';

/**
 * The rule under the Knowledge family, which comes first in every vault list
 * (Tony, 06/10): public knowledge is a shelf apart, above the person's memory.
 */
export const KNOWLEDGE_DIVIDER = {
  paddingBottom: '6px',
  marginBottom: '2px',
  borderBottom: '1px solid var(--border-active)',
} as const;

/**
 * The colour a vault family is drawn in, when the human has not picked one.
 *
 * Lived in WeightSlider.tsx, which also exports a component — the pairing React
 * Fast Refresh refuses, so every save anywhere above it reloaded the whole Pad.
 * It is a value, so it belongs in the module of values.
 */
export const TYPE_TINT: Record<string, string> = {
  DEV:      'rgba(10,  132, 255, 1)',   // iOS blue
  RESEARCH: 'rgba(142,  68, 173, 1)',   // purple
  SOCIAL:   'rgba( 52, 199, 089, 1)',   // green
  PERSONAL: 'rgba(  0, 190, 220, 1)',   // teal
  CREATIVE: 'rgba(255, 149,   0, 1)',   // orange
  DREAM:    'rgba(175,  82, 222, 1)',   // indigo
  CUSTOM:   'rgba(142, 142, 147, 1)',   // system gray
};

/**
 * The same accent at another opacity.
 *
 * The Pad has been doing this with `accent.replace('1)', '0.45)')`, which works
 * only as long as every accent ends in exactly that. This reads the numbers
 * instead, and hands back the input untouched when they are not there — a badge
 * with no tint is a small loss, a badge painted `rgba(NaN…)` is an invisible one.
 */
export function withAlpha(accent: string, alpha: number): string {
  const nums = accent.match(/[0-9.]+/g);
  if (!nums || nums.length < 3) return accent;
  return `rgba(${nums[0]}, ${nums[1]}, ${nums[2]}, ${alpha})`;
}

/** The fallback of the fallback: a vault of an unknown family is grey. */
const NEUTRAL_TINT = 'rgba(142, 142, 147, 1)';

/**
 * The colour THIS vault is drawn in, everywhere it is drawn.
 *
 * One rule, because it lived as two identical copies (VaultTile, VaultPanel)
 * and the far view would have made three. A user-picked manifest colour wins
 * for EVERY vault, apps included — the sandbox violet and the family palette
 * are only the defaults.
 */
export function vaultAccent(v: { color?: string; type?: string; appSandbox?: unknown }): string {
  return manifestAccent(v.color)
    ?? (v.appSandbox ? APP_SANDBOX_TINT : TYPE_TINT[v.type ?? ''] ?? TYPE_TINT['CUSTOM'] ?? NEUTRAL_TINT);
}

export function formatBytes(bytes?: number): string {
  if (bytes === undefined || bytes === 0) return '—';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)}G`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)}M`;
  return `${Math.round(bytes / 1024)}K`;
}

/**
 * User-picked manifest color (#rrggbb) as the rgba() accent string the tiles
 * derive their alphas from (accent.replace('1)', '0.45)') etc.). Null when the
 * manifest carries no valid hex — the TYPE_TINT palette then applies.
 */
export function manifestAccent(color: string | undefined): string | null {
  const m = /^#([0-9a-f]{6})$/i.exec(color ?? '');
  if (!m || !m[1]) return null;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, 1)`;
}
