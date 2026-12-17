// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notesRename.test — what renaming a row actually renames.
 *
 * The tree lists every note format it can read (`.txt`, `.org`, `.rst` come
 * in through the importer), hides only the `.md` extension, and used to hand
 * every rename a `.md` suffix: `readme.txt` renamed in the tree came out as
 * `readme.txt.md`. And a row submitted its rename twice — on Enter, then on
 * the blur of the same input as the row re-rendered — so the second rename
 * raced the first and reported a failure for a rename that had worked.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { render, fireEvent, cleanup } from '@testing-library/react';
import { useNotesOperations } from './useNotesOperations';
import TreeItemFileRow from './TreeItemFileRow';
import type { NoteFile, RowProps } from './NotesAppTypes';

const DIR = 'C:/ws/notes';
const file = (name: string): NoteFile => ({ name, path: `${DIR}/${name}`, isDirectory: false });

function mountOperations() {
  const { result } = renderHook(() => useNotesOperations({
    notesDir: DIR,
    subFolderFiles: {},
    setFileContents: vi.fn(),
    setExpandedFolders: vi.fn(),
    setSubFolderFiles: vi.fn(),
    setLoading: vi.fn(),
    refreshDir: vi.fn().mockResolvedValue(undefined),
    t: (k: string) => k,
    notify: vi.fn(),
  }));
  return result.current;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  window.mnemo.dialog.rename = vi.fn().mockResolvedValue({ success: true });
});

afterEach(cleanup);

describe('handleRenameConfirm', () => {
  it('keeps the extension of a note that is not markdown', async () => {
    const { handleRenameConfirm } = mountOperations();
    const res = await handleRenameConfirm(file('readme.txt'), 'notes.txt');
    expect(window.mnemo.dialog.rename).toHaveBeenCalledWith(`${DIR}/readme.txt`, `${DIR}/notes.txt`);
    expect(res?.newPath).toBe(`${DIR}/notes.txt`);
  });

  it('puts the hidden .md back on a markdown note', async () => {
    const { handleRenameConfirm } = mountOperations();
    await handleRenameConfirm(file('a.md'), 'b');
    expect(window.mnemo.dialog.rename).toHaveBeenCalledWith(`${DIR}/a.md`, `${DIR}/b.md`);
  });

  it('hides only the TRAILING .md', async () => {
    // `replace('.md', '')` took the first one: the row showed "a.bak.md", and
    // typing that back was read as a change.
    const { handleRenameConfirm } = mountOperations();
    expect(await handleRenameConfirm(file('a.md.bak.md'), 'a.md.bak')).toBeNull();
    expect(window.mnemo.dialog.rename).not.toHaveBeenCalled();
  });

  it('is a no-op when the name did not change', async () => {
    const { handleRenameConfirm } = mountOperations();
    expect(await handleRenameConfirm(file('readme.txt'), 'readme.txt')).toBeNull();
    expect(window.mnemo.dialog.rename).not.toHaveBeenCalled();
  });
});

describe('the rename box in a file row', () => {
  function rowProps(over: Partial<RowProps> = {}): RowProps {
    const f = file('a.md');
    return {
      file: f,
      selectedPath: null,
      expandedFolders: new Set(),
      subFolderFiles: {},
      onFolderClick: vi.fn(),
      onFileClick: vi.fn(),
      onCreateNote: vi.fn(),
      onCreateFolder: vi.fn(),
      onDeleteFile: vi.fn(),
      onDeleteFolder: vi.fn(),
      onDragStart: vi.fn(),
      onDragOver: vi.fn(),
      onDragLeave: vi.fn(),
      onDrop: vi.fn(),
      renamingPath: f.path,
      setRenamingPath: vi.fn(),
      onRenameConfirm: vi.fn(),
      multiSelectedPaths: new Set(),
      onToggleMultiSelect: vi.fn(),
      dragOverReorder: null,
      ...over,
    };
  }

  it('submits once when Enter is followed by the blur it causes', () => {
    const props = rowProps();
    const { container } = render(<TreeItemFileRow {...props} />);
    const input = container.querySelector('input[type="text"]') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'renamed' } });

    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.blur(input);

    expect(props.onRenameConfirm).toHaveBeenCalledTimes(1);
    expect(props.onRenameConfirm).toHaveBeenCalledWith(props.file, 'renamed');
  });

  it('Escape cancels, and the blur after it submits nothing', () => {
    const props = rowProps();
    const { container } = render(<TreeItemFileRow {...props} />);
    const input = container.querySelector('input[type="text"]') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'renamed' } });

    fireEvent.keyDown(input, { key: 'Escape' });
    fireEvent.blur(input);

    expect(props.setRenamingPath).toHaveBeenCalledWith(null);
    expect(props.onRenameConfirm).not.toHaveBeenCalled();
  });

  it('shows a non-markdown name whole', () => {
    const props = rowProps({ file: file('readme.txt'), renamingPath: null });
    const { container } = render(<TreeItemFileRow {...props} />);
    expect(container.textContent).toContain('readme.txt');
  });
});
