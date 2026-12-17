// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { NoteFile, NoteTab, PromptField, PromptState } from './notes/NotesAppTypes';
import { useNotesGraphData } from './notes/useNotesGraphData';
import { buildNoteFrontmatter, noteFileNameFromTitle, parseFrontmatter } from './notes/NotesAppUtils';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { useNotesExplorer } from './notes/useNotesExplorer';
import { NOTE_DELETED_EVENT } from './notes/useNotesOperations';
import { useNotesNotices, NotesNoticeProvider } from './notes/useNotesNotices';
import NotesNoticeBar from './notes/NotesNoticeBar';
import type { HighlightColor } from './notes/noteHighlights';
import { useNotesDragAndDrop } from './notes/useNotesDragAndDrop';
import NotesAppSidebar from './notes/NotesAppSidebar';
import PromptModal from './notes/PromptModal';
import NotesAppWorkspace from './notes/NotesAppWorkspace';
import { NotesVaultBindingProvider } from './notes/NotesVaultBindingContext';
import { useNoteTabLifecycle } from './notes/useNoteTabLifecycle';
import NotesFar from './notes/NotesFar';
import { openNoteTabs, recentNotes, startOfLocalDay, workspaceLabel, writingPulse } from './notes/notesFarModel';
import {
  announceNoteRenamed, DETACHED_NOTES_EVENT, detachedNotePaths, detachedWidgetFor,
  requestDetachNote,
} from './notes/detachedNotes';
import { layoutForWidth } from './notes/notesLayout';
import { useSidebarWidth } from './notes/useSidebarWidth';
import { useFarView } from '../../hooks/useFarView';
import { requestWidgetFocus } from '../canvas/canvasPan';
import { useI18n } from '../../i18n/useI18n';
import { NOTE_TARGET_EVENT, OPEN_NOTE_EVENT, registerNotesApp, takePendingNote, planNoteOpen } from '../../lib/noteDeepLink';

interface NotesAppContentProps {
  isStandalone?: boolean;
  /**
   * The window's id, as the canvas knows it — what the distance layout needs to
   * ask whether THIS window is the one being looked at, and what it names when
   * asking the camera to come.
   *
   * Absent for the standalone host (a plain OS window, no board, no camera):
   * there is no distance to be at, so the far layout never shows.
   */
  widgetId?: string;
}

/**
 * Main Sovereign Notes component. Replicates the workspace behaviors of Obsidian Desktop.
 * Organizes notes in tab stacks across split panels, linked dynamically to Graph, Mindmap and AI.
 * 
 * @param props - Component options
 */
