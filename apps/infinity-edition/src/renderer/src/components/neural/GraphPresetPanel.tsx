// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Preset section of the Neural Graph controls — preset selector,
 * randomize button, save/delete actions.
 */
import { useState } from 'react';
import type { ThemePalette } from './canvasGraphRenderer';
import type { GraphPreset } from './useNeuralGraph';
import { handleSelectArrowKeys } from './controlsUtils';

interface GraphPresetPanelProps {
  presets: GraphPreset[];
  activePresetId: string;
  onSavePreset: (name: string) => void;
  onLoadPreset: (id: string) => void;
  onDeletePreset: (id: string) => void;
  onRandomize: () => void;
  isDark: boolean;
  TC: ThemePalette;
  t: (key: string) => string;
}

/**
 * Renders the preset selector + save/delete + randomize row.
 */
export function GraphPresetPanel({
  presets, activePresetId, onSavePreset, onLoadPreset, onDeletePreset,
  onRandomize, isDark, TC, t,
}: GraphPresetPanelProps) {
  const [newPresetName, setNewPresetName] = useState('');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', gap: 4 }}>
        <select
          value={activePresetId}
          onChange={e => onLoadPreset(e.target.value)}
          onKeyDown={e => handleSelectArrowKeys(e, presets.map(p => p.id), activePresetId, onLoadPreset)}
          style={{
            flex: 1,
            background: isDark ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.8)',
            border: `1px solid ${TC.ctrlBorder}`,
            borderRadius: 4,
            color: TC.ctrlText,
            fontFamily: 'monospace',
            fontSize: 10,
            padding: '2px 4px',
            outline: 'none',
            cursor: 'pointer'
          }}
        >
          {presets.map(p => (
            <option key={p.id} value={p.id} style={{ background: isDark ? '#141416' : '#fff' }}>
              {p.name}
            </option>
          ))}
        </select>
        {!activePresetId.startsWith('default-') && (
          <button
            onClick={() => onDeletePreset(activePresetId)}
            title={t('neural.deletePreset') || 'Delete preset'}
            style={{
              background: 'rgba(255,23,72,0.12)',
              border: '1px solid rgba(255,23,72,0.25)',
              borderRadius: 4,
              color: '#ff1744',
              fontFamily: 'monospace',
              fontSize: 9,
              padding: '2px 6px',
              cursor: 'pointer'
            }}
          >
            ✕
          </button>
        )}
      </div>
      <div style={{ display: 'flex', gap: 4 }}>
        <input
          type="text"
          placeholder={t('neural.presetNamePlaceholder') || 'Preset name...'}
          value={newPresetName}
          onChange={e => setNewPresetName(e.target.value)}
          style={{
            flex: 1,
            background: isDark ? 'rgba(0,0,0,0.3)' : 'rgba(255,255,255,0.6)',
            border: `1px solid ${TC.ctrlBorder}`,
            borderRadius: 4,
            color: TC.ctrlText,
            fontFamily: 'monospace',
            fontSize: 10,
            padding: '2px 6px',
            outline: 'none'
          }}
        />
        <button
          onClick={() => {
            if (newPresetName.trim()) {
              onSavePreset(newPresetName.trim());
              setNewPresetName('');
            }
          }}
          disabled={!newPresetName.trim()}
          style={{
            background: newPresetName.trim() ? (isDark ? 'rgba(0,230,118,0.15)' : 'rgba(20,90,36,0.12)') : 'transparent',
            border: `1px solid ${newPresetName.trim() ? (isDark ? 'rgba(0,230,118,0.3)' : 'rgba(20,90,36,0.25)') : TC.ctrlBorder}`,
            borderRadius: 4,
            color: newPresetName.trim() ? (isDark ? '#00e676' : '#145A24') : '#64748b',
            opacity: newPresetName.trim() ? 1 : 0.4,
            fontFamily: 'monospace',
            fontSize: 10,
            padding: '2px 8px',
            cursor: newPresetName.trim() ? 'pointer' : 'default'
          }}
        >
          {t('neural.save') || 'Save'}
        </button>
        <button
          onClick={onRandomize}
          title={t('neural.randomizeHint') || 'Randomize Graph'}
          style={{
            background: isDark ? 'rgba(0, 230, 118, 0.1)' : 'rgba(20, 90, 36, 0.1)',
            border: `1px solid ${isDark ? 'rgba(0, 230, 118, 0.3)' : 'rgba(20, 90, 36, 0.3)'}`,
            borderRadius: 4,
            color: isDark ? '#00e676' : '#145A24',
            fontSize: 11,
            padding: '2px 6px',
            cursor: 'pointer',
            fontFamily: 'monospace',
          }}
        >
          🎲
        </button>
      </div>
    </div>
  );
}
