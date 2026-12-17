// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React, { useCallback, useMemo } from 'react';
import { Columns, X, Layers, Compass, Orbit } from 'lucide-react';
import NoteEditor from './NoteEditor';
import NoteMindmapView from './NoteMindmapView';
import NoteNeuralMapView from './NoteNeuralMapView';
import NoteKanbanView from './NoteKanbanView';
import { NoteFile, NoteTab, PromptField } from './NotesAppTypes';
import type { SemanticMapState, SemanticTopology } from './useNotesGraphData';
import { buildNoteFrontmatter, getSpineColor, parseFrontmatter } from './NotesAppUtils';
import { resonanceFor, type ResonanceTopology } from './notesResonance';
import { requestDetachNote, stashNoteHandover } from './detachedNotes';
import { useI18n } from '../../../i18n/useI18n';
import { useNotify } from './useNotesNotices';

interface NotesAppWorkspaceProps {
  /**
   * False when the window is too narrow to hold the inspector AND a writing
   * column (notesLayout). It hides the panel WITHOUT touching the human's
   * stored preference, which comes back when the room does.
   */
  inspectorAllowed: boolean;
  /** False when there is not room for two writing columns side by side. */
  splitAllowed: boolean;
  /** Horizontal padding of the writing column, px per side. */
  editorPad: number;
  tabs: NoteTab[];
  setTabs: React.Dispatch<React.SetStateAction<NoteTab[]>>;
  activeLeftTabId: string | null;
  setActiveLeftTabId: React.Dispatch<React.SetStateAction<string | null>>;
  activeRightTabId: string | null;
  setActiveRightTabId: React.Dispatch<React.SetStateAction<string | null>>;
  isSplitActive: boolean;
  setIsSplitActive: React.Dispatch<React.SetStateAction<boolean>>;
  isEditing: boolean;
  setIsEditing: React.Dispatch<React.SetStateAction<boolean>>;
  saveStatus: string | null;
  tagInput: string;
  setTagInput: React.Dispatch<React.SetStateAction<string>>;
  backlinksMap: Record<string, string[]>;
  semanticTopology: SemanticTopology;
  semanticMapState: SemanticMapState;
  /** Rebuild the semantic map from disk, cache bypassed (the graph view's resync button). */
  onResyncTopology?: () => void;
  /** A resync is in flight — the button's own flag, so the map state stays put. */
  topologyResyncing?: boolean;
  notesDir: string | null;
  files: NoteFile[];
  subFolderFiles: Record<string, NoteFile[]>;
  openNote: (path: string, pane?: 'left' | 'right') => Promise<void>;
  closeTab: (id: string, e?: React.MouseEvent) => Promise<void>;
  closeAllTabs: () => Promise<void>;
  saveNote: (tabId: string, overrideContent?: string) => Promise<void>;
  handleTabCheckboxClick: (tabId: string, index: number, lineText: string, isChecked: boolean) => void;
  handleTabLinkClick: (noteName: string, pane: 'left' | 'right') => Promise<void>;
  setSelectedPath: React.Dispatch<React.SetStateAction<string | null>>;
  showPrompt: (title: string, fields: PromptField[]) => Promise<Record<string, string> | null>;
  explorer: {
    deleteNote: (filePath: string) => Promise<boolean>;
    /** Moves a note into a folder (the folder decides its vault). Null = nothing moved. */
    moveInto?: (sourcePath: string, destFolder: string) => Promise<string | null>;
    /** Renames a note's file after its title (NotesAppContent.renameToTitle). */
    renameToTitle?: (path: string, title: string) => Promise<void>;
  };
}

const emptyStateStyle: React.CSSProperties = {
  flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.05)', textAlign: 'center', padding: '40px'
};

const tabRowStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', background: 'var(--bg-panel)', borderBottom: '1px solid var(--border-subtle)', overflowX: 'auto',
  height: '35px', flexShrink: 0, padding: '0 12px', gap: '8px', boxSizing: 'border-box', justifyContent: 'space-between'
};

const tabCloseBtnStyle: React.CSSProperties = {
  background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', marginLeft: '4px', width: '14px', height: '14px',
  borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '8px', padding: 0
};

