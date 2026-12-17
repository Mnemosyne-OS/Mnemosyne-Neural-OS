// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useNoteTabLifecycle — closing a tab and saving a note, which are the same
 * question asked twice: what happens to unsaved text.
 *
 * Closing SAVES first rather than prompting. A note is a file the human is
 * editing, not a form they submit; losing a paragraph to a misclicked × is the
 * kind of loss that makes people stop trusting an editor. Saving also refreshes
 * the backlink scan, because a link only exists once the text is on disk.
 */

import { useEffect, useRef } from 'react';
import type { NoteTab, NoteFile } from './NotesAppTypes';
import { buildNoteFrontmatter } from './NotesAppUtils';
import { withIpcTimeout } from '../../../lib/ipcTimeout';

/**
 * What the editor's toolbar says about the last save. A CODE, translated where
 * it is drawn (NoteEditorToolbar): the old free strings ('Saved', 'Save error')
 * were set here and rendered nowhere — the toolbar only knew 'Saving...',
 * which nothing ever set — so a failed write was logged and never shown.
 */
export type SaveStatus = 'saving' | 'saved' | 'error';

/** How long "saved" stays on the toolbar before it clears itself. */
export const SAVED_STATUS_MS = 2000;

/**
 * Two tag lists holding the same tags, in the same order.
 *
 * By VALUE and never by reference: the arrays are rebuilt on every `setTabs`,
 * so reference identity would call a tab "changed" every single time and turn
 * the guard below into a permanent no-op.
 */
function sameTags(a: string[] | undefined, b: string[] | undefined): boolean {
  const x = a ?? [];
  const y = b ?? [];
  return x.length === y.length && x.every((tag, i) => tag === y[i]);
}

export interface UseNoteTabLifecycleParams {
  tabs: NoteTab[];
  setTabs: React.Dispatch<React.SetStateAction<NoteTab[]>>;
  activeLeftTabId: string | null;
  setActiveLeftTabId: (id: string | null) => void;
  activeRightTabId: string | null;
  setActiveRightTabId: (id: string | null) => void;
  setSaveStatus: (v: SaveStatus | null) => void;
  /** Refreshed after a save — a link exists only once the text is on disk. */
  scanAllBacklinks: (allNotes: NoteFile[]) => Promise<void>;
  loadSemanticTopology: () => void;
  /** The explorer's current listing — a saved note may be new to it. */
  files: NoteFile[];
  subFolderFiles: Record<string, NoteFile[]>;
  notesDir: string | null;
  setSelectedPath: (p: string | null) => void;
  setIsSplitActive: (v: boolean) => void;
  explorer: {
    refreshDir: (dir: string, isSub?: boolean) => void;
    setFileContents: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  };
  /** Localisation — the title a note gets when it declares none. */
  t: (key: string, vars?: Record<string, string | number>) => string;
}

