// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The repo triage gate and its modal (doc 204 §3.1, §3.5), through a host
 * component the way a door uses them.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { useRepoTriage, type RepoTriageOutcome } from './useRepoTriage';

const NOW_ISO = () => new Date().toISOString();

const orchard: RepoFolderAnalysis = {
  isRepo: true, repoRoot: 'C:/dev/Orchard', isRepoRoot: true, name: 'Orchard',
  docs: { files: 2, readableFiles: 2, extensions: ['.md'] },
  code: [
    // Kotlin is read for a split target since doc 204 §7; Go is still not.
    { language: 'kotlin', files: 40, readableFiles: 40, extensions: ['.kt'] },
    { language: 'go', files: 5, readableFiles: 0, extensions: [] },
    { language: 'python', files: 6, readableFiles: 6, extensions: ['.py'] },
  ],
  config: { files: 1, readableFiles: 1, extensions: ['.json'] },
  commits: 87, totalFiles: 50, truncated: false,
};

type Fn = ReturnType<typeof vi.fn>;
const vault = () => window.mnemo.vault as unknown as { analyzeRepoFolder: Fn; create: Fn; setDocWatch: Fn; getConfig: Fn; delete: Fn };

function Host({ onOutcome }: { onOutcome: (o: RepoTriageOutcome) => void }) {
  const triage = useRepoTriage();
  useEffect(() => {
    void triage.ask('C:\\dev\\Orchard').then(onOutcome);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ask once, as a door does on a pick
  }, []);
  return <>{triage.modal}</>;
}

async function openWith(answer: unknown) {
  vault().analyzeRepoFolder.mockResolvedValue(answer);
  const onOutcome = vi.fn();
  await act(async () => { render(<Host onOutcome={onOutcome} />); });
  return onOutcome;
}

beforeEach(() => {
  vault().analyzeRepoFolder.mockReset();
  vault().create.mockReset();
  vault().setDocWatch.mockReset().mockResolvedValue({ success: true });
  vault().getConfig.mockReset().mockResolvedValue({ success: true, rootPath: 'C:/ws' });
});

