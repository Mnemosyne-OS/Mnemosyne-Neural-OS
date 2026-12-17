// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useDocWatch.test.ts — Tests for the DocWatch real-time subscription hook
 *
 * Tests:
 * - Initial state
 * - Event subscription/filtering
 * - Stats accumulation
 * - isActive auto-timeout
 * - Vault filtering
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useDocWatch, type DocWatchEvent } from './useDocWatch';

// Helper to create a mock event
function mkEvent(overrides: Partial<DocWatchEvent> = {}): DocWatchEvent {
  return {
    type: 'ingested',
    vaultId: 'vault-1',
    vaultName: 'Dev',
    fileName: 'test.ts',
    filePath: '/src/test.ts',
    timestamp: new Date().toISOString(),
    ...overrides,
  };
}

describe('useDocWatch', () => {
  let onEventCallback: ((evt: DocWatchEvent) => void) | null = null;
  let stopFn: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    onEventCallback = null;
    stopFn = vi.fn();

    // Mock docwatch.onEvent to capture the callback
    window.mnemo.docwatch.onEvent = vi.fn((cb: (evt: DocWatchEvent) => void) => {
      onEventCallback = cb;
      return stopFn;
    }) as unknown as typeof window.mnemo.docwatch.onEvent;

    window.mnemo.docwatch.isActive = vi.fn().mockResolvedValue({ active: false });
    window.mnemo.docwatch.getRecentEvents = vi.fn().mockResolvedValue({ events: [] });
    window.mnemo.docwatch.getStats = vi.fn().mockResolvedValue({ success: true, stats: null });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts with empty state', () => {
    const { result } = renderHook(() => useDocWatch());
    expect(result.current.events).toEqual([]);
    expect(result.current.lastEvent).toBeNull();
    expect(result.current.isActive).toBe(false);
    expect(result.current.stats.ingested).toBe(0);
  });

  it('subscribes to docwatch events on mount', () => {
    renderHook(() => useDocWatch());
    expect(window.mnemo.docwatch.onEvent).toHaveBeenCalled();
  });

  it('unsubscribes on unmount', () => {
    const { unmount } = renderHook(() => useDocWatch());
    unmount();
    expect(stopFn).toHaveBeenCalled();
  });

  it('polls engine status every 5s, and stops polling once unmounted', async () => {
    const { unmount } = renderHook(() => useDocWatch());
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(window.mnemo.docwatch.isActive).toHaveBeenCalledTimes(1);

    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(window.mnemo.docwatch.isActive).toHaveBeenCalledTimes(2);

    unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    // A leaked interval would keep polling forever, invisibly, for a closed widget.
    expect(window.mnemo.docwatch.isActive).toHaveBeenCalledTimes(2);
  });

  it('clears the pending isActive timeout on unmount (no state update after unmount)', async () => {
    const { result, unmount } = renderHook(() => useDocWatch());
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });

    act(() => { onEventCallback?.(mkEvent()); });
    expect(result.current.isActive).toBe(true);

    // Unmounting before the 4s "in progress" window closes must not leave a
    // timer running that fires into a torn-down component.
    unmount();
    expect(() => { vi.advanceTimersByTime(4100); }).not.toThrow();
  });

  it('accumulates ingested events', async () => {
    const { result } = renderHook(() => useDocWatch());

    // Wait for async effects
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });

    act(() => {
      onEventCallback?.(mkEvent({ type: 'ingested', fileName: 'a.ts' }));
      onEventCallback?.(mkEvent({ type: 'ingested', fileName: 'b.ts' }));
    });

    expect(result.current.events).toHaveLength(2);
    expect(result.current.stats.ingested).toBe(2);
    expect(result.current.stats.lastFile).toBe('b.ts');
    expect(result.current.lastEvent?.fileName).toBe('b.ts');
  });

  it('counts errors and skipped', async () => {
    const { result } = renderHook(() => useDocWatch());
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });

    act(() => {
      onEventCallback?.(mkEvent({ type: 'error' }));
      onEventCallback?.(mkEvent({ type: 'skipped' }));
      onEventCallback?.(mkEvent({ type: 'skipped' }));
    });

    expect(result.current.stats.errors).toBe(1);
    expect(result.current.stats.skipped).toBe(2);
    expect(result.current.stats.ingested).toBe(0);
  });

  it('sets isActive=true on event and resets after 4s', async () => {
    const { result } = renderHook(() => useDocWatch());
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });

    act(() => {
      onEventCallback?.(mkEvent());
    });
    expect(result.current.isActive).toBe(true);

    // After 4 seconds, should be inactive
    act(() => { vi.advanceTimersByTime(4100); });
    expect(result.current.isActive).toBe(false);
  });

  it('filters by vaultId when provided', async () => {
    const { result } = renderHook(() => useDocWatch({ vaultId: 'vault-1' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });

    act(() => {
      onEventCallback?.(mkEvent({ vaultId: 'vault-1', fileName: 'match.ts' }));
      onEventCallback?.(mkEvent({ vaultId: 'vault-2', fileName: 'no-match.ts' }));
    });

    // Only the vault-1 event should appear
    expect(result.current.events).toHaveLength(1);
    expect(result.current.events[0]?.fileName).toBe('match.ts');
  });

  it('respects maxEvents limit', async () => {
    const { result } = renderHook(() => useDocWatch({ maxEvents: 3 }));
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });

    act(() => {
      for (let i = 0; i < 10; i++) {
        onEventCallback?.(mkEvent({ fileName: `file${i}.ts` }));
      }
    });

    expect(result.current.events).toHaveLength(3);
  });

  it('clears events with clearEvents()', async () => {
    const { result } = renderHook(() => useDocWatch());
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });

    act(() => { onEventCallback?.(mkEvent()); });
    expect(result.current.events).toHaveLength(1);

    act(() => { result.current.clearEvents(); });
    expect(result.current.events).toHaveLength(0);
  });
});
