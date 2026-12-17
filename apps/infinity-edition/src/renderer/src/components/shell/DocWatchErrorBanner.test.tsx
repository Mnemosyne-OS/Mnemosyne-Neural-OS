// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DocWatchErrorBanner.test.tsx — a dead watcher must READ as a dead watcher.
 *
 * What this card owes (doc 91 §6.4):
 *   - silence until the engine actually reports a watcher failure;
 *   - a per-file ingestion error is NOT a dead watcher and must not raise it;
 *   - ENOSPC is the one cause it may name, with the sysctl that undoes it;
 *   - an error carrying no errno reads as an unknown: no cause, no remedy,
 *     just the raw message. Inventing the inotify story there would be a
 *     fabricated diagnosis pointing the user at an unrelated command.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import DocWatchErrorBanner from './DocWatchErrorBanner';

type Evt = {
  type: string; vaultId: string; vaultName: string; fileName: string; filePath: string;
  timestamp: string; message?: string; scope?: 'file' | 'watcher'; errorCode?: string;
};

/** Mount with a captured event channel — the test plays the DocWatch engine. */
function mountWithEventRail(): (e: Partial<Evt>) => void {
  let push: ((e: Evt) => void) | null = null;
  vi.mocked(window.mnemo.docwatch.onEvent).mockImplementation((cb) => {
    push = cb as unknown as (e: Evt) => void;
    return () => {};
  });
  render(<DocWatchErrorBanner />);
  expect(push).not.toBeNull();
  return (e) => act(() => push!({
    type: 'error', vaultId: 'v1', vaultName: 'Obsidian', fileName: '', filePath: '',
    timestamp: new Date().toISOString(), ...e,
  } as Evt));
}

const ENOSPC = {
  scope: 'watcher' as const,
  errorCode: 'ENOSPC',
  message: "ENOSPC: System limit for number of file watchers reached, watch '/home/t/vault'",
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('DocWatchErrorBanner', () => {
  it('renders NOTHING while the watcher is healthy', () => {
    const { container } = render(<DocWatchErrorBanner />);
    expect(container.innerHTML).toBe('');
  });

  it('ignores a per-file ingestion error — one bad PDF is not a dead watcher', () => {
    const push = mountWithEventRail();
    push({ scope: 'file', fileName: 'broken.pdf', message: 'Ingestion failed: bad xref' });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('ignores non-error events on the same rail', () => {
    const push = mountWithEventRail();
    push({ type: 'ingested', fileName: 'note.md' });
    push({ type: 'embedding', fileName: 'note.md' });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('ENOSPC names the cause AND the sysctl that undoes it', () => {
    const push = mountWithEventRail();
    push(ENOSPC);

    expect(screen.getByRole('alert')).toBeTruthy();
    // The vault is named, so the user knows which folder went dark.
    expect(screen.getByText(/Obsidian/)).toBeTruthy();
    expect(screen.getByText(/file-watch slots/)).toBeTruthy();
    // The way back is a command only the human can run — shown verbatim.
    expect(screen.getByText('sudo sysctl -w fs.inotify.max_user_watches=524288')).toBeTruthy();
    expect(screen.getByText(/99-mnemosyne-inotify\.conf/)).toBeTruthy();
    expect(screen.getByText(/restart Mnemosyne OS/)).toBeTruthy();
    // The raw failure stays visible next to the interpretation.
    expect(screen.getByText(/System limit for number of file watchers/)).toBeTruthy();
  });

  it('an errno-less failure reads as an UNKNOWN — no cause, no sysctl', () => {
    const push = mountWithEventRail();
    push({ scope: 'watcher', message: 'watcher exploded' });

    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText(/does not say why/)).toBeTruthy();
    expect(screen.getByText('watcher exploded')).toBeTruthy();
    // The inotify story belongs to ENOSPC alone.
    expect(screen.queryByText(/max_user_watches/)).toBeNull();
    expect(screen.queryByText(/file-watch slots/)).toBeNull();
  });

  it('a different errno is still an unknown — only ENOSPC is interpreted', () => {
    const push = mountWithEventRail();
    push({ scope: 'watcher', errorCode: 'EACCES', message: 'EACCES: permission denied' });

    expect(screen.getByText(/does not say why/)).toBeTruthy();
    expect(screen.queryByText(/max_user_watches/)).toBeNull();
  });

  it('several dead vaults collapse into one card that counts the others', () => {
    const push = mountWithEventRail();
    push({ ...ENOSPC, vaultId: 'v1', vaultName: 'Obsidian' });
    push({ ...ENOSPC, vaultId: 'v2', vaultName: 'Documents' });

    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByText(/Documents/)).toBeTruthy();          // newest is shown
    expect(screen.getByText(/1 other vault/)).toBeTruthy();      // the first is counted
  });

  it('repeats from the same vault never stack', () => {
    const push = mountWithEventRail();
    push({ ...ENOSPC, vaultId: 'v1' });
    push({ ...ENOSPC, vaultId: 'v1' });
    expect(screen.queryByText(/other vault/)).toBeNull();
  });

  it('dismiss closes the card', () => {
    const push = mountWithEventRail();
    push(ENOSPC);
    fireEvent.click(screen.getByLabelText('Dismiss'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('the copy button puts the command on the clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    const push = mountWithEventRail();
    push(ENOSPC);
    // The "copied" tick lands after the clipboard promise resolves — await the
    // act so the state update belongs to it.
    await act(async () => { fireEvent.click(screen.getAllByLabelText('Copy')[0]!); });
    expect(writeText).toHaveBeenCalledWith('sudo sysctl -w fs.inotify.max_user_watches=524288');
  });

  it('unsubscribes from the rail on unmount (no leaked listener)', () => {
    const stop = vi.fn();
    vi.mocked(window.mnemo.docwatch.onEvent).mockReturnValue(stop);
    const { unmount } = render(<DocWatchErrorBanner />);
    unmount();
    expect(stop).toHaveBeenCalled();
  });
});
