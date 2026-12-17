// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * panelStyles.ts — the three inline styles every Settings sub-panel repeats.
 *
 * A `.ts` of pure values on purpose: a module that exports BOTH a component and
 * a value is the pair React Fast Refresh refuses, so every save above it reloads
 * the whole page (see docs/architecture/59 and the vault-tile lesson).
 *
 * Colors are CSS variables, never hex — rule 12.
 */

/** A bordered surface holding one panel's worth of controls. */
export const panelCard: React.CSSProperties = {
  background: 'var(--bg-surface)',
  border: '1px solid var(--border-subtle)',
  borderRadius: '12px',
  padding: '14px 16px',
};

/** A quiet action button, the default weight inside a panel. */
export const panelBtn: React.CSSProperties = {
  background: 'var(--bg-surface)',
  border: '1px solid var(--border-subtle)',
  color: 'var(--text-secondary)',
  borderRadius: '6px',
  padding: '5px 12px',
  fontSize: '12px',
  cursor: 'pointer',
};

/** A text input or select sitting on the panel's surface. */
export const panelField: React.CSSProperties = {
  background: 'var(--bg-panel)',
  border: '1px solid var(--border-subtle)',
  color: 'var(--text-primary)',
  borderRadius: '6px',
  padding: '5px 8px',
  fontSize: '12px',
};
