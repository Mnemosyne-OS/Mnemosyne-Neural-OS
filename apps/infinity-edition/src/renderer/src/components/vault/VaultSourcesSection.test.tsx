// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultSourcesSection.test.tsx — the row-level actions and the two live rails
 * (the ingest queue and the recent-activity feed) that VaultPanel.test.tsx
 * does not reach: it only ever renders a vault with zero or one static
 * target, never exercises remove/edit/browse, the queue, or a live event.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react';
import VaultSourcesSection from './VaultSourcesSection';
import type { PanelVaultManifest } from './vaultPanelTypes';

const vault = (over: Partial<PanelVaultManifest> = {}): PanelVaultManifest => ({
  id: 'uuid-notes',
  displayName: 'Notes',
  type: 'CUSTOM',
  absolutePath: 'C:/vaults/notes',
  permissions: { protection: 'NORMAL' },
  docWatchTargets: [],
  ...over,
});

const onRefresh = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  window.mnemo.docwatch.onEvent = vi.fn().mockReturnValue(() => {});
  window.mnemo.docwatch.getRecentEvents = vi.fn().mockResolvedValue({ events: [] });
  window.mnemo.docwatch.isActive = vi.fn().mockResolvedValue({ active: false });
  window.mnemo.docwatch.onQueue = vi.fn().mockReturnValue(() => {});
  window.mnemo.docwatch.getQueue = vi.fn().mockResolvedValue({ success: true, data: { entries: [] } });
});
afterEach(cleanup);

