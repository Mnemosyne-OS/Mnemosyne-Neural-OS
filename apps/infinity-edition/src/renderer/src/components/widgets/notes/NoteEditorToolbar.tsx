// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React, { useState, useEffect } from 'react';
import { Columns, Info, PictureInPicture2, Trash2 } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';

/**
 * Props for the NoteEditorToolbar component.
 */
export interface NoteEditorToolbarProps {
  path?: string;
  /**
   * The last save's outcome as a CODE — 'saving' | 'saved' | 'error' — never
   * a sentence: the toolbar translates it. It used to receive free strings
   * ('Saved', 'Save error') and compare them to a third ('Saving...') nothing
   * ever set, so a failed write was logged and shown to nobody.
   */
  saveStatus: string | null;
  isEditing: boolean;
  setIsEditing: (editing: boolean) => void;
  isSplitActive: boolean;
  onToggleSplit?: () => void;
  showInspector: boolean;
  setShowInspector: (show: boolean) => void;
  onDeleteNote?: () => void;
  /**
   * Pull this note out into a window of its own on the board.
   *
   * It lives in the EDITOR's toolbar and not in the tab strip because only the
   * editor holds the live buffer: the tab's copy is up to one debounce behind,
   * and handing that over would lose the sentence typed just before the press
   * (see detachedNotes.stashNoteHandover). Absent in a window that IS the
   * detached one — there is nothing to detach it from.
   */
  onDetach?: () => void;
  /**
   * False when the window has no room for the inspector (notesLayout).
   *
   * The button is not rendered rather than rendered and dead: it would toggle a
   * preference nothing on screen reflects, which is the same class of bug as a
   * control that opens nothing.
   */
  inspectorAvailable?: boolean;
}

/**
 * Renders the top menu action bar in the note editor, replicating Obsidian panel controls.
 * 
 * @param props - Action toolbar props
 */
