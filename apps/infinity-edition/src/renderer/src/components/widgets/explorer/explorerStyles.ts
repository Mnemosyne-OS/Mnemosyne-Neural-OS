// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * explorerStyles.ts — the explorer's look, in one place (skill style-cartouche).
 *
 * Glass on every control, green for what is chosen, the memory violet for ∞.
 * Colours come from the theme's variables only (rule 12): the glass is the
 * text colour mixed into transparency, so it follows the light and dark themes.
 *
 * @module components/widgets/explorer/explorerStyles
 */
import type { CSSProperties } from 'react';

export const CHOSEN = 'var(--accent-success-text)';
export const MEMORY = 'var(--accent-violet)';
export const NEVER = 'var(--accent-warning-text)';

export const glass: CSSProperties = {
  background: 'color-mix(in srgb, var(--text-primary) 6%, transparent)',
  border: '1px solid color-mix(in srgb, var(--text-primary) 15%, transparent)',
  backdropFilter: 'blur(14px) saturate(160%)',
  boxShadow: 'inset 0 1px 0 color-mix(in srgb, var(--text-primary) 14%, transparent)',
  color: 'var(--text-primary)',
};

export const glassButton: CSSProperties = {
  ...glass,
  display: 'inline-flex', alignItems: 'center', gap: 6,
  height: 32, padding: '0 11px', borderRadius: 10,
  fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap',
};

export const primaryButton: CSSProperties = {
  ...glassButton,
  background: `color-mix(in srgb, ${CHOSEN} 22%, color-mix(in srgb, var(--text-primary) 6%, transparent))`,
  border: `1px solid color-mix(in srgb, ${CHOSEN} 60%, transparent)`,
};

export const iconButton: CSSProperties = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
  width: 30, height: 30, borderRadius: 9, cursor: 'pointer',
  background: 'transparent', border: '1px solid transparent', color: 'var(--text-secondary)',
};

export const iconButtonOn: CSSProperties = {
  ...iconButton,
  color: 'var(--text-primary)',
  background: `color-mix(in srgb, ${CHOSEN} 22%, transparent)`,
  border: `1px solid color-mix(in srgb, ${CHOSEN} 65%, transparent)`,
};

export const chip = (on: boolean): CSSProperties => ({
  ...glassButton,
  height: 28, padding: '0 10px', fontSize: 11.5,
  ...(on ? {
    background: `color-mix(in srgb, ${CHOSEN} 22%, transparent)`,
    border: `1px solid color-mix(in srgb, ${CHOSEN} 65%, transparent)`,
  } : {}),
});

export const tileBase: CSSProperties = {
  position: 'relative', padding: 0, margin: 0, overflow: 'hidden', borderRadius: 10,
  background: 'var(--bg-void)', cursor: 'pointer', minWidth: 0,
  border: '2px solid color-mix(in srgb, var(--text-primary) 6%, transparent)',
};

export const tileChosen: CSSProperties = {
  border: `2px solid ${CHOSEN}`,
  boxShadow: `0 0 0 3px color-mix(in srgb, ${CHOSEN} 30%, transparent)`,
};

export const badge: CSSProperties = {
  position: 'absolute', display: 'flex', alignItems: 'center', justifyContent: 'center',
  minWidth: 20, height: 20, padding: '0 5px', borderRadius: 10, fontSize: 12, lineHeight: 1,
  background: 'color-mix(in srgb, var(--bg-void) 70%, transparent)', backdropFilter: 'blur(6px)',
  border: '1px solid color-mix(in srgb, var(--text-primary) 18%, transparent)',
};
