// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TreeItemFolderActions — what appears on a folder row when you hover it: pin,
 * favourite, colour, the vault binding, and purge.
 *
 * The binding is the one that matters: linking a folder to a vault is what
 * makes its files become memory, and unbinding does NOT erase what was already
 * learned — purge is a separate, explicit gesture, which is why the two sit
 * next to each other rather than behind one control.
 */
import { useRef } from 'react';
import { Edit2, Eraser, Folder, Link2, Loader, Palette, Pin, Plus, Star, Trash2, Unlink } from 'lucide-react';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import { useI18n } from '../../../i18n/useI18n';
import NotesVaultPicker from './NotesVaultPicker';
import type { PickerVault } from './vaultPickerModel';

export interface TreeItemFolderActionsProps {
  isHovered: boolean;
  isRenaming: boolean;
  isPinned: boolean;
  isFavorite: boolean;
  isBinding: boolean;
  isPurging: boolean;
  /** The vault this folder currently feeds, or null. */
  binding: { vaultId: string; vaultName: string; color?: string } | null;
  /** Every vault, each carrying its family and its parent (grouped in the menu). */
  vaultList: PickerVault[];
  /**
   * Vault ids already receiving notes from here — what the menu opens on.
   * 🎭 null while the bindings are unread: it must filter nothing then.
   */
  receivingNotes: ReadonlySet<string> | null;
  /** The vault roster is still being scanned. */
  vaultsLoading?: boolean;
  /** Why the vault scan produced nothing — never folded into "no vaults". */
  vaultScanError?: string | null;
  /** The folder being described — its path anchors every action. */
  file: { path: string; name: string };
  folderColor: string | null;
  showVaultPicker: boolean;
  setShowVaultPicker: (v: boolean) => void;
  showColorPicker: boolean;
  setShowColorPicker: (v: boolean) => void;
  handleTogglePin: (e: React.MouseEvent) => void;
  handleToggleFavorite: (e: React.MouseEvent) => void;
  handleBindToVault: (v: { id: string; name: string; absolutePath: string }) => void;
  handleUnbind: () => void;
  handlePurgeMemory: () => void;
  handleSelectColor: (c: string | null) => void;
  setRenamingPath: (p: string | null) => void;
  onCreateNote: (folder: string) => void;
  onCreateFolder: (folder: string) => void;
  onDeleteFolder: (path: string) => void;
  miniActionBtn: React.CSSProperties;
}

