// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * noteSaveContent.test — a save writes what the editor holds, not what the app
 * remembers.
 *
 * The symptom was a mark that appeared and vanished a second later: the
 * autosave fired bare, saveNote fell back to the tab's copy of the note — one
 * debounce behind — wrote THAT to disk, and put it back into the tab. The
 * highlight was undone by its own save.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useNoteTabLifecycle } from './useNoteTabLifecycle';
import type { NoteTab } from './NotesAppTypes';

const PATH = 'C:/ws/notes/sub/a.md';
const STALE = 'the text without the mark';
const FRESH = 'the text with <mark class="hl-green">the mark</mark>';

const tab = (): NoteTab => ({
  id: PATH, path: PATH, title: 'A', type: 'note',
  markdown: STALE, spine: 'IDEATIONAL', tags: [], isDirty: true,
} as unknown as NoteTab);

function mountLifecycle(over: Partial<Parameters<typeof useNoteTabLifecycle>[0]> = {}) {
  const setTabs = vi.fn();
  const refreshDir = vi.fn();
  const params = {
    tabs: [tab()], setTabs,
    activeLeftTabId: PATH, setActiveLeftTabId: vi.fn(),
    activeRightTabId: null, setActiveRightTabId: vi.fn(),
    setSaveStatus: vi.fn(),
    scanAllBacklinks: vi.fn().mockResolvedValue(undefined),
    loadSemanticTopology: vi.fn(),
    files: [],
    subFolderFiles: {
      'C:/ws/notes': [], 'C:/ws/notes/sub': [], 'C:/ws/notes/other': [], 'D:/linked': [],
    },
    notesDir: 'C:/ws/notes',
    setSelectedPath: vi.fn(), setIsSplitActive: vi.fn(),
    explorer: { refreshDir, setFileContents: vi.fn() },
    t: (k: string) => k,
    ...over,
  } as Parameters<typeof useNoteTabLifecycle>[0];
  const { result } = renderHook(() => useNoteTabLifecycle(params));
  return { ...result.current, setTabs, refreshDir };
}

beforeEach(() => {
  vi.clearAllMocks();
  window.mnemo.dialog.writeFile = vi.fn().mockResolvedValue({ success: true });
});

describe('saveNote', () => {
  it('writes the content it was handed, not the tab it remembers', async () => {
    const { saveNote } = mountLifecycle();

    await saveNote(PATH, FRESH);

    const written = vi.mocked(window.mnemo.dialog.writeFile).mock.calls[0]?.[1] as string;
    expect(written).toContain(FRESH);
    expect(written).not.toContain(STALE);
  });

  it('puts that same content back into the tab', async () => {
    // The other half of the defect: the tab was rewritten with the stale copy,
    // which is what made the mark disappear on screen.
    const { saveNote, setTabs } = mountLifecycle();

    await saveNote(PATH, FRESH);

    const updater = vi.mocked(setTabs).mock.calls[0]?.[0] as (t: NoteTab[]) => NoteTab[];
    expect(updater([tab()])[0]?.markdown).toBe(FRESH);
  });

  it('still falls back to the tab when nothing is handed over', async () => {
    const { saveNote } = mountLifecycle();

    await saveNote(PATH);

    expect(vi.mocked(window.mnemo.dialog.writeFile).mock.calls[0]?.[1]).toContain(STALE);
  });

  it('re-lists the folder the note lives in, and only that one', async () => {
    // It used to re-list every folder the explorer had ever seen — hundreds of
    // them, each re-reading its notes — on every autosave.
    const { saveNote, refreshDir } = mountLifecycle();

    await saveNote(PATH, FRESH);

    expect(refreshDir).toHaveBeenCalledTimes(1);
    expect(refreshDir).toHaveBeenCalledWith('C:/ws/notes/sub', true);
  });
});