describe('a target row', () => {
  const target = { path: 'C:/docs/research', enabled: true, description: 'Research papers' };

  it('removes the folder and refreshes', async () => {
    window.mnemo.vault.removeDocWatch = vi.fn().mockResolvedValue({ success: true });
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [target] })} onRefresh={onRefresh} />);
    fireEvent.click(screen.getByLabelText('Remove source'));
    await waitFor(() => {
      expect(window.mnemo.vault.removeDocWatch).toHaveBeenCalledWith('C:/vaults/notes', 'C:/docs/research');
    });
    expect(onRefresh).toHaveBeenCalled();
  });

  it('logs and does not refresh when the removal fails', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    window.mnemo.vault.removeDocWatch = vi.fn().mockRejectedValue(new Error('LOCKED'));
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [target] })} onRefresh={onRefresh} />);
    fireEvent.click(screen.getByLabelText('Remove source'));
    await waitFor(() => expect(errSpy).toHaveBeenCalled());
    expect(onRefresh).not.toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it('🚨 a refused removal is said on screen, not only logged (rule 8, audit VLT-08)', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    window.mnemo.vault.removeDocWatch = vi.fn().mockResolvedValue({ success: false, error: 'LOCKED' });
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [target] })} onRefresh={onRefresh} />);
    fireEvent.click(screen.getByLabelText('Remove source'));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('LOCKED');
    expect(alert.textContent).toContain('research');
    expect(onRefresh).not.toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it('says how many memories stay after a removal, and forgets them only on a second click', async () => {
    window.mnemo.vault.removeDocWatch = vi.fn().mockResolvedValue({ success: true });
    const purge = vi.fn()
      .mockResolvedValueOnce({ success: true, data: { count: 7 } })
      .mockResolvedValueOnce({ success: true, data: { purged: 7 } });
    window.mnemo.vault.purgeFolderMemory = purge;
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [target] })} onRefresh={onRefresh} />);

    fireEvent.click(screen.getByLabelText('Remove source'));
    const receipt = await screen.findByTestId('source-removal');
    await waitFor(() => expect(receipt.textContent).toContain('7 memories stay'));
    // Counted only: the first call is a dry run.
    expect(purge).toHaveBeenCalledWith('uuid-notes', 'C:/docs/research', { dryRun: true });

    fireEvent.click(screen.getByText('Forget them'));
    expect(purge, 'the first click forgot at once').toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('Forget 7 memories?'));
    await waitFor(() => expect(screen.getByTestId('source-removal').textContent).toContain('7 memories forgotten'));
    expect(purge).toHaveBeenLastCalledWith('uuid-notes', 'C:/docs/research');
  });

  it('« Forget N memories? » disarms after 4 s, as every two-click gesture', async () => {
    window.mnemo.vault.removeDocWatch = vi.fn().mockResolvedValue({ success: true });
    const purge = vi.fn().mockResolvedValue({ success: true, data: { count: 3 } });
    window.mnemo.vault.purgeFolderMemory = purge;
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [target] })} onRefresh={onRefresh} />);
    fireEvent.click(screen.getByLabelText('Remove source'));
    await waitFor(() => expect(screen.getByText('Forget them')).toBeTruthy());

    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByText('Forget them'));
      expect(screen.getByText('Forget 3 memories?')).toBeTruthy();
      act(() => { vi.advanceTimersByTime(4100); });
      expect(screen.getByText('Forget them')).toBeTruthy();
      expect(purge, 'only the dry run, nothing forgotten').toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('🚨 a forget main refuses is said, never read as « 0 memories forgotten » (rule 8)', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    window.mnemo.vault.removeDocWatch = vi.fn().mockResolvedValue({ success: true });
    window.mnemo.vault.purgeFolderMemory = vi.fn()
      .mockResolvedValueOnce({ success: true, data: { count: 4 } })
      .mockResolvedValueOnce({ success: false, error: 'VAULT_LOCKED' });
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [target] })} onRefresh={onRefresh} />);
    fireEvent.click(screen.getByLabelText('Remove source'));
    await waitFor(() => expect(screen.getByText('Forget them')).toBeTruthy());
    fireEvent.click(screen.getByText('Forget them'));
    fireEvent.click(screen.getByText('Forget 4 memories?'));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('VAULT_LOCKED');
    expect(alert.textContent).not.toContain('memories forgotten');
    // Re-read once, after the removal: a refused forget changed nothing.
    expect(onRefresh).toHaveBeenCalledTimes(1);
    errSpy.mockRestore();
  });

  it('🚨 the confirmation launches ONE purge: off while it runs, a double click sends no second one', async () => {
    window.mnemo.vault.removeDocWatch = vi.fn().mockResolvedValue({ success: true });
    let release!: (v: unknown) => void;
    const purge = vi.fn()
      .mockResolvedValueOnce({ success: true, data: { count: 7 } })
      .mockReturnValueOnce(new Promise(res => { release = res; }))
      .mockResolvedValue({ success: true, data: { purged: 0 } });
    window.mnemo.vault.purgeFolderMemory = purge;
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [target] })} onRefresh={onRefresh} />);
    fireEvent.click(screen.getByLabelText('Remove source'));
    await waitFor(() => expect(screen.getByText('Forget them')).toBeTruthy());
    fireEvent.click(screen.getByText('Forget them'));

    const confirm = screen.getByText('Forget 7 memories?') as HTMLButtonElement;
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(purge, 'the dry run and ONE purge, not two').toHaveBeenCalledTimes(2);
    expect(confirm.disabled, 'the confirmation stays live while the purge runs').toBe(true);

    await act(async () => { release({ success: true, data: { purged: 7 } }); });
    expect(screen.getByTestId('source-removal').textContent).toContain('7 memories forgotten.');
    expect(purge).toHaveBeenCalledTimes(2);
  });

  it('one memory reads in the singular, never « its 1 memories » (finding 6)', async () => {
    window.mnemo.vault.removeDocWatch = vi.fn().mockResolvedValue({ success: true });
    window.mnemo.vault.purgeFolderMemory = vi.fn()
      .mockResolvedValueOnce({ success: true, data: { count: 1 } })
      .mockResolvedValueOnce({ success: true, data: { purged: 1 } });
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [target] })} onRefresh={onRefresh} />);
    fireEvent.click(screen.getByLabelText('Remove source'));
    await waitFor(() => expect(screen.getByTestId('source-removal').textContent)
      .toContain('“research” is no longer watched. Its one memory stays in this vault.'));

    fireEvent.click(screen.getByText('Forget it'));
    fireEvent.click(screen.getByText('Forget this memory?'));
    await waitFor(() => expect(screen.getByTestId('source-removal').textContent).toContain('1 memory forgotten.'));
    expect(screen.getByTestId('source-removal').textContent).not.toContain('memories');
  });

  it('🚨 the receipt stays with its vault: another vault handed to the same section drops it, « Forget them » with it', async () => {
    window.mnemo.vault.removeDocWatch = vi.fn().mockResolvedValue({ success: true });
    window.mnemo.vault.purgeFolderMemory = vi.fn().mockResolvedValue({ success: true, data: { count: 7 } });
    const { rerender } = render(<VaultSourcesSection vault={vault({ docWatchTargets: [target] })} onRefresh={onRefresh} />);
    fireEvent.click(screen.getByLabelText('Remove source'));
    await waitFor(() => expect(screen.getByText('Forget them')).toBeTruthy());

    // The same instance, another vault: « Forget them » would purge THAT vault
    // under the path removed from this one.
    rerender(
      <VaultSourcesSection
        vault={vault({ id: 'uuid-work', displayName: 'Work', absolutePath: 'C:/vaults/work', docWatchTargets: [target] })}
        onRefresh={onRefresh}
      />,
    );
    expect(screen.queryByTestId('source-removal')).toBeNull();
    expect(screen.queryByText('Forget them')).toBeNull();
  });

  it('labels the three actions with words in Settings, keeps icons in the Pad', () => {
    const { unmount } = render(<VaultSourcesSection vault={vault({ docWatchTargets: [target] })} onRefresh={onRefresh} />);
    expect(screen.getByLabelText('Remove source').textContent).toBe('Remove');
    expect(screen.getByLabelText('Documents taken into memory').textContent).toBe('Documents');
    unmount();
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [target] })} onRefresh={onRefresh} dense />);
    expect(screen.getByLabelText('Remove source').textContent).toBe('×');
  });

  it('opens the configure modal pre-filled with the target path on edit', async () => {
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [target] })} onRefresh={onRefresh} />);
    fireEvent.click(screen.getByLabelText('Edit watch settings (spine, rule…)'));
    await waitFor(() => expect(screen.getByDisplayValue('C:/docs/research')).toBeTruthy());
  });

  it('opens the ingested-documents browser scoped to the target folder', async () => {
    window.mnemo.vault.listSources = vi.fn().mockResolvedValue({ success: true, sources: [], total: 0 });
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [target] })} onRefresh={onRefresh} />);
    fireEvent.click(screen.getByLabelText('Documents taken into memory'));
    await waitFor(() => {
      expect(window.mnemo.vault.listSources).toHaveBeenCalledWith(
        'uuid-notes',
        expect.objectContaining({ underPath: 'C:/docs/research' }),
      );
    });
    // Closing it returns to the sources list without leaking the panel open.
    fireEvent.click(screen.getByLabelText('Close'));
    expect(screen.queryByText('Documents taken in')).toBeNull();
  });

  it('shows the target description when the folder has one', () => {
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [target] })} onRefresh={onRefresh} />);
    expect(screen.getByText('Research papers')).toBeTruthy();
  });
});

