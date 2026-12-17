// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useEmbedPause, RENEW_MS } from './useEmbedPause';

type Model = {
  embedState: ReturnType<typeof vi.fn>;
  setEmbedPause: ReturnType<typeof vi.fn>;
  onEmbedState: ReturnType<typeof vi.fn>;
};
const model = () => (window as unknown as { mnemo: { model: Model } }).mnemo.model;

describe('useEmbedPause — the arcade holds vectorisation while it is on', () => {
  let push: ((s: { busy: boolean; paused: boolean }) => void) | null = null;
  beforeEach(() => {
    vi.useFakeTimers();
    push = null;
    model().setEmbedPause.mockClear();
    model().embedState.mockResolvedValue({ success: true, data: { busy: true, paused: true } });
    model().onEmbedState.mockImplementation((cb: typeof push) => { push = cb; return () => { push = null; }; });
  });
  afterEach(() => {
    vi.useRealTimers();
    model().embedState.mockResolvedValue({ success: true, data: { busy: false, paused: false } });
    model().onEmbedState.mockImplementation(() => () => {});
  });

  it('off: asks nothing, and is not busy', () => {
    const { result } = renderHook(() => useEmbedPause(false));
    expect(model().setEmbedPause).not.toHaveBeenCalled();
    expect(result.current.current).toBe(false);
  });

  it('on: holds, reads what is in flight, follows the pushes, renews, and lets go when off', async () => {
    const settle = () => act(async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); });
    const { result, rerender } = renderHook(({ on }) => useEmbedPause(on), { initialProps: { on: true } });
    await settle();
    expect(model().setEmbedPause).toHaveBeenLastCalledWith(true);
    expect(result.current.current).toBe(true);
    act(() => push?.({ busy: false, paused: true }));
    expect(result.current.current).toBe(false);
    act(() => { vi.advanceTimersByTime(RENEW_MS); });
    await settle();
    expect(model().setEmbedPause.mock.calls.filter((c) => c[0] === true)).toHaveLength(2);
    rerender({ on: false });
    await settle();
    expect(model().setEmbedPause).toHaveBeenLastCalledWith(false);
    expect(push).toBeNull();
    act(() => { vi.advanceTimersByTime(RENEW_MS * 3); });
    await settle();
    expect(model().setEmbedPause.mock.calls.filter((c) => c[0] === true)).toHaveLength(2);
  });
});
