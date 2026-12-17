// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React, { useState, useEffect, useRef } from 'react';
import { File, Pin, Star, Edit2, Trash2 } from 'lucide-react';
import { NoteFile, RowProps } from './NotesAppTypes';
import { useI18n } from '../../../i18n/useI18n';
import { fileMatches } from './notesFilter';
import { readStoredList } from './NotesAppUtils';
import type { HighlightColor } from './noteHighlights';

const miniActionBtn: React.CSSProperties = {
  background: 'transparent',
  border: 'none',
  cursor: 'pointer',
  color: 'var(--text-muted)',
  padding: '2px',
  borderRadius: '3px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  transition: 'all 120ms'
};

/**
 * Calculates and returns badge styling/text for a note file based on its recency or name patterns.
 *
 * @param file - Note file object to verify.
 * @returns Object with styling properties and text, or null if no badge is applicable.
 */
function getFileBadge(file: NoteFile): { text: string; color: string; bg: string; border: string } | null {
  if (file.isDirectory) return null;
  
  const now = Date.now();
  const recentThreshold = 15 * 60 * 1000; // 15 mins window
  
  const ctime = file.ctime || 0;
  const mtime = file.mtime || 0;
  
  // 1. Revision Check (name contains -rev, _rev, or revision)
  const isRevisionFile = 
    file.name.toLowerCase().includes('-rev') || 
    file.name.toLowerCase().includes('_rev') || 
    file.name.toLowerCase().includes('revision');
  
  if (isRevisionFile) {
    return {
      text: 'REV',
      color: 'var(--accent-warning-text, #ff9800)',
      bg: 'var(--accent-warning-bg, rgba(255, 152, 0, 0.1))',
      border: '1px solid var(--accent-warning-border, rgba(255, 152, 0, 0.2))'
    };
  }
  
  // 2. New Check (created in the last 15 mins)
  if (ctime > 0 && (now - ctime) < recentThreshold) {
    return {
      text: 'NEW',
      color: 'var(--accent-success-text, #4caf50)',
      bg: 'var(--accent-success-bg, rgba(76, 175, 80, 0.1))',
      border: '1px solid var(--accent-success-border, rgba(76, 175, 80, 0.2))'
    };
  }
  
  // 3. Update Check (modified in the last 15 mins)
  if (mtime > 0 && (now - mtime) < recentThreshold) {
    return {
      text: 'UPD',
      color: 'var(--accent-info-text, #007a8c)',
      bg: 'var(--accent-info-bg, rgba(0, 122, 140, 0.1))',
      border: '1px solid var(--accent-info-border, rgba(0, 122, 140, 0.2))'
    };
  }
  
  return null;
}

/**
 * Component for rendering a single file row in the notes folder tree.
 *
 * @param props - TreeItemRow configuration.
 */
