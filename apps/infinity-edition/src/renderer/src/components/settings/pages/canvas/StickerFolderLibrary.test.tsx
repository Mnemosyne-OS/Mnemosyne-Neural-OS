// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StickerFolderLibrary.test.tsx — "declare a directory, get a library".
 *
 * The traps: an unreadable folder must SAY so (an empty grid would read as
 * "your folder has no stickers"), a truncated walk must admit it is a prefix,
 * and picking a cell must pin the file's own PATH to the canvas — the library
 * is a viewer, it never copies anything anywhere.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react';
import StickerFolderLibrary from './StickerFolderLibrary';
import { mockMnemo } from '../../../../../../test/setup';
import { readOrnaments } from '../../../canvas/ornaments/useOrnaments';

const LS_KEY = 'mnemo_canvas_ornaments';
const FOLDER = 'C:/pics/stickers';

function declare(folder = FOLDER): void {
  localStorage.setItem(LS_KEY, JSON.stringify({ stickerFolders: [folder] }));
}

const twoFiles = {
  success: true,
  data: {
    truncated: false,
    files: [
      { path: `${FOLDER}/tom.png`, name: 'tom.png', rel: '' },
      { path: `${FOLDER}/cats/rex.gif`, name: 'rex.gif', rel: 'cats' },
    ],
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  mockMnemo.stickers.fileThumb.mockResolvedValue({ success: true, data: 'data:image/png;base64,AA' });
});
afterEach(() => { cleanup(); });

describe('StickerFolderLibrary', () => {
  it('invites the user to declare a folder when none is', async () => {
    await act(async () => { render(<StickerFolderLibrary atCap={false} />); });
    expect(screen.getByText(/No folder declared/i)).toBeInTheDocument();
    expect(mockMnemo.stickers.scanFolder).not.toHaveBeenCalled();
  });

  it('lists what the scan found, grouped by sub-folder', async () => {
    declare();
    mockMnemo.stickers.scanFolder.mockResolvedValue(twoFiles);
    await act(async () => { render(<StickerFolderLibrary atCap={false} />); });

    await waitFor(() => expect(screen.getByTitle('tom.png')).toBeInTheDocument());
    expect(screen.getByTitle('cats/rex.gif')).toBeInTheDocument();
    // The sub-folder header names the tree; the root name appears twice — once
    // as the declared folder's row, once as the header of its own group.
    expect(screen.getAllByText('stickers')).toHaveLength(2);
    expect(screen.getByText('stickers / cats')).toBeInTheDocument();
  });

  it('pins the picked file by its own path — nothing is copied', async () => {
    declare();
    mockMnemo.stickers.scanFolder.mockResolvedValue(twoFiles);
    await act(async () => { render(<StickerFolderLibrary atCap={false} />); });
    await waitFor(() => expect(screen.getByTitle('cats/rex.gif')).toBeInTheDocument());

    await act(async () => { fireEvent.click(screen.getByTitle('cats/rex.gif')); });
    const stickers = readOrnaments().stickers;
    expect(stickers).toHaveLength(1);
    expect(stickers[0]?.path).toBe(`${FOLDER}/cats/rex.gif`);
  });

  it('says an unreadable folder is unreadable, never shows an empty library', async () => {
    declare();
    mockMnemo.stickers.scanFolder.mockResolvedValue({ success: false, error: 'ENOENT' });
    await act(async () => { render(<StickerFolderLibrary atCap={false} />); });

    await waitFor(() => expect(screen.getByText(/Unreadable/i)).toBeInTheDocument());
    expect(screen.queryByText(/No compatible image/i)).not.toBeInTheDocument();
  });

  it('admits a truncated walk is only a prefix of the folder', async () => {
    declare();
    mockMnemo.stickers.scanFolder.mockResolvedValue({
      ...twoFiles,
      data: { ...twoFiles.data, truncated: true },
    });
    await act(async () => { render(<StickerFolderLibrary atCap={false} />); });

    await waitFor(() => expect(screen.getByText(/Large folder/i)).toBeInTheDocument());
  });

  it('an empty folder says empty — a different sentence from unreadable', async () => {
    declare();
    mockMnemo.stickers.scanFolder.mockResolvedValue({ success: true, data: { files: [], truncated: false } });
    await act(async () => { render(<StickerFolderLibrary atCap={false} />); });

    await waitFor(() => expect(screen.getByText(/No compatible image/i)).toBeInTheDocument());
  });

  it('undeclaring a folder drops the library, not the canvas stickers', async () => {
    localStorage.setItem(LS_KEY, JSON.stringify({
      stickerFolders: [FOLDER],
      stickers: [{ id: 's', path: `${FOLDER}/tom.png`, x: 10, y: 10, w: 120 }],
    }));
    mockMnemo.stickers.scanFolder.mockResolvedValue(twoFiles);
    await act(async () => { render(<StickerFolderLibrary atCap={false} />); });
    await waitFor(() => expect(screen.getByTitle('tom.png')).toBeInTheDocument());

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Undeclare/i })); });
    const prefs = readOrnaments();
    expect(prefs.stickerFolders).toEqual([]);
    expect(prefs.stickers).toHaveLength(1);
  });
});
