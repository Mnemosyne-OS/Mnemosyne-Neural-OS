// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The background sort card (doc 204 §12): follows main's pushes, pauses and
 * resumes, and stays silent when nothing runs.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import RepoReclassifyProgressHost from './RepoReclassifyProgressHost';
import { mergeStatus, percent, visibleJobs } from './reclassifyProgressModel';

type Fn = ReturnType<typeof vi.fn>;
/**
 * The card formats counts in the runtime's locale; its group separator may be
 * a narrow no-break space, which the text matcher folds to a plain space.
 */
const n = (x: number) => x.toLocaleString().replace(/\s/g, ' ');
const mv = () => window.mnemo.vault as unknown as { reclassifyJob: Fn; onReclassifyProgress: Fn };

const status = (over: Partial<ReclassifyJobStatus> = {}): ReclassifyJobStatus => ({
  vaultId: 'dev', vaultName: 'Mnemosyne OS', state: 'running', phase: 'files',
  gitDone: 10629, gitTotal: 10629, filesDone: 4000, filesTotal: 10420, ...over,
});

let pushTo: ((s: ReclassifyJobStatus) => void) | null = null;
const off = vi.fn();

beforeEach(() => {
  pushTo = null;
  off.mockClear();
  mv().onReclassifyProgress.mockReset().mockImplementation((cb: (s: ReclassifyJobStatus) => void) => { pushTo = cb; return off; });
  mv().reclassifyJob.mockReset().mockImplementation(async (a: { action: string; vaultId?: string }) => {
    if (a.action === 'pause') return { success: true, data: [status({ state: 'paused' })] };
    if (a.action === 'resume') return { success: true, data: [status({ state: 'running' })] };
    return { success: true, data: [status()] };
  });
});
afterEach(() => {
  cleanup();
  mv().reclassifyJob.mockResolvedValue({ success: true, data: [] });
  mv().onReclassifyProgress.mockReturnValue(() => {});
});

describe('RepoReclassifyProgressHost', () => {
  it('nothing runs: nothing on screen', async () => {
    mv().reclassifyJob.mockResolvedValue({ success: true, data: [] });
    const { container } = await act(async () => render(<RepoReclassifyProgressHost />));
    await waitFor(() => expect(mv().reclassifyJob).toHaveBeenCalledWith({ action: 'list' }));
    expect(container.innerHTML).toBe('');
  });

  it('shows a sort already running, follows the pushes, pauses and resumes it', async () => {
    await act(async () => { render(<RepoReclassifyProgressHost />); });
    expect(await screen.findByText('Sorting Mnemosyne OS')).toBeTruthy();
    expect(screen.getByText(`Git history: ${n(10629)} / ${n(10629)} commits removed`)).toBeTruthy();
    expect(screen.getByText(`Code: ${n(4000)} / ${n(10420)} files removed`)).toBeTruthy();

    act(() => pushTo!(status({ filesDone: 9000 })));
    expect(await screen.findByText(`Code: ${n(9000)} / ${n(10420)} files removed`)).toBeTruthy();

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Pause' })); });
    expect(mv().reclassifyJob).toHaveBeenCalledWith({ action: 'pause', vaultId: 'dev' });
    expect(await screen.findByText('Paused. The old vault keeps the rest until you resume.')).toBeTruthy();

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Resume' })); });
    expect(mv().reclassifyJob).toHaveBeenCalledWith({ action: 'resume', vaultId: 'dev' });
  });

  it('a finished sort can be closed, and the listener goes with the card', async () => {
    const { unmount } = await act(async () => render(<RepoReclassifyProgressHost />));
    await screen.findByText('Sorting Mnemosyne OS');
    act(() => pushTo!(status({ state: 'done', filesDone: 10420 })));
    expect(await screen.findByText('Done')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByText('Sorting Mnemosyne OS')).toBeNull());
    unmount();
    expect(off).toHaveBeenCalled();
  });
});

describe('reclassifyProgressModel', () => {
  it('keeps the latest status per vault, hides the closed ones, and counts both halves', () => {
    const a = mergeStatus([], status());
    const b = mergeStatus(a, status({ filesDone: 10420 }));
    expect(b).toHaveLength(1);
    expect(visibleJobs(b, new Set(['dev']))).toEqual([]);
    expect(percent(status({ gitDone: 0, gitTotal: 0, filesDone: 0, filesTotal: 0 }))).toBe(0);
    expect(percent(status({ gitDone: 5000, gitTotal: 10000, filesDone: 0, filesTotal: 0 }))).toBe(50);
    expect(percent(status({ gitDone: 10000, gitTotal: 10000, filesDone: 0, filesTotal: 100 }))).toBe(50);
    // Never backwards: the commits are the first half, the files the second.
    expect(percent(status({ phase: 'git', gitDone: 5000, gitTotal: 10000, filesDone: 0, filesTotal: 0 }))).toBe(25);
    expect(percent(status({ phase: 'git', gitDone: 10000, gitTotal: 10000, filesDone: 0, filesTotal: 0 }))).toBe(50);
    expect(percent(status({ gitDone: 10000, gitTotal: 10000, filesDone: 50, filesTotal: 100 }))).toBe(75);
    expect(percent(status({ gitDone: 0, gitTotal: 0, filesDone: 50, filesTotal: 100 }))).toBe(50);
    expect(percent(status({ state: 'done' }))).toBe(100);
  });
});
