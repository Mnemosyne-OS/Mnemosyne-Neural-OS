// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React, { useState } from 'react';
import { Volume2, Square } from 'lucide-react';
import { getSpineTypes } from './NotesAppTypes';
import { useI18n } from '../../../i18n/useI18n';
import { readStoredMap, SPINE_COLORS } from './NotesAppUtils';
import NoteOutlineTab from './NoteOutlineTab';
import NoteLinksTab from './NoteLinksTab';
import NoteResonanceTab from './NoteResonanceTab';
import NoteAnnotationsTab from './NoteAnnotationsTab';
import SpineManagerPanel from './SpineManagerPanel';
import NoteTranslationPanel from './NoteTranslationPanel';
import NoteFileActions from './NoteFileActions';
import NoteVaultSection from './NoteVaultSection';
import { useNoteReadAloud } from './useNoteReadAloud';

const DEFAULT_COLOR = '#546e7a';

/**
 * Props for the NoteEditorInspector component.
 */
export interface NoteEditorInspectorProps {
  /** Current active inspector tab. */
  inspectorTab: 'properties' | 'outline' | 'links' | 'resonance' | 'annotations';
  /** Setter for the active inspector tab. */
  setInspectorTab: (t: 'properties' | 'outline' | 'links' | 'resonance' | 'annotations') => void;
  /** Spine/category identifier of the active note. */
  spine: string;
  /** Setter for the active note's spine/category. */
  setSpine: (s: string) => void;
  /** List of tags associated with the active note. */
  tags: string[];
  /** Value of the new tag input field. */
  tagInput: string;
  /** Setter for the tag input field. */
  setTagInput: (t: string) => void;
  /** Function to append a tag from tagInput to the note tags list. */
  addTag: () => void;
  /** Function to remove a tag from the note tags list. */
  removeTag: (tag: string) => void;
  /** Statistics object for words, character count, and reading duration. */
  stats: { words: number; characters: number; readTime: number };
  /** List of headings outline nodes. */
  outline: Array<{ level: number; text: string }>;
  /** List of notes linking to this note. */
  backlinks: string[];
  /** False when nobody scanned for them — see NoteLinksTab.backlinksKnown. */
  backlinksKnown?: boolean;
  /** List of outbound wiki links from this note. */
  outgoingLinks: string[];
  /** List of resonant semantic notes and scores. */
  semanticResonance: Array<{ path: string; title: string; score: number }>;
  /** True when nothing at all is vectorised — a different answer from "none". */
  semanticMapEmpty?: boolean;
  /** True while the map is still loading/retrying — a third answer again. */
  semanticMapLoading?: boolean;
  /** Callback to open a note by path. */
  openNote?: (path: string) => void;
  /** Callback when a wiki-link is clicked. */
  onLinkClick: (name: string) => void;
  /** Callback to scroll the editor viewport to a heading's text content. */
  scrollToHeading: (text: string) => void;
  /** Callback to scroll the editor viewport to a highlighted passage. */
  scrollToHighlight: (index: number, text: string) => void;
  /** Callback to remove the n-th highlight of the note (and its remark). */
  removeHighlightAt: (index: number, text: string) => void;
  /** Callback to trigger file save to disk. */
  onSave: () => void;
  /** Absolute file path of the current active note. */
  path?: string;
  /** Markdown text content. */
  markdown?: string;
  /** Setter for markdown text content. */
  setMarkdown?: (m: string) => void;
  /** Title of the current note. */
  title?: string;
  /** Setter for the current note title. */
  setTitle?: (t: string) => void;
  /** Path to the root notes directory of the workspace. */
  notesDir?: string | null;
  /** Function to retrieve the current editor's HTML for PDF export */
  getEditorHtml?: () => string;
  /** Moves the note into a folder (the folder decides its vault). Absent = read-only vault line. */
  onMoveToFolder?: (destFolder: string) => Promise<string | null>;
}