/** What a note tab's editor reads from the workspace: its state, its setters and its actions. */
type NoteTabContext = Pick<NotesAppWorkspaceProps,
  'backlinksMap' | 'saveStatus' | 'tagInput' | 'setTabs' | 'setTagInput' | 'saveNote' | 'handleTabCheckboxClick'
  | 'handleTabLinkClick' | 'showPrompt' | 'semanticMapState' | 'splitAllowed' | 'isSplitActive' | 'setIsSplitActive'
  | 'setActiveRightTabId' | 'openNote' | 'inspectorAllowed' | 'editorPad' | 'closeTab' | 'explorer' | 'notesDir'> & {
  getSemanticResonanceForTab: (tab: NoteTab) => ReturnType<typeof resonanceFor>;
  /** The split as drawn: asked for AND room for it. */
  effectiveSplit: boolean;
};

/** The editor of a note tab, its props in the order the editor has always received them. */
function noteTabEditor(tab: NoteTab, pane: 'left' | 'right', ctx: NoteTabContext) {
  const {
    backlinksMap, getSemanticResonanceForTab, saveStatus, tagInput, setTagInput, saveNote, handleTabCheckboxClick,
    handleTabLinkClick, showPrompt, semanticMapState, effectiveSplit, splitAllowed, isSplitActive, setIsSplitActive,
    setActiveRightTabId, openNote, inspectorAllowed, editorPad, notesDir,
  } = ctx;
  const activeBacklinks = backlinksMap[tab.title.toLowerCase()] || [];
  const activeResonance = getSemanticResonanceForTab(tab);
  const setters = noteTabSetters(tab, ctx);
  const files = noteTabFileActions(tab, ctx);

  return (
    <NoteEditor
      key={tab.id}
      title={tab.title}
      spine={tab.spine || 'IDEATIONAL'}
      tags={tab.tags || []}
      markdown={tab.markdown || ''}
      isEditing={tab.isEditing || false}
      saveStatus={saveStatus}
      tagInput={tagInput}
      setTitle={setters.setTitle}
      setMarkdown={setters.setMarkdown}
      setSpine={setters.setSpine}
      setTags={setters.setTags}
      setTagInput={setTagInput}
      addTag={setters.addTag}
      removeTag={setters.removeTag}
      setIsEditing={setters.setIsEditing}
      onSave={(content?: string) => saveNote(tab.id, content)}
      onCheckboxToggle={(index, lineText, isChecked) => handleTabCheckboxClick(tab.id, index, lineText, isChecked)}
      onLinkClick={(name) => handleTabLinkClick(name, pane)}
      saveNote={(override) => saveNote(tab.id, override)}
      showPrompt={showPrompt}
      backlinks={activeBacklinks}
      semanticResonance={activeResonance}
      semanticMapEmpty={semanticMapState === 'empty'}
      semanticMapLoading={semanticMapState === 'loading'}
      isSplitActive={effectiveSplit}
      onToggleSplit={splitAllowed ? () => {
        if (isSplitActive) {
          setIsSplitActive(false);
          setActiveRightTabId(null);
        } else {
          setIsSplitActive(true);
        }
      } : undefined}
      openNote={(path) => openNote(path, pane)}
      path={tab.path}
      inspectorAllowed={inspectorAllowed}
      contentPad={editorPad}
      onDetach={files.onDetach}
      onDeleteNote={files.onDeleteNote}
      notesDir={notesDir}
      onMoveToFolder={files.onMoveToFolder}
      onTitleCommit={files.onTitleCommit}
    />
  );
}

