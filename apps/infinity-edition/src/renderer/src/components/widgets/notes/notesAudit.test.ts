// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notesAudit.test — the failures the notes app used to keep to itself.
 *
 * A global pass over the app found the same shape four times: an operation that
 * cannot fail loudly, so it fails silently. A save whose write returned
 * `success: false` still read as saved; a note that could not be read opened
 * nothing at all; a move that was refused left the file where it was without a
 * word. And closing a tab could take the last second of typing with it.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useNoteTabLifecycle } from './useNoteTabLifecycle';
import type { NoteTab } from './NotesAppTypes';

const PATH = 'C:/ws/notes/a.md';
const read = (name: string) => readFileSync(resolve(__dirname, name), 'utf8');

const tab = (over: Partial<NoteTab> = {}): NoteTab => ({
  id: PATH, path: PATH, title: 'A', type: 'note',
  markdown: 'text', spine: 'IDEATIONAL', tags: [], isDirty: false, ...over,
} as unknown as NoteTab);

function mountLifecycle(tabs: NoteTab[]) {
  const setSaveStatus = vi.fn();
  const params = {
    tabs, setTabs: vi.fn(),
    activeLeftTabId: PATH, setActiveLeftTabId: vi.fn(),
    activeRightTabId: null, setActiveRightTabId: vi.fn(),
    setSaveStatus,
    scanAllBacklinks: vi.fn().mockResolvedValue(undefined),
    loadSemanticTopology: vi.fn(),
    files: [], subFolderFiles: {}, notesDir: 'C:/ws/notes',
    setSelectedPath: vi.fn(), setIsSplitActive: vi.fn(),
    explorer: { refreshDir: vi.fn(), setFileContents: vi.fn() },
    t: (k: string) => k,
  } as Parameters<typeof useNoteTabLifecycle>[0];
  const { result } = renderHook(() => useNoteTabLifecycle(params));
  return { ...result.current, setSaveStatus };
}

beforeEach(() => {
  vi.clearAllMocks();
  window.mnemo.dialog.writeFile = vi.fn().mockResolvedValue({ success: true });
});

describe('a write that fails without throwing', () => {
  it('says so instead of leaving "Saved" on screen', async () => {
    window.mnemo.dialog.writeFile = vi.fn().mockResolvedValue({ success: false, error: 'EACCES' });
    const { saveNote, setSaveStatus } = mountLifecycle([tab()]);

    await saveNote(PATH, 'new text');

    // A CODE the toolbar draws — see NoteEditorToolbar.test for the drawing.
    // The old free strings were set here and rendered nowhere.
    expect(setSaveStatus).toHaveBeenCalledWith('error');
    expect(setSaveStatus).not.toHaveBeenCalledWith('saved');
  });

  it('says so on the close path too', async () => {
    window.mnemo.dialog.writeFile = vi.fn().mockResolvedValue({ success: false, error: 'EACCES' });
    const { closeTab, setSaveStatus } = mountLifecycle([tab({ isDirty: true })]);

    await closeTab(PATH);

    expect(setSaveStatus).toHaveBeenCalledWith('error');
  });
});

describe('closing a tab', () => {
  it('saves it rather than asking', async () => {
    // The app writes the note to disk every second; "do you want to save?" was
    // offering a choice it had already made — and NO threw away the last edit
    // while every earlier one stayed on disk.
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { closeTab } = mountLifecycle([tab({ isDirty: true })]);

    await closeTab(PATH);

    expect(confirm).not.toHaveBeenCalled();
    expect(window.mnemo.dialog.writeFile).toHaveBeenCalled();
    confirm.mockRestore();
  });

  it('saves every dirty tab when closing them all', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const other = tab({ id: 'C:/ws/notes/b.md', path: 'C:/ws/notes/b.md', isDirty: true });
    const { closeAllTabs } = mountLifecycle([tab({ isDirty: true }), other]);

    await closeAllTabs();

    expect(confirm).not.toHaveBeenCalled();
    expect(window.mnemo.dialog.writeFile).toHaveBeenCalledTimes(2);
    confirm.mockRestore();
  });
});

describe('the editor hands over what it holds before it disappears', () => {
  const src = read('NoteEditor.tsx');

  it('saves its pending edit on unmount', () => {
    // Typing is local for up to a second: closing the tab inside that second
    // lost it, and the tab was not even marked dirty yet.
    expect(src).toContain('if (dirty) onSaveRef.current(md);');
  });
});

describe('operations that could only fail in the console', () => {
  it('opening a note that cannot be read says so', () => {
    const src = read('../NotesAppContent.tsx');
    expect(src).toContain("t('notes.openFailed'");
  });

  it('a refused move says so, and does not pretend it happened', () => {
    const src = read('useNotesDragAndDrop.ts');
    expect(src).toContain("t('notes.moveFailed'");
    expect(src).toContain('console.error');
  });

  it('a move re-lists what changed, not every folder ever seen', () => {
    const src = read('useNotesDragAndDrop.ts');
    expect(src).not.toMatch(/Object\.keys\(subFolderFiles\)\.forEach|for \(const subPath of Object\.keys\(subFolderFiles\)\)/);
    expect(src).toContain('sourceFolders');
  });
});