/**
 * Collapsible side-panel inspector containing file metadata, document outline, linkages, and semantic resonance.
 *
 * @param props - Component properties
 */
export default function NoteEditorInspector({
  inspectorTab,
  setInspectorTab,
  spine,
  setSpine,
  tags,
  tagInput,
  setTagInput,
  addTag,
  removeTag,
  stats,
  outline,
  backlinks,
  backlinksKnown = true,
  outgoingLinks,
  semanticResonance,
  semanticMapEmpty = false,
  semanticMapLoading = false,
  openNote,
  onLinkClick,
  scrollToHeading,
  scrollToHighlight,
  removeHighlightAt,
  onSave,
  path,
  markdown,
  setMarkdown,
  title,
  setTitle,
  notesDir,
  getEditorHtml,
  onMoveToFolder,
}: NoteEditorInspectorProps) {
  const { t } = useI18n();
  const readAloud = useNoteReadAloud();

  const [showSpineManager, setShowSpineManager] = useState<boolean>(false);

  const [localSpineTypes, setLocalSpineTypes] = useState<string[]>(() => getSpineTypes());
  const [customColors, setCustomColors] = useState<Record<string, string>>(() => readStoredMap('mnemo:spine_colors'));

  const handleAddTag = () => {
    addTag();
    setTimeout(onSave, 50);
  };

  const handleRemoveTag = (tag: string) => {
    removeTag(tag);
    setTimeout(onSave, 50);
  };

  return (
    // No backdrop-filter: nested in the window's own one it samples only the
    // window's dark ground, so under Glass this column turned grey while the
    // editor beside it kept the wallpaper's colour.
    <div style={{
      width: '280px',
      borderLeft: '1px solid var(--border-subtle)',
      background: 'var(--bg-panel)',
      display: 'flex',
      flexDirection: 'column',
      flexShrink: 0,
      zIndex: 2
    }}>
      {/* Tab Navigation header */}
      <div style={{
        display: 'flex',
        borderBottom: '1px solid var(--border-subtle)',
        fontSize: '11px',
        fontWeight: 600,
        textTransform: 'uppercase',
        letterSpacing: '0.05em',
        background: 'rgba(0,0,0,0.1)'
      }}>
        {(['properties', 'outline', 'annotations', 'links', 'resonance'] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setInspectorTab(tab)}
            style={{
              flex: 1,
              padding: '8px 4px',
              background: 'transparent',
              border: 'none',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
              fontSize: '10.5px',
              borderBottom: '2px solid transparent',
              transition: 'all 120ms',
              outline: 'none'
            }}
            className={inspectorTab === tab ? 'inspector-tab-active' : ''}
          >
            {tab === 'properties' ? t('notes.tabProperties') :
             tab === 'outline' ? t('notes.tabOutline') :
             tab === 'annotations' ? t('notes.tabAnnotations') :
             tab === 'links' ? t('notes.tabLinks') :
             t('notes.tabResonance')}
          </button>
        ))}
      </div>

      {/* Inspector Content body */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '16px', display: 'flex', flexDirection: 'column', gap: '16px' }} className="custom-scroll">
        
        {/* 1. Properties Tab */}
        {inspectorTab === 'properties' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {/* Which vault this note enters — decided by its folder. */}
            {path && <NoteVaultSection path={path} notesDir={notesDir ?? null} onMoveToFolder={onMoveToFolder} />}

            <div style={{ fontSize: '12px', color: 'var(--text-primary)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: '1px solid rgba(255,255,255,0.05)', paddingBottom: '4px' }}>
              {t('notes.classification')}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <select 
                value={spine}
                onChange={e => {
                  setSpine(e.target.value);
                  setTimeout(onSave, 50);
                }}
                style={{
                  background: 'var(--bg-void)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: '6px',
                  color: 'var(--text-primary)',
                  fontSize: '12px',
                  padding: '6px 10px',
                  outline: 'none',
                  cursor: 'pointer',
                  width: '100%'
                }}
              >
                {localSpineTypes.map(s => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 4px' }}>
                <span style={{ fontSize: '10px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                  {t('notes.chooseColorLabel')}: <strong style={{ color: customColors[spine.toUpperCase()] || SPINE_COLORS[spine.toUpperCase()] || DEFAULT_COLOR }}>{spine}</strong>
                </span>
                <button 
                  onClick={() => setShowSpineManager(!showSpineManager)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--accent-info-text, #007a8c)',
                    fontSize: '10px',
                    cursor: 'pointer',
                    textDecoration: 'underline',
                    padding: 0
                  }}
                >
                  {showSpineManager ? (t('notes.closeManager')) : (t('notes.manageCategories'))}
                </button>
              </div>

              {/* Spine Manager Sub-panel */}
              {showSpineManager && (
                <SpineManagerPanel
                  spine={spine}
                  setSpine={setSpine}
                  localSpineTypes={localSpineTypes}
                  setLocalSpineTypes={setLocalSpineTypes}
                  customColors={customColors}
                  setCustomColors={setCustomColors}
                  onSave={onSave}
                  t={t}
                  notesDir={notesDir}
                />
              )}
            </div>

            <div style={{ fontSize: '12px', color: 'var(--text-primary)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: '1px solid rgba(255,255,255,0.05)', paddingBottom: '4px', marginTop: '8px' }}>
              {t('notes.tags')}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {tags.map(t => (
                <span key={t} style={{ fontSize: '10px', color: 'var(--text-secondary)', background: 'var(--bg-surface-hover)', border: '1px solid var(--border-subtle)', padding: '1px 6px', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                  #{t}
                  <button onClick={() => handleRemoveTag(t)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: '10px', padding: 0 }}>✕</button>
                </span>
              ))}
              <div style={{ display: 'flex', alignItems: 'center', width: '100%', marginTop: '4px' }}>
                <input
                  type="text"
                  placeholder={t('notes.addNewTagPlaceholder')}
                  value={tagInput}
                  onChange={e => setTagInput(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') handleAddTag(); }}
                  style={{
                    background: 'var(--bg-void)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: '4px',
                    color: 'var(--text-primary)',
                    fontSize: '11px',
                    padding: '4px 8px',
                    outline: 'none',
                    width: '100%'
                  }}
                />
              </div>
            </div>

            <div style={{ fontSize: '12px', color: 'var(--text-primary)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: '1px solid rgba(255,255,255,0.05)', paddingBottom: '4px', marginTop: '8px' }}>
              {t('notes.statistics')}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px', color: 'var(--text-muted)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>{t('notes.words')}</span>
                <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{stats.words}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>{t('notes.characters')}</span>
                <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{stats.characters}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>{t('notes.readingTime')}</span>
                <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{t('notes.readingTimeMin').replace('{count}', stats.readTime.toString())}</span>
              </div>
            </div>

            {/* Read aloud — the engines actually installed, probed not assumed */}
            <div style={{ fontSize: '12px', color: 'var(--text-primary)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: '1px solid rgba(255,255,255,0.05)', paddingBottom: '4px', marginTop: '12px' }}>
              {t('notes.readAloudTitle')}
            </div>
            {readAloud.probing ? (
              <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                {t('notes.readAloudProbing')}
              </span>
            ) : readAloud.engines.length === 0 ? (
              <span style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                {t('notes.readAloudNoEngine')}
              </span>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <select
                  value={readAloud.engineId}
                  onChange={e => readAloud.chooseEngine(e.target.value)}
                  disabled={readAloud.state !== 'idle'}
                  style={{
                    background: 'var(--bg-void)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: '4px',
                    color: 'var(--text-primary)',
                    fontSize: '12px',
                    padding: '6px 10px',
                    outline: 'none',
                    cursor: 'pointer',
                    width: '100%'
                  }}
                >
                  {readAloud.engines.map(engine => (
                    <option key={engine.id} value={engine.id}>
                      {engine.id === 'system' ? t('notes.readAloudSystem') : engine.name}
                    </option>
                  ))}
                </select>
                <button
                  onClick={() => {
                    if (readAloud.state === 'idle') void readAloud.play(markdown || '');
                    else readAloud.stop();
                  }}
                  style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                    fontSize: '12px', fontWeight: 600, padding: '6px 10px', borderRadius: '6px',
                    border: '1px solid var(--synapse-pink, #ff007f)',
                    background: readAloud.state === 'idle'
                      ? 'color-mix(in srgb, var(--synapse-pink, #ff007f) 12%, transparent)'
                      : 'transparent',
                    color: 'var(--text-primary)', cursor: 'pointer', width: '100%'
                  }}
                >
                  {readAloud.state === 'idle' ? (
                    <><Volume2 size={13} /> {t('notes.readAloudPlay')}</>
                  ) : readAloud.state === 'loading' ? (
                    <><Square size={12} /> {t('notes.readAloudSynthesizing')}</>
                  ) : (
                    <><Square size={12} /> {t('notes.readAloudStop')}</>
                  )}
                </button>
                {readAloud.state !== 'idle' && readAloud.progress && (
                  <span style={{ fontSize: '10.5px', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                    {readAloud.progress.done === 0
                      ? t('notes.readAloudWarming')
                      : t('notes.readAloudProgress', { done: readAloud.progress.done, total: readAloud.progress.total })}
                  </span>
                )}
                {readAloud.error && (
                  <span style={{ fontSize: '10.5px', color: 'var(--accent-danger, #ff1744)', lineHeight: 1.4 }}>
                    {t('notes.readAloudFailed', { error: readAloud.error })}
                  </span>
                )}
                {readAloud.langFallback && (
                  <span style={{ fontSize: '10.5px', color: 'var(--text-muted)', lineHeight: 1.4 }}>
                    {t('notes.readAloudLangFallback', { lang: readAloud.langFallback.toUpperCase() })}
                  </span>
                )}
              </div>
            )}

            {/* File actions — its own screen (NoteFileActions). */}
            {path && <NoteFileActions path={path} title={title} getEditorHtml={getEditorHtml} />}

            {/* Translation Section */}
            {path && markdown !== undefined && setMarkdown && title !== undefined && setTitle && (
              <NoteTranslationPanel
                path={path}
                markdown={markdown}
                setMarkdown={setMarkdown}
                title={title}
                setTitle={setTitle}
                spine={spine}
                tags={tags}
                openNote={openNote}
                onSave={onSave}
                t={t}
              />
            )}
          </div>
        )}

        {/* 2. Outline Tab */}
        {inspectorTab === 'outline' && (
          <NoteOutlineTab
            outline={outline}
            scrollToHeading={scrollToHeading}
            t={t}
          />
        )}

        {/* 3. Annotations Tab (highlights + their remarks) */}
        {inspectorTab === 'annotations' && (
          <NoteAnnotationsTab
            markdown={markdown ?? ''}
            scrollToHighlight={scrollToHighlight}
            removeHighlightAt={removeHighlightAt}
            t={t}
          />
        )}

        {/* 4. Links Tab (Backlinks + Outgoing) */}
        {inspectorTab === 'links' && (
          <NoteLinksTab
            backlinks={backlinks}
            backlinksKnown={backlinksKnown}
            outgoingLinks={outgoingLinks}
            openNote={openNote}
            onLinkClick={onLinkClick}
            t={t}
          />
        )}

        {/* 5. Semantic Resonance Tab */}
        {inspectorTab === 'resonance' && (
          <NoteResonanceTab
            semanticResonance={semanticResonance}
            semanticMapEmpty={semanticMapEmpty}
            semanticMapLoading={semanticMapLoading}
            notePath={path}
            openNote={openNote}
            t={t}
          />
        )}

      </div>
    </div>
  );
}