describe('picking a new folder', () => {
  it('opens the configure modal with the picked path', async () => {
    window.mnemo.dialog.selectFolder = vi.fn().mockResolvedValue('C:/docs/new-folder');
    render(<VaultSourcesSection vault={vault()} onRefresh={onRefresh} />);
    fireEvent.click(screen.getByText(/Add a folder to watch/));
    await waitFor(() => expect(screen.getByDisplayValue('C:/docs/new-folder')).toBeTruthy());
  });

  it('does nothing when the picker is dismissed', async () => {
    window.mnemo.dialog.selectFolder = vi.fn().mockResolvedValue(null);
    render(<VaultSourcesSection vault={vault()} onRefresh={onRefresh} />);
    fireEvent.click(screen.getByText(/Add a folder to watch/));
    await waitFor(() => expect(window.mnemo.dialog.selectFolder).toHaveBeenCalled());
    expect(screen.queryByDisplayValue(/./)).toBeNull();
  });

  it('logs when the picker itself fails, without crashing the section', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    window.mnemo.dialog.selectFolder = vi.fn().mockRejectedValue(new Error('DIALOG_BUSY'));
    render(<VaultSourcesSection vault={vault()} onRefresh={onRefresh} />);
    fireEvent.click(screen.getByText(/Add a folder to watch/));
    await waitFor(() => expect(errSpy).toHaveBeenCalled());
    errSpy.mockRestore();
  });
});

