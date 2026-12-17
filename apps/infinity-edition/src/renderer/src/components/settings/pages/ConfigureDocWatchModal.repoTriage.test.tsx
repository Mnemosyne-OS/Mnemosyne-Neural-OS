// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ConfigureDocWatchModal — the door three entries share (Vault Manager
 * sources, a new vault's first folder, Settings › Import) asks the repo
 * triage before watching a git repo (doc 204 §3.1).
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, waitFor, act, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ConfigureDocWatchModal from './ConfigureDocWatchModal';

type Fn = ReturnType<typeof vi.fn>;
const mv = () => window.mnemo.vault as unknown as { analyzeRepoFolder: Fn; create: Fn; setDocWatch: Fn };

const previewDocWatch = vi.fn();
(window.mnemo.vault as unknown as Record<string, unknown>).previewDocWatch = previewDocWatch;

const repo: RepoFolderAnalysis = {
  isRepo: true, repoRoot: 'C:/dev/Orchard', isRepoRoot: true, name: 'Orchard',
  docs: { files: 2, readableFiles: 2, extensions: ['.md'] },
  code: [{ language: 'python', files: 3, readableFiles: 3, extensions: ['.py'] }],
  config: { files: 0, readableFiles: 0, extensions: [] },
  commits: 12, totalFiles: 5, truncated: false,
};

const devVault = (targets: Array<{ path: string; enabled: boolean }> = []) => ({
  id: 'DEV1', displayName: 'Développement', absolutePath: 'C:/vaults/dev', type: 'DEV', docWatchTargets: targets,
});

beforeEach(() => {
  vi.mocked(window.mnemo.theia.status).mockResolvedValue({ success: false } as never);
  mv().analyzeRepoFolder.mockReset().mockResolvedValue({ success: true, data: { isRepo: false } });
  mv().setDocWatch.mockReset().mockResolvedValue({ success: true });
  mv().create.mockReset().mockImplementation(async (o: { displayName: string; parentDir: string }) => ({
    success: true,
    manifest: { id: `id-${o.displayName}`, displayName: o.displayName, absolutePath: `${o.parentDir}/${o.displayName}`, type: 'DEV', createdAt: new Date().toISOString() },
  }));
});
afterEach(() => { cleanup(); });

