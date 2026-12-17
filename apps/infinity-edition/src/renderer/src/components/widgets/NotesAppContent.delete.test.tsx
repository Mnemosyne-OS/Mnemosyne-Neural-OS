// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NotesAppContent.delete.test — a deleted note has to let go of its editor.
 *
 * 🚨 Deleting a note from the tree removed the file and left its TAB open, and
 * the tab is what saves: one keystroke afterwards and the autosave wrote the
 * note back to the path that had just been emptied. The deletion was undone
 * with no error and no sign, and DocWatch then ingested the resurrected file.
 * Renaming a folder had exactly this defect and was fixed (see the rename
 * test, « one ghost file per open note »); deleting one never was.
 *
 * ⛔ `closeTab` is not the fix. It SAVES the tab before closing it, by design,
 * so it performs the very write we are trying to prevent. The tabs are
 * DROPPED.
 *
 * 🎭 Only a delete FROM DISK. "Forget it from memory" leaves the file where it
 * is, and closing its editor would be the app shutting a document it had no
 * business shutting.
 *
 * Two halves, tested where each one lives: the operation ANNOUNCES (a hook,
 * with the confirmation box as a stub), and the app LISTENS (the mounted
 * component, with the announcement raised directly). Driving the real
 * confirmation modal through the mounted app would be a test of the modal.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, renderHook, cleanup, waitFor, act } from '@testing-library/react';
import type { NoteTab } from './notes/NotesAppTypes';
import { useNotesOperations, NOTE_DELETED_EVENT } from './notes/useNotesOperations';

let sidebarProps: {
  handleFileClick: (path: string, e?: React.MouseEvent) => Promise<void> | void;
} | null = null;
let workspaceProps: { tabs: NoteTab[]; activeLeftTabId: string | null } | null = null;

vi.mock('./notes/NotesAppSidebar', () => ({
  default: (props: Record<string, unknown>) => {
    sidebarProps = props as unknown as typeof sidebarProps;
    return <div data-testid="sidebar" />;
  },
}));
vi.mock('./notes/NotesAppWorkspace', () => ({
  default: (props: Record<string, unknown>) => {
    workspaceProps = props as unknown as typeof workspaceProps;
    return <div data-testid="workspace" />;
  },
}));

import NotesAppContent from './NotesAppContent';

const NOTES_DIR = 'C:/ws/notes';
const FOLDER = `${NOTES_DIR}/projet`;
const NOTE = `${FOLDER}/plan.md`;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  sidebarProps = null;
  workspaceProps = null;
  window.mnemo.vault.getConfig = vi.fn().mockResolvedValue({ rootPath: 'C:/ws' });
  window.mnemo.docwatch.onEvent = vi.fn().mockReturnValue(() => {});
  window.mnemo.dialog.readDir = vi.fn(async (path: string) => {
    if (path === NOTES_DIR) {
      return { success: true, files: [{ name: 'projet', path: FOLDER, isDirectory: true, mtime: Date.now() }] };
    }
    if (path === FOLDER) {
      return { success: true, files: [{ name: 'plan.md', path: NOTE, isDirectory: false, mtime: Date.now() }] };
    }
    return { success: false, error: 'ENOENT' };
  }) as typeof window.mnemo.dialog.readDir;
  window.mnemo.dialog.readFile = vi.fn(async () => ({ success: true, content: '# plan' })) as typeof window.mnemo.dialog.readFile;
  window.mnemo.dialog.writeFile = vi.fn(async () => ({ success: true })) as typeof window.mnemo.dialog.writeFile;
});

afterEach(cleanup);

async function mountWithOpenNote() {
  render(<NotesAppContent widgetId="notes" />);
  await waitFor(() => expect(sidebarProps).not.toBeNull());
  await act(async () => { await sidebarProps?.handleFileClick(NOTE); });
  await waitFor(() => expect(workspaceProps?.tabs.some(t => t.id === NOTE)).toBe(true));
}

