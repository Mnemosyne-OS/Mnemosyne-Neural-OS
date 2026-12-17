// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCopyFeedback.test.tsx — a copy button says « copied » for a moment, and
 * only for a copy that reached the clipboard.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useCopyFeedback, COPIED_MS } from './useCopyFeedback';
import { mockMnemo } from '../../../../../../test/setup';

describe('useCopyFeedback', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockMnemo.dialog.copyText.mockReset();
    mockMnemo.dialog.copyText.mockResolvedValue({ success: true });
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('names the copy that landed, then lets go of it', async () => {
    const { result } = renderHook(() => useCopyFeedback());
    expect(result.current.copied).toBeNull();
    await act(async () => { result.current.copy('error', 'the errors'); await vi.advanceTimersByTimeAsync(0); });
    expect(mockMnemo.dialog.copyText).toHaveBeenCalledWith('the errors');
    expect(result.current.copied).toBe('error');
    await act(async () => { await vi.advanceTimersByTimeAsync(COPIED_MS - 1); });
    expect(result.current.copied).toBe('error');
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(result.current.copied).toBeNull();
  });

  it('says nothing for a copy that did not reach the clipboard', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // The host refuses, and jsdom has neither of the two web paths.
    mockMnemo.dialog.copyText.mockResolvedValue({ success: false });
    const { result } = renderHook(() => useCopyFeedback());
    await act(async () => { result.current.copy('error', 'the errors'); await vi.advanceTimersByTimeAsync(0); });
    expect(result.current.copied).toBeNull();
  });

  it('moves to the last button used, and starts its moment again on a second click', async () => {
    const { result } = renderHook(() => useCopyFeedback());
    await act(async () => { result.current.copy('error', 'e'); await vi.advanceTimersByTimeAsync(0); });
    await act(async () => { await vi.advanceTimersByTimeAsync(COPIED_MS - 100); });
    await act(async () => { result.current.copy('warn', 'w'); await vi.advanceTimersByTimeAsync(0); });
    expect(result.current.copied).toBe('warn');
    // The first copy's timer is gone: it must not put the second one out early.
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(result.current.copied).toBe('warn');
    await act(async () => { result.current.copy('warn', 'w'); await vi.advanceTimersByTimeAsync(0); });
    await act(async () => { await vi.advanceTimersByTimeAsync(COPIED_MS - 100); });
    expect(result.current.copied).toBe('warn');
  });

  it('leaves no timer behind, and sets nothing on a view that is gone', async () => {
    let land: (v: unknown) => void = () => {};
    const { result, unmount } = renderHook(() => useCopyFeedback());
    await act(async () => { result.current.copy('error', 'e'); await vi.advanceTimersByTimeAsync(0); });
    expect(vi.getTimerCount()).toBe(1);
    // A second copy still in flight when the window closes.
    mockMnemo.dialog.copyText.mockReturnValue(new Promise(resolve => { land = resolve; }));
    act(() => { result.current.copy('warn', 'w'); });
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => { land({ success: true }); await vi.advanceTimersByTimeAsync(0); });
    expect(vi.getTimerCount()).toBe(0);
  });
});
