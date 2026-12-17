// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React, { useState } from 'react';
import { Pencil } from 'lucide-react';
import { refreshSpineTypes } from './NotesAppTypes';
import { SPINE_COLORS } from './NotesAppUtils';
import { useNotify } from './useNotesNotices';

const DEFAULT_COLOR = '#546e7a';

/**
 * Props for the SpineManagerPanel component.
 */
export interface SpineManagerPanelProps {
  /** The currently selected category/spine. */
  spine: string;
  /** Setter to update the active category/spine. */
  setSpine: (s: string) => void;
  /** List of all loaded category/spine types. */
  localSpineTypes: string[];
  /** Setter to update the list of spine types in parent state. */
  setLocalSpineTypes: (types: string[]) => void;
  /** Custom colors dictionary mapped by category names. */
  customColors: Record<string, string>;
  /** Setter to update the custom colors dictionary in parent state. */
  setCustomColors: (colors: Record<string, string>) => void;
  /** Callback to trigger note save logic. */
  onSave: () => void;
  /** Localization function. */
  t: (key: string, params?: Record<string, string | number>) => string;
  /** Root folder of the sovereign notes — the scope of the scan actions. */
  notesDir?: string | null;
}

/**
 * Sub-panel for managing note classifications, categories, and colors.
 *
 * @param props - Component properties
 */