describe('useRepoTriage — the gate', () => {
  it('a plain folder answers "ordinary" and shows nothing', async () => {
    const onOutcome = await openWith({ success: true, data: { isRepo: false } });
    await waitFor(() => expect(onOutcome).toHaveBeenCalledWith({ kind: 'ordinary' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a core too old to analyse answers "ordinary", never an error screen on every folder', async () => {
    const onOutcome = await openWith({ success: false, error: 'CORE_OUTDATED' });
    await waitFor(() => expect(onOutcome).toHaveBeenCalledWith({ kind: 'ordinary' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('an analysis that fails shows the error, offers the ordinary path, and no Create', async () => {
    const onOutcome = await openWith({ success: false, error: 'ANALYZE_TIMEOUT' });
    expect(await screen.findByRole('alert')).toHaveTextContent('ANALYZE_TIMEOUT');
    expect(screen.queryByText('Create the vaults')).toBeNull();
    fireEvent.click(screen.getByText('All in one vault'));
    await waitFor(() => expect(onOutcome).toHaveBeenCalledWith({ kind: 'ordinary' }));
  });
});

describe('RepoTriageModal — a repo', () => {
  it('shows the counts, keeps the three readable children, keeps Kotlin, and marks Go unread', async () => {
    await openWith({ success: true, data: orchard });
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('GIT REPOSITORY · ORCHARD · 50 FILES · 87 COMMITS');
    for (const key of ['docs', 'code', 'git']) {
      expect(screen.getByTestId(`repo-tile-${key}`)).toHaveAttribute('aria-checked', 'true');
    }
    expect(screen.getByRole('button', { name: /^Kotlin · 40$/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Go · 5 · not read/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Python · 6/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('nothing is created before the answer; "Create the vaults" creates the parent and its children', async () => {
    vault().create.mockImplementation(async (o: { displayName: string; parentDir: string }) => ({
      success: true,
      manifest: { id: `id-${o.displayName}`, displayName: o.displayName, absolutePath: `${o.parentDir}/${o.displayName}`, type: 'DEV', createdAt: NOW_ISO() },
    }));
    const onOutcome = await openWith({ success: true, data: orchard });
    await screen.findByRole('dialog');
    expect(vault().create).not.toHaveBeenCalled();
    expect(vault().setDocWatch).not.toHaveBeenCalled();

    await act(async () => { fireEvent.click(screen.getByText('Create the vaults')); });
    await waitFor(() => expect(onOutcome).toHaveBeenCalledWith(expect.objectContaining({ kind: 'split' })));
    expect(vault().create.mock.calls.map(c => c[0].displayName)).toEqual(['Orchard', 'Docs', 'Code', 'Git history']);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a child unticked is not created', async () => {
    vault().create.mockImplementation(async (o: { displayName: string; parentDir: string }) => ({
      success: true,
      manifest: { id: `id-${o.displayName}`, displayName: o.displayName, absolutePath: `${o.parentDir}/${o.displayName}`, type: 'DEV', createdAt: NOW_ISO() },
    }));
    await openWith({ success: true, data: orchard });
    fireEvent.click(await screen.findByTestId('repo-tile-git'));
    expect(screen.getByTestId('repo-tile-git')).toHaveAttribute('aria-checked', 'false');
    await act(async () => { fireEvent.click(screen.getByText('Create the vaults')); });
    await waitFor(() => expect(vault().create).toHaveBeenCalledTimes(3));
    expect(vault().create.mock.calls.map(c => c[0].displayName)).toEqual(['Orchard', 'Docs', 'Code']);
  });

  it('"All in one vault" and Escape create nothing', async () => {
    const ordinary = await openWith({ success: true, data: orchard });
    fireEvent.click(await screen.findByText('All in one vault'));
    await waitFor(() => expect(ordinary).toHaveBeenCalledWith({ kind: 'ordinary' }));
    expect(vault().create).not.toHaveBeenCalled();
  });

  it('Escape cancels', async () => {
    const onOutcome = await openWith({ success: true, data: orchard });
    await screen.findByRole('dialog');
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(onOutcome).toHaveBeenCalledWith({ kind: 'cancel' }));
    expect(vault().create).not.toHaveBeenCalled();
  });

  it('a click outside the window cancels (review M26)', async () => {
    const onOutcome = await openWith({ success: true, data: orchard });
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByTestId('repo-triage-overlay'));
    await waitFor(() => expect(onOutcome).toHaveBeenCalledWith({ kind: 'cancel' }));
  });

  it('Escape does nothing while the vaults are being created (review M25)', async () => {
    let release: (v: unknown) => void = () => {};
    vault().create.mockImplementation(() => new Promise(r => { release = r; }));
    const onOutcome = await openWith({ success: true, data: orchard });
    await screen.findByRole('dialog');
    await act(async () => { fireEvent.click(screen.getByText('Create the vaults')); });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onOutcome).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
    await act(async () => { release({ success: false, error: 'stop' }); });
  });

  it('a repo with no document still splits into Code and Git (review M29)', async () => {
    vault().create.mockImplementation(async (o: { displayName: string; parentDir: string }) => ({
      success: true,
      manifest: { id: `id-${o.displayName}`, displayName: o.displayName, absolutePath: `${o.parentDir}/${o.displayName}`, type: 'DEV', createdAt: NOW_ISO() },
    }));
    const onOutcome = await openWith({ success: true, data: { ...orchard, docs: { files: 0, readableFiles: 0, extensions: [] } } });
    await screen.findByRole('dialog');
    expect(screen.getByTestId('repo-tile-docs')).toHaveAttribute('aria-checked', 'false');
    await act(async () => { fireEvent.click(screen.getByText('Create the vaults')); });
    await waitFor(() => expect(onOutcome).toHaveBeenCalledWith(expect.objectContaining({ kind: 'split' })));
    expect(vault().create.mock.calls.map(c => c[0].displayName)).toEqual(['Orchard', 'Code', 'Git history']);
  });

  it('a walk stopped at its cap says "at least" on every count (review T3)', async () => {
    await openWith({ success: true, data: { ...orchard, truncated: true } });
    await screen.findByRole('dialog');
    expect(screen.getByRole('button', { name: /^Kotlin · 40\+$/ })).toBeTruthy();
    expect(screen.getByTestId('repo-tile-docs')).toHaveTextContent('2+');
  });

  it('a parent name already taken is said in the modal, which stays open', async () => {
    vault().create.mockResolvedValue({
      success: true,
      manifest: { id: 'old', displayName: 'Orchard', absolutePath: 'C:/ws/Orchard', type: 'DEV', createdAt: '2026-01-01T00:00:00.000Z' },
    });
    const onOutcome = await openWith({ success: true, data: orchard });
    await screen.findByRole('dialog');
    await act(async () => { fireEvent.click(screen.getByText('Create the vaults')); });
    expect(await screen.findByRole('alert')).toHaveTextContent('A vault named Orchard already exists here');
    expect(onOutcome).not.toHaveBeenCalled();
    expect(vault().delete).not.toHaveBeenCalled();
  });
});
