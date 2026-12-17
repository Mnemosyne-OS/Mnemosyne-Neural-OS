// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React from 'react';
import { FileText, ChevronDown, ChevronRight } from 'lucide-react';
import { SPINE_TYPES } from './NotesAppTypes';
import { useI18n } from '../../../i18n/useI18n';

/**
 * Props for the NoteEditorProperties component.
 */
export interface NoteEditorPropertiesProps {
  spine: string;
  tags: string[];
  tagInput: string;
  setSpine: (s: string) => void;
  setTagInput: (t: string) => void;
  addTag: () => void;
  removeTag: (tag: string) => void;
  onSave: () => void;
  showYAMLProperties: boolean;
  setShowYAMLProperties: (show: boolean) => void;
}

import { SPINE_COLORS } from './NotesAppUtils';

/**
 * Renders the Obsidian-style YAML Properties block for metadata management.
 * 
 * @param props - Properties props
 */
export default function NoteEditorProperties({
  spine, tags, tagInput, setSpine, setTagInput, addTag, removeTag, onSave,
  showYAMLProperties, setShowYAMLProperties
}: NoteEditorPropertiesProps) {
  const { t } = useI18n();

  const handleAddTag = () => {
    addTag();
    setTimeout(onSave, 50);
  };

  const handleRemoveTag = (tag: string) => {
    removeTag(tag);
    setTimeout(onSave, 50);
  };

  return (
    <div style={{
      background: 'rgba(255,255,255,0.01)',
      border: '1px solid var(--border-subtle)',
      borderRadius: '6px',
      padding: '12px 16px',
      marginBottom: '20px'
    }}>
      <div 
        onClick={() => setShowYAMLProperties(!showYAMLProperties)}
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', color: 'var(--text-secondary)', fontWeight: 600 }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)' }}>
          <FileText size={11} /> {t('notes.properties')}
        </span>
        {showYAMLProperties ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
      </div>

      {showYAMLProperties && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '12px' }}>
          <div className="properties-editor-grid">
            <span style={{ color: 'var(--text-muted)' }}>{t('notes.classification')}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: SPINE_COLORS[(spine || 'IDEATIONAL').toUpperCase()] || 'var(--text-muted)' }} />
              <select
                value={spine}
                onChange={(e) => {
                  setSpine(e.target.value);
                  setTimeout(onSave, 50);
                }}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-primary)',
                  fontSize: '12px',
                  fontWeight: 'bold',
                  outline: 'none',
                  cursor: 'pointer',
                  fontFamily: 'monospace'
                }}
              >
                <option value="">{t('notes.spineAuto')}</option>
                {SPINE_TYPES.map(s => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="properties-editor-grid">
            <span style={{ color: 'var(--text-muted)' }}>{t('notes.tags')}</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
              {tags.map(t => (
                <span key={t} style={{ fontSize: '10px', color: 'var(--text-secondary)', background: 'var(--bg-surface-hover)', border: '1px solid var(--border-subtle)', padding: '1px 6px', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                  #{t}
                  <button onClick={() => handleRemoveTag(t)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: '10px', padding: 0 }}>×</button>
                </span>
              ))}
              <input
                type="text"
                placeholder={t('notes.addTagPlaceholder')}
                value={tagInput}
                onChange={e => setTagInput(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') handleAddTag(); }}
                onBlur={handleAddTag}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-primary)',
                  fontSize: '11px',
                  outline: 'none',
                  width: '90px',
                  fontFamily: 'monospace'
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
