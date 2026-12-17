// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React, { useState, useEffect, useRef } from 'react';
import {
  Folder, ChevronRight, ChevronDown, Link2
} from 'lucide-react';
import { RowProps } from './NotesAppTypes';
import TreeItemFolderActions from './TreeItemFolderActions';
import { useI18n } from '../../../i18n/useI18n';
import { useNotesVaultBindings } from './NotesVaultBindingContext';
import TreeItemFileRow from './TreeItemFileRow';
import { useNotify } from './useNotesNotices';
import { folderHasMatch, folderMatches, isFilterActive } from './notesFilter';
import { vaultsReceivingNotes } from './vaultPickerModel';
import { readStoredList, readStoredMap } from './NotesAppUtils';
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
 * Component for rendering a folder row in the notes tree, including its collapsible sub-tree.
 *
 * @param props - Component configuration.
 */
export default function TreeItemFolderRow(props: RowProps) {
  const {
    file,
    selectedPath,
    expandedFolders,
    subFolderFiles,
    onFolderClick,
    onFileClick,
    onCreateNote,
    onCreateFolder,
    onDeleteFile,
    onDeleteFolder,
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
  } = props;

  const { t } = useI18n();
  const notify = useNotify();
  const isExpanded = expandedFolders.has(file.path);
  const isMultiSelected = multiSelectedPaths.has(file.path);
  const subItems = subFolderFiles[file.path] || [];
  const [isHovered, setIsHovered] = useState(false);
  const isRenaming = renamingPath === file.path;
  const [editName, setEditName] = useState('');

  const [folderColor, setFolderColor] = useState<string | null>(null);
  const [isPinned, setIsPinned] = useState(false);
  const [isFavorite, setIsFavorite] = useState(false);
  const [showColorPicker, setShowColorPicker] = useState(false);

  // Folder→vault binding (auto-vectorization). Binding a folder to a vault makes the
  // core DocWatch engine index it in real time — no manual "vectorize" step.
  const {
    vaultList, bindings, loading: vaultsLoading, error: vaultScanError,
    getBinding, bindFolder, unbindFolder, purgeFolderMemory,
  } = useNotesVaultBindings();
  /*
   * 🎭 `null` while the scan runs, never the empty list the context holds until
   * it finishes — an empty measure says "no vault receives notes" and would
   * hide the whole roster behind a reveal nobody asked for.
   */
  const receivingNotes = React.useMemo(
    () => vaultsReceivingNotes(vaultsLoading ? null : bindings),
    [vaultsLoading, bindings],
  );
  const binding = getBinding(file.path);
  const [showVaultPicker, setShowVaultPicker] = useState(false);
  const [isBinding, setIsBinding] = useState(false);
  const [isPurging, setIsPurging] = useState(false);

  const handleBindToVault = async (vault: { id: string; name: string; absolutePath: string; color?: string }) => {
    setIsBinding(true);
    try {
      // Binding feedback must be loud: a saved-but-not-watched folder used to
      // look identical to a fully live one, and hard failures were silent.
      const res = await bindFolder(file.path, vault);
      if (!res.ok) {
        notify('error', t('notes.bindFailed').replace('{error}', res.error ?? ''));
      } else if (res.warning) {
        notify('error', t('notes.bindSavedNotLive').replace('{error}', res.warning));
      }
    } finally {
      setIsBinding(false);
      setShowVaultPicker(false);
    }
  };

  const handleUnbind = async () => {
    setIsBinding(true);
    try {
      // A refused unbind was logged and shown to nobody: the folder stayed
      // bound and the click looked ignored.
      if (!(await unbindFolder(file.path))) notify('error', t('notes.unbindFailed'));
    } finally {
      setIsBinding(false);
      setShowVaultPicker(false);
    }
  };

  const handlePurgeMemory = async () => {
    setIsPurging(true);
    try {
      // Preview the size, then ask for explicit confirmation (never silent).
      const pre = await purgeFolderMemory(file.path, { dryRun: true });
      const count = pre?.count ?? 0;
      if (count === 0) {
        notify('info', t('notes.purgeEmpty'));
        return;
      }
      if (!window.confirm(t('notes.purgeConfirm').replace('{count}', String(count)))) return;
      const res = await purgeFolderMemory(file.path);
      if (res) {
        notify('info', t('notes.purgeDone').replace('{count}', String(res.purged ?? 0)));
      } else {
        notify('error', t('notes.purgeFailed').replace('{error}', ''));
      }
    } finally {
      setIsPurging(false);
      setShowVaultPicker(false);
    }
  };

  useEffect(() => {
    const syncMeta = () => {
      const colors = readStoredMap('mnemo:notes_folder_colors');
      setFolderColor(colors[file.path] || null);

      const pins = readStoredList('mnemo:notes_pinned_folders');
      setIsPinned(pins.includes(file.path));

      const favs = readStoredList('mnemo:notes_fav_folders');
      setIsFavorite(favs.includes(file.path));
    };

    syncMeta();
    window.addEventListener('mnemo-notes-meta-change', syncMeta);
    return () => {
      window.removeEventListener('mnemo-notes-meta-change', syncMeta);
    };
  }, [file.path]);

  // One submit per rename — same rule as the file row (TreeItemFileRow): Enter
  // submits, and the blur that follows the row's re-render must not submit
  // again, or the second rename races the first and reports a failure.
  const submittedRef = useRef(false);
  useEffect(() => {
    if (isRenaming) {
      submittedRef.current = false;
      setEditName(file.name);
    }
  }, [isRenaming, file]);
  const submitRename = () => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    onRenameConfirm(file, editName);
  };

  // Same rule as the file row, from the same module (notesFilter).
  const filter = { query: searchQuery, mode: searchMode, colors: highlightFilter as HighlightColor[] };
  const isDescendantMatch = folderHasMatch(file.path, subFolderFiles, fileContents, filter);
  const shouldShowFolder = folderMatches(file, subFolderFiles, fileContents, filter);

  if (!shouldShowFolder) {
    return null;
  }

  // A filtered tree opens itself down to what matched — otherwise the answer is
  // there and folded shut.
  const showSubTree = isExpanded || (isFilterActive(filter) && isDescendantMatch);

  const handleTogglePin = (e: React.MouseEvent) => {
    e.stopPropagation();
    const pins = readStoredList('mnemo:notes_pinned_folders');
    let next: string[];
    if (pins.includes(file.path)) {
      next = pins.filter((p: string) => p !== file.path);
      setIsPinned(false);
    } else {
      next = [...pins, file.path];
      setIsPinned(true);
    }
    localStorage.setItem('mnemo:notes_pinned_folders', JSON.stringify(next));
    window.dispatchEvent(new Event('mnemo-notes-meta-change'));
  };

  const handleToggleFavorite = (e: React.MouseEvent) => {
    e.stopPropagation();
    const favs = readStoredList('mnemo:notes_fav_folders');
    let next: string[];
    if (favs.includes(file.path)) {
      next = favs.filter((p: string) => p !== file.path);
      setIsFavorite(false);
    } else {
      next = [...favs, file.path];
      setIsFavorite(true);
    }
    localStorage.setItem('mnemo:notes_fav_folders', JSON.stringify(next));
    window.dispatchEvent(new Event('mnemo-notes-meta-change'));
  };

  const handleSelectColor = (color: string | null) => {
    const colors = readStoredMap('mnemo:notes_folder_colors');
    if (color) {
      colors[file.path] = color;
      setFolderColor(color);
    } else {
      delete colors[file.path];
      setFolderColor(null);
    }
    localStorage.setItem('mnemo:notes_folder_colors', JSON.stringify(colors));
    setShowColorPicker(false);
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
    if (dragOverReorder.position === 'inside') {
      return {
        background: 'var(--bg-surface-hover, rgba(255,255,255,0.08))',
        borderTop: '1px dashed var(--accent-info-text, #007a8c)',
        borderBottom: '1px dashed var(--accent-info-text, #007a8c)',
        borderLeft: '1px dashed var(--accent-info-text, #007a8c)',
        borderRight: '1px dashed var(--accent-info-text, #007a8c)'
      };
    }
    return {};
  };

  return (
    <div 
      style={{ display: 'flex', flexDirection: 'column' }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      draggable={!isRenaming}
      onDragStart={e => onDragStart(e, file.path)}
    >
      <div style={{
        display: 'flex',
        alignItems: 'center',
        padding: '4px 6px',
        borderRadius: '4px',
        cursor: 'pointer',
        fontSize: '13px',
        transition: 'all 120ms',
        color: 'var(--text-secondary)',
        justifyContent: 'space-between',
        background: isMultiSelected 
          ? 'rgba(0, 122, 140, 0.15)' 
          : (dragOverReorder?.path === file.path && dragOverReorder.position === 'inside') 
            ? 'var(--bg-surface-hover, rgba(255,255,255,0.08))' 
            : 'transparent',
        borderTop: '1px solid transparent',
        borderBottom: '1px solid transparent',
        borderLeft: '1px solid transparent',
        borderRight: '1px solid transparent',
        ...getRowDragStyle(),
      }}
      className="tree-folder-row"
      onDragOver={e => onDragOver(e, file)}
      onDragLeave={onDragLeave}
      onDrop={e => onDrop(e, file)}
      onClick={(e) => {
        if (isRenaming) return;
        onFolderClick(file.path, e);
      }}
      onMouseEnter={e => { if (!isMultiSelected) e.currentTarget.style.background = 'var(--bg-surface-hover)'; }}
      onMouseLeave={e => { if (!isMultiSelected) e.currentTarget.style.background = 'transparent'; }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 }}>
          {showSubTree ? <ChevronDown size={14} style={{ flexShrink: 0 }} /> : <ChevronRight size={14} style={{ flexShrink: 0 }} />}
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
            <Folder size={14} style={{ color: folderColor || 'var(--accent-info-text, #007a8c)', flexShrink: 0 }} />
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
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '120px' }}>{file.name}</span>
              {isPinned && (
                <span 
                  onClick={(e) => { e.stopPropagation(); handleTogglePin(e); }} 
                  style={{ fontSize: '10px', marginLeft: '2px', cursor: 'pointer' }} 
                  title={t('notes.unpinFolder')}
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
              {binding && (
                <span
                  onClick={(e) => { e.stopPropagation(); setShowVaultPicker(true); }}
                  title={t('notes.boundToVault').replace('{name}', binding.vaultName)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px',
                    marginLeft: '4px',
                    flexShrink: 0,
                    cursor: 'pointer',
                    color: binding.color || 'var(--synapse-cyan, #00f0ff)'
                  }}
                >
                  <Link2 size={9} />
                  <span style={{
                    width: '6px', height: '6px', borderRadius: '50%',
                    background: binding.color || 'var(--synapse-cyan, #00f0ff)'
                  }} />
                </span>
              )}
            </>
          )}
        </div>
        {/* Action on folder hover */}
        <TreeItemFolderActions
          isHovered={isHovered}
          isRenaming={isRenaming}
          isPinned={isPinned}
          isFavorite={isFavorite}
          isBinding={isBinding}
          isPurging={isPurging}
          binding={binding}
          vaultList={vaultList}
          receivingNotes={receivingNotes}
          vaultsLoading={vaultsLoading}
          vaultScanError={vaultScanError}
          showVaultPicker={showVaultPicker}
          setShowVaultPicker={setShowVaultPicker}
          showColorPicker={showColorPicker}
          setShowColorPicker={setShowColorPicker}
          file={file}
          folderColor={folderColor}
          handleTogglePin={handleTogglePin}
          handleToggleFavorite={handleToggleFavorite}
          handleBindToVault={handleBindToVault}
          handleUnbind={handleUnbind}
          handlePurgeMemory={handlePurgeMemory}
          handleSelectColor={handleSelectColor}
          setRenamingPath={setRenamingPath}
          onCreateNote={onCreateNote}
          onCreateFolder={onCreateFolder}
          onDeleteFolder={onDeleteFolder}
          miniActionBtn={miniActionBtn}
        />
      </div>

      {/* Sub-tree rendering */}
      {showSubTree && (
        <div 
          style={{ paddingLeft: '14px', borderLeft: '1px solid var(--border-subtle)', marginLeft: '12px', display: 'flex', flexDirection: 'column', gap: '2px' }}
          onDragOver={e => onDragOver(e, file, 'inside')}
          onDrop={e => onDrop(e, file, 'inside')}
        >
          {subItems.length === 0 ? (
            <div 
              style={{ fontSize: '11px', color: 'var(--text-muted)', padding: '4px 8px', minHeight: '30px' }}
            >
              {t('notes.emptyFolder')}
            </div>
          ) : (
            // The same dispatch as TreeItemRow, done here so this file does not import it back.
            (subItems || []).filter((subFile) => subFile && subFile.path).map(subFile => {
              const ChildRow = subFile.isDirectory ? TreeItemFolderRow : TreeItemFileRow;
              return (
              <ChildRow
                key={subFile.path}
                file={subFile}
                selectedPath={selectedPath}
                expandedFolders={expandedFolders}
                subFolderFiles={subFolderFiles}
                onFolderClick={onFolderClick}
                onFileClick={onFileClick}
                onCreateNote={onCreateNote}
                onCreateFolder={onCreateFolder}
                onDeleteFile={onDeleteFile}
                onDeleteFolder={onDeleteFolder}
                onDragStart={onDragStart}
                onDragOver={onDragOver}
                onDragLeave={onDragLeave}
                onDrop={onDrop}
                renamingPath={renamingPath}
                setRenamingPath={setRenamingPath}
                onRenameConfirm={onRenameConfirm}
                multiSelectedPaths={multiSelectedPaths}
                onToggleMultiSelect={onToggleMultiSelect}
                dragOverReorder={dragOverReorder}
                searchQuery={searchQuery}
                fileContents={fileContents}
                searchMode={searchMode}
                highlightFilter={highlightFilter}
              />
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