export default function SpineManagerPanel({
  spine,
  setSpine,
  localSpineTypes,
  setLocalSpineTypes,
  customColors,
  setCustomColors,
  onSave,
  t,
  notesDir
}: SpineManagerPanelProps) {
  const notify = useNotify();
  const [newSpineInput, setNewSpineInput] = useState<string>('');
  const [scanBusy, setScanBusy] = useState<'reclassify' | 'strip' | null>(null);

  // Both actions are HUMAN-triggered scans over the notes folder: reclassify
  // recomputes spines from content (no re-embed), strip removes the inherited
  // `spine: IDEATIONAL` default so the intent engine can finally read those
  // notes (the watcher re-ingests the changed files on its own).
  const handleReclassify = async () => {
    if (!notesDir || scanBusy) return;
    setScanBusy('reclassify');
    try {
      const res = await window.mnemo.notesSpines.reclassify(notesDir);
      if (res.success && res.data) {
        notify('info', t('notes.rescanSpinesDone', { changed: res.data.changed, scanned: res.data.scanned }));
      } else {
        notify('error', t('notes.rescanSpinesFailed', { error: res.error ?? '' }));
      }
    } catch (err) {
      notify('error', t('notes.rescanSpinesFailed', { error: String(err) }));
    } finally {
      setScanBusy(null);
    }
  };

  const handleStripDefaults = async () => {
    if (!notesDir || scanBusy) return;
    setScanBusy('strip');
    try {
      const res = await window.mnemo.notesSpines.stripDefaults(notesDir);
      if (res.success && res.data) {
        notify('info', t('notes.stripDefaultsDone', { stripped: res.data.stripped, scanned: res.data.scanned }));
      } else {
        notify('error', t('notes.stripDefaultsFailed', { error: res.error ?? '' }));
      }
    } catch (err) {
      notify('error', t('notes.stripDefaultsFailed', { error: String(err) }));
    } finally {
      setScanBusy(null);
    }
  };

  const handleAddSpine = () => {
    const rawName = newSpineInput.trim().toUpperCase();
    if (!rawName) return;
    if (localSpineTypes.includes(rawName)) return;
    const updated = [...localSpineTypes, rawName];
    setLocalSpineTypes(updated);
    localStorage.setItem('mnemo:spine_types', JSON.stringify(updated));
    refreshSpineTypes();
    setNewSpineInput('');
    window.dispatchEvent(new Event('mnemo:spines_changed'));
  };

  const handleDeleteSpine = (target: string) => {
    if (spine.toUpperCase() === target.toUpperCase()) {
      notify('error', t('notes.cannotDeleteActiveCategory'));
      return;
    }
    const updated = localSpineTypes.filter(s => s !== target);
    setLocalSpineTypes(updated);
    localStorage.setItem('mnemo:spine_types', JSON.stringify(updated));
    refreshSpineTypes();

    const colors = { ...customColors };
    delete colors[target];
    setCustomColors(colors);
    localStorage.setItem('mnemo:spine_colors', JSON.stringify(colors));

    window.dispatchEvent(new Event('mnemo:spines_changed'));
  };

  const handleSpineColorChange = (target: string, color: string) => {
    const colors = { ...customColors, [target]: color };
    setCustomColors(colors);
    localStorage.setItem('mnemo:spine_colors', JSON.stringify(colors));
    window.dispatchEvent(new Event('mnemo:spines_changed'));
  };

  const handleRenameSpine = (oldName: string, newName: string) => {
    const cleanNew = newName.trim().toUpperCase();
    if (!cleanNew || cleanNew === oldName) return;
    if (localSpineTypes.includes(cleanNew)) return;

    const updated = localSpineTypes.map(s => (s === oldName ? cleanNew : s));
    setLocalSpineTypes(updated);
    localStorage.setItem('mnemo:spine_types', JSON.stringify(updated));
    refreshSpineTypes();

    const colors = { ...customColors };
    if (colors[oldName]) {
      colors[cleanNew] = colors[oldName];
      delete colors[oldName];
      setCustomColors(colors);
      localStorage.setItem('mnemo:spine_colors', JSON.stringify(colors));
    }

    if (spine === oldName) {
      setSpine(cleanNew);
      setTimeout(onSave, 50);
    }

    window.dispatchEvent(new Event('mnemo:spines_changed'));
  };

  return (
    <div style={{
      background: 'var(--bg-surface)',
      border: '1px solid var(--border-subtle)',
      borderRadius: '6px',
      padding: '10px',
      marginTop: '4px',
      display: 'flex',
      flexDirection: 'column',
      gap: '8px'
    }}>
      <div style={{ fontSize: '10px', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '2px' }}>
        {t('notes.manageCategoriesTitle')}
      </div>
      
      {/* List of spines */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '160px', overflowY: 'auto', paddingRight: '2px' }} className="custom-scroll">
        {localSpineTypes.map(s => {
          const isDefault = ['IDEATIONAL', 'RESONANCE', 'EMOTION', 'DREAM', 'BUGFIX', 'THEOREME', 'ARCHITECTURE', 'EPIPHANY'].includes(s);
          const curColor = customColors[s] || SPINE_COLORS[s] || DEFAULT_COLOR;
          
          return (
            <div key={s} style={{ display: 'flex', alignItems: 'center', gap: '6px', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flex: 1 }}>
                <input 
                  type="color" 
                  value={curColor}
                  onChange={e => handleSpineColorChange(s, e.target.value)}
                  style={{
                    width: '16px',
                    height: '16px',
                    border: 'none',
                    padding: 0,
                    background: 'transparent',
                    cursor: 'pointer',
                    outline: 'none'
                  }}
                />
                <input 
                  type="text"
                  defaultValue={s}
                  title={t('notes.clickToRename')}
                  onBlur={e => {
                    handleRenameSpine(s, e.currentTarget.value);
                    e.currentTarget.style.borderBottom = '1px dashed var(--border-subtle)';
                    e.currentTarget.style.background = 'transparent';
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      handleRenameSpine(s, (e.target as HTMLInputElement).value);
                      (e.target as HTMLInputElement).blur();
                    }
                  }}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    borderBottom: '1px dashed var(--border-subtle)',
                    color: 'var(--text-primary)',
                    fontSize: '11px',
                    outline: 'none',
                    flex: 1,
                    padding: '2px 4px',
                    cursor: 'text',
                    borderRadius: '3px',
                    transition: 'all 150ms'
                  }}
                  onFocus={e => {
                    e.currentTarget.style.borderBottom = '1px dashed var(--border-active)';
                    e.currentTarget.style.background = 'var(--bg-void)';
                  }}
                  onMouseEnter={e => {
                    if (document.activeElement !== e.currentTarget) {
                      e.currentTarget.style.borderBottom = '1px dashed var(--border-active)';
                      e.currentTarget.style.background = 'rgba(255,255,255,0.03)';
                    }
                  }}
                  onMouseLeave={e => {
                    if (document.activeElement !== e.currentTarget) {
                      e.currentTarget.style.borderBottom = '1px dashed var(--border-subtle)';
                      e.currentTarget.style.background = 'transparent';
                    }
                  }}
                />
                <Pencil 
                  size={10} 
                  style={{ 
                    color: 'var(--text-muted)', 
                    opacity: 0.35,
                    pointerEvents: 'none',
                    flexShrink: 0,
                    marginLeft: '2px'
                  }} 
                />
              </div>
              
              {!isDefault && (
                <button 
                  onClick={() => handleDeleteSpine(s)}
                  title={t('notes.deleteCategory')}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                    fontSize: '11px',
                    padding: '0 4px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}
                  onMouseEnter={e => { e.currentTarget.style.color = 'var(--accent-danger-text)'; }}
                  onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-muted)'; }}
                >
                  ✕
                </button>
              )}
            </div>
          );
        })}
      </div>
      
      {/* Add spine input */}
      <div style={{ display: 'flex', gap: '4px', marginTop: '4px', borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: '8px' }}>
        <input 
          type="text"
          placeholder={t('notes.newCategoryPlaceholder')}
          value={newSpineInput}
          onChange={e => setNewSpineInput(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') handleAddSpine(); }}
          style={{
            background: 'var(--bg-void)',
            border: '1px solid var(--border-subtle)',
            borderRadius: '4px',
            color: 'var(--text-primary)',
            fontSize: '11px',
            padding: '4px 6px',
            outline: 'none',
            flex: 1
          }}
        />
        <button
          onClick={handleAddSpine}
          style={{
            background: 'var(--accent-info-bg, rgba(100, 160, 255, 0.08))',
            border: '1px solid var(--accent-info-border, rgba(100, 160, 255, 0.18))',
            borderRadius: '4px',
            color: 'var(--accent-info-text, #007a8c)',
            fontSize: '11px',
            padding: '4px 8px',
            cursor: 'pointer',
            fontWeight: 500
          }}
        >
          +
        </button>
      </div>

      {/* Scan actions — human-triggered, scoped to the notes folder */}
      {notesDir && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px', borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: '8px' }}>
          <div style={{ fontSize: '10px', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
            {t('notes.spineScanTitle')}
          </div>
          <button
            onClick={handleReclassify}
            disabled={scanBusy !== null}
            title={t('notes.rescanSpinesHint')}
            style={{
              background: 'var(--accent-info-bg, rgba(100, 160, 255, 0.08))',
              border: '1px solid var(--accent-info-border, rgba(100, 160, 255, 0.18))',
              borderRadius: '4px',
              color: 'var(--accent-info-text, #007a8c)',
              fontSize: '11px',
              padding: '5px 8px',
              cursor: scanBusy ? 'wait' : 'pointer',
              opacity: scanBusy && scanBusy !== 'reclassify' ? 0.5 : 1,
              fontWeight: 500,
              textAlign: 'left'
            }}
          >
            {scanBusy === 'reclassify' ? t('notes.rescanSpinesBusy') : t('notes.rescanSpines')}
          </button>
          <button
            onClick={handleStripDefaults}
            disabled={scanBusy !== null}
            title={t('notes.stripDefaultsHint')}
            style={{
              background: 'transparent',
              border: '1px solid var(--border-subtle)',
              borderRadius: '4px',
              color: 'var(--text-secondary)',
              fontSize: '11px',
              padding: '5px 8px',
              cursor: scanBusy ? 'wait' : 'pointer',
              opacity: scanBusy && scanBusy !== 'strip' ? 0.5 : 1,
              textAlign: 'left'
            }}
          >
            {scanBusy === 'strip' ? t('notes.stripDefaultsBusy') : t('notes.stripDefaults')}
          </button>
        </div>
      )}
    </div>
  );
}
