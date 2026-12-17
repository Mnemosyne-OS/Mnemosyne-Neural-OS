// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RepoReclassifyCard — the way back for a vault that ingested a whole repo
 * (doc 204 §8), through the modal's reclassify mode.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import RepoReclassifyCard from './RepoReclassifyCard';
import { clearRepoAnalysisCache } from './repoAnalysisCache';

type Fn = ReturnType<typeof vi.fn>;
const mv = () => window.mnemo.vault as unknown as { analyzeRepoFolder: Fn; create: Fn; setDocWatch: Fn; reclassifyRepo: Fn };

const repo: RepoFolderAnalysis = {
  isRepo: true, repoRoot: 'C:/dev/Orchard', isRepoRoot: true, name: 'Orchard',
  docs: { files: 3, readableFiles: 3, extensions: ['.md'] },
  code: [{ language: 'kotlin', files: 40, readableFiles: 40, extensions: ['.kt'] }],
  config: { files: 0, readableFiles: 0, extensions: [] },
  commits: 87, totalFiles: 43, truncated: false,
};
const vault = (extensions: string[]) => ({
  id: 'dev-id', absolutePath: 'C:/ws/dev', displayName: 'Développement',
  docWatchTargets: [{ path: 'C:/dev/Orchard', enabled: true, extensions }],
});

beforeEach(() => {
  clearRepoAnalysisCache();
  mv().analyzeRepoFolder.mockReset().mockResolvedValue({ success: true, data: repo });
  mv().setDocWatch.mockReset().mockResolvedValue({ success: true });
  mv().create.mockReset().mockImplementation(async (o: { displayName: string; parentDir: string }) => ({
    success: true, manifest: { id: `id-${o.displayName}`, displayName: o.displayName, absolutePath: `${o.parentDir}/${o.displayName}`, type: 'DEV' },
  }));
  mv().reclassifyRepo.mockReset().mockImplementation(async (a: { dryRun?: boolean }) => (a.dryRun
    ? { success: true, data: { codeSources: 40, deletedKept: 12, gitCommits: 87 } }
    : { success: true, data: { background: true } }));
});
afterEach(() => {
  cleanup();
  mv().analyzeRepoFolder.mockResolvedValue({ success: true, data: { isRepo: false } });
});

describe('RepoReclassifyCard', () => {
  it('says nothing for a vault whose target is already a split child (docs only)', async () => {
    await act(async () => { render(<RepoReclassifyCard vault={vault(['.md'])} onDone={vi.fn()} />); });
    await waitFor(() => expect(mv().analyzeRepoFolder).toHaveBeenCalled());
    expect(screen.queryByTestId('repo-reclassify-card')).toBeNull();
  });

  it('a mixed vault: counts first, nothing removed before Confirm, then children made and the old vault reclassified', async () => {
    const onDone = vi.fn();
    await act(async () => { render(<RepoReclassifyCard vault={vault([])} onDone={onDone} />); });
    fireEvent.click(within(await screen.findByTestId('repo-reclassify-card')).getByText('Reclassify'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('repo-tile-docs')).toHaveTextContent('Stays in Développement');
    expect(within(dialog).queryByText('All in one vault')).toBeNull();

    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Reclassify' })); });
    const leaving = await screen.findByTestId('reclassify-leaving');
    expect(leaving).toHaveTextContent('Leaving Développement: 40 code files, 87 commits.');
    // Gone files' memory stays, and the window says so before Confirm (review T1).
    expect(leaving).toHaveTextContent('12 memories of files already deleted from disk stay in Développement.');
    expect(mv().reclassifyRepo.mock.calls).toHaveLength(1);
    expect(mv().reclassifyRepo.mock.calls[0]![0]).toMatchObject({ dryRun: true, keepExtensions: ['.md'], forgetExtensions: ['.kt'], removeGit: true });
    expect(mv().create).not.toHaveBeenCalled();

    await act(async () => { fireEvent.click(within(dialog).getByText('Confirm')); });
    // The deletions run in the background (doc 204 §12): the window says so, it does not wait for them.
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('Développement is sorted. It lets go of its code and commits in the background; the app stays usable.'));
    expect(mv().create.mock.calls.map(c => c[0].displayName)).toEqual(['Code', 'Git history']);
    expect(mv().reclassifyRepo.mock.calls[1]![0].dryRun).toBeUndefined();
  });

  it('changing the choice after the counts asks them again', async () => {
    await act(async () => { render(<RepoReclassifyCard vault={vault([])} onDone={vi.fn()} />); });
    fireEvent.click(within(await screen.findByTestId('repo-reclassify-card')).getByText('Reclassify'));
    const dialog = await screen.findByRole('dialog');
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Reclassify' })); });
    await screen.findByTestId('reclassify-leaving');
    fireEvent.click(within(dialog).getByTestId('repo-tile-git'));
    expect(screen.queryByTestId('reclassify-leaving')).toBeNull();
    expect(within(dialog).queryByText('Confirm')).toBeNull();
  });
});
