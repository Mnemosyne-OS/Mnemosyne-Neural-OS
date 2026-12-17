// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * linkIcon.test.ts — the four states of a shortcut's badge, and the deadline
 * behind them.
 *
 * 🎭 `none` and `error` are DIFFERENT answers. "This chip has no icon" is
 * complete; "it has one and we could not read it" is a thing to fix. Both draw
 * the monogram, so only the state tells them apart — and if the hook collapses
 * them, a broken icon looks exactly like a deliberate one and nobody ever
 * notices.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useLinkIcon, useLinkThumb } from './linkIcon';
import { mockMnemo } from '../../../../../test/setup';

beforeEach(() => {
  vi.clearAllMocks();
  mockMnemo.stickers.imageData.mockResolvedValue({ success: true, data: 'data:image/png;base64,AA' });
  mockMnemo.stickers.fileThumb.mockResolvedValue({ success: true, data: 'data:image/png;base64,TT' });
});

afterEach(() => { vi.restoreAllMocks(); });

describe('useLinkIcon — four states', () => {
  it('🎭 no path asks for nothing and answers `none`, not `loading`', () => {
    const { result } = renderHook(() => useLinkIcon(null));
    expect(result.current).toEqual({ kind: 'none' });
    expect(mockMnemo.stickers.imageData).not.toHaveBeenCalled();
  });

  it('reads the bytes and hands back a data URL', async () => {
    const { result } = renderHook(() => useLinkIcon('C:/pics/a.png'));
    await waitFor(() => { expect(result.current.kind).toBe('ok'); });
    expect(result.current).toEqual({ kind: 'ok', url: 'data:image/png;base64,AA' });
  });

  it('🎭 a refused read is `error` — NEVER `none`', async () => {
    mockMnemo.stickers.imageData.mockResolvedValue({ success: false, error: 'ENOENT' });
    const { result } = renderHook(() => useLinkIcon('C:/pics/gone.png'));
    await waitFor(() => { expect(result.current.kind).toBe('error'); });
  });

  it('a bridge that throws is `error`, and says so in the journal (rule 7)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockMnemo.stickers.imageData.mockRejectedValue(new Error('boom'));
    const { result } = renderHook(() => useLinkIcon('C:/pics/a.png'));
    await waitFor(() => { expect(result.current.kind).toBe('error'); });
    expect(warn).toHaveBeenCalled();
  });

  it('the strip reads the THUMBNAIL channel, not the full bytes', async () => {
    const { result } = renderHook(() => useLinkThumb('C:/pics/big.png'));
    await waitFor(() => { expect(result.current.kind).toBe('ok'); });
    expect(mockMnemo.stickers.fileThumb).toHaveBeenCalledWith('C:/pics/big.png');
    expect(mockMnemo.stickers.imageData).not.toHaveBeenCalled();
  });
});

describe('🚨 the read always settles, and leaves nothing behind', () => {
  it('a channel that never answers ends as `error` (rule 9)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockMnemo.stickers.imageData.mockImplementation(() => new Promise(() => { /* silent */ }));
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() => useLinkIcon('C:/pics/a.png'));
      expect(result.current.kind).toBe('loading');
      await act(async () => { await vi.advanceTimersByTimeAsync(16_000); });
      expect(result.current.kind).toBe('error');
      expect(warn).toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it('🎭 a read that ANSWERS disarms its deadline — one timer per chip, times twenty', async () => {
    // Harmless to the result and still wrong: a board of twenty shortcuts
    // re-reading on a desktop switch parks twenty callbacks for fifteen seconds.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const before = vi.getTimerCount();
      const { result } = renderHook(() => useLinkIcon('C:/pics/a.png'));
      await vi.waitFor(() => { expect(result.current.kind).toBe('ok'); });
      expect(vi.getTimerCount()).toBe(before);
    } finally { vi.useRealTimers(); }
  });

  it('unmounting mid-read takes the deadline with it (rule 10)', async () => {
    mockMnemo.stickers.imageData.mockImplementation(() => new Promise(() => { /* silent */ }));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const before = vi.getTimerCount();
      const { unmount } = renderHook(() => useLinkIcon('C:/pics/a.png'));
      expect(vi.getTimerCount()).toBeGreaterThan(before);
      unmount();
      expect(vi.getTimerCount()).toBe(before);
    } finally { vi.useRealTimers(); }
  });
});
