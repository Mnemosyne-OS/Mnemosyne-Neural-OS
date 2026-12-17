// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React from 'react';
import {
  ChevronRight, ChevronDown,
  RefreshCw, Link2, Folder, X
} from 'lucide-react';
import NotesRibbon from './NotesRibbon';
import NotesSidebarHeader from './NotesSidebarHeader';
import TreeItemRow from './TreeItemRow';
import { NoteFile, NoteTab } from './NotesAppTypes';
import { useI18n } from '../../../i18n/useI18n';
import { useNotesVaultBindings } from './NotesVaultBindingContext';
import { pickLinkedRoots, type LinkedRoot } from './NotesAppUtils';
import { vaultsReceivingNotes } from './vaultPickerModel';
import type { HighlightColor } from './noteHighlights';
import { useNotify } from './useNotesNotices';
import { RIBBON_W } from './notesLayout';
import { DOCWATCH_COALESCE_MS } from './useNotesExplorer';
import { needsVaultQuestion } from './noteVaultModel';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { ErrorBoundary } from '../../ui/ErrorBoundary';

// Only drawn when "+" lands in a folder no vault watches — kept out of the
// Notes chunk's first paint.
const NewNoteVaultDialog = lazyWithRetry(() => import('./NewNoteVaultDialog'), { name: 'NewNoteVaultDialog' });

/**
 * Sidebar component containing ribbon controls and the collapsible folder hierarchy explorer.
 */
export interface NotesAppSidebarProps {
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (c: boolean) => void;
  /** The width to DRAW at — already capped for the window (notesLayout). */
  sidebarWidth: number;
  /**
   * The tree floats over the editor instead of taking a column of its own.
   *
   * For a window too narrow to hold both: the alternative was to force the tree
   * closed, which turns the ribbon's chevron into a control that opens nothing.
   */
  sidebarOverlay: boolean;
  onResizeDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onResizeMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onResizeUp: () => void;
  notesDir: string | null;
  refreshDir: (path: string, isSubFolder?: boolean) => Promise<void>;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  searchMode: 'title' | 'full';
  /** Highlight colours the tree is filtered on (empty = no colour filter). */
  highlightFilter: HighlightColor[];
  setHighlightFilter: (colors: HighlightColor[]) => void;
  setSearchMode: (m: 'title' | 'full') => void;
  files: NoteFile[];
  selectedPath: string | null;
  expandedFolders: Set<string>;
  /** [FOLLOW-ACTIVE] Whether the tree follows the note being read. */
  followActive: boolean;
  toggleFollowActive: () => void;
  subFolderFiles: Record<string, NoteFile[]>;
  handleFolderClick: (path: string, e?: React.MouseEvent) => void;
  handleFileClick: (path: string, e?: React.MouseEvent) => void;
  createNewNote: (parentFolder?: string) => void;
  createNewFolder: (parentFolder?: string) => void;
  deleteNote: (path: string) => void;
  handleDeleteFolder: (path: string) => void;
  handleDragStart: (e: React.DragEvent, path: string) => void;
  handleDragOver: (e: React.DragEvent, file: NoteFile) => void;
  handleDragLeave: () => void;
  handleDrop: (e: React.DragEvent, file: NoteFile) => void;
  renamingPath: string | null;
  setRenamingPath: (path: string | null) => void;
  handleRenameConfirm: (file: NoteFile, newName: string) => void;
  multiSelectedPaths: Set<string>;
  handleToggleMultiSelect: (path: string, checked: boolean) => void;
  dragOverReorder: { path: string; position: 'before' | 'after' | 'inside' } | null;
  loading: boolean;
  openSpecialTab: (type: 'kanban' | 'mindmap' | 'neuralmap') => void;
  handleImportFolder: () => void;
  leftTab?: NoteTab;
  fileContents?: Record<string, string>;
  rightTab?: NoteTab;
  dragOverRoot: boolean;
  handleDragOverRoot: (e: React.DragEvent) => void;
  handleDropRoot: (e: React.DragEvent) => void;
  setDragOverRoot: (over: boolean) => void;
  /** Last top-level listing failure — shown as a banner (refresh must never fail silently). */
  explorerError?: string | null;
  /** Deindex-list entries currently hiding files from the tree. */
  deindexedCount?: number;
  /** Clears the deindex list so hidden files reappear. */
  restoreDeindexed?: () => void;
  /** Walks a folder and everything under it into the tree (bounded). */
  crawlFolderDeep: (rootPath: string) => Promise<void>;
  /** Folders whose crawl hit its budget — their tree is incomplete. */
  crawlTruncated?: string[];
}