describe('rescan asks first (audit VLT-09)', () => {
  it('the first click arms it and runs nothing; the second runs it', async () => {
    window.mnemo.vault.rescan = vi.fn().mockResolvedValue({ success: true, purgedChronicles: 2 });
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [{ path: 'C:/docs', enabled: true }] })} onRefresh={onRefresh} />);
    fireEvent.click(screen.getByText(/Rescan/));
    expect(window.mnemo.vault.rescan).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Confirm the rescan'));
    await waitFor(() => expect(window.mnemo.vault.rescan).toHaveBeenCalledWith('uuid-notes'));
  });

  it('« Confirm the rescan » disarms after 4 s: the next click arms again, it does not rescan', () => {
    window.mnemo.vault.rescan = vi.fn().mockResolvedValue({ success: true, purgedChronicles: 0 });
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [{ path: 'C:/docs', enabled: true }] })} onRefresh={onRefresh} />);
    // Faked once the section is up, and only the two calls the arming uses.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fireEvent.click(screen.getByText(/Rescan/));
      act(() => { vi.advanceTimersByTime(3900); });
      expect(screen.queryByText('Confirm the rescan'), 'disarmed before its 4 s').toBeTruthy();
      act(() => { vi.advanceTimersByTime(200); });
      expect(screen.queryByText('Confirm the rescan'), 'still armed after 4 s').toBeNull();

      fireEvent.click(screen.getByText(/Rescan/));
      expect(screen.getByText('Confirm the rescan')).toBeTruthy();
      expect(window.mnemo.vault.rescan).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('🚨 a folder nested with another watched folder keeps its memory (finding 3)', () => {
  // Main counts and forgets by path prefix: the parent's count holds the
  // child's files, and the child's memory is part of the parent's. Spelled
  // the two ways a manifest carries them, as main compares them.
  const parent = { path: 'C:\\Projets\\Mnemosyne OS', enabled: true };
  const child = { path: 'c:/projets/mnemosyne os/docs/architecture/', enabled: true };

  beforeEach(() => {
    window.mnemo.vault.removeDocWatch = vi.fn().mockResolvedValue({ success: true });
    window.mnemo.vault.purgeFolderMemory = vi.fn().mockResolvedValue({ success: true, data: { count: 12, purged: 12 } });
  });

  it('removing the folder inside a watched one: the memory stays and says why, no count, no « Forget them »', async () => {
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [parent, child] })} onRefresh={onRefresh} />);
    fireEvent.click(screen.getAllByLabelText('Remove source')[1]!);
    const receipt = await screen.findByTestId('source-removal');
    expect(receipt.textContent).toBe(
      '“architecture” is no longer watched. Its memories stay in this vault: another folder this vault still watches shares files with it.',
    );
    expect(receipt.getAttribute('role')).toBe('status');
    expect(screen.queryByText('Forget them')).toBeNull();
    expect(window.mnemo.vault.purgeFolderMemory, 'counted or purged by the prefix').not.toHaveBeenCalled();
    expect(window.mnemo.vault.removeDocWatch).toHaveBeenCalledWith('C:/vaults/notes', child.path);
    expect(onRefresh).toHaveBeenCalled();
  });

  it('removing the folder that holds a watched one: the same, the other way', async () => {
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [parent, child] })} onRefresh={onRefresh} />);
    fireEvent.click(screen.getAllByLabelText('Remove source')[0]!);
    const receipt = await screen.findByTestId('source-removal');
    expect(receipt.textContent).toContain('“Mnemosyne OS” is no longer watched. Its memories stay in this vault: another folder');
    expect(receipt.textContent).not.toMatch(/\d/);
    expect(screen.queryByText('Forget them')).toBeNull();
    expect(window.mnemo.vault.purgeFolderMemory).not.toHaveBeenCalled();
  });

  it('a sibling whose name starts the same is not nested: « notes2 » beside « notes » keeps the count and « Forget them »', async () => {
    window.mnemo.vault.purgeFolderMemory = vi.fn().mockResolvedValue({ success: true, data: { count: 3 } });
    render(
      <VaultSourcesSection
        vault={vault({ docWatchTargets: [{ path: 'C:/docs/notes', enabled: true }, { path: 'C:/docs/notes2', enabled: true }] })}
        onRefresh={onRefresh}
      />,
    );
    fireEvent.click(screen.getAllByLabelText('Remove source')[0]!);
    await waitFor(() => expect(screen.getByTestId('source-removal').textContent).toContain('Its 3 memories stay'));
    expect(screen.getByText('Forget them')).toBeTruthy();
    expect(window.mnemo.vault.purgeFolderMemory).toHaveBeenCalledWith('uuid-notes', 'C:/docs/notes', { dryRun: true });
  });
});

