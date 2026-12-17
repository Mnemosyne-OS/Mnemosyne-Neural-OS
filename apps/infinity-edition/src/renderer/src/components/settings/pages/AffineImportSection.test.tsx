// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The AFFiNE import section: the three states it must tell apart, and the fact
 * that nothing is written before a human picks a destination.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AffineImportSection from './AffineImportSection';

const affine = () => window.mnemo.affine as unknown as {
  status: ReturnType<typeof vi.fn>;
  import: ReturnType<typeof vi.fn>;
};
const dialog = () => window.mnemo.dialog as unknown as { selectFolder: ReturnType<typeof vi.fn> };

const workspace = {
  id: 'ws-1',
  peer: 'local',
  kind: 'workspace' as const,
  dbPath: 'C:/x/storage.db',
  layout: 'v2' as const,
  channel: 'AFFiNE',
  key: 'AFFiNE/local/ws-1',
  name: null as string | null,
};

const CHOOSE = /choose a folder|choisir|elegir|wählen|escolher|выбрать|选择/i;
const IMPORT = /^import$|^importer$|^importar$/i;
const blank = {
  peer: 'local', schema: 'v2', sidecars: [], skippedBlobs: [], removed: [], removedBlobs: [], skipped: [], trashed: 0,
};

beforeEach(() => {
  vi.clearAllMocks();
  affine().status.mockResolvedValue({ success: true, data: { dataDir: null, workspaces: [] } });
  affine().import.mockResolvedValue({
    success: true,
    data: { targetDir: 'C:/out', workspaces: [], missing: [], failed: [] },
  });
  dialog().selectFolder = vi.fn().mockResolvedValue(null);
});

