// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useLicensed — the shared answer to "is this install licensed", for UI.
 *
 * It exists because the "simulate unlicensed" dev toggle was honoured by the
 * wallet, MnemoHub and the license-request modal, and every new gated surface
 * had to remember to wire it a fourth time. The first one that forgot showed a
 * founder no padlock at all with the toggle ON — which reads as a gate someone
 * removed. These pin the two halves: the real status, and the override.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useLicensed, LICENSE_REREAD_MS } from './useLicensed';
import { setDevMode, setDevFlag, DEV_FLAG_UNLICENSED } from './devMode';

const getStatus = window.mnemo.license.getStatus as unknown as ReturnType<typeof vi.fn>;

describe('useLicensed', () => {
  beforeEach(() => {
    localStorage.clear();
    getStatus.mockReset();
  });

  it('starts unknown, so nothing draws a lock before the answer arrives', async () => {
    getStatus.mockReturnValue(new Promise(() => {}));  // never settles
    const { result } = renderHook(() => useLicensed());
    expect(result.current).toBeNull();
  });

  it('reports the real status', async () => {
    getStatus.mockResolvedValue({ success: true, data: { licensed: true, source: 'OFFLINE' } });
    const { result } = renderHook(() => useLicensed());
    await waitFor(() => expect(result.current).toBe(true));
  });

  it('stays unknown when the status query fails, rather than inventing a lock', async () => {
    getStatus.mockRejectedValue(new Error('main is not up yet'));
    const { result } = renderHook(() => useLicensed());
    await waitFor(() => expect(getStatus).toHaveBeenCalled());
    expect(result.current).toBeNull();
  });

  it('stays unknown when main answers without data', async () => {
    getStatus.mockResolvedValue({ success: false, error: 'BOOM' });
    const { result } = renderHook(() => useLicensed());
    await waitFor(() => expect(getStatus).toHaveBeenCalled());
    expect(result.current).toBeNull();
  });

  it('THE regression — dev mode + "simulate unlicensed" overrides a real license', async () => {
    setDevMode(true);
    setDevFlag(DEV_FLAG_UNLICENSED, true);
    getStatus.mockResolvedValue({ success: true, data: { licensed: true, source: 'OFFLINE' } });
    const { result } = renderHook(() => useLicensed());
    await waitFor(() => expect(getStatus).toHaveBeenCalled());
    expect(result.current).toBe(false);
  });

  it('needs BOTH: the flag alone, without dev mode, changes nothing', async () => {
    setDevFlag(DEV_FLAG_UNLICENSED, true);   // dev mode itself left off
    getStatus.mockResolvedValue({ success: true, data: { licensed: true, source: 'OFFLINE' } });
    const { result } = renderHook(() => useLicensed());
    await waitFor(() => expect(result.current).toBe(true));
  });

  it('can only ever REMOVE access, never grant it', async () => {
    setDevMode(true);
    setDevFlag(DEV_FLAG_UNLICENSED, false);
    getStatus.mockResolvedValue({ success: true, data: { licensed: false, source: 'NONE' } });
    const { result } = renderHook(() => useLicensed());
    await waitFor(() => expect(result.current).toBe(false));
  });
  it('stays unknown when main could not verify the declared wallet', async () => {
    getStatus.mockResolvedValue({ success: true, data: { licensed: false, source: 'NONE', unverified: true } });
    const { result } = renderHook(() => useLicensed());
    await waitFor(() => expect(getStatus).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current).toBeNull();
  });

  it('reads the status again, so a license bought from the wall lifts the padlock without a restart', async () => {
    vi.useFakeTimers();
    try {
      getStatus.mockResolvedValue({ success: true, data: { licensed: false, source: 'NONE' } });
      const { result } = renderHook(() => useLicensed());
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(result.current).toBe(false);
      getStatus.mockResolvedValue({ success: true, data: { licensed: true, source: 'ONLINE' } });
      await act(async () => { await vi.advanceTimersByTimeAsync(LICENSE_REREAD_MS); });
      expect(result.current).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops reading once unmounted', async () => {
    vi.useFakeTimers();
    try {
      getStatus.mockResolvedValue({ success: true, data: { licensed: false, source: 'NONE' } });
      const { unmount } = renderHook(() => useLicensed());
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      unmount();
      const calls = getStatus.mock.calls.length;
      await act(async () => { await vi.advanceTimersByTimeAsync(LICENSE_REREAD_MS * 3); });
      expect(getStatus.mock.calls.length).toBe(calls);
    } finally {
      vi.useRealTimers();
    }
  });
});
