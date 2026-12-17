// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EmbeddingModeSelector — Unified embedding mode selector.
 *
 * Replaces the two old redundant selectors:
 *   ✗ EmbedStrategySelector   (Single / Failover / Parallel)
 *   ✗ ProviderStrategySelector (Local first / Ollama / Cloud / 100% local)
 *
 * One clear choice for the user:
 *
 *   100% Local — LocalLlama/Ollama, zero network, zero cloud
 *   100% Cloud — Any configured cloud provider
 *   Hybrid     — Local + Cloud running in parallel
 *                If internet drops → the local vector is already there
 *
 * Maps directly onto the core-engine kernel's `EmbeddingStrategy`:
 *   'local' → 'local-first' | 'cloud' → 'cloud-only' | 'hybrid' → 'hybrid'
 *
 * [CORE-V2] The value is persisted as `embeddingMode` in mnemo-ai-config.json
 * and translated to `EmbeddingStrategy` at bootstrap.
 */
import type { ReactNode } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { GlyphBolt, GlyphGlobe, GlyphLock } from '../../ui/Glyphs';
import type { EmbeddingModeId } from './embeddingModes';


interface ModeOption {
  id:          EmbeddingModeId;
  icon:        ReactNode;
  labelKey:    string;
  descKey:     string;
  accentColor: string;
  borderColor: string;
}

const MODES: ModeOption[] = [
  {
    id:          'local',
    icon:        <GlyphLock size={16} />,
    labelKey:    'api.col01.mode_local_label',
    descKey:     'api.col01.mode_local_desc',
    accentColor: 'var(--accent-success-bg, rgba(40,200,64,0.07))',
    borderColor: 'var(--accent-success-border, rgba(40,200,64,0.25))',
  },
  {
    id:          'cloud',
    icon:        <GlyphGlobe size={16} />,
    labelKey:    'api.col01.mode_cloud_label',
    descKey:     'api.col01.mode_cloud_desc',
    accentColor: 'var(--accent-info-bg)',
    borderColor: 'var(--accent-info-border)',
  },
  {
    id:          'hybrid',
    icon:        <GlyphBolt size={16} />,
    labelKey:    'api.col01.mode_hybrid_label',
    descKey:     'api.col01.mode_hybrid_desc',
    accentColor: 'var(--accent-warning-bg)',
    borderColor: 'var(--accent-warning-border)',
  },
];

interface Props {
  mode:     EmbeddingModeId;
  onChange: (m: EmbeddingModeId) => void;
}

export function EmbeddingModeSelector({ mode, onChange }: Props) {
  const { t } = useI18n();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      {MODES.map(opt => {
        const isActive = opt.id === mode;
        return (
          <button
            key={opt.id}
            onClick={() => onChange(opt.id)}
            style={{
              display:       'flex',
              alignItems:    'center',
              gap:           '12px',
              padding:       '10px 14px',
              borderRadius:  '10px',
              cursor:        'pointer',
              textAlign:     'left' as const,
              transition:    'all 150ms ease-out',
              background:    isActive ? opt.accentColor : 'var(--bg-surface)',
              border:        `1px solid ${isActive ? opt.borderColor : 'var(--border-subtle)'}`,
              boxShadow:     isActive ? `0 0 0 1px ${opt.borderColor}` : 'none',
            }}
          >
            {/* Icon */}
            <span style={{ flexShrink: 0, display: 'inline-flex', color: isActive ? 'var(--text-primary)' : 'var(--text-muted)', transition: 'color 150ms ease-out' }}>{opt.icon}</span>

            {/* Text */}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{
                fontSize:   '12px',
                fontWeight: isActive ? 600 : 500,
                color:      isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                marginBottom: '2px',
              }}>
                {t(opt.labelKey)}
              </div>
              <div style={{
                fontSize:  '11px',
                color:     'var(--text-muted)',
                lineHeight: 1.4,
              }}>
                {t(opt.descKey)}
              </div>
            </div>

            {/* Active indicator */}
            {isActive && (
              <div style={{
                width: '6px', height: '6px', borderRadius: '50%',
                background: opt.borderColor, flexShrink: 0,
              }} />
            )}
          </button>
        );
      })}
    </div>
  );
}