/** The edits of a note tab: each one marks the tab dirty, except the editing flag. */
function noteTabSetters(tab: NoteTab, ctx: NoteTabContext) {
  const { setTabs, tagInput, setTagInput } = ctx;
  return {
    setTitle: (title: string) => setTabs(prev => prev.map(t => t.id === tab.id ? { ...t, title, isDirty: true } : t)),
    setMarkdown: (markdown: string) => setTabs(prev => prev.map(t => t.id === tab.id ? { ...t, markdown, isDirty: true } : t)),
    setSpine: (spine: string) => setTabs(prev => prev.map(t => t.id === tab.id ? { ...t, spine, isDirty: true } : t)),
    setTags: (tags: string[]) => setTabs(prev => prev.map(t => t.id === tab.id ? { ...t, tags, isDirty: true } : t)),
    addTag: () => {
      const clean = tagInput.trim().toLowerCase();
      if (clean && tab.tags && !tab.tags.includes(clean)) {
        const nextTags = [...tab.tags, clean];
        setTabs(prev => prev.map(t => t.id === tab.id ? { ...t, tags: nextTags, isDirty: true } : t));
        setTagInput('');
      }
    },
    removeTag: (tag: string) => {
      if (tab.tags) {
        const nextTags = tab.tags.filter(t => t !== tag);
        setTabs(prev => prev.map(t => t.id === tab.id ? { ...t, tags: nextTags, isDirty: true } : t));
      }
    },
    setIsEditing: (val: boolean) => setTabs(prev => prev.map(t => t.id === tab.id ? { ...t, isEditing: val } : t)),
  };
}

/** What happens to a note's FILE: detach, delete, move, rename. A tab with no path has none of them. */
function noteTabFileActions(tab: NoteTab, ctx: NoteTabContext) {
  const { closeTab, explorer, saveNote } = ctx;
  return {
    /*
     * Detaching is a MOVE, not a copy: the tab CLOSES as the window opens.
     * Two editors autosaving over one file a second apart would silently
     * overwrite each other's paragraph, and there is no merge for a file.
     *
     * The order matters. The live text is stashed FIRST — it is what the
     * new window starts from, so nothing depends on the tab's write landing
     * before that window's read. Then the tab is closed, which saves it,
     * and only then is the window asked for.
     */
    onDetach: tab.path ? (live: string) => {
      const path = tab.path as string;
      stashNoteHandover(path, {
        title: tab.title,
        spine: tab.spine || '',
        tags: tab.tags || [],
        markdown: live,
      });
      void closeTab(tab.id).then(() => requestDetachNote(path, tab.title));
    } : undefined,
    onDeleteNote: tab.path ? () => {
      explorer.deleteNote(tab.path ?? '').then(deleted => {
        if (deleted) closeTab(tab.id);
      });
    } : undefined,
    onMoveToFolder: tab.path && explorer.moveInto ? async (destFolder: string, live: string) => {
      // The editor's LIVE text goes to disk BEFORE the file moves (the tab
      // copy is up to one debounce behind), so what lands in the new
      // folder — and the new vault — is what was typed.
      await saveNote(tab.id, live);
      return explorer.moveInto?.(tab.path ?? '', destFolder) ?? null;
    } : undefined,
    // Same order as the move: the live text lands, THEN the file is renamed.
    onTitleCommit: tab.path && explorer.renameToTitle ? async (title: string, live: string) => {
      await saveNote(tab.id, live);
      await explorer.renameToTitle?.(tab.path ?? '', title);
    } : undefined,
  };
}

/**
 * Main Workspace tab panels renderer. Separates rendering from layout shells.
 * Ensures every function is under 80 lines.
 */
