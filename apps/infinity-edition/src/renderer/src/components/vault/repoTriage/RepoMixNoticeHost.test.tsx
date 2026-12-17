// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RepoMixNoticeHost — the startup notice for vaults that ingested a git repo
 * whole (doc 204 §11): once per session, never over another modal, never for
 * a vault dismissed for good, and sorting goes through the triage window.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import RepoMixNoticeHost from './RepoMixNoticeHost';
import { NOTICE_DISMISSED_KEY, NOTICE_LATER_KEY } from './repoMixNoticeModel';
import { WHATS_NEW_CLOSED_EVENT } from '../../whatsNew/whatsNewModel';

type Fn = ReturnType<typeof vi.fn>;
const mv = () => window.mnemo.vault as unknown as { mixedRepoVaults: Fn };

const analysis: RepoFolderAnalysis = {
  isRepo: true, repoRoot: 'C:/dev/Orchard', isRepoRoot: true, name: 'Orchard',
  docs: { files: 3, readableFiles: 3, extensions: ['.md'] },
  code: [{ language: 'kotlin', files: 40, readableFiles: 40, extensions: ['.kt'] }],
  config: { files: 0, readableFiles: 0, extensions: [] },
  commits: 87, totalFiles: 43, truncated: false,
};
const mixed = (id: string, name: string) => ({
  vault: { id, displayName: name, absolutePath: `C:/ws/${id}` },
  targetPath: 'C:/dev/Orchard', targetExtensions: [], analysis,
});

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  mv().mixedRepoVaults.mockReset().mockResolvedValue({ success: true, vaults: [mixed('dev', 'Développement')], partial: false });
});
afterEach(() => {
  cleanup();
  mv().mixedRepoVaults.mockResolvedValue({ success: true, vaults: [], partial: false });
});

describe('RepoMixNoticeHost', () => {
  it('raises the notice after its delay, with the vault and what the repo holds', async () => {
    await act(async () => { render(<RepoMixNoticeHost delayMs={5} />); });
    const notice = await screen.findByTestId('repo-mix-notice');
    expect(within(notice).getByText('Développement')).toBeTruthy();
    expect(notice).toHaveTextContent('Orchard: 3 docs, 40 code files and 87 commits mixed in one vault');
  });

  it('says nothing when no vault is mixed', async () => {
    mv().mixedRepoVaults.mockResolvedValue({ success: true, vaults: [], partial: false });
    await act(async () => { render(<RepoMixNoticeHost delayMs={5} />); });
    await waitFor(() => expect(mv().mixedRepoVaults).toHaveBeenCalled());
    expect(screen.queryByTestId('repo-mix-notice')).toBeNull();
  });

  it('never raises a vault dismissed for good, and « Ne plus me le dire » remembers it', async () => {
    localStorage.setItem(NOTICE_DISMISSED_KEY, JSON.stringify(['old']));
    mv().mixedRepoVaults.mockResolvedValue({ success: true, vaults: [mixed('old', 'Ancien'), mixed('dev', 'Développement')], partial: false });
    await act(async () => { render(<RepoMixNoticeHost delayMs={5} />); });
    const notice = await screen.findByTestId('repo-mix-notice');
    expect(within(notice).queryByText('Ancien')).toBeNull();
    fireEvent.click(within(screen.getByTestId('repo-mix-row-dev')).getByText('Do not ask again'));
    expect(JSON.parse(localStorage.getItem(NOTICE_DISMISSED_KEY)!)).toEqual(['old', 'dev']);
    await waitFor(() => expect(screen.queryByTestId('repo-mix-notice')).toBeNull());
  });

  it('« Plus tard » closes it for the session: a remount asks nothing', async () => {
    await act(async () => { render(<RepoMixNoticeHost delayMs={5} />); });
    fireEvent.click(await screen.findByText('Later'));
    expect(sessionStorage.getItem(NOTICE_LATER_KEY)).toBe('1');
    cleanup();
    mv().mixedRepoVaults.mockClear();
    await act(async () => { render(<RepoMixNoticeHost delayMs={5} />); });
    await new Promise(r => setTimeout(r, 30));
    expect(mv().mixedRepoVaults).not.toHaveBeenCalled();
  });

  it('never opens over another modal: it waits for What\'s new to close', async () => {
    const other = document.createElement('div');
    other.setAttribute('aria-modal', 'true');
    document.body.appendChild(other);
    await act(async () => { render(<RepoMixNoticeHost delayMs={5} />); });
    await new Promise(r => setTimeout(r, 30));
    expect(mv().mixedRepoVaults).not.toHaveBeenCalled();
    other.remove();
    await act(async () => { window.dispatchEvent(new Event(WHATS_NEW_CLOSED_EVENT)); });
    expect(await screen.findByTestId('repo-mix-notice')).toBeTruthy();
  });

  it('keeps waiting when the notes closed to open another window (« Become a partner »)', async () => {
    const other = document.createElement('div');
    other.setAttribute('aria-modal', 'true');
    document.body.appendChild(other);
    await act(async () => { render(<RepoMixNoticeHost delayMs={5} />); });
    await new Promise(r => setTimeout(r, 30));
    other.remove();
    await act(async () => { window.dispatchEvent(new CustomEvent(WHATS_NEW_CLOSED_EVENT, { detail: { via: 'action' } })); });
    await new Promise(r => setTimeout(r, 30));
    expect(mv().mixedRepoVaults).not.toHaveBeenCalled();
  });

  it('« Trier » opens the triage window in its reclassify mode; nothing changes from the notice', async () => {
    await act(async () => { render(<RepoMixNoticeHost delayMs={5} />); });
    fireEvent.click(within(await screen.findByTestId('repo-mix-row-dev')).getByText('Sort'));
    const triage = await screen.findByRole('dialog', { name: 'Git repository' });
    expect(within(triage).getByTestId('repo-tile-docs')).toHaveTextContent('Stays in Développement');
    expect(within(triage).getByRole('button', { name: 'Reclassify' })).toBeTruthy();
  });
});