export function useNoteTabLifecycle(p: UseNoteTabLifecycleParams) {
  const {
    tabs, setTabs, activeLeftTabId, setActiveLeftTabId, activeRightTabId,
    setActiveRightTabId, setSaveStatus, scanAllBacklinks,
    loadSemanticTopology, files, subFolderFiles, notesDir, setSelectedPath,
    setIsSplitActive, explorer, t,
  } = p;

  /**
   * 🚨 The tabs as they are NOW, read at save time — never the `tabs` this
   * render's closure remembers.
   *
   * Every panel around the editor changes the tab and then saves on a short
   * timer (add a tag → setTabs → `setTimeout(onSave, 50)`; a spine change,
   * a translated title, the same). The timer holds the onSave of the render it
   * was created in, whose save closed over THAT render's tabs — the ones from
   * before the change. It wrote the old tags to disk and put them back into
   * the tab: the tag vanished 50 ms after it was added. Assigned during render,
   * so a handler created in an earlier render still reads the latest tabs.
   */
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;

  /**
   * The timer that clears "saved", held so the NEXT status cancels it.
   *
   * A save that succeeded at t=0 armed a 2 s clear; a save that FAILED at
   * t=1.5 wrote the error; the first timer then wiped that error at t=2 — the
   * one status that must not disappear on its own.
   */
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showStatus = (status: SaveStatus | null) => {
    if (savedTimerRef.current) {
      clearTimeout(savedTimerRef.current);
      savedTimerRef.current = null;
    }
    setSaveStatus(status);
    if (status === 'saved') {
      savedTimerRef.current = setTimeout(() => {
        savedTimerRef.current = null;
        setSaveStatus(null);
      }, SAVED_STATUS_MS);
    }
  };
  useEffect(() => () => {
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
  }, []);

  const closeTab = async (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    // Closing SAVES, it does not ask. The note has been written to disk every
    // second since the first keystroke, so "do you want to save?" was offering
    // a choice the app had already made — and answering NO discarded the last
    // edit while leaving every earlier one on disk. (The editor also flushes
    // what it holds as it unmounts, which is the second of typing this copy of
    // the tab has not seen yet.)
    const current = tabsRef.current;
    const tabToClose = current.find(t => t.id === id);
    if (tabToClose?.isDirty) await saveTabContent(tabToClose);

    const nextTabs = current.filter(t => t.id !== id);
    setTabs(nextTabs);

    const lastTab = nextTabs[nextTabs.length - 1];
    if (activeLeftTabId === id) {
      if (lastTab) {
        setActiveLeftTabId(lastTab.id);
      } else {
        setActiveLeftTabId(null);
        setSelectedPath(null);
      }
    }

    if (activeRightTabId === id) {
      if (lastTab) {
        setActiveRightTabId(lastTab.id);
      } else {
        setActiveRightTabId(null);
        setIsSplitActive(false);
      }
    }
  };

  const closeAllTabs = async () => {
    // Same rule as closeTab: save, do not ask.
    for (const tab of tabsRef.current.filter(t => t.isDirty)) {
      await saveTabContent(tab);
    }
    setTabs([]);
    setActiveLeftTabId(null);
    setActiveRightTabId(null);
    setSelectedPath(null);
    setIsSplitActive(false);
  };

  const saveTabContent = async (tab: NoteTab) => {
    if (tab.type !== 'note' || !tab.path) return;
    try {
      const frontmatter = buildNoteFrontmatter(tab.title, tab.spine, tab.tags || [], tab.frontmatterExtra);
      const fullContent = frontmatter + (tab.markdown || '');
      // 🚨 Bounded (rule 9), and here the ceiling is what makes the × work at
      // all: `closeTab` AWAITS this, and `closeAllTabs` awaits it once per
      // dirty tab. A write that never settles does not just lose a save — it
      // leaves the tab on screen with a × that does nothing, for ever.
      const res = await withIpcTimeout(
        window.mnemo.dialog.writeFile(tab.path, fullContent),
        'dialog.writeFile',
      );
      // A write that FAILS without throwing was indistinguishable from one that
      // worked — the note stayed on screen as if it had been saved.
      if (!res?.success) {
        console.error('[NotesApp] Save failed:', tab.path, res?.error);
        showStatus('error');
      }
    } catch (err) {
      console.error('[NotesApp] Failed to save tab content:', tab.path, err);
      showStatus('error');
    }
  };

  const saveNote = async (tabId: string, overrideContent?: string) => {
    const tab = tabsRef.current.find(t => t.id === tabId);
    if (!tab || tab.type !== 'note' || !tab.path) return;

    try {
      showStatus('saving');
      const markdownToSave = overrideContent !== undefined ? overrideContent : (tab.markdown || '');
      const spineToSave = tab.spine || '';
      const tagsToSave = tab.tags || [];
      const titleToSave = tab.title || t('notes.untitledNote');

      const frontmatter = buildNoteFrontmatter(titleToSave, spineToSave, tagsToSave, tab.frontmatterExtra);
      const fullContent = frontmatter + markdownToSave;
      // Bounded (rule 9): without a ceiling the toolbar sits on "saving" for
      // the rest of the session, which reads as "still working" and is the one
      // status the human uses to decide the note is safe.
      const res = await withIpcTimeout(
        window.mnemo.dialog.writeFile(tab.path, fullContent),
        'dialog.writeFile',
      );
      if (res.success) {
        showStatus('saved');

        explorer.setFileContents(prev => ({
          ...prev,
          [tab.path ?? '']: fullContent
        }));
        
        // 🚨 A write takes a snapshot of the tab, then awaits. Anything the
        // human did DURING that await — a keystroke, a tag, a spine — is newer
        // than what went to disk, and writing the snapshot back put the tab
        // into the state it was in before they did it AND marked it clean, so
        // nothing would ever save it. Same family as the 50 ms `setTimeout`
        // race the `tabsRef` above exists for, on the other side of the await.
        //
        // The comparison is against the snapshot this write was BUILT from,
        // never against what it wrote: every panel saves with explicit content
        // (`onSave(localMarkdown)`), which the tab legitimately has not seen
        // yet — and that case is exactly the one this assignment is here for.
        setTabs(prev => prev.map(t => {
          if (t.id !== tabId) return t;
          const moved = t.markdown !== tab.markdown
            || t.spine !== tab.spine
            || t.title !== tab.title
            || !sameTags(t.tags, tab.tags);
          // Something newer owns the tab; it stays dirty and saves itself.
          if (moved) return t;
          return {
            ...t,
            title: titleToSave,
            spine: spineToSave,
            tags: tagsToSave,
            markdown: markdownToSave,
            isDirty: false
          };
        }));

        // Only the folder the note lives in. This used to re-list the notes
        // dir AND every folder the explorer had ever listed — hundreds of them
        // since the tree is walked in full — each one re-reading every note it
        // holds, on every autosave, i.e. every second of typing.
        const parentDir = tab.path.replace(/\\/g, '/').replace(/\/[^/]+$/, '');
        if (parentDir) {
          explorer.refreshDir(parentDir, parentDir !== (notesDir ?? '').replace(/\\/g, '/'));
        }

        await loadSemanticTopology();
        const allNotes = [...files, ...Object.values(subFolderFiles).flat()];
        await scanAllBacklinks(allNotes);
      } else {
        // Same silence as above: no throw, no success, and the editor kept
        // saying "Saved" from the previous write.
        console.error('[NotesApp] Save failed:', tab.path, res.error);
        showStatus('error');
      }
    } catch (err) {
      console.error('[NotesApp] Save error:', err);
      showStatus('error');
    }
  };


  return { closeTab, closeAllTabs, saveTabContent, saveNote };
}