export default function NotesAppWorkspace({
  inspectorAllowed,
  splitAllowed,
  editorPad,
  tabs,
  setTabs,
  activeLeftTabId,
  setActiveLeftTabId,
  activeRightTabId,
  setActiveRightTabId,
  isSplitActive,
  setIsSplitActive,
  saveStatus,
  tagInput,
  setTagInput,
  backlinksMap,
  semanticTopology,
  semanticMapState,
  onResyncTopology,
  topologyResyncing,
  notesDir,
  files,
  subFolderFiles,
  openNote,
  closeTab,
  closeAllTabs,
  saveNote,
  handleTabCheckboxClick,
  handleTabLinkClick,
  setSelectedPath,
  showPrompt,
  explorer
}: NotesAppWorkspaceProps) {

  const { t } = useI18n();
  const notify = useNotify();

  /*
   * A split the window cannot hold is not drawn — but `isSplitActive` is NOT
   * cleared. Clearing it would answer a transient width by deleting what the
   * human asked for; leaving it means widening the window brings their second
   * pane straight back.
   */
  const effectiveSplit = isSplitActive && splitAllowed;

  const getActiveNoteTab = (): NoteTab | undefined => {
    const leftTab = tabs.find(t => t.id === activeLeftTabId);
    if (leftTab && leftTab.type === 'note') return leftTab;
    const rightTab = tabs.find(t => t.id === activeRightTabId);
    if (rightTab && rightTab.type === 'note') return rightTab;
    return tabs.find(t => t.type === 'note');
  };

  const getSemanticResonanceForTab = (tab: NoteTab) =>
    resonanceFor(semanticTopology as ResonanceTopology, tab.path ?? '');

  const renderNoteTab = (tab: NoteTab, pane: 'left' | 'right') => noteTabEditor(tab, pane, {
    backlinksMap, getSemanticResonanceForTab, saveStatus, tagInput, setTabs, setTagInput, saveNote, handleTabCheckboxClick,
    handleTabLinkClick, showPrompt, semanticMapState, effectiveSplit, splitAllowed, isSplitActive, setIsSplitActive,
    setActiveRightTabId, openNote, inspectorAllowed, editorPad, closeTab, explorer, notesDir,
  });

  // STABLE identities for the special views. The kanban reloads its cards when
  // `files`/`readNoteContent` change — inline versions of these gave it a new
  // identity on EVERY parent render, so an open board re-read the whole corpus
  // each time anything else re-rendered (typing in a note next to it included).
  const allNoteFiles = useMemo(
    () => [...files, ...Object.values(subFolderFiles).flat()],
    [files, subFolderFiles],
  );
  const readNoteContent = useCallback(async (path: string) => {
    const res = await window.mnemo.dialog.readFile(path);
    return res.success ? res.content || '' : '';
  }, []);

  const renderTabContent = (tab: NoteTab, pane: 'left' | 'right') => {
    if (tab.type === 'note') return renderNoteTab(tab, pane);

    if (tab.type === 'kanban') {
      return (
        <NoteKanbanView
          files={allNoteFiles}
          openNote={(path) => openNote(path, pane)}
          selectedPath={pane === 'left' ? activeLeftTabId : activeRightTabId}
          readNoteContent={readNoteContent}
          semanticTopology={semanticTopology}
          saveNoteSpine={async (path, spine, content) => {
            // The board's snapshot can be stale (the note may have been edited
            // since the cards loaded): rewrite from the CURRENT file, and only
            // fall back to the snapshot when the fresh read itself fails.
            const freshRead = await window.mnemo.dialog.readFile(path);
            const current = freshRead.success && typeof freshRead.content === 'string'
              ? freshRead.content
              : content;
            const parsed = parseFrontmatter(current);
            const frontmatter = buildNoteFrontmatter(parsed.title || path.split('/').pop()?.replace('.md', '') || 'Note', spine, parsed.tags, parsed.extra);
            const fullContent = frontmatter + parsed.markdown;
            const res = await window.mnemo.dialog.writeFile(path, fullContent);
            if (!res.success) notify('error', t('notes.classificationFailed', { error: res.error ?? '' }));
            setTabs(prev => prev.map(t => t.id === path ? { ...t, spine: spine.toUpperCase(), isDirty: false } : t));
          }}
        />
      );
    }
    if (tab.type === 'mindmap') {
      const activeNote = getActiveNoteTab();
      return (
        <NoteMindmapView
          semanticTopology={semanticTopology}
          backlinksMap={backlinksMap}
          allFiles={allNoteFiles}
          activeNotePath={activeNote?.path ?? null}
          mapLoading={semanticMapState === 'loading'}
          openNote={(path) => openNote(path, pane)}
        />
      );
    }
    if (tab.type === 'neuralmap') {
      return (
        <NoteNeuralMapView
          semanticTopology={semanticTopology}
          mapLoading={semanticMapState === 'loading'}
          onResync={onResyncTopology}
          resyncing={topologyResyncing}
          openNote={(path) => openNote(path, pane)}
        />
      );
    }
    return null;
  };

  const renderTabHeaderBtn = (tab: NoteTab, isActive: boolean, onClick: () => void) => {
    const isNote = tab.type === 'note';
    return (
      <div key={tab.id} onClick={onClick} className={`tab-btn ${isActive ? 'active' : ''}`}>
        {isNote ? (
          <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: getSpineColor(tab.spine || 'IDEATIONAL') }} />
        ) : (
          <span style={{ color: 'var(--text-muted)', display: 'flex', alignItems: 'center' }}>
            {tab.type === 'kanban' && <Layers size={11} />}
            {tab.type === 'mindmap' && <Compass size={11} />}
            {tab.type === 'neuralmap' && <Orbit size={11} />}
          </span>
        )}
        <span style={{ maxWidth: '100px', overflow: 'hidden', textOverflow: 'ellipsis' }}>{tab.title}</span>
        {tab.isDirty && <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--synapse-pink, #ff007f)' }} />}
        <button onClick={(e) => closeTab(tab.id, e)} className="tab-close-btn" style={tabCloseBtnStyle}>✕</button>
      </div>
    );
  };

  const renderPane = (pane: 'left' | 'right', activeTabId: string | null, setActiveTabId: React.Dispatch<React.SetStateAction<string | null>>) => {
    const activeTab = tabs.find(t => t.id === activeTabId);
    return (
      <div style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        borderRight: pane === 'left' && effectiveSplit ? '1px solid var(--border-subtle)' : 'none',
        overflow: 'hidden'
      }}>
        <div style={tabRowStyle}>
          {/* 🪤 `minWidth: 0`: a flex item's automatic minimum is its CONTENT, so
              without this a row of tabs refuses to shrink and pushes the close
              and split buttons out through the right edge of the window. */}
          <div className="custom-scroll" style={{ display: 'flex', flex: 1, minWidth: 0, overflowX: 'auto', gap: '4px', height: '100%', alignItems: 'center' }}>
            {tabs.map((tab) => renderTabHeaderBtn(tab, tab.id === activeTabId, () => {
              setActiveTabId(tab.id);
              if (tab.type === 'note') setSelectedPath(tab.id);
            }))}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
            {pane === 'left' && tabs.length > 0 && (
              <button
                onClick={closeAllTabs}
                title={t('notes.closeAllTooltip')}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  padding: '4px 6px',
                  borderRadius: '4px',
                  fontSize: '11px',
                  transition: 'color 120ms'
                }}
                onMouseEnter={(e) => e.currentTarget.style.color = 'var(--text-primary)'}
                onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-muted)'}
              >
                {t('notes.closeAll')}
              </button>
            )}
            {pane === 'left' && activeLeftTabId && splitAllowed && (
              <button
                onClick={() => {
                  if (isSplitActive) {
                    setIsSplitActive(false);
                    setActiveRightTabId(null);
                  } else {
                    setIsSplitActive(true);
                  }
                }}
                title={isSplitActive ? t('notes.closeSplit') : t('notes.splitView')}
                style={{
                  background: isSplitActive ? 'var(--nav-btn-active)' : 'transparent',
                  border: 'none',
                  color: isSplitActive ? 'var(--text-primary)' : 'var(--text-muted)',
                  cursor: 'pointer',
                  padding: '4px 6px',
                  borderRadius: '4px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  fontSize: '11px'
                }}
              >
                <Columns size={12} />
              </button>
            )}
            {pane === 'right' && (
              <button
                onClick={() => {
                  setIsSplitActive(false);
                  setActiveRightTabId(null);
                }}
                title={t('notes.closeSplit')}
                style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '4px' }}
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>

        {activeTab ? (
          <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>{renderTabContent(activeTab, pane)}</div>
        ) : (
          <div style={emptyStateStyle}>
            <div className="premium-spinner" style={{ width: 42, height: 42, opacity: 0.15, marginBottom: '16px' }} />
            <span style={{ fontSize: '14px', color: 'var(--text-secondary)' }}>{t('notes.emptyWorkspace')}</span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div style={{ flex: 1, display: 'flex', background: 'transparent', overflow: 'hidden' }}>
      {renderPane('left', activeLeftTabId, setActiveLeftTabId)}
      {effectiveSplit && renderPane('right', activeRightTabId, setActiveRightTabId)}
    </div>
  );
}