export default function TreeItemFileRow({
  file,
  selectedPath,
  onFileClick,
  onDeleteFile,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  renamingPath,
  setRenamingPath,
  onRenameConfirm,
  multiSelectedPaths,
  onToggleMultiSelect,
  dragOverReorder,
  searchQuery = '',
  fileContents = {},
  searchMode = 'full',
  highlightFilter = [],
}: RowProps) {
  const { t } = useI18n();
  const isSelected = selectedPath === file.path;
  const isMultiSelected = multiSelectedPaths.has(file.path);
  const [isHovered, setIsHovered] = useState(false);
  const isRenaming = renamingPath === file.path;
  const [editName, setEditName] = useState('');
  const [isPinned, setIsPinned] = useState(false);
  const [isFavorite, setIsFavorite] = useState(false);

  useEffect(() => {
    const syncMeta = () => {
      const pins = readStoredList('mnemo:notes_pinned_files');
      setIsPinned(pins.includes(file.path));

      const favs = readStoredList('mnemo:notes_fav_files');
      setIsFavorite(favs.includes(file.path));
    };

    syncMeta();
    window.addEventListener('mnemo-notes-meta-change', syncMeta);
    return () => {
      window.removeEventListener('mnemo-notes-meta-change', syncMeta);
    };
  }, [file.path]);

  /**
   * One submit per rename. Enter submits, the parent then clears the renaming
   * state and the input blurs on its way out — a second submit with the same
   * name raced the first rename (the file was already gone from its old path)
   * and reported it failed.
   */
  const submittedRef = useRef(false);
  useEffect(() => {
    if (isRenaming) {
      submittedRef.current = false;
      // Only a trailing `.md` is hidden; any other extension is part of the name.
      setEditName(file.name.replace(/\.md$/i, ''));
    }
  }, [isRenaming, file]);
  const submitRename = () => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    onRenameConfirm(file, editName);
  };

  // One rule for both row kinds (notesFilter) — a folder that hides a file it
  // contains is what two copies of this produced.
  const shouldShowFile = fileMatches(
    file,
    file.path ? fileContents[file.path] : undefined,
    { query: searchQuery, mode: searchMode, colors: highlightFilter as HighlightColor[] },
  );

  if (!shouldShowFile) {
    return null;
  }

  const handleTogglePin = (e: React.MouseEvent) => {
    e.stopPropagation();
    const pins = readStoredList('mnemo:notes_pinned_files');
    let next: string[];
    if (pins.includes(file.path)) {
      next = pins.filter((p: string) => p !== file.path);
      setIsPinned(false);
    } else {
      next = [...pins, file.path];
      setIsPinned(true);
    }
    localStorage.setItem('mnemo:notes_pinned_files', JSON.stringify(next));
    window.dispatchEvent(new Event('mnemo-notes-meta-change'));
  };

  const handleToggleFavorite = (e: React.MouseEvent) => {
    e.stopPropagation();
    const favs = readStoredList('mnemo:notes_fav_files');
    let next: string[];
    if (favs.includes(file.path)) {
      next = favs.filter((p: string) => p !== file.path);
      setIsFavorite(false);
    } else {
      next = [...favs, file.path];
      setIsFavorite(true);
    }
    localStorage.setItem('mnemo:notes_fav_files', JSON.stringify(next));
    window.dispatchEvent(new Event('mnemo-notes-meta-change'));
  };

  const getRowDragStyle = (): React.CSSProperties => {
    if (!dragOverReorder || dragOverReorder.path !== file.path) return {};
    
    if (dragOverReorder.position === 'before') {
      return { borderTop: '2px solid var(--accent-info-text, #007a8c)' };
    }
    if (dragOverReorder.position === 'after') {
      return { borderBottom: '2px solid var(--accent-info-text, #007a8c)' };
    }
    return {};
  };

  return (
    <div 
      onClick={(e) => {
        if (isRenaming) return;
        onFileClick(file.path, e);
      }}
      className="note-file-row"
      data-note-path={file.path}
      draggable={!isRenaming}
      onDragStart={e => onDragStart(e, file.path)}
      onDragOver={e => onDragOver(e, file)}
      onDragLeave={onDragLeave}
      onDrop={e => onDrop(e, file)}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '5px 8px',
        borderRadius: '4px',
        cursor: 'pointer',
        fontSize: '12px',
        background: isMultiSelected 
          ? 'rgba(0, 122, 140, 0.15)' 
          : (isSelected ? 'var(--active-bg, rgba(255,255,255,0.06))' : 'transparent'),
        borderTop: `1px solid ${isSelected ? 'var(--active-border, var(--border-subtle))' : 'transparent'}`,
        borderBottom: `1px solid ${isSelected ? 'var(--active-border, var(--border-subtle))' : 'transparent'}`,
        borderLeft: `1px solid ${isSelected ? 'var(--active-border, var(--border-subtle))' : 'transparent'}`,
        borderRight: `1px solid ${isSelected ? 'var(--active-border, var(--border-subtle))' : 'transparent'}`,
        color: isSelected ? 'var(--text-primary)' : 'var(--text-secondary)',
        transition: 'all 120ms',
        outline: 'none',
        ...getRowDragStyle(),
      }}
      onMouseEnter={e => { 
        setIsHovered(true);
        if(!isSelected && !isMultiSelected) e.currentTarget.style.background = 'var(--bg-surface-hover)'; 
      }}
      onMouseLeave={e => { 
        setIsHovered(false);
        if(!isSelected && !isMultiSelected) e.currentTarget.style.background = 'transparent'; 
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 }} onClick={e => isRenaming && e.stopPropagation()}>
        {(isHovered || isMultiSelected) ? (
          <input 
            type="checkbox"
            checked={isMultiSelected}
            onChange={e => onToggleMultiSelect(file.path, e.target.checked)}
            onClick={e => e.stopPropagation()}
            style={{
              marginRight: '2px',
              cursor: 'pointer',
              width: '13px',
              height: '13px',
              accentColor: 'var(--accent-info-text, #007a8c)',
              flexShrink: 0
            }}
          />
        ) : (
          <File size={13} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
        )}
        {isRenaming ? (
          <input 
            type="text"
            value={editName}
            onChange={e => setEditName(e.target.value)}
            onBlur={submitRename}
            onKeyDown={e => {
              if (e.key === 'Enter') submitRename();
              if (e.key === 'Escape') {
                // Cancel means cancel: the blur that follows must not submit.
                submittedRef.current = true;
                setRenamingPath(null);
              }
            }}
            autoFocus
            onClick={e => e.stopPropagation()}
            style={{
              background: 'var(--bg-void, rgba(0,0,0,0.2))',
              border: '1px solid var(--accent-info-text, #007a8c)',
              borderRadius: '3px',
              color: 'var(--text-primary)',
              fontSize: '12px',
              padding: '1px 4px',
              width: '120px',
              outline: 'none',
              fontFamily: 'inherit'
            }}
          />
        ) : (
          <>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {file.name.replace(/\.md$/i, '')}
            </span>
            {isPinned && (
              <span 
                onClick={(e) => { e.stopPropagation(); handleTogglePin(e); }} 
                style={{ fontSize: '10px', marginLeft: '2px', cursor: 'pointer' }} 
                title={t('notes.unpinNote')}
              >
                📌
              </span>
            )}
            {isFavorite && (
              <span 
                onClick={(e) => { e.stopPropagation(); handleToggleFavorite(e); }} 
                style={{ fontSize: '10px', marginLeft: '2px', cursor: 'pointer' }} 
                title={t('notes.favoriteRemove')}
              >
                ⭐
              </span>
            )}
            {(() => {
              const badge = getFileBadge(file);
              if (!badge) return null;
              return (
                <span style={{
                  fontSize: '8px',
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  padding: '1px 4.5px',
                  borderRadius: '3px',
                  color: badge.color,
                  background: badge.bg,
                  border: badge.border,
                  marginLeft: '6px',
                  flexShrink: 0,
                  letterSpacing: '0.05em',
                  lineHeight: 1,
                  display: 'inline-flex',
                  alignItems: 'center',
                  height: '12px'
                }}>
                  {badge.text}
                </span>
              );
            })()}
          </>
        )}
      </div>
      
      {isHovered && !isRenaming && (
        <div style={{ display: 'flex', gap: '4px', flexShrink: 0 }} onClick={e => e.stopPropagation()}>
          <button 
            onClick={handleTogglePin}
            title={isPinned ? t('notes.unpinNote') : t('notes.pinNote')}
            style={{ ...miniActionBtn, color: isPinned ? 'var(--accent-info-text, #007a8c)' : 'var(--text-muted)' }}
          >
            <Pin size={10} />
          </button>
          <button 
            onClick={handleToggleFavorite}
            title={isFavorite ? t('notes.favoriteRemove') : t('notes.favoriteAdd')}
            style={{ ...miniActionBtn, color: isFavorite ? '#ffd600' : 'var(--text-muted)' }}
          >
            <Star size={10} />
          </button>
          <button
            onClick={() => setRenamingPath(file.path)}
            title={t('notes.renameNote')}
            style={miniActionBtn}
          >
            <Edit2 size={10} />
          </button>
          <button
            onClick={() => onDeleteFile(file.path)}
            title={t('notes.deleteNote')}
            style={miniActionBtn}
          >
            <Trash2 size={10} />
          </button>
        </div>
      )}
    </div>
  );
}
