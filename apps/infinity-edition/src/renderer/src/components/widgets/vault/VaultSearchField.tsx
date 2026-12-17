// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultSearchField — the Pad's search box, with its × clear button.
 *
 * Shared by the Vault Pad and the orb's vault choice (Settings › Voice), so the
 * two lists of vaults are searched the same way. Escape clears.
 *
 * @module components/widgets/vault/VaultSearchField
 */
export interface VaultSearchFieldProps {
  value: string;
  onChange: (next: string) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
  /** Text size in px: 11 on the dense Pad, larger in the Settings. */
  fontSize?: number;
}

/**
 * The search box of a vault list, with its clear button.
 * The Vault Pad and the orb's vault choice both render it. It holds the field only: each caller filters its own list.
 */
export default function VaultSearchField({ value, onChange, t, fontSize = 11 }: VaultSearchFieldProps) {
  const searching = value.trim().length > 0;
  return (
    <div style={{ position: 'relative', marginBottom: '8px' }}>
      <input
        type="search"
        value={value}
        onChange={e => onChange(e.target.value)}
        onKeyDown={e => { if (e.key === 'Escape') onChange(''); }}
        onPointerDown={e => e.stopPropagation()}
        placeholder={t('vaultWidget.searchPlaceholder')}
        aria-label={t('vaultWidget.searchPlaceholder')}
        style={{
          width: '100%', boxSizing: 'border-box',
          padding: `${Math.round(fontSize / 2.2)}px 26px ${Math.round(fontSize / 2.2)}px 8px`, borderRadius: '7px',
          fontSize: `${fontSize}px`, outline: 'none',
          background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
          color: 'var(--text-primary)',
        }}
      />
      {searching && (
        <button
          onClick={() => onChange('')}
          title={t('vaultWidget.searchClear')}
          aria-label={t('vaultWidget.searchClear')}
          style={{
            position: 'absolute', right: '4px', top: '50%', transform: 'translateY(-50%)',
            width: '18px', height: '18px', padding: 0, borderRadius: '5px',
            border: 'none', background: 'transparent', cursor: 'pointer',
            color: 'var(--text-secondary)', fontSize: '12px', lineHeight: 1,
          }}
        >×</button>
      )}
    </div>
  );
}
