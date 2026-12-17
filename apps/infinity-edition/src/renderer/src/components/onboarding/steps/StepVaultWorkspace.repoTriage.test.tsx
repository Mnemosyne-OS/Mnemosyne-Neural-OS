// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepVaultWorkspace — the git step's project folders go through the repo
 * triage like every other folder door (doc 204 §4.1): a repo is asked its
 * split before its project sub-vault is made.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent, within } from '@testing-library/react';
import StepVaultWorkspace from './StepVaultWorkspace';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

type Fn = ReturnType<typeof vi.fn>;
const mv = () => window.mnemo.vault as unknown as {
  initialize: Fn; analyzeRepoFolder: Fn; create: Fn; setDocWatch: Fn; rescan: Fn; getConfig: Fn;
};

const DEV = { id: 'dev-id', displayName: 'Développement', absolutePath: '/ws/dev', type: 'DEV' };
const repo: RepoFolderAnalysis = {
  isRepo: true, repoRoot: 'C:/code/orchard', isRepoRoot: true, name: 'orchard',
  docs: { files: 2, readableFiles: 2, extensions: ['.md'] },
  code: [{ language: 'python', files: 3, readableFiles: 3, extensions: ['.py'] }],
  config: { files: 0, readableFiles: 0, extensions: [] },
  commits: 12, totalFiles: 5, truncated: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mv().initialize.mockResolvedValue({ success: true, config: {}, vaults: [DEV] });
  mv().setDocWatch.mockResolvedValue({ success: true });
  mv().create.mockImplementation(async (o: { displayName: string; parentDir: string }) => ({
    success: true,
    manifest: { id: `id-${o.displayName}`, displayName: o.displayName, absolutePath: `${o.parentDir}/${o.displayName}`, type: 'DEV', createdAt: new Date().toISOString() },
  }));
});
afterEach(() => {
  cleanup();
  mv().analyzeRepoFolder.mockResolvedValue({ success: true, data: { isRepo: false } });
});

async function createWorkspace() {
  render(
    <StepVaultWorkspace
      profile={{}} aiName="Mnemosyne" identity={['developer']}
      workspaceFolders={['C:\\code\\orchard']} workspaceRepos={[]} onNext={vi.fn()}
    />,
  );
  const btn = (await screen.findByText('onboarding.continue')).closest('button') as HTMLButtonElement;
  await waitFor(() => expect(btn.disabled).toBe(false));
  fireEvent.click(btn);
}

describe('StepVaultWorkspace — a project folder that is a git repo', () => {
  it('asks the triage; the split hangs under the DEV vault and the old project sub-vault is not made', async () => {
    mv().analyzeRepoFolder.mockResolvedValue({ success: true, data: repo });
    await createWorkspace();
    const dialog = await screen.findByRole('dialog');
    expect(mv().analyzeRepoFolder).toHaveBeenCalledWith('C:/code/orchard');
    fireEvent.click(within(dialog).getByText('repoTriage.create'));
    await waitFor(() => expect(mv().create).toHaveBeenCalledTimes(4));
    expect(mv().create.mock.calls[0]![0]).toMatchObject({ parentDir: '/ws/dev', parentId: 'dev-id', displayName: 'orchard' });
    // No watch on a project vault with the whole repo as DOCUMENT: that was the soup.
    expect(mv().setDocWatch.mock.calls.some(c => c[1]?.customSpine === 'DOCUMENT')).toBe(false);
  });

  it('cancel leaves the folder unwatched, and the workspace still finishes', async () => {
    mv().analyzeRepoFolder.mockResolvedValue({ success: true, data: repo });
    await createWorkspace();
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByText('repoTriage.cancel'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(mv().create).not.toHaveBeenCalled();
    expect(mv().setDocWatch.mock.calls.some(c => c[1]?.path === 'C:/code/orchard')).toBe(false);
  });

  it('a plain folder keeps its project sub-vault, as before', async () => {
    await createWorkspace();
    await waitFor(() => expect(mv().setDocWatch.mock.calls.some(c => c[1]?.path === 'C:/code/orchard')).toBe(true));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mv().create.mock.calls[0]![0]).toMatchObject({ parentId: 'dev-id', displayName: 'orchard' });
  });
});