/**
 * Renders the Obsidian-style sidebar explorer panel and commands ribbon.
 *
 * @param props - Sidebar props
 */

export default function NotesAppSidebar({
  sidebarCollapsed, setSidebarCollapsed, sidebarWidth, sidebarOverlay,
  onResizeDown, onResizeMove, onResizeUp, notesDir, refreshDir,
  searchQuery, setSearchQuery, searchMode, setSearchMode,
  highlightFilter, setHighlightFilter, files, selectedPath, expandedFolders,
  followActive, toggleFollowActive, subFolderFiles,
  handleFolderClick, handleFileClick, createNewNote, createNewFolder, deleteNote, handleDeleteFolder,
  handleDragStart, handleDragOver, handleDragLeave, handleDrop,
  renamingPath, setRenamingPath, handleRenameConfirm, multiSelectedPaths, handleToggleMultiSelect,
  dragOverReorder, loading, openSpecialTab, handleImportFolder, leftTab, rightTab,
  dragOverRoot, handleDragOverRoot, handleDropRoot, setDragOverRoot,
  fileContents, explorerError, deindexedCount = 0, restoreDeindexed,
  crawlFolderDeep, crawlTruncated = [],
}: NotesAppSidebarProps) {

  const { t } = useI18n();
  const notify = useNotify();


  // ── Linked folders — user-chosen ONLY ───────────────────────────────────────
  // This is a notes app, not a repo browser: the section shows exclusively the
  // folders the user linked FROM here (NOTES_LINK_MARKER on the target), stays
  // hidden when there are none, and its root rows are minimal (open/unlink —
  // no rename/delete affordances on external folders).
  const {
    bindings, vaultList, loading: vaultsLoading, error: vaultScanError,
    bindFolder, unbindFolder, available: bindingsAvailable, targets,
  } = useNotesVaultBindings();

  /*
   * "+" asks WHICH VAULT when the folder it would write into enters none.
   *
   * 🚨 A note created there never entered memory, and nothing said so. A
   * folder that already feeds a vault has answered the question — asking again
   * on every "+" would be noise, so the note is created at once there.
   *
   * 🎭 While the roster is unread (loading, failed, no provider) nothing is
   * known, and the note is created as before: the inspector's vault line says
   * what happened to it once the scan lands. Never a question built on a
   * measurement nobody took.
   */
  const [askVaultFor, setAskVaultFor] = React.useState<{ folder: string | undefined } | null>(null);
  const createNoteAskingVault = React.useCallback(function createNoteAskingVaultImpl(parentFolder?: string) {
    const known = bindingsAvailable && !vaultsLoading && !vaultScanError && vaultList.length > 0;
    if (needsVaultQuestion(parentFolder || notesDir, { known, targets })) {
      setAskVaultFor({ folder: parentFolder });
      return;
    }
    createNewNote(parentFolder);
  }, [notesDir, bindingsAvailable, vaultsLoading, vaultScanError, vaultList.length, targets, createNewNote]);

  /*
   * Which vaults already receive notes from here — the list both pickers open
   * on, so twenty-five vaults are not twenty-five rows to read every time.
   *
   * 🎭 `null` while the scan is running, NEVER the empty set the context holds
   * until it finishes: an empty measure means "no vault receives notes" and
   * would hide every vault on the strength of a measurement nobody took.
   */
  const receivingNotes = React.useMemo(
    () => vaultsReceivingNotes(vaultsLoading ? null : bindings),
    [vaultsLoading, bindings],
  );
  const linkedRoots = React.useMemo<LinkedRoot[]>(
    () => pickLinkedRoots(bindings, notesDir),
    [bindings, notesDir],
  );

  // The colour filter is noise until something is marked — and five colours in a
  // row next to a search field read as a highlighter, which is what made it look
  // like the wrong feature. It appears the moment the workspace has a highlight.
  const anyHighlightLoaded = React.useMemo(
    () => Object.values(fileContents ?? {}).some(c => /==[^=\n]+==|class="hl-/.test(c)),
    [fileContents],
  );

  // One declaration, the whole tree: walk each linked root the way the notes dir
  // is walked, so every markdown file under it is listed — and its content
  // preloaded for search — without linking each sub-folder by hand.
  React.useEffect(function crawlLinkedRoots() {
    let cancelled = false;
    (async () => {
      for (const root of linkedRoots) {
        if (cancelled) return;
        await crawlFolderDeep(root.file.path);
      }
    })();
    return () => { cancelled = true; };
  }, [linkedRoots, crawlFolderDeep]);

  // Live sync for linked roots: the main explorer only auto-refreshes paths
  // under the notes dir, so DocWatch events for linked folders refresh their
  // parent listing here (lazy — only folders the user expanded re-render).
  //
  // ⚡ Coalesced, like the main explorer's own listener (2026-09-06). DocWatch
  // does not send one event, it sends WAVES: an ingest of a few hundred files
  // under a linked folder fired one `readDir` IPC per file, nearly all of them
  // for the SAME handful of directories, on a main process already busy
  // embedding. The touched directories are gathered and re-listed once per
  // window instead — the only listener on this rail that had been left
  // uncoalesced.
  React.useEffect(function watchLinkedRoots() {
    if (linkedRoots.length === 0) return;
    const rootPaths = linkedRoots.map(r => r.file.path.toLowerCase());
    const pending = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | null = null;

    const flush = (): void => {
      timer = null;
      const dirs = [...pending];
      pending.clear();
      for (const dir of dirs) refreshDir(dir, true);
    };

    const stop = window.mnemo.docwatch.onEvent((evt: { filePath?: string }) => {
      if (!evt.filePath) return;
      const fwd = evt.filePath.replace(/\\/g, '/');
      const norm = fwd.toLowerCase();
      if (!rootPaths.some(r => norm === r || norm.startsWith(`${r}/`))) return;
      const lastSlash = fwd.lastIndexOf('/');
      if (lastSlash <= 0) return;
      pending.add(fwd.substring(0, lastSlash));
      if (!timer) timer = setTimeout(flush, DOCWATCH_COALESCE_MS);
    });
    return () => {
      stop?.();
      if (timer) clearTimeout(timer);
    };
  }, [linkedRoots, refreshDir]);

  // Link-an-external-folder flow: 🔗 in the header → pick folder → pick vault.
  const [showLinkPicker, setShowLinkPicker] = React.useState(false);
  const [pendingLinkPath, setPendingLinkPath] = React.useState<string | null>(null);
  const [linking, setLinking] = React.useState(false);

  const handlePickLinkFolder = React.useCallback(async () => {
    const picked = await window.mnemo.dialog.selectFolder();
    if (!picked) return;
    setPendingLinkPath(picked.replace(/\\/g, '/'));
    setShowLinkPicker(true);
  }, []);

  const handleLinkToVault = React.useCallback(async function handleLinkToVaultImpl(vault: { id: string; name: string; absolutePath: string; color?: string }) {
    if (!pendingLinkPath) return;
    setLinking(true);
    try {
      const res = await bindFolder(pendingLinkPath, vault);
      if (!res.ok) {
        notify('error', t('notes.bindFailed').replace('{error}', res.error ?? ''));
      } else if (res.warning) {
        notify('error', t('notes.bindSavedNotLive').replace('{error}', res.warning));
      }
    } finally {
      setLinking(false);
      setShowLinkPicker(false);
      setPendingLinkPath(null);
    }
  }, [pendingLinkPath, bindFolder, t, notify]);

  // Visible feedback while the ↻ button re-scans the notes tree (the scan can take
  // a moment and otherwise looked like nothing happened).
  const [refreshing, setRefreshing] = React.useState(false);
  // Persistent proof the refresh ran (the spinner alone is easy to miss and the
  // tree often legitimately doesn't change).
  const [lastRefreshAt, setLastRefreshAt] = React.useState<string | null>(null);
  const handleRefresh = React.useCallback(async function handleRefreshImpl() {
    if (!notesDir || refreshing) return;
    setRefreshing(true);
    // Re-scan + a min-visible duration so the spin is actually perceptible (the
    // top-level read can be near-instant); the deep sub-folder crawl finishes just
    // after and new nested files appear on their own.
    try {
      await Promise.all([refreshDir(notesDir), new Promise(r => setTimeout(r, 600))]);
      setLastRefreshAt(new Date().toLocaleTimeString());
    } finally {
      setRefreshing(false);
    }
  }, [notesDir, refreshing, refreshDir]);

  const scrollIntervalRef = React.useRef<NodeJS.Timeout | null>(null);
  const watchdogRef = React.useRef<NodeJS.Timeout | null>(null);
  const lastDragOverTimeRef = React.useRef<number>(0);
  const scrollSpeedRef = React.useRef<number>(0);

  const startWatchdog = () => {
    if (watchdogRef.current) return;
    watchdogRef.current = setInterval(() => {
      if (Date.now() - lastDragOverTimeRef.current > 150) {
        scrollSpeedRef.current = 0;
        if (scrollIntervalRef.current) {
          clearInterval(scrollIntervalRef.current);
          scrollIntervalRef.current = null;
        }
        if (watchdogRef.current) {
          clearInterval(watchdogRef.current);
          watchdogRef.current = null;
        }
      }
    }, 100);
  };

  const treeContainerRef = React.useRef<HTMLDivElement>(null);

  const handleDragOverPanel = (e: React.DragEvent<HTMLDivElement>) => {
    lastDragOverTimeRef.current = Date.now();
    startWatchdog();

    const container = treeContainerRef.current;
    if (!container) return;

    const rect = container.getBoundingClientRect();
    const relativeY = e.clientY - rect.top;
    const threshold = 40;
    const speed = 10;

    if (relativeY < threshold) {
      const intensity = Math.min(1, Math.max(0, (threshold - relativeY) / threshold));
      scrollSpeedRef.current = -Math.max(2, Math.round(speed * intensity * 1.5));
    } else if (relativeY > rect.height - threshold) {
      const intensity = Math.min(1, Math.max(0, (relativeY - (rect.height - threshold)) / threshold));
      scrollSpeedRef.current = Math.max(2, Math.round(speed * intensity * 1.5));
    } else {
      scrollSpeedRef.current = 0;
      if (scrollIntervalRef.current) {
        clearInterval(scrollIntervalRef.current);
        scrollIntervalRef.current = null;
      }
      return;
    }

    if (!scrollIntervalRef.current && scrollSpeedRef.current !== 0) {
      scrollIntervalRef.current = setInterval(() => {
        if (treeContainerRef.current && scrollSpeedRef.current !== 0) {
          treeContainerRef.current.scrollTop += scrollSpeedRef.current;
        }
      }, 16);
    }
  };

  const handleDragLeavePanel = () => {
    scrollSpeedRef.current = 0;
    if (scrollIntervalRef.current) {
      clearInterval(scrollIntervalRef.current);
      scrollIntervalRef.current = null;
    }
  };

  const handleDropPanel = () => {
    scrollSpeedRef.current = 0;
    if (scrollIntervalRef.current) {
      clearInterval(scrollIntervalRef.current);
      scrollIntervalRef.current = null;
    }
    if (watchdogRef.current) {
      clearInterval(watchdogRef.current);
      watchdogRef.current = null;
    }
  };

  const handleDragOverContainer = (e: React.DragEvent<HTMLDivElement>) => {
    handleDragOverRoot(e);
  };

  const handleDragLeaveContainer = () => {
    setDragOverRoot(false);
  };

  const handleDropContainer = (e: React.DragEvent) => {
    handleDropRoot(e);
  };

  React.useEffect(function stopScrollTimers() {
    return () => {
      if (scrollIntervalRef.current) clearInterval(scrollIntervalRef.current);
      if (watchdogRef.current) clearInterval(watchdogRef.current);
    };
  }, []);
  
  const actionBtnStyle: React.CSSProperties = {
    background: 'transparent',
    border: 'none',
    cursor: 'pointer',
    color: 'var(--text-muted)',
    padding: '4px',
    borderRadius: '4px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    transition: 'color 120ms'
  };

  const searchFieldStyle: React.CSSProperties = {
    width: '100%',
    padding: '6px 8px 6px 28px',
    borderRadius: '6px',
    background: 'var(--bg-void)',
    border: '1px solid var(--border-subtle)',
    color: 'var(--text-primary)',
    fontSize: '12px',
    outline: 'none',
    boxSizing: 'border-box'
  };

  const isSpecialActive = (type: 'kanban' | 'mindmap' | 'neuralmap') => {
    return leftTab?.type === type || rightTab?.type === type;
  };

  const getSelectedFolder = () => {
    if (!selectedPath) return undefined;
    const isDir = expandedFolders.has(selectedPath) || 
      files.find(f => f.path === selectedPath)?.isDirectory || 
      Object.values(subFolderFiles).flat().find(f => f.path === selectedPath)?.isDirectory;
    
    return isDir ? selectedPath : selectedPath.substring(0, selectedPath.lastIndexOf('/'));
  };

  return (
    <>
      {/* 1. Left Vertical Ribbon (Obsidian style) */}
      <NotesRibbon
        sidebarCollapsed={sidebarCollapsed}
        setSidebarCollapsed={setSidebarCollapsed}
        getSelectedFolder={getSelectedFolder}
        createNewNote={createNoteAskingVault}
        createNewFolder={createNewFolder}
        handleImportFolder={handleImportFolder}
        openSpecialTab={openSpecialTab}
        isSpecialActive={isSpecialActive}
        t={t}
      />

      {/* 2. Left Sidebar (Collapsible File tree) */}
      {!sidebarCollapsed && (
        <div 
          data-notes-tree=""
          onDragOver={handleDragOverPanel}
          onDragLeave={handleDragLeavePanel}
          onDrop={handleDropPanel}
          style={{
            width: `${sidebarWidth}px`,
            borderRight: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            background: 'var(--bg-panel)',
            flexShrink: 0,
            // Over the editor when there is no room for a column of its own.
            // Anchored past the ribbon so the chevron that opened it stays
            // reachable — you must be able to close what you just opened.
            // Only then does it get a blur: as a column, a backdrop-filter
            // nested in the window's own one samples the window's dark ground
            // alone, so under Glass the pane turned grey while the editor
            // beside it kept the wallpaper's colour.
            ...(sidebarOverlay
              ? {
                  position: 'absolute' as const,
                  backdropFilter: 'blur(10px)',
                  left: RIBBON_W, top: 0, bottom: 0, zIndex: 8,
                  boxShadow: 'var(--shadow-widget, 0 8px 30px rgba(0,0,0,0.45))',
                }
              : { position: 'relative' as const }),
          }}
        >
          {/* Drag handle — widen the tree until the names read in full. */}
          <div
            onPointerDown={onResizeDown}
            onPointerMove={onResizeMove}
            onPointerUp={onResizeUp}
            className="notes-resize-handle"
            style={{
              position: 'absolute', top: 0, right: '-3px', width: '6px', height: '100%',
              cursor: 'col-resize', zIndex: 6, touchAction: 'none',
            }}
          />
          <NotesSidebarHeader
            followActive={followActive}
            toggleFollowActive={toggleFollowActive}
            refreshing={refreshing}
            handleRefresh={handleRefresh}
            lastRefreshAt={lastRefreshAt ?? ''}
            deindexedCount={deindexedCount}
            handleLinkToVault={handleLinkToVault}
            handlePickLinkFolder={handlePickLinkFolder}
            setPendingLinkPath={setPendingLinkPath}
            setShowLinkPicker={setShowLinkPicker}
            restoreDeindexed={restoreDeindexed}
            vaultList={vaultList}
            receivingNotes={receivingNotes}
            vaultsLoading={vaultsLoading}
            vaultScanError={vaultScanError}
            showLinkPicker={showLinkPicker}
            pendingLinkPath={pendingLinkPath}
            linking={linking}
            explorerError={explorerError}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            searchMode={searchMode}
            setSearchMode={setSearchMode}
            highlightFilter={highlightFilter}
            setHighlightFilter={setHighlightFilter}
            colorFilterAvailable={anyHighlightLoaded}
            actionBtnStyle={actionBtnStyle}
            searchFieldStyle={searchFieldStyle}
            t={t}
          />

          {/* A crawl that stopped at its budget says so, and says what still
              works — lazy expansion keeps listing beyond it. A tree quietly
              missing half its files would be worse than the old behaviour. */}
          {crawlTruncated.length > 0 && (
            <div style={{
              margin: '0 8px 6px', padding: '5px 8px', borderRadius: '6px',
              fontSize: '10px', lineHeight: 1.45, color: 'var(--text-muted)',
              background: 'var(--bg-void)', border: '1px solid var(--border-subtle)',
            }}>
              {t('notes.crawlPartial', {
                folders: crawlTruncated.map(p => p.split('/').pop() ?? p).join(', '),
              })}
            </div>
          )}

          {/* Folder Tree List */}
          <div 
            ref={treeContainerRef}
            onDragOver={handleDragOverContainer}
            onDragLeave={handleDragLeaveContainer}
            onDrop={handleDropContainer}
            style={{ 
              flex: 1, 
              overflowY: 'auto', 
              padding: '8px',
              border: dragOverRoot ? '2px dashed var(--accent-info-text, #007a8c)' : '2px dashed transparent',
              borderRadius: '6px',
              transition: 'all 150ms ease'
            }}
          >
            {loading ? (
              <div style={{ display: 'flex', justifyContent: 'center', padding: '20px' }}>
                <RefreshCw size={16} className="spin-animation" style={{ color: 'var(--text-muted)' }} />
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                {(files || []).filter(Boolean).map(file => (
                    <TreeItemRow
                      key={file.path}
                      file={file}
                      selectedPath={selectedPath}
                      expandedFolders={expandedFolders}
                      subFolderFiles={subFolderFiles}
                      onFolderClick={handleFolderClick}
                      onFileClick={handleFileClick}
                      onCreateNote={createNoteAskingVault}
                      onCreateFolder={createNewFolder}
                      onDeleteFile={deleteNote}
                      onDeleteFolder={handleDeleteFolder}
                      onDragStart={handleDragStart}
                      onDragOver={handleDragOver}
                      onDragLeave={handleDragLeave}
                      onDrop={handleDrop}
                      renamingPath={renamingPath}
                      setRenamingPath={setRenamingPath}
                      onRenameConfirm={handleRenameConfirm}
                      multiSelectedPaths={multiSelectedPaths}
                      onToggleMultiSelect={handleToggleMultiSelect}
                      dragOverReorder={dragOverReorder}
                      searchQuery={searchQuery}
                      fileContents={fileContents}
                      searchMode={searchMode}
                      highlightFilter={highlightFilter}
                    />
                  ))}

                {/* Linked folders — only the ones the user linked from here (🔗).
                    Rendered INSIDE the tree as normal-looking folder rows with a
                    small link marker + vault chip (user feedback: a separate
                    section read as duplication; one tree, one mental model). */}
                {linkedRoots.map(({ file: root, vaultName, color }) => {
                      const isOpen = expandedFolders.has(root.path);
                      return (
                        <div key={`linked:${root.path}`} style={{ display: 'flex', flexDirection: 'column' }}>
                          <div
                            onClick={e => handleFolderClick(root.path, e)}
                            title={`${root.path} — ${vaultName}`}
                            onMouseEnter={e => { e.currentTarget.style.background = 'var(--bg-surface-hover, rgba(255,255,255,0.06))'; }}
                            onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}
                            style={{
                              display: 'flex', alignItems: 'center', gap: '6px',
                              padding: '4px 6px', borderRadius: '5px', cursor: 'pointer',
                              color: 'var(--text-secondary)', fontSize: '12px',
                              transition: 'background 120ms',
                            }}
                          >
                            {isOpen ? <ChevronDown size={12} style={{ flexShrink: 0 }} /> : <ChevronRight size={12} style={{ flexShrink: 0 }} />}
                            <Folder size={12} style={{ color: color || 'var(--text-muted)', flexShrink: 0 }} />
                            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {root.name}
                            </span>
                            {/* Link marker + vault chip: the only things telling this row
                                apart from a local folder (and disambiguating name clashes). */}
                            <Link2 size={9} style={{ color: color || 'var(--synapse-cyan, #00f0ff)', flexShrink: 0 }} />
                            <span style={{ fontSize: '9px', color: 'var(--text-muted)', flexShrink: 0 }}>{vaultName}</span>
                            <button
                              onClick={async e => {
                                e.stopPropagation();
                                if (!(await unbindFolder(root.path))) notify('error', t('notes.unbindFailed'));
                              }}
                              title={t('notes.unbindFromVault')}
                              style={{
                                background: 'transparent', border: 'none', cursor: 'pointer',
                                color: 'var(--text-muted)', padding: '2px', borderRadius: '3px',
                              }}
                            >
                              <X size={10} />
                            </button>
                          </div>
                          {isOpen && (
                            <div style={{ paddingLeft: '14px' }}>
                              {(subFolderFiles[root.path] || []).map(child => (
                                <TreeItemRow
                                  key={child.path}
                                  file={child}
                                  selectedPath={selectedPath}
                                  expandedFolders={expandedFolders}
                                  subFolderFiles={subFolderFiles}
                                  onFolderClick={handleFolderClick}
                                  onFileClick={handleFileClick}
                                  onCreateNote={createNoteAskingVault}
                                  onCreateFolder={createNewFolder}
                                  onDeleteFile={deleteNote}
                                  onDeleteFolder={handleDeleteFolder}
                                  onDragStart={handleDragStart}
                                  onDragOver={handleDragOver}
                                  onDragLeave={handleDragLeave}
                                  onDrop={handleDrop}
                                  renamingPath={renamingPath}
                                  setRenamingPath={setRenamingPath}
                                  onRenameConfirm={handleRenameConfirm}
                                  multiSelectedPaths={multiSelectedPaths}
                                  onToggleMultiSelect={handleToggleMultiSelect}
                                  dragOverReorder={dragOverReorder}
                                  searchQuery={searchQuery}
                                  fileContents={fileContents}
                                  searchMode={searchMode}
                                  highlightFilter={highlightFilter}
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
              </div>
            )}
          </div>
        </div>
      )}

      {askVaultFor && (
        <React.Suspense fallback={null}>
          <ErrorBoundary fallbackLabel="NewNoteVaultDialog" surface="notes:NewNoteVaultDialog">
            <NewNoteVaultDialog
              notesDir={notesDir}
              originalFolder={askVaultFor.folder}
              onCreate={folder => {
                setAskVaultFor(null);
                createNewNote(folder);
              }}
              onCancel={() => setAskVaultFor(null)}
            />
          </ErrorBoundary>
        </React.Suspense>
      )}
    </>
  );
}
