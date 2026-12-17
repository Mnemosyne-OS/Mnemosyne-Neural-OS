// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExplorerMemoryCard.test.tsx — the two gestures that change what memory does
 * with a folder (doc 174 §4.1, lot 2).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ExplorerMemoryCard from './ExplorerMemoryCard';
import type { ExplorerListing, ExplorerPlaces } from './explorerTypes';

const t = (key: string, params?: Record<string, string | number>) => (params ? `${key}:${JSON.stringify(params)}` : key);

const listing = (over: Partial<ExplorerListing> = {}): ExplorerListing => ({
  path: 'C:\\Photos\\Été', name: 'Été', memory: 'none', vaultName: null, vaultId: null, watchedRoot: false, parent: 'C:\\Photos',
  overlapping: 0, chatReadable: true,
  files: [], folders: [], total: 3, counts: { all: 3, image: 2, video: 1, audio: 0, doc: 0, other: 0 }, years: [], statFailed: 0,
  ...over,
});
const places = (over: Partial<ExplorerPlaces> = {}): ExplorerPlaces => ({
  watched: [], declared: [], excluded: [],
  vaults: [{ workspaceId: 'w1', name: 'PHOTOS', workspacePath: 'C:\\vaults\\photos', private: false }],
  placesReadable: true, imageIngest: true, defaultExtensions: ['.jpg', '.pdf'],
  ...over,
});

beforeEach(() => { vi.clearAllMocks(); });