export default function NoteEditorToolbar({
  path, saveStatus,
  isSplitActive, onToggleSplit, showInspector, setShowInspector, onDeleteNote, onDetach,
  inspectorAvailable = true,
}: NoteEditorToolbarProps) {
  const { t } = useI18n();

  // [LIVE-MEMORY] Memorization feedback — driven by the REAL DocWatch events
  // (ingested = vectorized now; skipped = content already in memory), so the
  // badge only ever shows what actually reached the vault. Notes are watched
  // permanently; this makes the invisible pipeline visible per open note.
  const [memorizedAt, setMemorizedAt] = useState<string | null>(null);
  useEffect(() => {
    setMemorizedAt(null); // switched note — reset until its own event arrives
    if (!path) return undefined;
    const normalized = path.replace(/\\/g, '/').toLowerCase();
    const stop = window.mnemo.docwatch.onEvent((evt) => {
      if (evt.type !== 'ingested' && evt.type !== 'skipped') return;
      if (!evt.filePath || evt.filePath.replace(/\\/g, '/').toLowerCase() !== normalized) return;
      setMemorizedAt(evt.timestamp);
    });
    return () => { stop?.(); };
  }, [path]);

  // Format path breadcrumb nicely (e.g. notes / subfolder / note.md)
  const getRelativeBreadcrumb = (fullPath?: string) => {
    if (!fullPath) return t('notes.vaultUntitled');
    const normalized = fullPath.replace(/\\/g, '/');
    const match = normalized.toLowerCase().indexOf('/notes/');
    if (match !== -1) {
      const rel = normalized.substring(match + '/notes/'.length);
      return t('notes.filesExplorer').toLowerCase() + ' / ' + rel.replace(/\//g, ' / ');
    }
    return t('notes.filesExplorer').toLowerCase() + ' / ' + normalized.split('/').pop();
  };

  const relativeBreadcrumb = getRelativeBreadcrumb(path);

  return (
    <div style={{
      height: '35px',
      padding: '0 16px',
      borderBottom: '1px solid var(--border-subtle)',
      background: 'var(--bg-panel)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '8px',
      flexShrink: 0,
      // Nothing in this row may leave the window: what overflows a row is
      // whatever sits at its end, which here is the close and split buttons.
      overflow: 'hidden',
      zIndex: 5
    }}>
      {/* Left Breadcrumb path — the note NAME is the information, the folders
          are context: primary vs secondary, and a size a human can read.

          🪤 `minWidth: 0`. A flex item's automatic minimum size is its CONTENT,
          so a long note name held this whole row open and pushed the actions on
          the right straight out through the edge of the window (field 2026-08-30).
          The breadcrumb is the thing that may be cut; the buttons are not. */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: '1 1 auto', fontSize: '12.5px', color: 'var(--text-secondary)', fontFamily: 'monospace' }}>
        <span style={{ minWidth: 0, maxWidth: '480px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {(() => {
            const parts = relativeBreadcrumb.split(' / ');
            const last = parts.pop() ?? relativeBreadcrumb;
            return (
              <>
                {parts.length > 0 && <span>{parts.join(' / ')} / </span>}
                <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{last}</span>
              </>
            );
          })()}
        </span>
        {saveStatus === 'saving' && (
          <span data-save-status="saving" style={{ color: 'var(--synapse-pink, #ff007f)', fontSize: '9px', marginLeft: '8px', whiteSpace: 'nowrap', flexShrink: 0 }}>{t('notes.saving')}</span>
        )}
        {saveStatus === 'saved' && (
          <span data-save-status="saved" style={{ color: 'var(--text-muted)', fontSize: '9px', marginLeft: '8px', whiteSpace: 'nowrap', flexShrink: 0 }}>{t('notes.savedShort')}</span>
        )}
        {/* An error stays until the next save: it is the one line here that
            must not clear itself (the notice bar carries the reason). */}
        {saveStatus === 'error' && (
          <span data-save-status="error" style={{ color: 'var(--accent-danger-text)', fontSize: '9px', marginLeft: '8px', whiteSpace: 'nowrap', flexShrink: 0 }}>{t('notes.saveErrorShort')}</span>
        )}
        {memorizedAt && saveStatus !== 'saving' && saveStatus !== 'error' && (
          <span
            title={t('notes.memorizedHint')}
            style={{ color: 'var(--synapse-cyan, #38bdf8)', fontSize: '9px', marginLeft: '8px', whiteSpace: 'nowrap', flexShrink: 0 }}
          >
            🧠 {t('notes.memorized').replace('{time}', new Date(memorizedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}
          </span>
        )}
      </div>

      {/* Right actions list — never shrinks, never leaves. */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
        {/* Detach — the note leaves the app for a window of its own */}
        {onDetach && (
          <button
            onClick={onDetach}
            title={t('notes.detached.detach')}
            className="obsidian-pane-btn"
          >
            <PictureInPicture2 size={13} />
          </button>
        )}

        {/* Split screen Columns split */}
        {onToggleSplit && (
          <button
            onClick={onToggleSplit}
            title={isSplitActive ? t('notes.closeSplit') : t('notes.splitView')}
            className={`obsidian-pane-btn ${isSplitActive ? 'active' : ''}`}
          >
            <Columns size={13} />
          </button>
        )}

        {/* Note Inspector drawer */}
        {inspectorAvailable && (
          <button
            onClick={() => setShowInspector(!showInspector)}
            title={showInspector ? t('notes.collapseInspector') : t('notes.expandInspector')}
            className={`obsidian-pane-btn ${showInspector ? 'active' : ''}`}
          >
            <Info size={13} />
          </button>
        )}

        {/* Trash Delete note */}
        {onDeleteNote && (
          <button
            onClick={onDeleteNote}
            title={t('notes.deleteNoteDocument')}
            className="obsidian-pane-btn"
            style={{ color: 'var(--accent-danger-text)' }}
          >
            <Trash2 size={13} />
          </button>
        )}
      </div>
    </div>
  );
}
