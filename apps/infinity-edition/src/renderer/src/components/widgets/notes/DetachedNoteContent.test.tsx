// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DetachedNoteContent.test — a note in a window of its own.
 *
 * Three things, all of which fail silently if they are wrong:
 *
 *   - the live handover is USED, so the window does not start from a file the
 *     detaching editor may not have finished writing;
 *   - a read that FAILS mounts no editor — an empty one would autosave its
 *     emptiness over the note the window exists to hold;
 *   - the path is claimed while the window lives, and given back when it dies,
 *     which is what stops a second editor appearing over the same file.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import DetachedNoteContent from './DetachedNoteContent';
import {
  announceNoteRenamed, detachedWidgetFor, resetDetachedNotes, stashNoteHandover,
} from './detachedNotes';
import en from '../../../i18n/locales/en.json';

const PATH = 'C:/ws/notes/alpha.md';

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  resetDetachedNotes();
  window.mnemo.vault.getConfig = vi.fn().mockResolvedValue({ rootPath: 'C:/ws' });
  window.mnemo.docwatch.onEvent = vi.fn().mockReturnValue(() => {});
  window.mnemo.dialog.readFile = vi.fn(async () => ({
    success: true, content: '---\ntitle: From disk\n---\n\nfrom disk',
  })) as typeof window.mnemo.dialog.readFile;
  window.mnemo.dialog.writeFile = vi.fn(async () => ({ success: true })) as typeof window.mnemo.dialog.writeFile;
});

afterEach(() => { cleanup(); resetDetachedNotes(); });

describe('where the text comes from', () => {
  it('takes the live handover and never touches the disk for it', async () => {
    stashNoteHandover(PATH, {
      title: 'Live', spine: 'BUGFIX', tags: [], markdown: 'the sentence just typed',
    });
    render(<DetachedNoteContent path={PATH} widgetId="note-1" />);

    await screen.findByText(/the sentence just typed/);
    // 🚨 The read would race the detaching editor's write: two IPC round trips
    // with no ordering, and the loser is the last second of typing.
    expect(window.mnemo.dialog.readFile).not.toHaveBeenCalled();
  });

  it('falls back to the disk when nobody handed anything over', async () => {
    // A restored layout, or a note detached from somewhere with no editor.
    render(<DetachedNoteContent path={PATH} widgetId="note-1" />);
    await screen.findByText(/from disk/);
    expect(window.mnemo.dialog.readFile).toHaveBeenCalledWith(PATH);
  });

  it('mounts NO editor when the note cannot be read', async () => {
    window.mnemo.dialog.readFile = vi.fn(async () => ({
      success: false, error: 'ENOENT',
    })) as typeof window.mnemo.dialog.readFile;
    render(<DetachedNoteContent path={PATH} widgetId="note-1" />);

    await screen.findByText(new RegExp(en.notes.detached.readFailed.replace('{{error}}', 'ENOENT')));
    // The path is named: "this note could not be read" without saying WHICH is
    // an error report you cannot act on.
    expect(screen.getByText(PATH)).toBeTruthy();
    // An empty editor here would write its emptiness to disk one debounce later.
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
  });
});

describe('holding the note', () => {
  it('claims the path while it lives and gives it back when it dies', async () => {
    const { unmount } = render(<DetachedNoteContent path={PATH} widgetId="note-1" />);
    await waitFor(() => expect(detachedWidgetFor(PATH)).toBe('note-1'));
    unmount();
    expect(detachedWidgetFor(PATH)).toBeNull();
  });

  it('follows the file when the tree renames it underneath', async () => {
    const moved = 'C:/ws/notes/renamed.md';
    render(<DetachedNoteContent path={PATH} widgetId="note-1" />);
    await waitFor(() => expect(detachedWidgetFor(PATH)).toBe('note-1'));

    announceNoteRenamed(PATH, moved);

    // Without this the editor keeps writing to the old path and RECREATES the
    // note that was just renamed — two files, one of them a ghost.
    await waitFor(() => expect(detachedWidgetFor(moved)).toBe('note-1'));
    expect(detachedWidgetFor(PATH)).toBeNull();
  });

  it('ignores a rename aimed at some other note', async () => {
    render(<DetachedNoteContent path={PATH} widgetId="note-1" />);
    await waitFor(() => expect(detachedWidgetFor(PATH)).toBe('note-1'));
    announceNoteRenamed('C:/ws/notes/elsewhere.md', 'C:/ws/notes/other.md');
    await Promise.resolve();
    expect(detachedWidgetFor(PATH)).toBe('note-1');
  });

  it('follows the file when a FOLDER above it is moved', async () => {
    // The tree announces the folder's own paths; the note inside must work out
    // where that leaves it, or it keeps writing under the folder's old name.
    const nested = 'C:/ws/notes/a/deep.md';
    render(<DetachedNoteContent path={nested} widgetId="note-2" />);
    await waitFor(() => expect(detachedWidgetFor(nested)).toBe('note-2'));

    announceNoteRenamed('C:/ws/notes/a', 'C:/ws/notes/b/a');

    await waitFor(() => expect(detachedWidgetFor('C:/ws/notes/b/a/deep.md')).toBe('note-2'));
    expect(detachedWidgetFor(nested)).toBeNull();
  });
});