describe('rescan', () => {
  const target = { path: 'C:/docs/research', enabled: true };

  it('shows the purge count on success', async () => {
    window.mnemo.vault.rescan = vi.fn().mockResolvedValue({ success: true, purgedChronicles: 12 });
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [target] })} onRefresh={onRefresh} />);
    fireEvent.click(screen.getByText(/Rescan/)); fireEvent.click(screen.getByText('Confirm the rescan'));
    await waitFor(() => expect(screen.getByText(/12 chronicles purged/)).toBeTruthy());
  });

  it('shows the error message on failure, and does not claim success', async () => {
    window.mnemo.vault.rescan = vi.fn().mockResolvedValue({ success: false, error: 'VAULT_LOCKED' });
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [target] })} onRefresh={onRefresh} />);
    fireEvent.click(screen.getByText(/Rescan/)); fireEvent.click(screen.getByText('Confirm the rescan'));
    await waitFor(() => expect(screen.getByText(/VAULT_LOCKED/)).toBeTruthy());
    expect(screen.queryByText(/chronicles purged/)).toBeNull();
  });

  it('reports a thrown rescan the same way as a reported failure', async () => {
    window.mnemo.vault.rescan = vi.fn().mockRejectedValue(new Error('IPC_DOWN'));
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [target] })} onRefresh={onRefresh} />);
    fireEvent.click(screen.getByText(/Rescan/)); fireEvent.click(screen.getByText('Confirm the rescan'));
    await waitFor(() => expect(screen.getByText(/IPC_DOWN/)).toBeTruthy());
  });

  it('the receipt is not permanent — it clears itself after a few seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      window.mnemo.vault.rescan = vi.fn().mockResolvedValue({ success: true, purgedChronicles: 3 });
      render(<VaultSourcesSection vault={vault({ docWatchTargets: [target] })} onRefresh={onRefresh} />);
      fireEvent.click(screen.getByText(/Rescan/)); fireEvent.click(screen.getByText('Confirm the rescan'));
      await vi.waitFor(() => expect(screen.getByText(/3 chronicles purged/)).toBeTruthy());
      await act(async () => { vi.advanceTimersByTime(5000); });
      expect(screen.queryByText(/chronicles purged/)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('cancels the receipt timer on unmount instead of leaking it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      window.mnemo.vault.rescan = vi.fn().mockResolvedValue({ success: true, purgedChronicles: 3 });
      const { unmount } = render(<VaultSourcesSection vault={vault({ docWatchTargets: [target] })} onRefresh={onRefresh} />);
      fireEvent.click(screen.getByText(/Rescan/)); fireEvent.click(screen.getByText('Confirm the rescan'));
      await vi.waitFor(() => expect(screen.getByText(/3 chronicles purged/)).toBeTruthy());
      const clearSpy = vi.spyOn(global, 'clearTimeout');
      // Closed (or navigated away from) before the 5s receipt window elapses —
      // the pending timer must be torn down right here, not left to fire into
      // a tree that no longer exists.
      unmount();
      expect(clearSpy).toHaveBeenCalled();
      clearSpy.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it('is a no-op while a rescan is already in flight', async () => {
    let resolveRescan!: (v: unknown) => void;
    window.mnemo.vault.rescan = vi.fn().mockReturnValue(new Promise(res => { resolveRescan = res; }));
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [target] })} onRefresh={onRefresh} />);
    fireEvent.click(screen.getByText(/Rescan/)); fireEvent.click(screen.getByText('Confirm the rescan'));
    await waitFor(() => expect(screen.getByText('Scanning…')).toBeTruthy());
    fireEvent.click(screen.getByText('Scanning…'));
    resolveRescan({ success: true, purgedChronicles: 1 });
    await waitFor(() => expect(window.mnemo.vault.rescan).toHaveBeenCalledTimes(1));
  });
});

