// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useNotesDragAndDrop.test — what a drop on the tree is allowed to move.
 *
 * Two things were wrong and neither was visible in the tree itself:
 *
 *   - moving a FOLDER remapped only a tab whose id was the folder — never the
 *     open notes inside it, so each one autosaved back where the folder used
 *     to be, a ghost copy per open note; and a note detached onto the board
 *     was never told at all;
 *   - a drop that did not start in the tree (a file from the OS, text from a
 *     page) was JSON-parsed as a list of paths, and when that failed the hook
 *     moved whatever the LAST tree drag had left in its ref.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useNotesDragAndDrop, NOTES_DRAG_MIME, readDraggedPaths } from './useNotesDragAndDrop';
import { NOTE_RENAMED_EVENT } from './detachedNotes';
import type { NoteFile, NoteTab } from './NotesAppTypes';

const NOTES = 'C:/ws/notes';
const folder = (path: string): NoteFile => ({ name: path.split('/').pop() ?? '', path, isDirectory: true });
const note = (path: string): NoteFile => ({ name: path.split('/').pop() ?? '', path, isDirectory: false });

/** A DragEvent with exactly the DataTransfer surface the hook reads. */
function dragEvent(over: { types?: string[]; data?: Record<string, string> } = {}) {
  const data = over.data ?? {};
  return {
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    dataTransfer: {
      types: over.types ?? Object.keys(data),
      getData: (type: string) => data[type] ?? '',
      setData: (type: string, value: string) => { data[type] = value; },
      effectAllowed: 'none',
      dropEffect: 'none',
    },
    currentTarget: { getBoundingClientRect: () => ({ top: 0, height: 20 }) },
    clientY: 10,
  } as unknown as React.DragEvent;
}

function mount(over: Partial<Parameters<typeof useNotesDragAndDrop>[0]> = {}) {
  const setTabs = vi.fn();
  const setActiveLeftTabId = vi.fn();
  const setActiveRightTabId = vi.fn();
  const params = {
    notesDir: NOTES,
    t: (k: string) => k,
    notify: vi.fn(),
    files: [folder(`${NOTES}/a`), folder(`${NOTES}/b`), note(`${NOTES}/old.md`)],
    subFolderFiles: {},
    refreshDir: vi.fn().mockResolvedValue(undefined),
    setTabs,
    activeLeftTabId: null,
    setActiveLeftTabId,
    activeRightTabId: null,
    setActiveRightTabId,
    multiSelectedPaths: new Set<string>(),
    setMultiSelectedPaths: vi.fn(),
    ...over,
  } as Parameters<typeof useNotesDragAndDrop>[0];
  const { result } = renderHook(() => useNotesDragAndDrop(params));
  return { hook: result, setTabs, setActiveLeftTabId, setActiveRightTabId };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  window.mnemo.dialog.rename = vi.fn().mockResolvedValue({ success: true });
});

describe('moving a folder', () => {
  it('carries the open notes inside it to their new paths', async () => {
    const inside = `${NOTES}/a/x.md`;
    const tabs: NoteTab[] = [{ id: inside, path: inside, title: 'x', type: 'note' }];
    const { hook, setTabs, setActiveLeftTabId } = mount({ activeLeftTabId: inside });

    const e = dragEvent();
    hook.current.handleDragStart(e, `${NOTES}/a`);
    await hook.current.handleDrop(dragEvent({ data: { [NOTES_DRAG_MIME]: JSON.stringify([`${NOTES}/a`]) } }), folder(`${NOTES}/b`), 'inside');

    expect(window.mnemo.dialog.rename).toHaveBeenCalledWith(`${NOTES}/a`, `${NOTES}/b/a`);
    const updater = vi.mocked(setTabs).mock.calls[0]?.[0] as (t: NoteTab[]) => NoteTab[];
    const moved = updater(tabs)[0];
    expect(moved?.id).toBe(`${NOTES}/b/a/x.md`);
    expect(moved?.path).toBe(`${NOTES}/b/a/x.md`);
    expect(setActiveLeftTabId).toHaveBeenCalledWith(`${NOTES}/b/a/x.md`);
  });

  it('tells a detached window that its file moved', async () => {
    const heard: Array<{ oldPath: string; newPath: string }> = [];
    const listen = (e: Event) => heard.push((e as CustomEvent).detail);
    window.addEventListener(NOTE_RENAMED_EVENT, listen);
    try {
      const { hook } = mount();
      hook.current.handleDragStart(dragEvent(), `${NOTES}/old.md`);
      await hook.current.handleDrop(dragEvent({ data: { [NOTES_DRAG_MIME]: JSON.stringify([`${NOTES}/old.md`]) } }), folder(`${NOTES}/b`), 'inside');
      expect(heard).toEqual([{ oldPath: `${NOTES}/old.md`, newPath: `${NOTES}/b/old.md` }]);
    } finally {
      window.removeEventListener(NOTE_RENAMED_EVENT, listen);
    }
  });
});