const announce = async (path: string) => {
  await act(async () => {
    window.dispatchEvent(new CustomEvent(NOTE_DELETED_EVENT, { detail: { path } }));
  });
};

describe('the app, when a note it has open is deleted from disk', () => {
  it('drops the tab, so nothing can write the file back', async () => {
    await mountWithOpenNote();
    expect(workspaceProps?.activeLeftTabId).toBe(NOTE);

    await announce(NOTE);

    expect(workspaceProps?.tabs.map(t => t.id)).not.toContain(NOTE);
    expect(workspaceProps?.activeLeftTabId).toBeNull();
  });

  it('never saves it on the way out', async () => {
    // The whole point: `closeTab` would have written the note back first.
    await mountWithOpenNote();
    vi.mocked(window.mnemo.dialog.writeFile).mockClear();

    await announce(NOTE);

    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
  });

  it('drops every tab under a deleted FOLDER', async () => {
    await mountWithOpenNote();

    await announce(FOLDER);

    expect(workspaceProps?.tabs.map(t => t.id)).not.toContain(NOTE);
  });

  it('claims a path only at a folder boundary', async () => {
    // `notes/proj` must not claim `notes/projet`: a bare prefix test closes
    // documents in a folder nobody touched.
    await mountWithOpenNote();

    await announce(`${NOTES_DIR}/proj`);

    expect(workspaceProps?.tabs.map(t => t.id)).toContain(NOTE);
  });

  it('ignores an announcement carrying no path', async () => {
    await mountWithOpenNote();

    await act(async () => {
      window.dispatchEvent(new CustomEvent(NOTE_DELETED_EVENT, { detail: {} }));
    });

    expect(workspaceProps?.tabs.map(t => t.id)).toContain(NOTE);
  });
});

describe('the operation, when it removes something', () => {
  const heard: string[] = [];
  const listen = (e: Event) => heard.push((e as CustomEvent).detail?.path);

  function ops(deleteFromDisk: boolean) {
    const { result } = renderHook(() => useNotesOperations({
      notesDir: NOTES_DIR,
      subFolderFiles: {},
      setFileContents: vi.fn(),
      setExpandedFolders: vi.fn(),
      setSubFolderFiles: vi.fn(),
      setLoading: vi.fn(),
      refreshDir: vi.fn().mockResolvedValue(undefined),
      showConfirm: vi.fn().mockResolvedValue({ confirmed: true, deleteFromDisk }),
      t: (k: string) => k,
      notify: vi.fn(),
    } as unknown as Parameters<typeof useNotesOperations>[0]));
    return result.current;
  }

  beforeEach(() => {
    heard.length = 0;
    window.addEventListener(NOTE_DELETED_EVENT, listen);
    window.mnemo.dialog.deleteFile = vi.fn().mockResolvedValue({ success: true });
    window.mnemo.dialog.deleteDirectory = vi.fn().mockResolvedValue({ success: true });
  });
  afterEach(() => { window.removeEventListener(NOTE_DELETED_EVENT, listen); });

  it('announces a note it removed from disk', async () => {
    const o = ops(true);
    await act(async () => { await o.deleteNote(NOTE); });
    expect(heard).toEqual([NOTE]);
  });

  it('announces a folder it removed from disk', async () => {
    const o = ops(true);
    await act(async () => { await o.handleDeleteFolder(FOLDER); });
    expect(heard).toEqual([FOLDER]);
  });

  it('says NOTHING when only the memory was cleared', async () => {
    // The file is still there; an editor over it is still legitimate.
    const o = ops(false);
    await act(async () => { await o.deleteNote(NOTE); });
    expect(window.mnemo.dialog.deleteFile).not.toHaveBeenCalled();
    expect(heard).toEqual([]);
  });

  it('says nothing when the deletion FAILED', async () => {
    window.mnemo.dialog.deleteFile = vi.fn().mockResolvedValue({ success: false, error: 'EBUSY' });
    const o = ops(true);
    await act(async () => { await o.deleteNote(NOTE); });
    expect(heard).toEqual([]);
  });
});
