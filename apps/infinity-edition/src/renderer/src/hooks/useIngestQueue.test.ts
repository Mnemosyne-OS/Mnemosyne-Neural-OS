// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useIngestQueue.test.ts — Tests for the sequential ingest-line subscription hook
 *
 * Tests:
 * - Snapshot hydration on mount (a line formed before the renderer mounted)
 * - Push events replace the whole list (never reconcile)
 * - Vault filtering (the vault panel view)
 * - Unsubscribe on unmount
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useIngestQueue } from './useIngestQueue';

function mkEntry(overrides: Partial<IngestQueueEntry> = {}): IngestQueueEntry {
  return {
    vaultId: 'vault-1',
    vaultName: 'Dev',
    targetPath: 'C:\\photos\\alpha',
    fileCount: 100,
    processed: 0,
    status: 'waiting',
    etaSeconds: null,
    enqueuedAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('useIngestQueue', () => {
  let onQueueCallback: ((evt: IngestQueueEvent) => void) | null = null;
  let stopFn: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    onQueueCallback = null;
    stopFn = vi.fn();
    window.mnemo.docwatch.onQueue = vi.fn((cb: (evt: IngestQueueEvent) => void) => {
      onQueueCallback = cb;
      return stopFn;
    }) as unknown as typeof window.mnemo.docwatch.onQueue;
    window.mnemo.docwatch.getQueue = vi.fn().mockResolvedValue({
      success: true,
      data: { entries: [] },
    });
  });

  it('starts empty and subscribes on mount', () => {
    const { result } = renderHook(() => useIngestQueue());
    expect(result.current).toEqual([]);
    expect(window.mnemo.docwatch.onQueue).toHaveBeenCalled();
  });

  it('hydrates from the main-process snapshot', async () => {
    window.mnemo.docwatch.getQueue = vi.fn().mockResolvedValue({
      success: true,
      data: { entries: [mkEntry({ status: 'active', processed: 12 })] },
    });
    const { result } = renderHook(() => useIngestQueue());
    await act(async () => { await Promise.resolve(); });
    expect(result.current).toHaveLength(1);
    expect(result.current[0]?.processed).toBe(12);
  });

  it('replaces the list on every push event (snapshot semantics)', () => {
    const { result } = renderHook(() => useIngestQueue());
    act(() => {
      onQueueCallback?.({
        kind: 'enqueued',
        entries: [mkEntry(), mkEntry({ targetPath: 'C:\\photos\\beta' })],
        timestamp: new Date().toISOString(),
      });
    });
    expect(result.current).toHaveLength(2);
    act(() => {
      onQueueCallback?.({ kind: 'drained', entries: [], timestamp: new Date().toISOString() });
    });
    expect(result.current).toEqual([]);
  });

  it('filters to one vault when asked (the vault panel view)', () => {
    const { result } = renderHook(() => useIngestQueue('vault-2'));
    act(() => {
      onQueueCallback?.({
        kind: 'started',
        entries: [
          mkEntry({ vaultId: 'vault-1', status: 'active' }),
          mkEntry({ vaultId: 'vault-2', targetPath: 'C:\\docs' }),
        ],
        timestamp: new Date().toISOString(),
      });
    });
    expect(result.current).toHaveLength(1);
    expect(result.current[0]?.vaultId).toBe('vault-2');
  });

  it('unsubscribes on unmount', () => {
    const { unmount } = renderHook(() => useIngestQueue());
    unmount();
    expect(stopFn).toHaveBeenCalled();
  });
});
