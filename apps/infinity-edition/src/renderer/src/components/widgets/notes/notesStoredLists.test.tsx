// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notesStoredLists.test — one corrupt localStorage value must not take the
 * Notes window down.
 *
 * Every file row read the pinned and favourite lists through a bare
 * `JSON.parse` inside a render effect. One truncated write, one hand edit in
 * devtools, and every row threw at once — the whole tree gone behind an error
 * boundary, for a preference nobody would miss.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import TreeItemFileRow from './TreeItemFileRow';
import TreeItemFolderRow from './TreeItemFolderRow';
import type { NoteFile, RowProps } from './NotesAppTypes';

const rowProps = (file: NoteFile): RowProps => ({
  file,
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
  renamingPath: null,
  setRenamingPath: vi.fn(),
  onRenameConfirm: vi.fn(),
  multiSelectedPaths: new Set(),
  onToggleMultiSelect: vi.fn(),
  dragOverReorder: null,
});

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('rows under a corrupt preference', () => {
  it('a file row still renders', () => {
    localStorage.setItem('mnemo:notes_pinned_files', '{corrupt');
    localStorage.setItem('mnemo:notes_fav_files', '42');
    const { container } = render(
      <TreeItemFileRow {...rowProps({ name: 'a.md', path: 'C:/n/a.md', isDirectory: false })} />,
    );
    expect(container.textContent).toContain('a');
  });

  it('a folder row still renders', () => {
    localStorage.setItem('mnemo:notes_folder_colors', '[not a map');
    localStorage.setItem('mnemo:notes_pinned_folders', '"a string"');
    const { container } = render(
      <TreeItemFolderRow {...rowProps({ name: 'sub', path: 'C:/n/sub', isDirectory: true })} />,
    );
    expect(container.textContent).toContain('sub');
  });
});
