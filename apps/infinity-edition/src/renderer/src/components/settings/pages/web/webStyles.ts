// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * webStyles.ts — the shared inline styles of the Web settings page.
 *
 * Extracted so the page and its three sections cannot drift into three slightly
 * different looks. Values only ever reference CSS variables (CONVENTIONS rule 12), with
 * literal fallbacks for the rare var that a theme may not define.
 *
 * @module settings/pages/web/webStyles
 */

export const labelStyle: React.CSSProperties = {
  fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600,
};

export const inputStyle: React.CSSProperties = {
  width: '100%', background: 'var(--bg-void, #121212)', border: '1px solid var(--border-subtle)',
  borderRadius: '8px', padding: '8px 10px', color: 'var(--text-primary)', fontSize: '13px', outline: 'none',
};

export const row: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '18px',
};

export const switchRow: React.CSSProperties = {
  ...row, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
};

export const hint: React.CSSProperties = {
  fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.5,
};

/** Inline warning on a setting known to degrade answers — an accent bar, never a shout. */
export const warn: React.CSSProperties = {
  fontSize: '11px', lineHeight: 1.5, color: 'var(--accent-orange, #f59e0b)',
  marginTop: '4px', paddingLeft: '8px', borderLeft: '2px solid var(--accent-orange, #f59e0b)',
};

/** Neutral hairline button — the page's only button shape. */
export const button: React.CSSProperties = {
  padding: '8px 16px', borderRadius: '8px', fontSize: '12px', fontWeight: 600,
  background: 'transparent', color: 'var(--text-primary)',
  border: '1px solid var(--border-subtle)', cursor: 'pointer',
};

/** Bordered container used by the status card and the SearXNG panel. */
export const panel: React.CSSProperties = {
  padding: '12px', borderRadius: '8px', border: '1px solid var(--border-subtle)',
};
