// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaLayersSection — the gear's « calques » block (doc 168 lot 4): one line
 * per calendar shown, its colour and an eye. Hiding a layer is a view choice:
 * nothing is deleted and its reminders still ring.
 *
 * @module widgets/agenda/AgendaLayersSection
 */
import { Eye, EyeOff } from 'lucide-react';
import type { Layer } from './agendaLayers';

export interface AgendaLayersSectionProps {
  layers: Layer[];
  hidden: ReadonlySet<string>;
  onToggle: (key: string) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

export default function AgendaLayersSection({ layers, hidden, onToggle, t }: AgendaLayersSectionProps) {
  if (layers.length < 2) return null;
  return (
    <div data-testid="agenda-layers-section" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ fontSize: 9, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>{t('agenda.layers.title')}</div>
      {layers.map(layer => {
        const shown = !hidden.has(layer.key);
        const label = layer.name ?? t('agenda.layers.local');
        return (
          <button
            key={layer.key}
            type="button"
            data-layer={layer.key}
            aria-pressed={shown}
            onClick={() => onToggle(layer.key)}
            title={shown ? t('agenda.layers.hide', { name: label }) : t('agenda.layers.show', { name: label })}
            style={{
              display: 'flex', alignItems: 'center', gap: 6, padding: '3px 2px', fontSize: 10, cursor: 'pointer',
              background: 'transparent', border: 'none', textAlign: 'left',
              color: shown ? 'var(--text-primary)' : 'var(--text-muted)',
            }}
          >
            <span aria-hidden="true" style={{
              width: 8, height: 8, borderRadius: '50%', flexShrink: 0,
              background: shown ? (layer.color ?? 'var(--accent)') : 'transparent',
              border: `1px solid ${layer.color ?? 'var(--accent)'}`,
            }} />
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
            {shown ? <Eye size={10} /> : <EyeOff size={10} />}
          </button>
        );
      })}
    </div>
  );
}