describe('a save reads the tab as it is NOW, not as its handler remembers it', () => {
  // Every panel around the editor saves on a short timer AFTER changing the
  // tab: add a tag → setTabs → `setTimeout(onSave, 50)`. The timer holds the
  // onSave of the render it was created in, whose saveNote closed over THAT
  // render's tabs — the ones without the tag. The save then wrote the old tags
  // to disk and put them back into the tab: the tag vanished 50 ms after it
  // was added, and so did a changed spine, and a translated title.
  // `setTabs` is a React state setter in the app — one stable identity across
  // renders — so both param sets share one mock, like the real thing.
  const params = (tabs: NoteTab[], setTabs = vi.fn()) => ({
    tabs, setTabs,
    activeLeftTabId: PATH, setActiveLeftTabId: vi.fn(),
    activeRightTabId: null, setActiveRightTabId: vi.fn(),
    setSaveStatus: vi.fn(),
    scanAllBacklinks: vi.fn().mockResolvedValue(undefined),
    loadSemanticTopology: vi.fn(),
    files: [], subFolderFiles: {}, notesDir: 'C:/ws/notes',
    setSelectedPath: vi.fn(), setIsSplitActive: vi.fn(),
    explorer: { refreshDir: vi.fn(), setFileContents: vi.fn() },
    t: (k: string) => k,
  }) as Parameters<typeof useNoteTabLifecycle>[0];

  it('writes the tag that was added after the handler was created', async () => {
    const { result, rerender } = renderHook(p => useNoteTabLifecycle(p), { initialProps: params([tab()]) });
    const staleSave = result.current.saveNote;          // what the 50 ms timer holds
    rerender(params([{ ...tab(), tags: ['fresh'] }]));  // addTag re-rendered the app

    await staleSave(PATH, 'body');

    const written = vi.mocked(window.mnemo.dialog.writeFile).mock.calls[0]?.[1] as string;
    expect(written).toContain('tags: [fresh]');
  });

  it('puts the CURRENT spine and title back into the tab, never the remembered ones', async () => {
    const setTabs = vi.fn();
    const { result, rerender } = renderHook(pp => useNoteTabLifecycle(pp), { initialProps: params([tab()], setTabs) });
    const staleSave = result.current.saveNote;
    rerender(params([{ ...tab(), spine: 'EPIPHANY', title: 'Renamed' }], setTabs));

    await staleSave(PATH, 'body');

    const updater = vi.mocked(setTabs).mock.calls[0]?.[0] as (t: NoteTab[]) => NoteTab[];
    const after = updater([{ ...tab(), spine: 'EPIPHANY', title: 'Renamed' }])[0];
    expect(after?.spine).toBe('EPIPHANY');
    expect(after?.title).toBe('Renamed');
  });

  it('closing from a stale handler saves the tab as it is now', async () => {
    const { result, rerender } = renderHook(p => useNoteTabLifecycle(p), { initialProps: params([tab()]) });
    const staleClose = result.current.closeTab;
    rerender(params([{ ...tab(), tags: ['fresh'] }]));

    await staleClose(PATH);

    const written = vi.mocked(window.mnemo.dialog.writeFile).mock.calls[0]?.[1] as string;
    expect(written).toContain('tags: [fresh]');
  });
});

describe('what a finished write is allowed to put back into the tab', () => {
  // The other side of the same race. `saveNote` reads the tab, AWAITS the
  // write, then writes its snapshot back and marks the tab clean. Anything the
  // human did during that await — a keystroke, a tag — is newer than what went
  // to disk: putting the snapshot back reverts it on screen, and `isDirty:
  // false` means nothing will ever save it. The previous fix (`tabsRef`)
  // closed the closure half; this is the await half.
  const laterTab = (over: Partial<NoteTab>): NoteTab[] => [{ ...tab(), ...over }];

  it('does not revert a keystroke that landed while the write was in flight', async () => {
    const { saveNote, setTabs } = mountLifecycle();

    await saveNote(PATH, FRESH);

    const updater = vi.mocked(setTabs).mock.calls[0]?.[0] as (t: NoteTab[]) => NoteTab[];
    // React hands the updater the state as it is NOW — one keystroke later.
    const after = updater(laterTab({ markdown: FRESH + ' and more' }))[0];
    expect(after?.markdown).toBe(FRESH + ' and more');
  });

  it('leaves such a tab DIRTY, so the newer text still reaches the disk', async () => {
    const { saveNote, setTabs } = mountLifecycle();

    await saveNote(PATH, FRESH);

    const updater = vi.mocked(setTabs).mock.calls[0]?.[0] as (t: NoteTab[]) => NoteTab[];
    const after = updater(laterTab({ markdown: FRESH + ' and more', isDirty: true }))[0];
    expect(after?.isDirty).toBe(true);
  });

  it('does not revert a tag added while the write was in flight', async () => {
    const { saveNote, setTabs } = mountLifecycle();

    await saveNote(PATH, FRESH);

    const updater = vi.mocked(setTabs).mock.calls[0]?.[0] as (t: NoteTab[]) => NoteTab[];
    const after = updater(laterTab({ tags: ['added-during-the-write'] }))[0];
    expect(after?.tags).toEqual(['added-during-the-write']);
  });

  it('still marks the tab clean when nothing moved under it', async () => {
    // The ordinary case, and the reason the assignment exists: every panel
    // saves with explicit content the tab has not seen yet.
    const { saveNote, setTabs } = mountLifecycle();

    await saveNote(PATH, FRESH);

    const updater = vi.mocked(setTabs).mock.calls[0]?.[0] as (t: NoteTab[]) => NoteTab[];
    const after = updater([tab()])[0];
    expect(after?.markdown).toBe(FRESH);
    expect(after?.isDirty).toBe(false);
  });

  it('reads tags by value, not by identity', async () => {
    // A fresh `[]` on every setTabs is not a change. Comparing references
    // would make every save look like a race and never mark anything clean.
    const { saveNote, setTabs } = mountLifecycle();

    await saveNote(PATH, FRESH);

    const updater = vi.mocked(setTabs).mock.calls[0]?.[0] as (t: NoteTab[]) => NoteTab[];
    const after = updater(laterTab({ tags: [] }))[0];
    expect(after?.isDirty).toBe(false);
  });
});

