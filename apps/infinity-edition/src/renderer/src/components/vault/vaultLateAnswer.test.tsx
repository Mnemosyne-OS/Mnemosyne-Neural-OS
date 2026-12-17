// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * vaultLateAnswer.test.tsx — a vault write that outlives the screen's wait.
 *
 * 2026-11-18 (check-up, cold verification): the purge of a folder and the
 * change of protection got a ceiling (rule 9). The verifier's probe showed
 * what the ceiling alone did: past it the screen said « failed », main then
 * finished the write, and the screen kept saying « failed » with a stale list.
 * The wait still gives up, and the late answer now corrects the screen.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react';
import VaultSourcesSection from './VaultSourcesSection';
import VaultDangerZone from './VaultDangerZone';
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

let errSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  window.mnemo.docwatch.onEvent = vi.fn().mockReturnValue(() => {});
  window.mnemo.docwatch.getRecentEvents = vi.fn().mockResolvedValue({ events: [] });
  window.mnemo.docwatch.isActive = vi.fn().mockResolvedValue({ active: false });
  window.mnemo.docwatch.onQueue = vi.fn().mockReturnValue(() => {});
  window.mnemo.docwatch.getQueue = vi.fn().mockResolvedValue({ success: true, data: { entries: [] } });
});
afterEach(() => { vi.useRealTimers(); errSpy.mockRestore(); cleanup(); });

describe('forgetting a folder that takes longer than the wait', () => {
  it('gives up at 120 s, then says « forgotten » and reads the list again when main answers', async () => {
    const onRefresh = vi.fn();
    const target = { path: 'C:/docs/research', enabled: true, description: 'Research papers' };
    window.mnemo.vault.removeDocWatch = vi.fn().mockResolvedValue({ success: true });
    let answerLate: (v: unknown) => void = () => {};
    window.mnemo.vault.purgeFolderMemory = vi.fn()
      .mockResolvedValueOnce({ success: true, data: { count: 7 } })
      .mockImplementationOnce(() => new Promise(r => { answerLate = r; }));
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [target] })} onRefresh={onRefresh} />);
    fireEvent.click(screen.getByLabelText('Remove source'));
    await waitFor(() => expect(screen.getByText('Forget them')).toBeTruthy());
    fireEvent.click(screen.getByText('Forget them'));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(screen.getByText('Forget 7 memories?'));

    // Still waiting one second before the ceiling: nothing is called a failure yet.
    await act(async () => { await vi.advanceTimersByTimeAsync(119_000); });
    expect(screen.queryByRole('alert')).toBeNull();
    // Past the ceiling the wait gives up (rule 9) and says why.
    await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
    expect(screen.getByRole('alert').textContent).toContain('timed out');
    const refreshesAtGiveUp = onRefresh.mock.calls.length;

    // Main finishes the purge after the screen stopped waiting.
    await act(async () => { answerLate({ success: true, data: { purged: 7 } }); await vi.advanceTimersByTimeAsync(10); });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('7');
    expect(onRefresh.mock.calls.length).toBe(refreshesAtGiveUp + 1);
  });

  it('a late REFUSAL leaves the failure on screen', async () => {
    const onRefresh = vi.fn();
    const target = { path: 'C:/docs/research', enabled: true, description: 'Research papers' };
    window.mnemo.vault.removeDocWatch = vi.fn().mockResolvedValue({ success: true });
    let answerLate: (v: unknown) => void = () => {};
    window.mnemo.vault.purgeFolderMemory = vi.fn()
      .mockResolvedValueOnce({ success: true, data: { count: 7 } })
      .mockImplementationOnce(() => new Promise(r => { answerLate = r; }));
    render(<VaultSourcesSection vault={vault({ docWatchTargets: [target] })} onRefresh={onRefresh} />);
    fireEvent.click(screen.getByLabelText('Remove source'));
    await waitFor(() => expect(screen.getByText('Forget them')).toBeTruthy());
    fireEvent.click(screen.getByText('Forget them'));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(screen.getByText('Forget 7 memories?'));
    await act(async () => { await vi.advanceTimersByTimeAsync(121_000); });
    const refreshesAtGiveUp = onRefresh.mock.calls.length;

    await act(async () => { answerLate({ success: false, error: 'LOCKED' }); await vi.advanceTimersByTimeAsync(10); });
    expect(screen.getByRole('alert').textContent).toContain('timed out');
    expect(onRefresh.mock.calls.length).toBe(refreshesAtGiveUp);
  });
});

describe('a protection change that takes longer than the wait', () => {
  it('gives up at 15 s, then drops the error and shows the new level when main answers', async () => {
    const onUpdate = vi.fn();
    let answerLate: (v: unknown) => void = () => {};
    window.mnemo.vault.updateManifest = vi.fn().mockImplementation(() => new Promise(r => { answerLate = r; }));
    render(<VaultDangerZone vault={vault()} onUpdate={onUpdate} onDeleted={() => {}} />);
    const control = [...screen.queryAllByRole('radio'), ...screen.queryAllByRole('button')]
      .find(b => /maximum|max/i.test(b.textContent ?? ''));
    expect(control, 'the Maximum protection control').toBeTruthy();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(control!);

    await act(async () => { await vi.advanceTimersByTimeAsync(14_000); });
    expect(screen.queryByRole('alert')).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
    expect(screen.getByRole('alert').textContent).toContain('timed out');
    expect(onUpdate).not.toHaveBeenCalled();

    await act(async () => { answerLate({ success: true }); await vi.advanceTimersByTimeAsync(10); });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(onUpdate).toHaveBeenCalledOnce();
  });
});