describe('AffineImportSection', () => {
  it('says AFFiNE is not installed when there is no data directory', async () => {
    render(<AffineImportSection />);
    expect(await screen.findByText(/not found for this account|introuvable/i)).toBeTruthy();
  });

  it('says installed-but-empty differently from not-installed', async () => {
    affine().status.mockResolvedValue({
      success: true,
      data: { dataDir: 'C:/AppData/AFFiNE', workspaces: [] },
    });
    render(<AffineImportSection />);
    // The two sentences must not be the same one: the next step differs.
    expect(await screen.findByText(/holds no workspace|aucun espace/i)).toBeTruthy();
    expect(screen.queryByText(/not appear to be installed/i)).toBeNull();
  });

  it('reports a failed status instead of claiming AFFiNE is absent', async () => {
    affine().status.mockResolvedValue({ success: false, error: 'EPERM' });
    render(<AffineImportSection />);
    expect(await screen.findByText(/EPERM/)).toBeTruthy();
    expect(screen.queryByText(/not appear to be installed/i)).toBeNull();
  });

  it('will not import until a destination has been chosen', async () => {
    affine().status.mockResolvedValue({
      success: true,
      data: { dataDir: 'C:/AppData/AFFiNE', workspaces: [workspace] },
    });
    render(<AffineImportSection />);

    const button = await screen.findByRole('button', { name: IMPORT });
    expect(button.hasAttribute('disabled')).toBe(true);

    await userEvent.click(button);
    expect(affine().import).not.toHaveBeenCalled();
  });

  it('says why when the folder dialog itself throws, instead of a dead button', async () => {
    affine().status.mockResolvedValue({
      success: true,
      data: { dataDir: 'C:/AppData/AFFiNE', workspaces: [workspace] },
    });
    dialog().selectFolder = vi.fn().mockRejectedValue(new Error('dialog channel down'));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<AffineImportSection />);
    await screen.findAllByRole('checkbox');

    await userEvent.click(screen.getByRole('button', { name: CHOOSE }));
    await waitFor(() => expect(screen.getByText(/dialog channel down/)).toBeTruthy());
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('leaves AFFiNE’s own userspaces unticked, and never imports them by default', async () => {
    // 🚨 A list on screen is not a request. `userspaces` are AFFiNE's per-account
    // spaces, not the notes anyone means by "my workspace".
    affine().status.mockResolvedValue({
      success: true,
      data: {
        dataDir: 'C:/AppData/AFFiNE',
        workspaces: [workspace, { ...workspace, id: 'user-1', key: 'AFFiNE/local/user-1', kind: 'userspace' as const }],
      },
    });
    dialog().selectFolder = vi.fn().mockResolvedValue('C:/out');
    render(<AffineImportSection />);

    const boxes = await screen.findAllByRole('checkbox');
    expect(boxes.map((b) => (b as HTMLInputElement).checked)).toEqual([true, false]);

    await userEvent.click(screen.getByRole('button', { name: CHOOSE }));
    await userEvent.click(await screen.findByRole('button', { name: IMPORT }));
    await waitFor(() =>
      expect(affine().import).toHaveBeenCalledWith({
        targetDir: 'C:/out',
        workspaceKeys: ['AFFiNE/local/ws-1'],
      }),
    );
  });

  it('will not import when every box is unticked', async () => {
    affine().status.mockResolvedValue({
      success: true,
      data: {
        dataDir: 'C:/AppData/AFFiNE',
        workspaces: [{ ...workspace, kind: 'userspace' as const }],
      },
    });
    dialog().selectFolder = vi.fn().mockResolvedValue('C:/out');
    render(<AffineImportSection />);

    await userEvent.click(await screen.findByRole('button', { name: CHOOSE }));
    const button = await screen.findByRole('button', { name: IMPORT });
    expect(button.hasAttribute('disabled')).toBe(true);
  });

  it('imports into the folder the human picked, and reports what it wrote', async () => {
    affine().status.mockResolvedValue({
      success: true,
      data: { dataDir: 'C:/AppData/AFFiNE', workspaces: [workspace] },
    });
    dialog().selectFolder = vi.fn().mockResolvedValue('C:/out');
    affine().import.mockResolvedValue({
      success: true,
      data: {
        targetDir: 'C:/out',
        workspaces: [
          {
            ...blank,
            workspaceId: 'ws-1',
            filesWritten: 3,
            blobsWritten: 19,
            skipped: [{ id: 'doc-9', reason: 'unreadable' }],
          },
        ],
        missing: ['ws-gone'],
        failed: [],
      },
    });

    render(<AffineImportSection />);
    await userEvent.click(await screen.findByRole('button', { name: CHOOSE }));
    await waitFor(() => expect(screen.getByText('C:/out')).toBeTruthy());

    await userEvent.click(screen.getByRole('button', { name: IMPORT }));

    await waitFor(() =>
      expect(affine().import).toHaveBeenCalledWith({
        targetDir: 'C:/out',
        workspaceKeys: ['AFFiNE/local/ws-1'],
      }),
    );
    // The counts, and BOTH kinds of bad news — a document that could not be read
    // and a workspace that vanished. Either one hidden reads as full success.
    expect(await screen.findByText(/3 document/i)).toBeTruthy();
    expect(screen.getByText(/doc-9/)).toBeTruthy();
    expect(screen.getByText(/ws-gone/)).toBeTruthy();
  });

  it('lets the human untick the synced copy and keep the local one when both share an id', async () => {
    const cloud = { ...workspace, peer: 'app_affine_pro', key: 'AFFiNE/app_affine_pro/ws-1' };
    affine().status.mockResolvedValue({
      success: true,
      data: { dataDir: 'C:/AppData/AFFiNE', workspaces: [workspace, cloud] },
    });
    dialog().selectFolder = vi.fn().mockResolvedValue('C:/out');
    render(<AffineImportSection />);

    const boxes = (await screen.findAllByRole('checkbox')) as HTMLInputElement[];
    expect(boxes.map((b) => b.checked)).toEqual([true, true]);
    await userEvent.click(boxes[1]!);
    expect(boxes.map((b) => b.checked)).toEqual([true, false]);

    await userEvent.click(screen.getByRole('button', { name: CHOOSE }));
    await userEvent.click(await screen.findByRole('button', { name: IMPORT }));
    await waitFor(() =>
      expect(affine().import).toHaveBeenCalledWith({ targetDir: 'C:/out', workspaceKeys: ['AFFiNE/local/ws-1'] }),
    );
  });

  it('says what was left in the trash, refused, left out and removed', async () => {
    affine().status.mockResolvedValue({
      success: true,
      data: { dataDir: 'C:/AppData/AFFiNE', workspaces: [workspace] },
    });
    dialog().selectFolder = vi.fn().mockResolvedValue('C:/out');
    affine().import.mockResolvedValue({
      success: true,
      data: {
        targetDir: 'C:/out',
        workspaces: [
          {
            ...blank,
            workspaceId: 'ws-1',
            filesWritten: 2,
            blobsWritten: 1,
            trashed: 4,
            skippedBlobs: [{ key: 'video-key', reason: 'blob is 30000000 bytes, over the cap' }],
            removed: ['C:/out/affine-local-ws-1/Old--doc-1.md'],
            removedBlobs: ['C:/out/affine-local-ws-1/blobs/a.png', 'C:/out/affine-local-ws-1/blobs/b.png'],
          },
        ],
        missing: [],
        failed: [{ id: 'ws-v1', peer: 'local', reason: 'AFFiNE v1 layout is not exported' }],
      },
    });
    render(<AffineImportSection />);
    await userEvent.click(await screen.findByRole('button', { name: CHOOSE }));
    await userEvent.click(await screen.findByRole('button', { name: IMPORT }));

    expect(await screen.findByText(/4 document\(s\) are in AFFiNE/)).toBeTruthy();
    expect(screen.getByText(/ws-v1.*v1 layout/)).toBeTruthy();
    expect(screen.getByText(/video-key.*over the cap/)).toBeTruthy();
    expect(screen.getByText(/1 old file\(s\) removed/)).toBeTruthy();
    expect(screen.getByText(/2 image\(s\) AFFiNE no longer has/)).toBeTruthy();
  });

  it('shows the name given in AFFiNE with the id beside it, and the id alone when no name was read', async () => {
    affine().status.mockResolvedValue({
      success: true,
      data: {
        dataDir: 'C:/AppData/AFFiNE',
        workspaces: [
          { ...workspace, name: 'Demo Workspace' },
          { ...workspace, id: 'ws-2', key: 'AFFiNE/local/ws-2' },
        ],
      },
    });
    render(<AffineImportSection />);
    expect(await screen.findByText('Demo Workspace')).toBeTruthy();
    expect(screen.getByText('ws-1')).toBeTruthy();
    expect(screen.getByText('ws-2')).toBeTruthy();
  });

  it('says the import may still be running when no answer comes, instead of spinning for good', async () => {
    affine().status.mockResolvedValue({
      success: true,
      data: { dataDir: 'C:/AppData/AFFiNE', workspaces: [workspace] },
    });
    dialog().selectFolder = vi.fn().mockResolvedValue('C:/out');
    affine().import.mockReturnValue(new Promise(() => undefined));
    render(<AffineImportSection />);
    await userEvent.click(await screen.findByRole('button', { name: CHOOSE }));
    const button = await screen.findByRole('button', { name: IMPORT });

    vi.useFakeTimers();
    try {
      fireEvent.click(button);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10 * 60_000);
      });
    } finally {
      vi.useRealTimers();
    }
    expect(await screen.findByText(/No answer after 10 minutes/)).toBeTruthy();
    expect(screen.getByRole('button', { name: IMPORT }).hasAttribute('disabled')).toBe(false);
  });
});