export default function TreeItemFolderActions(p: TreeItemFolderActionsProps) {
  const { t } = useI18n();
  const {
    isHovered, isRenaming, isPinned, isFavorite, isBinding, isPurging, binding,
    vaultList, receivingNotes, vaultsLoading = false, vaultScanError = null,
    showVaultPicker, setShowVaultPicker, showColorPicker, setShowColorPicker,
    file, folderColor, handleTogglePin, handleToggleFavorite, handleBindToVault,
    handleUnbind, handlePurgeMemory, handleSelectColor, setRenamingPath,
    onCreateNote, onCreateFolder, onDeleteFolder, miniActionBtn,
  } = p;
  /*
   * This menu had NO outside dismissal: it closed only once a bind had been
   * made, so opening it to look was a commitment. Both the panel and the 🔗
   * that opens it count as inside — the trigger especially, or the press that
   * opens the menu would immediately close it again.
   */
  const vaultMenuRef = useRef<HTMLDivElement>(null);
  const vaultBtnRef = useRef<HTMLButtonElement>(null);
  useDismissOnOutside(
    showVaultPicker,
    () => setShowVaultPicker(false),
    [vaultMenuRef, vaultBtnRef],
  );
  return (
    <>
  {/* Action on folder hover */}
  {isHovered && !isRenaming && (
    <div className="folder-actions" style={{ display: 'flex', gap: '4px', flexShrink: 0, position: 'relative' }} onClick={e => e.stopPropagation()}>
      <button 
        onClick={() => onCreateNote(file.path)}
        title={t('notes.addNote')}
        style={miniActionBtn}
      >
        <Plus size={10} />
      </button>
      <button 
        onClick={() => onCreateFolder(file.path)}
        title={t('notes.addSubfolder')}
        style={miniActionBtn}
      >
        <Folder size={10} />
      </button>
      <button
        onClick={() => setShowColorPicker(!showColorPicker)}
        title={t('notes.chooseColor')}
        style={{ ...miniActionBtn, color: folderColor || 'var(--text-muted)' }}
      >
        <Palette size={10} />
      </button>
      <button
        ref={vaultBtnRef}
        onClick={() => setShowVaultPicker(!showVaultPicker)}
        title={binding ? t('notes.boundToVault').replace('{name}', binding.vaultName) : t('notes.bindToVault')}
        style={{ ...miniActionBtn, color: binding ? (binding.color || 'var(--synapse-cyan, #00f0ff)') : 'var(--text-muted)' }}
      >
        {isBinding ? <Loader size={10} className="spin-animation" /> : <Link2 size={10} />}
      </button>
      <button
        onClick={handleTogglePin}
        title={isPinned ? t('notes.unpinFolder') : t('notes.pinFolder')}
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
        title={t('notes.renameFolder')}
        style={miniActionBtn}
      >
        <Edit2 size={10} />
      </button>
      <button 
        onClick={() => onDeleteFolder(file.path)}
        title={t('notes.deleteFolder')}
        style={miniActionBtn}
      >
        <Trash2 size={10} />
      </button>

      {showColorPicker && (
        <div style={{
          position: 'absolute',
          zIndex: 1000,
          background: 'var(--bg-menu, #1c1c22)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '6px',
          padding: '6px',
          display: 'flex',
          gap: '4.5px',
          boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
          top: '24px',
          right: '0'
        }}>
          {['#3d5afe', '#00e676', '#ff8f00', '#7c4dff', '#ff007f', '#00e5ff', '#ff1744'].map(color => (
            <div 
              key={color} 
              onClick={() => handleSelectColor(color)}
              style={{
                width: '14px',
                height: '14px',
                borderRadius: '50%',
                background: color,
                cursor: 'pointer',
                border: '1px solid rgba(255,255,255,0.2)'
              }}
            />
          ))}
          <div 
            onClick={() => handleSelectColor(null)}
            title={t('notes.resetColor')}
            style={{
              width: '14px',
              height: '14px',
              borderRadius: '50%',
              background: 'transparent',
              border: '1px dashed var(--text-muted)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '8px',
              color: 'var(--text-muted)'
            }}
          >
            ×
          </div>
        </div>
      )}

      {showVaultPicker && (
        <div ref={vaultMenuRef} style={{
          position: 'absolute',
          zIndex: 1000,
          background: 'var(--bg-menu, #1c1c22)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '6px',
          padding: '6px',
          display: 'flex',
          flexDirection: 'column',
          gap: '2px',
          minWidth: '180px',
          maxWidth: '240px',
          boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
          top: '24px',
          right: '0'
        }}>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', padding: '2px 6px 4px', borderBottom: '1px solid var(--border-subtle)', marginBottom: '2px' }}>
            {binding
              ? t('notes.boundToVault').replace('{name}', binding.vaultName)
              : t('notes.bindToVaultHint')}
          </div>

          {binding && (
            <button
              onClick={handleUnbind}
              disabled={isBinding}
              style={{
                display: 'flex', alignItems: 'center', gap: '6px', width: '100%',
                padding: '5px 6px', background: 'transparent', border: 'none',
                borderRadius: '4px', color: 'var(--synapse-pink, #ff007f)',
                cursor: 'pointer', fontSize: '11px', textAlign: 'left'
              }}
              onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,0,127,0.08)'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
            >
              <Unlink size={11} /> {t('notes.unbindFromVault')}
            </button>
          )}

          {binding && (
            <button
              onClick={handlePurgeMemory}
              disabled={isPurging}
              title={t('notes.purgeMemoryHint')}
              style={{
                display: 'flex', alignItems: 'center', gap: '6px', width: '100%',
                padding: '5px 6px', background: 'transparent', border: 'none',
                borderRadius: '4px', color: 'var(--text-muted)',
                cursor: 'pointer', fontSize: '11px', textAlign: 'left'
              }}
              onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-surface-hover, rgba(255,255,255,0.06))'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
            >
              {isPurging ? <Loader size={11} className="spin-animation" /> : <Eraser size={11} />} {t('notes.purgeMemory')}
            </button>
          )}

          {/* One grouped, searchable list — the same component the 🔗 in the
              explorer header opens, so the two can no longer disagree. */}
          <NotesVaultPicker
            embedded
            vaults={vaultList}
            receivingNotes={receivingNotes}
            loading={vaultsLoading}
            error={vaultScanError}
            busy={isBinding}
            currentVaultId={binding?.vaultId ?? null}
            onPick={handleBindToVault}
            onCancel={() => setShowVaultPicker(false)}
          />
        </div>
      )}
    </div>
  )}
    </>
  );
}