describe('a write that never comes back', () => {
  // Rule 9. `closeTab` AWAITS the save of a dirty tab, so an unbounded write
  // does not merely lose the save: the × stops working for the rest of the
  // session, and the toolbar sits on "saving" saying the note is being looked
  // after.
  it('gives up after the shared ceiling and says the save failed', async () => {
    vi.useFakeTimers();
    try {
      window.mnemo.dialog.writeFile = vi.fn().mockReturnValue(new Promise(() => { /* never settles */ }));
      const setSaveStatus = vi.fn();
      const { saveNote } = mountLifecycle({ setSaveStatus });

      const pending = saveNote(PATH, FRESH);
      await vi.advanceTimersByTimeAsync(16_000);
      await pending;

      expect(setSaveStatus.mock.calls.at(-1)?.[0]).toBe('error');
    } finally {
      vi.useRealTimers();
    }
  });

  it('lets a tab close instead of hanging on its save', async () => {
    vi.useFakeTimers();
    try {
      window.mnemo.dialog.writeFile = vi.fn().mockReturnValue(new Promise(() => { /* never settles */ }));
      const { closeTab, setTabs } = mountLifecycle();

      const pending = closeTab(PATH);
      await vi.advanceTimersByTimeAsync(16_000);
      await pending;

      expect(setTabs).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the save status on the toolbar', () => {
  // The lifecycle used to arm a bare `setTimeout(() => setSaveStatus(null), 2000)`
  // on every success. A save that failed 1.5 s after one that succeeded wrote
  // the error, and the earlier timer wiped it half a second later — the one
  // status that must wait to be read.
  it('a later error is never cleared by an earlier success', async () => {
    vi.useFakeTimers();
    try {
      const setSaveStatus = vi.fn();
      const { saveNote } = mountLifecycle({ setSaveStatus });
      await saveNote(PATH, 'ok');
      window.mnemo.dialog.writeFile = vi.fn().mockResolvedValue({ success: false, error: 'EACCES' });
      await vi.advanceTimersByTimeAsync(1500);
      await saveNote(PATH, 'fails');
      await vi.advanceTimersByTimeAsync(1000);   // the first save's clear would fire here

      const last = setSaveStatus.mock.calls.at(-1)?.[0];
      expect(last).toBe('error');
    } finally {
      vi.useRealTimers();
    }
  });

  it('"saved" clears itself, and only itself', async () => {
    vi.useFakeTimers();
    try {
      const setSaveStatus = vi.fn();
      const { saveNote } = mountLifecycle({ setSaveStatus });
      await saveNote(PATH, 'ok');
      expect(setSaveStatus.mock.calls.at(-1)?.[0]).toBe('saved');
      await vi.advanceTimersByTimeAsync(2100);
      expect(setSaveStatus.mock.calls.at(-1)?.[0]).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the editor hands its content over', () => {
  // Read as text: the wiring is one argument, and proving it in a render test
  // means standing up the whole notes app around a debounce.
  const src = readFileSync(resolve(__dirname, 'NoteEditor.tsx'), 'utf8');

  it('the autosave passes the text it is about to save', () => {
    expect(src).toContain('onSave(localMarkdown)');
  });

  it('a focus event is never mistaken for content', () => {
    // Handing the handler bare would give the FocusEvent to a save that takes
    // the content to write. (`saveNow` is the editor's own save — it defaults
    // to the live text; see noteEditFlow.test.)
    expect(src).toContain('void onTitleCommit(title, localMarkdown);');
    expect(src).toContain('else saveNow();');
    expect(src).not.toMatch(/^\s*onBlur=\{(onSave|saveNow)\}/m);
  });
});
