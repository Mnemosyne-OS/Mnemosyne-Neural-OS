// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/** DimensionFilter — dimension pill selector for embedding models. */
import { useI18n } from '../../../i18n/useI18n';
import { EMBED_CATALOG, NATIVE_DIM } from './models.catalog';

interface Props {
  dims: number[];
  active: number;
  onSelect: (d: number) => void;
  label?: string;
}

export function DimensionFilter({ dims, active, onSelect, label }: Props) {
  const { t } = useI18n();

  return (
    <div>
      {/* INT-17, 2026-11-14: labels read as written (no forced capitals), and the
          pills use the system font like every other Settings control. */}
      <p style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '8px' }}>
        {label ?? t('api.col01.dimensions')}
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
        {dims.map(d => {
          const isActive = d === active;
          const isNative = d === NATIVE_DIM;
          return (
            <button key={d} onClick={() => onSelect(d)} style={{
              padding: '5px 10px', borderRadius: '20px', fontSize: '11px', cursor: 'pointer',
              background: isActive ? (isNative ? 'var(--accent-info-bg)' : 'var(--chip-bg)') : 'var(--bg-surface)',
              border: '1px solid ' + (isActive ? (isNative ? 'var(--accent-info-border)' : 'var(--border-focus)') : 'var(--border-subtle)'),
              color: isActive ? (isNative ? 'var(--accent-info-text)' : 'var(--text-secondary)') : 'var(--text-muted)',
              transition: 'all 150ms ease-out',
            }}>
              {d}D{isNative && isActive ? ' ★' : ''}
            </button>
          );
        })}
      </div>
      <p style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '6px' }}>
        {EMBED_CATALOG.filter(m => m.dims === active).length} {t('api.col01.models_available')}
      </p>
    </div>
  );
}
