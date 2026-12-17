// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { ChevronLeft, ChevronRight, Compass, FolderInput, FolderPlus, Layers, Orbit, Plus } from 'lucide-react';

/**
 * NotesRibbon — the 48px vertical strip on the far left of the notes app: new
 * note, new folder, import, the three special boards (kanban / mindmap /
 * neural map), and the collapse toggle at the bottom.
 *
 * Always visible, including when the file tree is collapsed — it is the only
 * way back, so it can never be inside the thing it collapses.
 *
 * Import sits at the TOP, with the two other ways of putting something in the
 * workspace. It used to be pinned at the bottom next to the collapse chevron,
 * where it read as a settings-ish afterthought — and it is the first thing
 * someone arriving with notes elsewhere needs.
 *
 * Buttons carry data-tip (the designed tooltip) + aria-label: an icon-only
 * button loses its accessible name when the native title goes.
 */
export type NotesSpecialTab = 'kanban' | 'mindmap' | 'neuralmap';

export interface NotesRibbonProps {
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (v: boolean) => void;
  /** Where a new note/folder lands: the selected folder, or the root. */
  getSelectedFolder: () => string | undefined;
  createNewNote: (folder?: string) => void;
  createNewFolder: (folder?: string) => void;
  handleImportFolder: () => void;
  openSpecialTab: (kind: NotesSpecialTab) => void;
  isSpecialActive: (kind: NotesSpecialTab) => boolean;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

export default function NotesRibbon({
  sidebarCollapsed, setSidebarCollapsed, getSelectedFolder, createNewNote,
  createNewFolder, handleImportFolder, openSpecialTab, isSpecialActive, t,
}: NotesRibbonProps) {
  return (
  <div style={{
    width: '48px',
    borderRight: '1px solid var(--border-subtle)',
    background: 'var(--nav-bg)',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    padding: '12px 0',
    gap: '10px',
    flexShrink: 0,
    justifyContent: 'space-between'
  }}>
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'center' }}>
      <button
        onClick={() => createNewNote(getSelectedFolder())}
        data-tip={t('notes.newNote')} aria-label={t('notes.newNote')}
        className="ribbon-btn tip-right"
      >
        <Plus size={16} />
      </button>
      <button
        onClick={() => createNewFolder(getSelectedFolder())}
        data-tip={t('notes.newFolder')} aria-label={t('notes.newFolder')}
        className="ribbon-btn tip-right"
      >
        <FolderPlus size={16} />
      </button>
      {/* Bringing notes IN belongs with creating them, not with the window
          controls — and it carries the accent because it is the one action a
          new user is looking for. */}
      <button
        onClick={() => handleImportFolder()}
        data-tip={t('notes.importVault')} aria-label={t('notes.importVault')}
        className="ribbon-btn accent tip-right"
      >
        <FolderInput size={16} />
      </button>

      <div style={{ width: '20px', height: '1px', background: 'var(--border-subtle)', margin: '4px 0' }} />

      <button
        onClick={() => openSpecialTab('kanban')}
        data-tip={t('notes.openKanban')} aria-label={t('notes.openKanban')}
        className={`ribbon-btn tip-right ${isSpecialActive('kanban') ? 'active' : ''}`}
      >
        <Layers size={16} />
      </button>
      <button
        onClick={() => openSpecialTab('mindmap')}
        data-tip={t('notes.openMindmap')} aria-label={t('notes.openMindmap')}
        className={`ribbon-btn tip-right ${isSpecialActive('mindmap') ? 'active' : ''}`}
      >
        <Compass size={16} />
      </button>
      <button
        onClick={() => openSpecialTab('neuralmap')}
        data-tip={t('notes.openNeuralMap')} aria-label={t('notes.openNeuralMap')}
        className={`ribbon-btn tip-right ${isSpecialActive('neuralmap') ? 'active' : ''}`}
      >
        <Orbit size={16} />
      </button>
    </div>

    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'center' }}>
      <button
        onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
        data-tip={sidebarCollapsed ? t('notes.expandSidebar') : t('notes.collapseSidebar')}
        aria-label={sidebarCollapsed ? t('notes.expandSidebar') : t('notes.collapseSidebar')}
        className="ribbon-btn tip-right"
      >
        {sidebarCollapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
      </button>
    </div>
  </div>
  );
}