describe('a drop that did not start in the tree', () => {
  it('moves nothing — not even what the last tree drag left behind', async () => {
    const { hook } = mount();
    // A tree drag that ended elsewhere (its dragend never reached the hook's
    // listener in this harness): the ref still holds old.md.
    hook.current.handleDragStart(dragEvent(), `${NOTES}/old.md`);

    // Then a file from the OS explorer lands on a folder row.
    await hook.current.handleDrop(dragEvent({ types: ['Files'] }), folder(`${NOTES}/b`), 'inside');
    expect(window.mnemo.dialog.rename).not.toHaveBeenCalled();
  });

  it('never parses foreign text as a list of paths', () => {
    const dt = dragEvent({ data: { 'text/plain': '42' } }).dataTransfer;
    expect(readDraggedPaths(dt, [])).toEqual([]);
    const dt2 = dragEvent({ data: { [NOTES_DRAG_MIME]: '{"not":"a list"}' } }).dataTransfer;
    expect(readDraggedPaths(dt2, [])).toEqual([]);
  });

  it('the drag in flight is forgotten once it is released anywhere', async () => {
    const { hook } = mount();
    // A nested note: a root-level one is skipped by the root drop regardless.
    hook.current.handleDragStart(dragEvent(), `${NOTES}/a/x.md`);
    document.dispatchEvent(new Event('dragend'));

    // Later, text from a web page lands on the tree's empty area.
    await hook.current.handleDropRoot(dragEvent({ data: { 'text/plain': 'some page text' } }));
    expect(window.mnemo.dialog.rename).not.toHaveBeenCalled();
  });
});

describe('moveInto — the inspector changing a note\'s vault', () => {
  it('moves the note into the folder, re-keys its open tab, and returns the new path', async () => {
    const src = `${NOTES}/loose.md`;
    const tabs: NoteTab[] = [{ id: src, path: src, title: 'loose', type: 'note' }];
    const { hook, setTabs, setActiveLeftTabId } = mount({ activeLeftTabId: src });

    const moved = await hook.current.moveInto(src, 'D:/linked/alpha/');

    expect(moved).toBe('D:/linked/alpha/loose.md');
    expect(window.mnemo.dialog.rename).toHaveBeenCalledWith(src, 'D:/linked/alpha/loose.md');
    const updater = vi.mocked(setTabs).mock.calls[0]?.[0] as (t: NoteTab[]) => NoteTab[];
    expect(updater(tabs)[0]?.path).toBe('D:/linked/alpha/loose.md');
    expect(setActiveLeftTabId).toHaveBeenCalledWith('D:/linked/alpha/loose.md');
  });

  it('does nothing when the note is already in that folder', async () => {
    const { hook } = mount();
    expect(await hook.current.moveInto(`${NOTES}/a/x.md`, `${NOTES}/A`)).toBeNull();
    expect(window.mnemo.dialog.rename).not.toHaveBeenCalled();
  });

  it('returns null when the move fails, so no one announces a move that did not happen', async () => {
    window.mnemo.dialog.rename = vi.fn().mockResolvedValue({ success: false, error: 'EEXIST' });
    const { hook } = mount();
    expect(await hook.current.moveInto(`${NOTES}/loose.md`, `${NOTES}/a`)).toBeNull();
  });
});
