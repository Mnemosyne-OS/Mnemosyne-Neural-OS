// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ObsidianExportButton.test.tsx — the chat's « write into Obsidian » button
 * (doc 174 §18): absent without a vault, direct with one, a list with several,
 * and the outcome said in words.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ObsidianExportButton } from './ObsidianExportButton';
import { loadObsidianVaults, resetObsidianVaultsCache } from './obsidianVaults';

const A = { path: 'C:\\Obs\\Perso', name: 'Perso' };
const B = { path: 'C:\\Obs\\Pro', name: 'Pro' };
const props = { answer: 'The answer', question: 'The question', sourcePaths: ['C:\\Obs\\Perso\\Plan.md'], visible: true };

describe('ObsidianExportButton', () => {
  beforeEach(() => { vi.clearAllMocks(); resetObsidianVaultsCache(); });

  it('draws nothing when Obsidian lists no vault', () => {
    const { container } = render(<ObsidianExportButton vaults={[]} {...props} />);
    expect(container.innerHTML).toBe('');
  });

  it('one vault: the click writes there, then names the note and offers to open it', async () => {
    vi.mocked(window.mnemo.obsidian.exportNote).mockResolvedValueOnce({ success: true, data: { path: 'C:\\Obs\\Perso\\_mnemosyne-notes\\n.md', name: 'n.md' } });
    render(<ObsidianExportButton vaults={[A]} {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Write into Obsidian' }));
    await waitFor(() => expect(screen.getByTestId('obsidian-written')).toBeTruthy());
    expect(window.mnemo.obsidian.exportNote).toHaveBeenCalledWith({
      vault: A.path, answer: 'The answer', question: 'The question', sourcePaths: props.sourcePaths, sourcesHeading: 'Sources',
    });
    fireEvent.click(screen.getByText('Open in Obsidian'));
    await waitFor(() => expect(window.mnemo.obsidian.openNote).toHaveBeenCalledWith({ path: 'C:\\Obs\\Perso\\_mnemosyne-notes\\n.md' }));
  });

  it('several vaults: a list first, nothing written before a choice', async () => {
    vi.mocked(window.mnemo.obsidian.exportNote).mockResolvedValueOnce({ success: true, data: { path: 'p', name: 'n.md' } });
    render(<ObsidianExportButton vaults={[A, B]} {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Write into Obsidian' }));
    expect(window.mnemo.obsidian.exportNote).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Pro' }));
    await waitFor(() => expect(window.mnemo.obsidian.exportNote).toHaveBeenCalledWith(expect.objectContaining({ vault: B.path })));
  });

  it('a refusal is said in words, an unknown code as is', async () => {
    vi.mocked(window.mnemo.obsidian.exportNote).mockResolvedValueOnce({ success: false, error: 'CORE_TOO_OLD' });
    const { unmount } = render(<ObsidianExportButton vaults={[A]} {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Write into Obsidian' }));
    await waitFor(() => expect(screen.getByTestId('obsidian-failed').textContent).toBe('This build cannot keep its notes out of memory yet. Nothing was written.'));
    unmount();
    vi.mocked(window.mnemo.obsidian.exportNote).mockResolvedValueOnce({ success: false, error: 'EACCES' });
    render(<ObsidianExportButton vaults={[A]} {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Write into Obsidian' }));
    await waitFor(() => expect(screen.getByTestId('obsidian-failed').textContent).toBe('Not written: EACCES'));
  });
});

describe('loadObsidianVaults', () => {
  beforeEach(() => { vi.clearAllMocks(); resetObsidianVaultsCache(); });
  it('nothing for who did not declare Obsidian at onboarding: main is not even asked', async () => {
    vi.mocked(window.mnemo.profile.get).mockResolvedValueOnce({ obsidianUser: false });
    expect(await loadObsidianVaults(0)).toEqual([]);
    resetObsidianVaultsCache();
    vi.mocked(window.mnemo.profile.get).mockResolvedValueOnce(null);
    expect(await loadObsidianVaults(0)).toEqual([]);
    expect(window.mnemo.obsidian.vaults).not.toHaveBeenCalled();
  });

  it('asks main once for the whole conversation, and again after a failure', async () => {
    vi.mocked(window.mnemo.profile.get).mockResolvedValue({ obsidianUser: true });
    vi.mocked(window.mnemo.obsidian.vaults).mockResolvedValueOnce({ success: false, error: 'X' });
    expect(await loadObsidianVaults(0)).toEqual([]);
    vi.mocked(window.mnemo.obsidian.vaults).mockResolvedValueOnce({ success: true, data: { vaults: [A] } });
    expect(await loadObsidianVaults(1)).toEqual([A]);
    expect(await loadObsidianVaults(2)).toEqual([A]);
    expect(window.mnemo.obsidian.vaults).toHaveBeenCalledTimes(2);
  });
});