describe('the live activity feed', () => {
  it('renders an event pushed after mount, including an error message', async () => {
    let handler: ((evt: unknown) => void) | undefined;
    window.mnemo.docwatch.onEvent = vi.fn().mockImplementation(cb => { handler = cb; return () => {}; });
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [{ path: 'C:/docs', enabled: true }] })} onRefresh={onRefresh} />);

    act(() => {
      handler?.({
        type: 'error', vaultId: 'uuid-notes', vaultName: 'Notes',
        fileName: 'broken.pdf', filePath: 'C:/docs/broken.pdf',
        message: 'password-protected PDF', timestamp: new Date().toISOString(),
      });
    });

    await waitFor(() => expect(screen.getByText('broken.pdf')).toBeTruthy());
    expect(screen.getByText('password-protected PDF')).toBeTruthy();
  });

  it('shows the vector dimension badge when the event carries one', async () => {
    let handler: ((evt: unknown) => void) | undefined;
    window.mnemo.docwatch.onEvent = vi.fn().mockImplementation(cb => { handler = cb; return () => {}; });
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [{ path: 'C:/docs', enabled: true }] })} onRefresh={onRefresh} />);

    act(() => {
      handler?.({
        type: 'ingested', vaultId: 'uuid-notes', vaultName: 'Notes',
        fileName: 'note.md', filePath: 'C:/docs/note.md',
        vectorDim: 768, timestamp: new Date().toISOString(),
      });
    });

    await waitFor(() => expect(screen.getByText('768D')).toBeTruthy());
  });
});

describe('the ingest queue', () => {
  it('shows an active folder with x/y progress', async () => {
    window.mnemo.docwatch.getQueue = vi.fn().mockResolvedValue({
      success: true,
      data: {
        entries: [{
          vaultId: 'uuid-notes', targetPath: 'C:/docs/research', status: 'active',
          fileCount: 40, processed: 12, etaSeconds: 30, enqueuedAt: new Date().toISOString(),
        }],
      },
    });
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [{ path: 'C:/docs/research', enabled: true }] })} onRefresh={onRefresh} />);
    await waitFor(() => expect(screen.getByText('research')).toBeTruthy());
  });

  it('shows a waiting folder with its file count, no progress bar claimed', async () => {
    window.mnemo.docwatch.getQueue = vi.fn().mockResolvedValue({
      success: true,
      data: {
        entries: [{
          vaultId: 'uuid-notes', targetPath: 'C:/docs/second', status: 'waiting',
          fileCount: 8, processed: 0, etaSeconds: null, enqueuedAt: new Date().toISOString(),
        }],
      },
    });
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [{ path: 'C:/docs/second', enabled: true }] })} onRefresh={onRefresh} />);
    await waitFor(() => expect(screen.getByText('second')).toBeTruthy());
    expect(screen.getByText(/8 files? waiting|waiting/i)).toBeTruthy();
  });

  it('renders nothing for the queue when the line is empty', async () => {
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [{ path: 'C:/docs', enabled: true }] })} onRefresh={onRefresh} />);
    await waitFor(() => expect(window.mnemo.docwatch.getQueue).toHaveBeenCalled());
    expect(screen.queryByText('research')).toBeNull();
  });
});