describe('ExplorerMemoryCard', () => {
  it('memorizes into an existing vault with the default extensions, then says which vault', async () => {
    vi.mocked(window.mnemo.vault.setDocWatch).mockResolvedValue({ success: true } as never);
    const onChanged = vi.fn();
    render(<ExplorerMemoryCard listing={listing()} places={places()} t={t} onChanged={onChanged} />);
    fireEvent.click(screen.getByText('explorer.memorize'));
    fireEvent.click(screen.getByText('explorer.memorizeGo'));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(window.mnemo.vault.setDocWatch).toHaveBeenCalledWith('C:\\vaults\\photos', expect.objectContaining({
      path: 'C:\\Photos\\Été', extensions: ['.jpg', '.pdf'], enabled: true,
    }));
    expect(window.mnemo.vault.create).not.toHaveBeenCalled();
    expect(onChanged.mock.calls[0]![0]).toContain('PHOTOS');
  });

  it('rolls back the vault it just made when the watch is refused, and says the refusal', async () => {
    vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:\\vaults' } as never);
    vi.mocked(window.mnemo.vault.create).mockResolvedValue({
      success: true, manifest: { id: 'n1', displayName: 'Été', absolutePath: 'C:\\vaults\\ete', type: 'CREATIVE' },
    } as never);
    vi.mocked(window.mnemo.vault.setDocWatch).mockResolvedValue({ success: false, error: 'TARGET_OVERLAP' } as never);
    vi.mocked(window.mnemo.vault.delete).mockResolvedValue({ success: true } as never);
    const onChanged = vi.fn();
    render(<ExplorerMemoryCard listing={listing()} places={places({ vaults: [] })} t={t} onChanged={onChanged} />);
    fireEvent.click(screen.getByText('explorer.memorize'));
    fireEvent.click(screen.getByText('explorer.memorizeGo'));
    expect(await screen.findByRole('alert')).toHaveTextContent('explorer.error.TARGET_OVERLAP');
    // Our own seconds-old vault goes; the person's files are never touched.
    expect(window.mnemo.vault.delete).toHaveBeenCalledWith({ path: 'C:\\vaults\\ete', deleteDocs: false });
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('« Ne jamais mémoriser » asks main to exclude the folder', async () => {
    vi.mocked(window.mnemo.explorer.setNever).mockResolvedValue({
      success: true, data: { scope: 'vault', path: 'C:\\Photos\\Été', vaultName: 'PHOTOS', rewatched: false, applied: true },
    });
    const onChanged = vi.fn();
    render(<ExplorerMemoryCard listing={listing({ memory: 'mem', vaultName: 'PHOTOS', vaultId: 'w1' })} places={places()} t={t} onChanged={onChanged} />);
    fireEvent.click(screen.getByText('explorer.never'));
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith('explorer.neverDone'));
    expect(window.mnemo.explorer.setNever).toHaveBeenCalledWith({ path: 'C:\\Photos\\Été', never: true });
  });

  it('offers no exclusion on the folder a vault watches itself', () => {
    render(<ExplorerMemoryCard listing={listing({ memory: 'mem', vaultName: 'PHOTOS', watchedRoot: true })} places={places()} t={t} onChanged={vi.fn()} />);
    expect(screen.queryByText('explorer.never')).toBeNull();
    expect(screen.getByText('explorer.watchedRootNote')).toBeInTheDocument();
  });

  it('says which of the three truths « allow » produced', async () => {
    const cases: Array<[{ scope: 'vault' | 'places'; rewatched: boolean }, string]> = [
      [{ scope: 'places', rewatched: false }, 'explorer.allowPlaces'],
      [{ scope: 'vault', rewatched: true }, 'explorer.allowDone'],
      [{ scope: 'vault', rewatched: false }, 'explorer.allowSaved'],
    ];
    for (const [data, want] of cases) {
      vi.mocked(window.mnemo.explorer.setNever).mockResolvedValueOnce({ success: true, data: { ...data, path: 'x', vaultName: null, applied: true } });
      const onChanged = vi.fn();
      const { unmount } = render(<ExplorerMemoryCard listing={listing({ memory: 'excluded' })} places={places()} t={t} onChanged={onChanged} />);
      fireEvent.click(screen.getByText('explorer.allow'));
      await waitFor(() => expect(onChanged).toHaveBeenCalledWith(want));
      unmount();
    }
  });

  it('offers no « Mémoriser » on a folder that holds or sits in a watched folder, and says why', () => {
    render(<ExplorerMemoryCard listing={listing({ overlapping: 2 })} places={places()} t={t} onChanged={vi.fn()} />);
    expect(screen.queryByText('explorer.memorize')).toBeNull();
    expect(screen.getByText('explorer.overlapNote:{"count":2}')).toBeInTheDocument();
    // « Ne jamais mémoriser » stays: excluding is never a double read.
    expect(screen.getByText('explorer.never')).toBeInTheDocument();
  });

  it('says « at the next launch » when no watcher could apply the exclusion now', async () => {
    vi.mocked(window.mnemo.explorer.setNever).mockResolvedValue({
      success: true, data: { scope: 'vault', path: 'x', vaultName: 'PHOTOS', rewatched: false, applied: false },
    });
    const onChanged = vi.fn();
    render(<ExplorerMemoryCard listing={listing({ memory: 'mem', vaultName: 'PHOTOS' })} places={places()} t={t} onChanged={onChanged} />);
    fireEvent.click(screen.getByText('explorer.never'));
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith('explorer.neverSaved'));
  });

  it('an excluded folder says how many memories it left, and forgets them only on a second click that names the number', async () => {
    const forget = vi.mocked(window.mnemo.explorer.forgetExcluded);
    forget.mockResolvedValueOnce({ success: true, data: { count: 54, vaultName: 'MNEMOSYNE_OS' } })
      .mockResolvedValueOnce({ success: true, data: { count: 54, vaultName: 'MNEMOSYNE_OS' } });
    const onChanged = vi.fn();
    render(<ExplorerMemoryCard listing={listing({ memory: 'excluded' })} places={places()} t={t} onChanged={onChanged} />);
    expect(await screen.findByText('explorer.forgetCount:{"count":54}')).toBeInTheDocument();
    expect(forget).toHaveBeenCalledWith({ path: 'C:\\Photos\\Été', dryRun: true });
    fireEvent.click(screen.getByText('explorer.forget'));
    // The first click only asks: nothing is forgotten yet.
    expect(forget).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('explorer.forgetConfirm:{"count":54}'));
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith('explorer.forgotDone:{"count":54}'));
    expect(forget).toHaveBeenLastCalledWith({ path: 'C:\\Photos\\Été' });
    expect(screen.queryByText('explorer.forget')).not.toBeInTheDocument();
  });

  it('an excluded folder with nothing left, or a folder in memory, offers no « forget »', async () => {
    const forget = vi.mocked(window.mnemo.explorer.forgetExcluded);
    forget.mockResolvedValueOnce({ success: true, data: { count: 0, vaultName: 'PHOTOS' } });
    const { unmount } = render(<ExplorerMemoryCard listing={listing({ memory: 'excluded' })} places={places()} t={t} onChanged={vi.fn()} />);
    await waitFor(() => expect(forget).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('explorer.forget')).not.toBeInTheDocument();
    unmount();
    render(<ExplorerMemoryCard listing={listing({ memory: 'mem', vaultName: 'PHOTOS' })} places={places()} t={t} onChanged={vi.fn()} />);
    expect(forget).toHaveBeenCalledTimes(1);
  });

  it('marks a private vault in the list', () => {
    render(<ExplorerMemoryCard listing={listing()} places={places({ vaults: [{ workspaceId: 'w9', name: 'JOURNAL', workspacePath: 'C:\\v\\j', private: true }] })} t={t} onChanged={vi.fn()} />);
    fireEvent.click(screen.getByText('explorer.memorize'));
    expect(screen.getByRole('option', { name: 'JOURNAL explorer.vaultPrivate' })).toBeInTheDocument();
  });

  it('warns, before the click, that films and sounds stay out', () => {
    render(<ExplorerMemoryCard listing={listing()} places={places()} t={t} onChanged={vi.fn()} />);
    expect(screen.getByText('explorer.memReadsNote')).toBeInTheDocument();
  });

  it('a git repo is offered its split under the chosen vault, and the vault itself never watches it (doc 204)', async () => {
    const repo = {
      isRepo: true, repoRoot: 'C:/dev/Orchard', isRepoRoot: true, name: 'Orchard',
      docs: { files: 2, readableFiles: 2, extensions: ['.md'] },
      code: [{ language: 'python', files: 3, readableFiles: 3, extensions: ['.py'] }],
      config: { files: 0, readableFiles: 0, extensions: [] },
      commits: 12, totalFiles: 5, truncated: false,
    };
    vi.mocked(window.mnemo.vault.analyzeRepoFolder).mockResolvedValueOnce({ success: true, data: repo } as never);
    vi.mocked(window.mnemo.vault.getManifest).mockResolvedValueOnce({ success: true, manifest: { id: 'photos-id' } } as never);
    vi.mocked(window.mnemo.vault.setDocWatch).mockResolvedValue({ success: true } as never);
    vi.mocked(window.mnemo.vault.create).mockImplementation((async (o: { displayName: string; parentDir: string }) => ({
      success: true,
      manifest: { id: `id-${o.displayName}`, displayName: o.displayName, absolutePath: `${o.parentDir}\\${o.displayName}`, type: 'DEV', createdAt: new Date().toISOString() },
    })) as never);
    const onChanged = vi.fn();
    render(<ExplorerMemoryCard listing={listing({ path: 'C:\\dev\\Orchard', name: 'Orchard' })} places={places()} t={t} onChanged={onChanged} />);
    fireEvent.click(screen.getByText('explorer.memorize'));
    fireEvent.click(screen.getByText('explorer.memorizeGo'));
    fireEvent.click(await screen.findByText('Create the vaults'));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(vi.mocked(window.mnemo.vault.create).mock.calls[0]![0]).toMatchObject({ parentDir: 'C:\\vaults\\photos', parentId: 'photos-id', displayName: 'Orchard' });
    expect(vi.mocked(window.mnemo.vault.setDocWatch).mock.calls.some(c => c[0] === 'C:\\vaults\\photos')).toBe(false);
    expect(onChanged.mock.calls[0]![0]).toContain('Orchard');
  });
});
