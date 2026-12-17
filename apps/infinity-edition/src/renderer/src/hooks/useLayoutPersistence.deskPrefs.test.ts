// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useLayoutPersistence.deskPrefs.test.ts — the desk settings copy (doc 194)
 * riding on the layout writes once the boot read completed. Adopted from the
 * verifier's probe of 02/11: the hook's own suite never opens the boot read,
 * so these branches had no test there.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useLayoutPersistence } from './useLayoutPersistence';
import { restoreDeskPrefsAtBoot, resetDeskPrefsForTests } from '../lib/deskPrefs';

const SAVE_INTERVAL_MS = 60_000;
const origin = window.location.origin;

beforeEach(() => {
  localStorage.clear();
  resetDeskPrefsForTests();
  (window.mnemo.layout.get as ReturnType<typeof vi.fn>).mockResolvedValue(null);
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  resetDeskPrefsForTests();
});

const saveCalls = () => (window.mnemo.layout.save as ReturnType<typeof vi.fn>).mock.calls;
const syncCalls = () => (window.mnemo.layout.saveSync as ReturnType<typeof vi.fn>).mock.calls;

async function mount(): Promise<ReturnType<typeof renderHook<ReturnType<typeof useLayoutPersistence>, unknown>>> {
  const hook = renderHook(() => useLayoutPersistence({ widgets: [], setWidgets: vi.fn() }));
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  return hook;
}
const tick = () => act(async () => { await vi.advanceTimersByTimeAsync(SAVE_INTERVAL_MS); });

describe('the desk settings copy on the layout writes', () => {
  it('a desk setting changed with no window moved is written on the next tick, and only then', async () => {
    localStorage.setItem('mnemo_nav_side', 'bottom');
    await restoreDeskPrefsAtBoot(async () => ({ deskPrefs: { [origin]: { mnemo_nav_side: 'bottom' } } }));
    await mount();

    // Storage equals the file: nothing to write.
    await tick();
    expect(saveCalls()).toHaveLength(0);

    localStorage.setItem('mnemo_nav_side', 'left');
    await tick();
    expect(saveCalls()).toHaveLength(1);
    expect(saveCalls()[0]![1]).toMatchObject({ deskPrefs: { [origin]: { mnemo_nav_side: 'left' } } });

    await tick();
    expect(saveCalls()).toHaveLength(1);
  });

  it('a file with no copy yet gets one on the first tick', async () => {
    localStorage.setItem('mnemo_nav_side', 'bottom');
    await restoreDeskPrefsAtBoot(async () => null);
    await mount();
    await tick();
    expect(saveCalls()).toHaveLength(1);
    expect(saveCalls()[0]![1]).toMatchObject({ deskPrefs: { [origin]: { mnemo_nav_side: 'bottom' } } });
  });

  it('the quit-time write carries the copy and fires when only a desk setting changed', async () => {
    localStorage.setItem('mnemo_theme', 'dark');
    await restoreDeskPrefsAtBoot(async () => null);
    await mount();
    window.dispatchEvent(new Event('beforeunload'));
    expect(syncCalls()).toHaveLength(1);
    expect(syncCalls()[0]![1]).toMatchObject({ deskPrefs: { [origin]: { mnemo_theme: 'dark' } } });
  });

  it('a write that failed is tried again on the next tick', async () => {
    localStorage.setItem('mnemo_nav_side', 'bottom');
    await restoreDeskPrefsAtBoot(async () => null);
    (window.mnemo.layout.save as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('disk full'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await mount();
    await tick();
    expect(saveCalls()).toHaveLength(1);
    await tick();
    expect(saveCalls()).toHaveLength(2);
  });

  it('a write main refused ({ success: false }) is tried again on the next tick', async () => {
    localStorage.setItem('mnemo_nav_side', 'bottom');
    await restoreDeskPrefsAtBoot(async () => null);
    (window.mnemo.layout.save as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ success: false, error: 'EACCES' });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await mount();
    await tick();
    expect(saveCalls()).toHaveLength(1);
    await tick();
    expect(saveCalls()).toHaveLength(2);
  });

  it('boot read failed: no copy on any write, and a desk change alone never triggers one', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    localStorage.setItem('mnemo_nav_side', 'bottom');
    await restoreDeskPrefsAtBoot(async () => { throw new Error('ipc down'); });
    const { result } = await mount();

    localStorage.setItem('mnemo_nav_side', 'left');
    await tick();
    expect(saveCalls()).toHaveLength(0);

    act(() => { result.current.markDirty(); });
    await tick();
    expect(saveCalls()).toHaveLength(1);
    expect('deskPrefs' in (saveCalls()[0]![1] as object)).toBe(false);
  });
});