describe('ConfigureDocWatchModal — a git repo is triaged before it is watched', () => {
  it('a picked repo opens the triage; the split hangs under THIS vault and closes the dialog', async () => {
    mv().analyzeRepoFolder.mockResolvedValue({ success: true, data: repo });
    const onClose = vi.fn();
    const onSuccess = vi.fn();
    await act(async () => {
      render(<ConfigureDocWatchModal vault={devVault()} initialPath="C:/dev/Orchard" onClose={onClose} onSuccess={onSuccess} />);
    });
    await userEvent.click(await screen.findByText('Create the vaults'));
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(onClose).toHaveBeenCalled();
    expect(mv().create.mock.calls[0]![0]).toMatchObject({ parentDir: 'C:/vaults/dev', parentId: 'DEV1', displayName: 'Orchard' });
    // The DEV vault itself never got the repo as a target: that was the soup.
    expect(mv().setDocWatch.mock.calls.some(c => c[0] === 'C:/vaults/dev')).toBe(false);
  });

  it('"All in one vault" keeps the ordinary dialog, and saving watches the folder in this vault without asking again', async () => {
    mv().analyzeRepoFolder.mockResolvedValue({ success: true, data: repo });
    previewDocWatch.mockResolvedValue({ success: true, items: [] });
    await act(async () => {
      render(<ConfigureDocWatchModal vault={devVault()} initialPath="C:/dev/Orchard" onClose={() => {}} onSuccess={() => {}} />);
    });
    await userEvent.click(await screen.findByText('All in one vault'));
    await userEvent.click(screen.getByRole('button', { name: /Scan and preview/i }));
    await userEvent.click(await screen.findByRole('button', { name: /Save this watch/i }));
    await waitFor(() => expect(mv().setDocWatch).toHaveBeenCalledWith('C:/vaults/dev', expect.objectContaining({ path: 'C:/dev/Orchard' })));
    expect(mv().analyzeRepoFolder).toHaveBeenCalledTimes(1);
    expect(mv().create).not.toHaveBeenCalled();
  });

  it('cancel on the folder just picked closes the dialog, nothing watched', async () => {
    mv().analyzeRepoFolder.mockResolvedValue({ success: true, data: repo });
    const onClose = vi.fn();
    await act(async () => {
      render(<ConfigureDocWatchModal vault={devVault()} initialPath="C:/dev/Orchard" onClose={onClose} onSuccess={() => {}} />);
    });
    const dialog = await screen.findByRole('dialog', { name: 'Git repository' });
    await userEvent.click(within(dialog).getByText('Cancel'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mv().setDocWatch).not.toHaveBeenCalled();
    expect(mv().create).not.toHaveBeenCalled();
  });

  it('a path changed to a repo after opening is asked at save, and its split replaces the watch', async () => {
    previewDocWatch.mockResolvedValue({ success: true, items: [] });
    const onSuccess = vi.fn();
    await act(async () => {
      render(<ConfigureDocWatchModal vault={devVault()} initialPath="C:/notes" onClose={() => {}} onSuccess={onSuccess} />);
    });
    await waitFor(() => expect(mv().analyzeRepoFolder).toHaveBeenCalledWith('C:/notes'));
    mv().analyzeRepoFolder.mockResolvedValue({ success: true, data: repo });
    const field = screen.getByDisplayValue('C:/notes');
    await userEvent.clear(field);
    await userEvent.type(field, 'C:/dev/Orchard');
    await userEvent.click(screen.getByRole('button', { name: /Scan and preview/i }));
    await userEvent.click(await screen.findByRole('button', { name: /Save this watch/i }));
    await userEvent.click(await screen.findByText('Create the vaults'));
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(mv().analyzeRepoFolder).toHaveBeenLastCalledWith('C:/dev/Orchard');
    expect(mv().setDocWatch.mock.calls.some(c => c[0] === 'C:/vaults/dev')).toBe(false);
  });

  it('a vault just created for this folder IS the parent: no empty level above the split (review T4)', async () => {
    mv().analyzeRepoFolder.mockResolvedValue({ success: true, data: repo });
    const onSuccess = vi.fn();
    await act(async () => {
      render(<ConfigureDocWatchModal vault={devVault()} initialPath="C:/dev/Orchard" freshVault onClose={() => {}} onSuccess={onSuccess} />);
    });
    await userEvent.click(await screen.findByText('Create the vaults'));
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    const created = mv().create.mock.calls.map(c => c[0]);
    expect(created.map(c => c.displayName)).toEqual(['Docs', 'Code', 'Git history']);
    expect(created.every(c => c.parentId === 'DEV1' && c.parentDir === 'C:/vaults/dev')).toBe(true);
  });

  it('cancel at save keeps the dialog open with its form (review M24)', async () => {
    previewDocWatch.mockResolvedValue({ success: true, items: [] });
    const onClose = vi.fn();
    await act(async () => {
      render(<ConfigureDocWatchModal vault={devVault()} initialPath="C:/notes" onClose={onClose} onSuccess={() => {}} />);
    });
    await waitFor(() => expect(mv().analyzeRepoFolder).toHaveBeenCalledWith('C:/notes'));
    mv().analyzeRepoFolder.mockResolvedValue({ success: true, data: repo });
    const field = screen.getByDisplayValue('C:/notes');
    await userEvent.clear(field);
    await userEvent.type(field, 'C:/dev/Orchard');
    await userEvent.click(screen.getByRole('button', { name: /Scan and preview/i }));
    await userEvent.click(await screen.findByRole('button', { name: /Save this watch/i }));
    const dialog = await screen.findByRole('dialog', { name: 'Git repository' });
    await userEvent.click(within(dialog).getByText('Cancel'));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Git repository' })).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Save this watch/i })).toBeInTheDocument();
    expect(mv().setDocWatch).not.toHaveBeenCalled();
  });

  it('editing an existing target never re-asks', async () => {
    await act(async () => {
      render(<ConfigureDocWatchModal vault={devVault([{ path: 'C:/dev/Orchard', enabled: true }])} initialPath="C:/dev/Orchard" onClose={() => {}} onSuccess={() => {}} />);
    });
    expect(mv().analyzeRepoFolder).not.toHaveBeenCalled();
  });
});