export default function NotesAppContent({ isStandalone: _isStandalone = false, widgetId }: NotesAppContentProps) {
  const { t } = useI18n();
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMode, setSearchMode] = useState<'title' | 'full'>('full');
  /** Colours the tree is filtered on — "show me what I marked green". */
  const [highlightFilter, setHighlightFilter] = useState<HighlightColor[]>([]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // ── What gives way when the window is narrowed (notes/notesLayout) ────────
  /*
   * The X axis used to have three blocks that could not shrink — the ribbon,
   * the tree and the inspector — against one that took the rest. At the
   * widget's own minimum width they asked for 568px of a 400px window, so the
   * writing column went negative and the editor's toolbar was pushed out past
   * the right edge with its buttons cut in half (field call 2026-08-30).
   *
   * The width is measured here because this is the only box that knows how much
   * room there is in total. Layout px, not screen px: the canvas scales the
   * plane with a CSS transform, which does not change what the layout engine
   * sees — so this measures the window's own width whatever the zoom, which is
   * exactly the question being asked.
   */
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [appWidth, setAppWidth] = useState(0);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    /*
     * 🪤 A zero is not a measurement, it is the absence of one — and this box
     * really does report 0 while the window is showing its distance layout
     * (the near view is `display: none` behind it). Forgetting the last real
     * width there would unfold the full layout for a frame on the way back.
     */
    const read = () => setAppWidth(prev => (el.clientWidth > 0 ? el.clientWidth : prev));
    const ro = new ResizeObserver(read);
    ro.observe(el);
    read();
    return () => ro.disconnect();
  }, []);

  // The width the human dragged the tree to — a preference the layout may cap
  // or float, and never writes back to.
  const sidebar = useSidebarWidth();
  const layout = useMemo(
    () => layoutForWidth({
      width: appWidth,
      preferredSidebar: sidebar.width,
      wantsSidebar: !sidebarCollapsed,
    }),
    [appWidth, sidebar.width, sidebarCollapsed],
  );
  const treeIsOverlay = layout.sidebarMode === 'overlay';

  /*
   * A drawer closes once you have picked something out of it — otherwise the
   * tree stays over the note it just opened.
   *
   * 🚨 A flag of its own, and NOT `sidebarCollapsed`. Reusing that would answer
   * "you are in a narrow window" by recording "the human closed the tree", and
   * the tree would then still be closed after the window is widened again. It
   * is cleared the moment the layout stops being a drawer, so the wide window
   * is never affected by what happened in the narrow one.
   *
   * 🪤 It is applied at RENDER, never fed back into `layoutForWidth` — a flag
   * that changed the mode that clears the flag is a loop.
   */
  const [drawerDismissed, setDrawerDismissed] = useState(false);
  useEffect(() => {
    if (!treeIsOverlay) setDrawerDismissed(false);
  }, [treeIsOverlay]);

  const treeHidden = sidebarCollapsed || (treeIsOverlay && drawerDismissed);
  /** One toggle for both shapes, so the ribbon's chevron always does something. */
  const setTreeHidden = useCallback(function setTreeHiddenImpl(hidden: boolean) {
    if (!hidden) { setSidebarCollapsed(false); setDrawerDismissed(false); return; }
    // In a drawer, closing is a dismissal; in a column, it is the preference.
    if (treeIsOverlay) setDrawerDismissed(true);
    else setSidebarCollapsed(true);
  }, [treeIsOverlay]);


  // Tabs workspace state (empty until the user opens a note or a special view)
  const [tabs, setTabs] = useState<NoteTab[]>([]);

  // Pane Active states (Left and Right Split Pane)
  const [activeLeftTabId, setActiveLeftTabId] = useState<string | null>(null);
  const [activeRightTabId, setActiveRightTabId] = useState<string | null>(null);
  const [isSplitActive, setIsSplitActive] = useState(false);

  // Sharing states for editor/saving HUD
  const [isEditing, setIsEditing] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [tagInput, setTagInput] = useState('');

  // Backlinks & Semantic Resonance state

  // Multi-selection state
  const [multiSelectedPaths, setMultiSelectedPaths] = useState<Set<string>>(new Set());

  // Renaming and Prompt state
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [modalPrompt, setModalPrompt] = useState<PromptState | null>(null);

  const showConfirm = useCallback((
    title: string,
    description: string,
    isDeleteConfirmation?: boolean,
    itemName?: string
  ): Promise<{ confirmed: boolean; deleteFromDisk: boolean }> => {
    return new Promise((resolve) => {
      setModalPrompt({
        title,
        description,
        isDeleteConfirmation,
        itemName,
        fields: [],
        resolve: (values) => {
          setModalPrompt(null);
          resolve({ confirmed: true, deleteFromDisk: !!values.deleteFromDisk });
        },
        reject: () => {
          setModalPrompt(null);
          resolve({ confirmed: false, deleteFromDisk: false });
        }
      });
    });
  }, []);

  // Hook explorer for file tree state and directory scanner
  // What the app says when something fails: a corner notice, not a modal that
  // stops everything (useNotesNotices).
  const { notices, notify, dismiss: dismissNotice } = useNotesNotices();

  const explorer = useNotesExplorer(
    useCallback((path: string) => {
      openNote(path, 'left');
    }, [tabs]), // eslint-disable-line react-hooks/exhaustive-deps
    notify,
    showConfirm
  );

  const { files, subFolderFiles, notesDir } = explorer;

  // Custom hook for drag and drop operations
  const dnd = useNotesDragAndDrop({
    notesDir,
    t,
    notify,
    files,
    subFolderFiles,
    refreshDir: explorer.refreshDir,
    setTabs,
    activeLeftTabId,
    setActiveLeftTabId,
    activeRightTabId,
    setActiveRightTabId,
    multiSelectedPaths,
    setMultiSelectedPaths,
  });

  // Semantic topology + backlinks (see useNotesGraphData). The topology is
  // scoped by PATH to the notes root — declared, never guessed. Folders linked
  // from the explorer live in the binding context BELOW this component; wiring
  // their paths up here would add them to the sky too (known follow-up).
  const { backlinksMap, semanticTopology, semanticMapState, loadSemanticTopology, resyncTopology, resyncing, scanAllBacklinks } = useNotesGraphData(notesDir);

  // [FOLLOW-ACTIVE] The tree follows the note being read: ancestors expanded,
  // row highlighted and scrolled into view. Opt-out lives in the explorer
  // header and survives restarts.
  const [followActive, setFollowActive] = useState<boolean>(() => {
    try { return localStorage.getItem('mnemo:notes_follow_active') !== 'off'; } catch { return true; }
  });
  const toggleFollowActive = useCallback(function toggleFollowActiveImpl() {
    setFollowActive(prev => {
      try {
        localStorage.setItem('mnemo:notes_follow_active', prev ? 'off' : 'on');
      } catch (err) {
        console.warn('[NotesApp] Could not persist follow-active preference:', err);
      }
      return !prev;
    });
  }, []);

  const activeLeft = tabs.find(tab => tab.id === activeLeftTabId);
  const activeRight = tabs.find(tab => tab.id === activeRightTabId);
  const activeNotePath = (activeLeft?.type === 'note' ? activeLeft.path : undefined)
    ?? (activeRight?.type === 'note' ? activeRight.path : undefined) ?? null;
  const { revealPath } = explorer;

  useEffect(function followActiveNote() {
    if (!followActive || !activeNotePath) return;
    revealPath(activeNotePath);
    setSelectedPath(activeNotePath);
    // The lazy sub-listings need a tick to render before the row exists.
    const timer = setTimeout(() => {
      try {
        document.querySelector(`[data-note-path="${CSS.escape(activeNotePath)}"]`)
          ?.scrollIntoView({ block: 'nearest' });
      } catch (err) {
        console.warn('[NotesApp] Could not scroll the tree to the active note:', err);
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [followActive, activeNotePath, revealPath]);

  /**
   * The tabs as they are RIGHT NOW, for the deep-link listener above.
   * Subscribing on `tabs` would re-register that listener on every keystroke
   * that marks a tab dirty; reading a stale array would detach a file that is
   * open here, which is the double-editor hazard itself.
   */
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;

  const openNote = useCallback(async function openNoteImpl(filePath: string, pane: 'left' | 'right' = 'left') {
    try {
      /*
       * 🚨 The note may have been pulled out into a window of its own. Opening
       * a tab on it would put a SECOND autosaving editor over the same file,
       * and the one that saved last would overwrite the other's paragraph with
       * no merge and no warning. The request is answered by flying to the
       * window that holds it — which is where the note actually is.
       */
      const heldBy = detachedWidgetFor(filePath);
      if (heldBy) {
        requestWidgetFocus(heldBy);
        setSelectedPath(filePath);
        // Said out loud: from the tree, the click looks like it did nothing —
        // the camera leaves for a window somewhere else on the board, and
        // without a sentence that reads as the app misbehaving.
        notify('info', t('notes.detached.alreadyOut'));
        return;
      }

      const existingTab = tabs.find(t => t.id === filePath);
      if (existingTab) {
        if (pane === 'left') setActiveLeftTabId(filePath);
        else setActiveRightTabId(filePath);
        setSelectedPath(filePath);
        return;
      }

      // A resonance neighbour can be a document the editor cannot honestly
      // edit (pdf, docx, xlsx… — DocWatch ingests them too). Those open with
      // the OS default application instead of failing on the read guard.
      if (!/\.(md|mdx|txt|rst|adoc)$/i.test(filePath)) {
        const ext = await window.mnemo.dialog.openFileExternal(filePath);
        if (ext.success) notify('info', t('notes.openedExternally'));
        else notify('error', t('notes.openExternalFailed', { error: ext.error ?? '' }));
        return;
      }

      const res = await window.mnemo.dialog.readFile(filePath);
      if (res.success && res.content !== undefined) {
        const parsed = parseFrontmatter(res.content);
        const title = parsed.title || filePath.split('/').pop()?.replace('.md', '') || 'Note';
        
        const newTab: NoteTab = {
          id: filePath,
          type: 'note',
          title,
          path: filePath,
          spine: parsed.spine,
          tags: parsed.tags,
          frontmatterExtra: parsed.extra,
          markdown: parsed.markdown,
          isDirty: false
        };

        setTabs(prev => [...prev, newTab]);
        if (pane === 'left') setActiveLeftTabId(filePath);
        else setActiveRightTabId(filePath);
        setSelectedPath(filePath);
      } else {
        // A note that cannot be read (moved, renamed, on a disconnected drive)
        // used to open nothing at all: the click looked like a dead click.
        console.error(`[NotesApp] Could not read ${filePath}:`, res.error);
        notify('error', t('notes.openFailed', { error: res.error ?? '' }));
      }
    } catch (err) {
      console.error(`[NotesApp] Error opening note ${filePath}:`, err);
      notify('error', t('notes.openFailed', { error: String(err) }));
    }
  }, [tabs, t, notify]);

  // Set by the pending-note effect below so the landing effect can yield.
  const pendingNoteRef = useRef(false);

  // Rebuild the backlinks when the notes themselves change — the listing OR
  // the contents the explorer's crawl has read. The crawl is where the content
  // comes from, so passing it here is the difference between one pass over the
  // tree and two; and reacting to it is what makes the map reflect a note that
  // was just re-read, which the listing alone did not.
  useEffect(() => {
    const allNotes = [...files, ...Object.values(subFolderFiles).flat()];
    if (allNotes.length > 0) {
      scanAllBacklinks(allNotes, explorer.fileContents);
    }
  }, [files, subFolderFiles, explorer.fileContents, scanAllBacklinks]);

  // The topology loads once per set of roots (loadSemanticTopology changes
  // with them), NOT on every change of the file list: that fired four
  // rebuilds of the whole map at boot, under the cursor, for a view that was
  // not open. Between loads it is refreshed while the machine is idle and on
  // the resync button (useNotesGraphData).
  useEffect(() => {
    loadSemanticTopology();
  }, [loadSemanticTopology]);

  useEffect(function openQueuedNotes() {
    const PENDING_KEY = 'mnemo:pending-open-note';
    const openFromPath = (path?: string | null) => {
      if (!path) return;
      // The landing effect below yields to a queued note — this ref is how it
      // knows one was queued (effects run in declaration order).
      pendingNoteRef.current = true;
      try { sessionStorage.removeItem(PENDING_KEY); } catch { /* sessionStorage unavailable */ }
      openNote(path, 'left');
    };
    // Live: the Notes app was already open when the link was clicked.
    const handleOpenNote = (e: Event) => openFromPath((e as CustomEvent).detail?.path);
    window.addEventListener('mnemo:open-note', handleOpenNote);
    // Fresh mount: the click that opened this widget fired its event before we
    // could subscribe, so recover the target path it stashed (see MiniMarkdown).
    let pending: string | null = null;
    try { pending = sessionStorage.getItem(PENDING_KEY); } catch { /* sessionStorage unavailable */ }
    if (pending) openFromPath(pending);
    return () => window.removeEventListener('mnemo:open-note', handleOpenNote);
  }, [openNote]);

  // A note was rewritten on disk (e.g. chat auto-archiver "update"). Reload its
  // open tab — a disk write alone leaves the open editor showing stale content.
  useEffect(() => {
    const handler = async (e: Event) => {
      const path = (e as CustomEvent).detail?.path as string | undefined;
      if (!path) return;
      const res = await window.mnemo.dialog.readFile(path);
      if (res.success && res.content !== undefined) {
        const parsed = parseFrontmatter(res.content);
        setTabs(prev => prev.some(t => t.id === path)
          ? prev.map(t => t.id === path ? { ...t, markdown: parsed.markdown, tags: parsed.tags, spine: parsed.spine, frontmatterExtra: parsed.extra, isDirty: false } : t)
          : prev);
      }
    };
    window.addEventListener('mnemo:note-updated', handler);
    return () => window.removeEventListener('mnemo:note-updated', handler);
  }, []);

  /**
   * A note deleted from disk lets go of its editor.
   *
   * 🚨 The tab used to outlive the file, and the tab is what SAVES: one
   * keystroke after the delete and the autosave wrote the note back, so the
   * deletion was undone with no error and no sign — and DocWatch then ingested
   * the resurrected file. `closeTab` is not the answer either, because it
   * saves the tab before closing it, which is the same write.
   *
   * 🚨 The tabs are DROPPED, never saved. The file is gone; writing what an
   * editor still holds is the exact act the human just asked not to happen.
   * Unsaved seconds of typing go with it, which is what deleting a note means.
   *
   * A folder carries everything under it, so the match is by prefix — and by
   * `/`-terminated prefix, or deleting `notes/draft` would also claim
   * `notes/drafts-2024`.
   */
  useEffect(() => {
    const onDeleted = (e: Event) => {
      const gone = (e as CustomEvent).detail?.path as string | undefined;
      if (!gone) return;
      const claims = (p: string | undefined): boolean =>
        !!p && (p === gone || p.startsWith(gone + '/'));
      setTabs(prev => prev.filter(t => !claims(t.path ?? t.id)));
      setActiveLeftTabId(prev => (claims(prev ?? undefined) ? null : prev));
      setActiveRightTabId(prev => (claims(prev ?? undefined) ? null : prev));
      setSelectedPath(prev => (claims(prev ?? undefined) ? null : prev));
    };
    window.addEventListener(NOTE_DELETED_EVENT, onDeleted);
    return () => window.removeEventListener(NOTE_DELETED_EVENT, onDeleted);
  }, []);

  const showPrompt = (
    title: string,
    fields: PromptField[]
  ): Promise<Record<string, string> | null> => {
    return new Promise((resolve) => {
      setModalPrompt({
        title,
        fields,
        resolve: (values) => {
          setModalPrompt(null);
          resolve(values);
        },
        reject: () => {
          setModalPrompt(null);
          resolve(null);
        }
      });
    });
  };

  /**
   * A document another surface asked to open here (Ariadne's session drawer
   * today — `lib/noteDeepLink`).
   *
   * 🪤 Both orderings are covered by the same three lines: if this app was
   * already mounted the event brings the path, and if the request is what
   * mounted it, the path is waiting and the first pass takes it. `openNote`
   * does the rest — including the detached-window case and the read failure,
   * which it already reports.
   *
   * 🚨 Taken exactly once (`takePendingNote` clears it), so a remount does not
   * reopen a document nobody asked for a second time.
   */
  useEffect(() => {
    const consume = () => {
      const target = takePendingNote();
      if (!target) return;
      // The decision itself is pure and tested (`planNoteOpen`): the guard it
      // carries — a file already open as a TAB is revealed, never detached —
      // is the one that keeps a second autosaving editor off the file.
      const plan = planNoteOpen(target, tabsRef.current.map(tab => tab.id));
      // The second half of the journal line: if this never appears, the Notes
      // app never saw the request and the hop before it is the one to look at.
      window.mnemo?.logs?.note?.(`[note-open] notes app plan=${plan.kind} path=${target.path}`);
      if (plan.kind === 'tab') {
        // A detached request leaves this app behind; one of its own tabs brings it forward.
        if (target.detached) window.dispatchEvent(new CustomEvent(OPEN_NOTE_EVENT));
        void openNote(target.path, 'left');
        return;
      }
      requestDetachNote(target.path, plan.title);
    };
    // Registered in this same effect, not a hook of its own: the request
    // sender needs to know a Notes app holds tabs (lib/noteDeepLink).
    const leave = registerNotesApp();
    consume();
    window.addEventListener(NOTE_TARGET_EVENT, consume);
    return () => {
      leave();
      window.removeEventListener(NOTE_TARGET_EVENT, consume);
    };
  }, [openNote]);

  const handleItemClick = (path: string, e?: React.MouseEvent) => {
    if (!e) {
      setSelectedPath(path);
      setMultiSelectedPaths(new Set([path]));
      return;
    }
    const isCtrl = e.ctrlKey || e.metaKey;
    const isShift = e.shiftKey;

    if (isCtrl) {
      setMultiSelectedPaths(prev => {
        const next = new Set(prev);
        if (next.has(path)) next.delete(path);
        else next.add(path);
        return next;
      });
    } else if (isShift && selectedPath) {
      const visiblePaths: string[] = [];
      const walk = (list: NoteFile[]) => {
        for (const item of list) {
          visiblePaths.push(item.path);
          if (item.isDirectory && explorer.expandedFolders.has(item.path)) {
            walk(subFolderFiles[item.path] || []);
          }
        }
      };
      walk(files);

      const idxStart = visiblePaths.indexOf(selectedPath);
      const idxEnd = visiblePaths.indexOf(path);

      if (idxStart !== -1 && idxEnd !== -1) {
        const start = Math.min(idxStart, idxEnd);
        const end = Math.max(idxStart, idxEnd);
        const pathsToSelect = visiblePaths.slice(start, end + 1);
        setMultiSelectedPaths(prev => {
          const next = new Set(prev);
          pathsToSelect.forEach(p => next.add(p));
          return next;
        });
      } else {
        setSelectedPath(path);
        setMultiSelectedPaths(new Set([path]));
      }
    } else {
      setSelectedPath(path);
      setMultiSelectedPaths(new Set([path]));
    }
  };

  const handleFileClick = async (path: string, e?: React.MouseEvent) => {
    handleItemClick(path, e);
    // Picked out of the drawer: get out of the way of the note it just opened.
    if (treeIsOverlay) setDrawerDismissed(true);
    let targetPane: 'left' | 'right' = 'left';

    // While split, an empty right pane receives the next opened note (notes side by side).
    if (isSplitActive && !activeRightTabId) {
      targetPane = 'right';
    }
    await openNote(path, targetPane);
  };

  const handleFolderClick = (path: string, e?: React.MouseEvent) => {
    handleItemClick(path, e);
    if (!e || (!e.ctrlKey && !e.metaKey && !e.shiftKey)) {
      explorer.toggleFolder(path);
    }
  };

  const openSpecialTab = (type: 'kanban' | 'mindmap' | 'neuralmap', pane: 'left' | 'right' = 'left') => {
    const id = `special:${type}`;
    const titles = {
      kanban: t('notes.kanbanTab'),
      mindmap: t('notes.mindmapTab'),
      neuralmap: t('notes.neuralMapTab')
    };
    const title = titles[type];

    const existingTab = tabs.find(t => t.id === id);
    if (!existingTab) {
      const newTab: NoteTab = { id, type, title, isDirty: false };
      setTabs(prev => [...prev, newTab]);
    }

    if (pane === 'left') setActiveLeftTabId(id);
    else setActiveRightTabId(id);
  };

  // [LANDING] Opening the notes app lands on the neural map — a sky instead of
  // an empty workspace. Once per mount, and it yields to a queued note
  // (wiki-link / cross-widget open) and to any already-open tab.
  const didLandRef = useRef(false);
  useEffect(function landOnMap() {
    if (didLandRef.current) return;
    didLandRef.current = true;
    if (pendingNoteRef.current || tabs.length > 0) return;
    openSpecialTab('neuralmap');
    // Mount-only by design: re-opening the map after the user closes
    // everything would fight them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Closing a tab and saving a note are the same question asked twice — what
  // happens to unsaved text (notes/useNoteTabLifecycle).
  const { closeTab, closeAllTabs, saveNote } = useNoteTabLifecycle({
    tabs, setTabs, activeLeftTabId, setActiveLeftTabId, activeRightTabId,
    setActiveRightTabId, setSaveStatus, scanAllBacklinks,
    loadSemanticTopology, files, subFolderFiles, notesDir, setSelectedPath,
    setIsSplitActive, explorer, t,
  });

  const handleToggleMultiSelect = (path: string, checked: boolean) => {
    setMultiSelectedPaths(prev => {
      const next = new Set(prev);
      if (checked) next.add(path);
      else next.delete(path);
      return next;
    });
  };

  const handleTabCheckboxClick = (tabId: string, index: number, lineText: string, isChecked: boolean) => {
    const tab = tabs.find(t => t.id === tabId);
    if (!tab || !tab.markdown) return;
    const lines = tab.markdown.split('\n');
    let checklistIndex = 0;
    
    const updatedLines = lines.map(line => {
      const checkMatch = line.match(/^(\s*[-•*]\s+\[)([ xX])(\]\s+.+)$/);
      if (checkMatch) {
        if (checklistIndex === index) {
          checklistIndex++;
          const newCheck = isChecked ? ' ' : 'x';
          return `${checkMatch[1]}${newCheck}${checkMatch[3]}`;
        }
        checklistIndex++;
      }
      return line;
    });

    const newMarkdown = updatedLines.join('\n');
    setTabs(prev => prev.map(t => t.id === tabId ? { ...t, markdown: newMarkdown, isDirty: true } : t));
    saveNote(tabId, newMarkdown);
  };

  const handleTabLinkClick = async (noteName: string, pane: 'left' | 'right') => {
    if (!notesDir) return;
    const allFilesList: NoteFile[] = [...files, ...Object.values(subFolderFiles).flat()];
    const normalizedTarget = noteName.trim().toLowerCase();
    const found = allFilesList.find(f => !f.isDirectory && f.name.replace('.md', '').trim().toLowerCase() === normalizedTarget);
    
    if (found) {
      openNote(found.path, pane);
    } else {
      const confirmCreate = window.confirm(t('notes.createLinkConfirm').replace('{title}', noteName));
      if (confirmCreate) {
        const filePath = `${notesDir}/${noteName.trim()}.md`.replace(/\\/g, '/');
        const initialContent = `${buildNoteFrontmatter(noteName.trim(), '', [])}\n# ${noteName.trim()}\n\n${t('notes.newNoteDefaultContent')}`;
        const res = await window.mnemo.dialog.writeFile(filePath, initialContent);
        if (res.success) {
          await explorer.refreshDir(notesDir);
          await openNote(filePath, pane);
        } else {
          const msg = t('notes.createLinkError')
            .replace('{title}', noteName)
            .replace('{error}', res.error ?? 'Unknown error');
          console.error('[Notes] Failed to create note from wiki-link:', res.error);
          notify('error', msg);
        }
      }
    }
  };


  // ── The window, read from across the board (notes/NotesFar) ───────────────
  /*
   * The near view is HIDDEN rather than unmounted while the far layout shows.
   * Swapping it out — which is what the vault Pad does — would drop every open
   * tab and re-run the deep crawl of the whole tree each time the board pulls
   * away and comes back. A hidden subtree paints nothing and keeps its state.
   */
  const far = useFarView(widgetId) && !!widgetId;

  const farLabel = useMemo(
    () => workspaceLabel(tabs, activeLeftTabId, activeRightTabId),
    [tabs, activeLeftTabId, activeRightTabId],
  );
  const farOpenTabs = useMemo(() => openNoteTabs(tabs), [tabs]);
  /*
   * Notes that are open in a window of their OWN. The rail marks them like an
   * open tab, because they are open — and pressing one goes back to them. Read
   * from the registry on its event rather than polled: nothing else can change
   * it, and a poll would re-render the notes app on a timer.
   */
  const [detached, setDetached] = useState<ReadonlySet<string>>(() => detachedNotePaths());
  useEffect(() => {
    const sync = () => setDetached(detachedNotePaths());
    window.addEventListener(DETACHED_NOTES_EVENT, sync);
    sync();
    return () => window.removeEventListener(DETACHED_NOTES_EVENT, sync);
  }, []);
  /*
   * Computed only while the window is far away: it walks every listed file, and
   * the notes app re-renders on each keystroke of an open editor.
   */
  const farRecent = useMemo(
    () => far
      ? recentNotes(
          files,
          subFolderFiles,
          new Set([
            ...tabs.filter(tb => tb.type === 'note' && tb.path).map(tb => tb.path as string),
            ...detached,
          ]),
          explorer.fileContents,
          5,
        )
      : [],
    [far, files, subFolderFiles, tabs, detached, explorer.fileContents],
  );
  /*
   * Today's local midnight — the only thing the pulse reads out of `now`, and a
   * value that changes exactly once a day. A memo keyed on the file list alone
   * would keep drawing yesterday's bar as "today" for as long as the app stays
   * open and nothing is written. Cheap to read, and only read while far away.
   */
  const farDay = far ? startOfLocalDay(Date.now()) : 0;
  /*
   * 🎭 Null while the tree is still listing: a strip of zeros over a tree
   * nobody has walked is not "an empty vault", it is a measurement that was
   * never taken. Same walk as the rail above, so this stays one pass per
   * change rather than two.
   */
  const farPulse = useMemo(
    () => (far && !explorer.loading ? writingPulse(files, subFolderFiles, farDay) : null),
    [far, explorer.loading, files, subFolderFiles, farDay],
  );
  const comeCloser = useCallback(() => {
    if (widgetId) requestWidgetFocus(widgetId);
  }, [widgetId]);
  /*
   * The camera goes where the NOTE is. `openNote` already refuses to build a
   * second editor over a detached note and flies to the window holding it — so
   * asking for this window on top of that would fly straight back off it.
   */
  const openFromFar = useCallback((path: string) => {
    const heldBy = detachedWidgetFor(path);
    void openNote(path, 'left');
    if (!heldBy) comeCloser();
  }, [openNote, comeCloser]);
  const activateFromFar = useCallback((tabId: string) => {
    setActiveLeftTabId(tabId);
    setSelectedPath(tabId);
  }, []);

  const leftTab = tabs.find(t => t.id === activeLeftTabId);
  const rightTab = tabs.find(t => t.id === activeRightTabId);

  /**
   * Renames a file or folder on disk and makes everything that holds it follow.
   * The ONE copy: the tree's rename and the editor's title both come here.
   *
   * @param label - The tab label of the renamed item, when it is not the file
   *   name (the title as typed, before `noteFileNameFromTitle` cleaned it)
   */
  const renameAndFollow = async (file: NoteFile, newName: string, label = newName): Promise<void> => {
    const renamed = await explorer.handleRenameConfirm(file, newName);
    if (!renamed) return;
    const { oldPath, newPath } = renamed;
    /*
     * The moved thing itself, and — when it is a FOLDER — everything
     * under it. Same rule as a DRAG move (useNotesDragAndDrop's
     * `executeRenameOperation`), and the rename branch was the half
     * that never learned it:
     *
     * 🚨 renaming a folder only remapped the two ACTIVE tab ids. Every
     * open tab under that folder kept its old path, so the panel had an
     * active id pointing at a tab that no longer existed (a blank
     * editor), and each of those tabs went on autosaving to the old
     * location — one ghost file per open note, recreating the folder
     * that had just been renamed.
     *
     * 🚨 and the branch never announced. A note detached onto the board
     * is not a tab, so nothing below reaches it; `DetachedNoteContent`
     * already follows a folder PREFIX, it was simply never told.
     */
    const under = (id: string) => id === oldPath || id.startsWith(oldPath + '/');
    const remap = (id: string) => newPath + id.slice(oldPath.length);
    setTabs(prev => prev.map(t => {
      if (!under(t.id)) return t;
      return {
        ...t,
        id: remap(t.id),
        path: t.path && under(t.path) ? remap(t.path) : t.path,
        // Only the renamed item itself gets the new label; a note under
        // a renamed folder keeps its own name.
        ...(t.id === oldPath ? { title: label } : {}),
      };
    }));
    if (activeLeftTabId && under(activeLeftTabId)) setActiveLeftTabId(remap(activeLeftTabId));
    if (activeRightTabId && under(activeRightTabId)) setActiveRightTabId(remap(activeRightTabId));
    if (selectedPath && under(selectedPath)) setSelectedPath(remap(selectedPath));
    announceNoteRenamed(oldPath, newPath);
  };

  /**
   * The title written above the note names its file too. Without this the
   * tree went on showing the old name until the note was renamed a second
   * time, there.
   *
   * Called AFTER the note is written (the caller awaits the save): a write
   * still in flight to the old path would recreate the old file beside the
   * renamed one. A name another note already holds is refused BEFORE the
   * rename — `dialog:rename` replaces an existing file without a word.
   *
   * @param path - The note's current file
   * @param title - The title as typed
   */
  const renameToTitle = async (path: string, title: string): Promise<void> => {
    const leaf = noteFileNameFromTitle(title);
    if (!leaf) return;
    const slash = path.lastIndexOf('/');
    const fileName = path.slice(slash + 1);
    if (!/\.md$/i.test(fileName)) return;
    if (fileName.replace(/\.md$/i, '') === leaf) return;
    try {
      const listing = await withIpcTimeout(window.mnemo.dialog.readDir(path.slice(0, slash)), 'dialog.readDir');
      if (!listing.success) {
        notify('error', t('notes.renameFailed', { error: listing.error ?? '' }));
        return;
      }
      // Case-blind: Windows and macOS see `Idées.md` and `idées.md` as one file.
      const wanted = `${leaf}.md`.toLowerCase();
      const taken = (listing.files ?? []).some(f => f.name.toLowerCase() === wanted && f.path.replace(/\\/g, '/') !== path);
      if (taken) {
        notify('info', t('notes.titleNameTaken', { name: leaf }));
        return;
      }
      await renameAndFollow({ name: fileName, path, isDirectory: false }, leaf, title);
    } catch (err) {
      console.error('[NotesApp] Rename to title failed:', path, err);
      notify('error', t('notes.renameFailed', { error: String(err) }));
    }
  };

  return (
    <NotesNoticeProvider value={notify}>
    <NotesVaultBindingProvider>
    <>
    {/* The distance layout, over a body that stays mounted behind it — the
        shell's content box is `position: relative`, so `inset: 0` fills it. */}
    {far && (
      <div style={{ position: 'absolute', inset: 0, zIndex: 1, display: 'flex' }}>
        <NotesFar
          label={farLabel}
          openTabs={farOpenTabs}
          recent={farRecent}
          loading={explorer.loading}
          truncated={explorer.crawlTruncated.length > 0}
          pulse={farPulse}
          onOpen={openFromFar}
          onActivate={activateFromFar}
          onComeCloser={comeCloser}
          t={t}
        />
      </div>
    )}
    <div ref={rootRef} style={{
      display: far ? 'none' : 'flex',
      flex: 1,
      height: '100%',
      background: 'var(--bg-void)',
      color: 'var(--text-primary)',
      fontFamily: 'system-ui, -apple-system, sans-serif',
      overflow: 'hidden',
      // The notices are absolutely positioned inside this box.
      position: 'relative',
    }}>
      <style>{`
        .custom-scroll::-webkit-scrollbar { height: 3px; width: 3px; }
        .custom-scroll::-webkit-scrollbar-thumb { background: var(--scrollbar-thumb); border-radius: 4px; }
        .custom-scroll::-webkit-scrollbar-thumb:hover { background: var(--scrollbar-hover); }
        .ribbon-btn {
          width: 32px; height: 32px; border-radius: 6px; background: transparent; border: none;
          color: var(--text-secondary); cursor: pointer; display: flex; align-items: center;
          justify-content: center; transition: all 120ms;
        }
        .ribbon-btn:hover { background: var(--nav-btn-hover); color: var(--text-primary); }
        .ribbon-btn.active { background: var(--nav-btn-active); color: var(--text-primary); }
        /* Import: the one ribbon action a new user is looking for, and it used
           to be a grey glyph pinned at the bottom of the strip. */
        .ribbon-btn.accent {
          color: var(--accent-violet, #7c4dff);
          background: color-mix(in srgb, var(--accent-violet, #7c4dff) 12%, transparent);
          box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent-violet, #7c4dff) 35%, transparent);
        }
        .ribbon-btn.accent:hover {
          color: var(--accent-violet, #7c4dff);
          background: color-mix(in srgb, var(--accent-violet, #7c4dff) 22%, transparent);
        }
        /* Designed tooltips — data-tip on the chrome buttons. The native title
           bubble is tiny, slow and OS-grey; this one is ours: hairline panel,
           readable size, short delay. .tip-right for the vertical ribbon,
           .tip-bl for buttons hugging the window's right edge. */
        [data-tip] { position: relative; }
        [data-tip]::after {
          content: attr(data-tip);
          position: absolute;
          left: 50%; top: calc(100% + 8px);
          transform: translateX(-50%) translateY(-2px);
          background: var(--bg-menu, #1c1c22);
          color: var(--text-primary);
          border: 1px solid var(--border-subtle);
          border-radius: 6px;
          padding: 4px 9px;
          font-size: 11.5px;
          font-weight: 500;
          white-space: nowrap;
          pointer-events: none;
          opacity: 0;
          transition: opacity 120ms ease 260ms, transform 120ms ease 260ms;
          z-index: 3000;
          box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
        }
        [data-tip]:hover::after { opacity: 1; transform: translateX(-50%) translateY(0); }
        [data-tip].tip-right::after {
          left: calc(100% + 10px); top: 50%;
          transform: translateY(-50%) translateX(-2px);
        }
        [data-tip].tip-right:hover::after { opacity: 1; transform: translateY(-50%) translateX(0); }
        [data-tip].tip-bl::after {
          left: auto; right: 0;
          transform: translateY(-2px);
        }
        [data-tip].tip-bl:hover::after { opacity: 1; transform: translateY(0); }
        [data-tip].tip-top::after {
          top: auto; bottom: calc(100% + 8px);
          transform: translateX(-50%) translateY(2px);
        }
        [data-tip].tip-top:hover::after { opacity: 1; transform: translateX(-50%) translateY(0); }
        .notes-resize-handle:hover, .notes-resize-handle:active {
          background: color-mix(in srgb, var(--synapse-pink, #ff007f) 35%, transparent);
        }
        .tab-btn {
          display: flex; align-items: center; padding: 0 12px; background: transparent; border: 1px solid transparent;
          border-bottom: none; font-size: 12px; color: var(--text-muted); cursor: pointer; gap: 6px; height: 32px;
          box-sizing: border-box; transition: all 120ms; border-top-left-radius: 6px; border-top-right-radius: 6px;
          white-space: nowrap; position: relative; top: 3px;
        }
        .tab-btn:hover { color: var(--text-secondary); background: var(--bg-surface-hover); }
        .tab-btn.active { color: var(--text-primary); background: var(--bg-void); border-color: var(--border-subtle); font-weight: 500; }
      `}</style>

      <NotesAppSidebar 
        sidebarCollapsed={treeHidden}
        setSidebarCollapsed={setTreeHidden}
        sidebarWidth={layout.sidebarWidth}
        sidebarOverlay={treeIsOverlay}
        onResizeDown={sidebar.onResizeDown}
        onResizeMove={sidebar.onResizeMove}
        onResizeUp={sidebar.onResizeUp}
        notesDir={notesDir}
        refreshDir={explorer.refreshDir}
        crawlFolderDeep={explorer.crawlFolderDeep}
        crawlTruncated={explorer.crawlTruncated}
        explorerError={explorer.lastError}
        deindexedCount={explorer.deindexedCount}
        restoreDeindexed={explorer.restoreDeindexed}
        fileContents={explorer.fileContents}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        searchMode={searchMode}
        highlightFilter={highlightFilter}
        setHighlightFilter={setHighlightFilter}
        setSearchMode={setSearchMode}
        files={files}
        selectedPath={selectedPath}
        expandedFolders={explorer.expandedFolders}
        followActive={followActive}
        toggleFollowActive={toggleFollowActive}
        subFolderFiles={subFolderFiles}
        handleFolderClick={handleFolderClick}
        handleFileClick={handleFileClick}
        createNewNote={explorer.createNewNote}
        createNewFolder={explorer.createNewFolder}
        deleteNote={explorer.deleteNote}
        handleDeleteFolder={explorer.handleDeleteFolder}
        handleDragStart={dnd.handleDragStart}
        handleDragOver={dnd.handleDragOver}
        handleDragLeave={() => dnd.setDragOverReorder(null)}
        handleDrop={dnd.handleDrop}
        renamingPath={renamingPath}
        setRenamingPath={setRenamingPath}
        handleRenameConfirm={async (file, newName) => {
          await renameAndFollow(file, newName);
          setRenamingPath(null);
        }}
        multiSelectedPaths={multiSelectedPaths}
        handleToggleMultiSelect={handleToggleMultiSelect}
        dragOverReorder={dnd.dragOverReorder}
        loading={explorer.loading}
        openSpecialTab={openSpecialTab}
        handleImportFolder={explorer.handleImportFolder}
        leftTab={leftTab}
        rightTab={rightTab}
        dragOverRoot={dnd.dragOverRoot}
        handleDragOverRoot={dnd.handleDragOverRoot}
        handleDropRoot={dnd.handleDropRoot}
        setDragOverRoot={dnd.setDragOverRoot}
      />

      <NotesAppWorkspace 
        inspectorAllowed={layout.inspectorAllowed}
        splitAllowed={layout.splitAllowed}
        editorPad={layout.editorPad}
        tabs={tabs}
        setTabs={setTabs}
        activeLeftTabId={activeLeftTabId}
        setActiveLeftTabId={setActiveLeftTabId}
        activeRightTabId={activeRightTabId}
        setActiveRightTabId={setActiveRightTabId}
        isSplitActive={isSplitActive}
        setIsSplitActive={setIsSplitActive}
        isEditing={isEditing}
        setIsEditing={setIsEditing}
        saveStatus={saveStatus}
        tagInput={tagInput}
        setTagInput={setTagInput}
        backlinksMap={backlinksMap}
        semanticTopology={semanticTopology}
        semanticMapState={semanticMapState}
        onResyncTopology={resyncTopology}
        topologyResyncing={resyncing}
        notesDir={notesDir}
        files={files}
        subFolderFiles={subFolderFiles}
        openNote={openNote}
        closeTab={closeTab}
        closeAllTabs={closeAllTabs}
        saveNote={saveNote}
        handleTabCheckboxClick={handleTabCheckboxClick}
        handleTabLinkClick={handleTabLinkClick}
        setSelectedPath={setSelectedPath}
        showPrompt={showPrompt}
        explorer={{
          deleteNote: explorer.deleteNote,
          moveInto: dnd.moveInto,
          renameToTitle,
        }}
      />

      <NotesNoticeBar notices={notices} onDismiss={dismissNotice} t={t} />

      {modalPrompt && <PromptModal modalPrompt={modalPrompt} />}
    </div>
    </>
    </NotesVaultBindingProvider>
    </NotesNoticeProvider>
  );
}
