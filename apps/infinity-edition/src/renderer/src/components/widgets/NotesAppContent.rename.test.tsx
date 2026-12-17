// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NotesAppContent.rename.test — what a FOLDER rename has to carry with it.
 *
 * `useNotesDragAndDrop.executeRenameOperation` already does this for a folder
 * MOVED by drag: remap every open tab under the old path, remap the active
 * ids, and announce so a note detached onto the board follows too. The tree's
 * rename box is the other half of the same gesture and never learned any of it.
 *
 * 🚨 It remapped the two ACTIVE tab ids and nothing else. Every open tab under
 * the renamed folder kept its old path, so the panel's active id pointed at a
 * tab that no longer existed — a blank editor — and each of those tabs went on
 * autosaving to the old location, recreating the folder that had just been
 * renamed, one ghost file per open note.
 *
 * 🚨 And the `isDir` branch never called `announceNoteRenamed`.
 * `DetachedNoteContent` has followed a folder PREFIX since W3; it was simply
 * never told.
 *
 * The two children are mocked as seams so the subject is this file's own
 * bookkeeping: what it hands the workspace after the rename comes back.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, waitFor, act } from '@testing-library/react';
import { NOTE_RENAMED_EVENT } from './notes/detachedNotes';
import type { NoteFile, NoteTab } from './notes/NotesAppTypes';

type RenameConfirm = (file: NoteFile, newName: string) => Promise<void> | void;

/** What the sidebar was handed on the last render. */
let sidebarProps: {
  handleRenameConfirm: RenameConfirm;
  handleFileClick: (path: string, e?: React.MouseEvent) => Promise<void> | void;
} | null = null;
/** What the workspace was handed on the last render. */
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
const RENAMED = `${NOTES_DIR}/archive`;

const dir = (path: string, name: string): NoteFile => ({ name, path, isDirectory: true });

let renamed: string[];

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  sidebarProps = null;
  workspaceProps = null;
  renamed = [];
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
  window.mnemo.dialog.rename = vi.fn(async (from: string, to: string) => {
    renamed.push(`${from} -> ${to}`);
    return { success: true };
  }) as typeof window.mnemo.dialog.rename;
});

afterEach(cleanup);

async function mountWithOpenNote() {
  render(<NotesAppContent widgetId="notes" />);
  await waitFor(() => expect(sidebarProps).not.toBeNull());
  await act(async () => { await sidebarProps?.handleFileClick(NOTE); });
  await waitFor(() => expect(workspaceProps?.tabs.some(t => t.id === NOTE)).toBe(true));
}

describe('renaming a folder from the tree', () => {
  it('carries the tabs UNDER it, not just the active id', async () => {
    await mountWithOpenNote();
    expect(workspaceProps?.activeLeftTabId).toBe(NOTE);

    await act(async () => {
      await sidebarProps?.handleRenameConfirm(dir(FOLDER, 'projet'), 'archive');
    });

    expect(renamed).toEqual([`${FOLDER} -> ${RENAMED}`]);
    const ids = workspaceProps?.tabs.map(t => t.id) ?? [];
    // ⛔ the old path must be gone: a tab still holding it autosaves the note
    // back into the folder that no longer exists.
    expect(ids).not.toContain(NOTE);
    expect(ids).toContain(`${RENAMED}/plan.md`);
    expect(workspaceProps?.tabs.find(t => t.id === `${RENAMED}/plan.md`)?.path).toBe(`${RENAMED}/plan.md`);
    // The note keeps its OWN name — only a renamed file takes the new label.
    expect(workspaceProps?.tabs.find(t => t.id === `${RENAMED}/plan.md`)?.title).toBe('plan');
    expect(workspaceProps?.activeLeftTabId).toBe(`${RENAMED}/plan.md`);
  });

  it('tells the detached windows, which follow a folder prefix', async () => {
    await mountWithOpenNote();
    const heard: Array<{ oldPath?: string; newPath?: string }> = [];
    const listen = (e: Event) => heard.push((e as CustomEvent).detail);
    window.addEventListener(NOTE_RENAMED_EVENT, listen);
    try {
      await act(async () => {
        await sidebarProps?.handleRenameConfirm(dir(FOLDER, 'projet'), 'archive');
      });
    } finally {
      window.removeEventListener(NOTE_RENAMED_EVENT, listen);
    }
    expect(heard).toEqual([{ oldPath: FOLDER, newPath: RENAMED }]);
  });
});
