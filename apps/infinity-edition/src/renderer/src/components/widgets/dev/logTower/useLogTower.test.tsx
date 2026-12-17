// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useLogTower.test.tsx — the journal is read once, then followed in batches,
 * and an unanswered read never passes for a calm one.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useLogTower, FLUSH_MS } from './useLogTower';
import { IPC_TIMEOUT_MS } from '../../../../lib/ipcTimeout';
import { forgetClearMark } from '../../../../lib/logTower/clearMark';
import { mockMnemo } from '../../../../../../test/setup';

type Entry = { ts: number; level: 'log' | 'info' | 'warn' | 'error' | 'debug'; text: string };

const seed: Entry[] = [
  { ts: 1, level: 'log', text: '[DEV-VAULT] boot ok' },
  { ts: 2, level: 'error', text: '[voice] sidecar died' },
];

describe('useLogTower', () => {
  let push: (e: Entry) => void = () => {};
  const unsubscribe = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    // The mark outlives a view on purpose: without this, the seeds of every
    // test after a clear (stamped 1, 2, 3) would be read as cleared lines.
    forgetClearMark();
    unsubscribe.mockClear();
    mockMnemo.logs.getRecent.mockResolvedValue({ success: true, data: seed });
    mockMnemo.logs.onEntry.mockImplementation((cb: (e: Entry) => void) => { push = cb; return unsubscribe; });
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('seeds from the ring buffer, attributed and counted', async () => {
    const { result } = renderHook(() => useLogTower({}));
    expect(result.current.loaded).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(result.current.loaded).toBe(true);
    expect(result.current.tower.lines).toBe(2);
    expect(result.current.tower.errors).toBe(1);
    expect(result.current.tower.sources.has('engine:voice')).toBe(true);
  });

  it('takes the lines that arrive together in ONE render', async () => {
    const { result } = renderHook(() => useLogTower({}));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    const before = result.current.tower;

    act(() => { for (let i = 0; i < 50; i++) push({ ts: 10 + i, level: 'log', text: `[RAG] chunk ${i}` }); });
    // Not yet: they wait for the flush, whatever their number.
    expect(result.current.tower).toBe(before);
    await act(async () => { await vi.advanceTimersByTimeAsync(FLUSH_MS); });
    expect(result.current.tower.lines).toBe(52);
  });

  it('counts once a line that arrived while the first read was in flight', async () => {
    let answer: (v: unknown) => void = () => {};
    mockMnemo.logs.getRecent.mockReturnValue(new Promise(resolve => { answer = resolve; }));
    const { result } = renderHook(() => useLogTower({}));
    // Live, before the snapshot lands, and it is in the snapshot too.
    act(() => { push(seed[1] as Entry); push({ ts: 3, level: 'warn', text: '[RAG] slow' }); });
    await act(async () => { answer({ success: true, data: seed }); await vi.advanceTimersByTimeAsync(0); });
    expect(result.current.tower.lines).toBe(3);
    expect(result.current.tower.errors).toBe(1);
    expect(result.current.tower.warnings).toBe(1);
    // In order: the snapshot first, then what it did not hold.
    expect(result.current.tower.entries.map(e => e.ts)).toEqual([1, 2, 3]);
  });

  it('does not call a failed read an empty journal, until a live line answers', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockMnemo.logs.getRecent.mockRejectedValue(new Error('main is frozen'));
    const { result } = renderHook(() => useLogTower({}));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(result.current.loaded).toBe(false);
    expect(result.current.loadError).toBe('main is frozen');

    act(() => { push({ ts: 5, level: 'log', text: '[RAG] alive' }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(FLUSH_MS); });
    expect(result.current.loaded).toBe(true);
    expect(result.current.tower.lines).toBe(1);
  });

  it('keeps the reason a refused read gave', async () => {
    mockMnemo.logs.getRecent.mockResolvedValue({ success: false, error: 'ring unavailable' });
    const { result } = renderHook(() => useLogTower({}));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(result.current.loaded).toBe(false);
    expect(result.current.loadError).toBe('ring unavailable');
  });

  it('empties the view on clear, and lets go of the stream on unmount', async () => {
    const { result, unmount } = renderHook(() => useLogTower({}));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    act(() => { result.current.clear(); });
    expect(result.current.tower.lines).toBe(0);
    expect(result.current.tower.problems.size).toBe(0);
    // Cleared, not unread: the view may still say "no error".
    expect(result.current.loaded).toBe(true);

    act(() => { push({ ts: 9, level: 'log', text: '[RAG] late' }); });
    const armed = vi.getTimerCount();
    unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    // The pending flush died with the view: nothing fires on an unmounted hook.
    expect(vi.getTimerCount()).toBe(armed - 1);
  });

  it('keeps what was cleared out of a view opened again: main still holds those lines', async () => {
    const first = renderHook(() => useLogTower({}));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(first.result.current.tower.errors).toBe(1);
    act(() => { first.result.current.clear(); });
    first.unmount();

    // The window is closed and opened: the ring answers with the same lines,
    // and one written since.
    const since: Entry = { ts: Date.now() + 1_000, level: 'warn', text: '[RAG] slow' };
    mockMnemo.logs.getRecent.mockResolvedValue({ success: true, data: [...seed, since] });
    const again = renderHook(() => useLogTower({}));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(again.result.current.tower.errors).toBe(0);
    expect(again.result.current.tower.warnings).toBe(1);
    expect(again.result.current.tower.lines).toBe(1);
    // An emptied journal has answered: the view may say "no error".
    expect(again.result.current.loaded).toBe(true);
  });

  it('lets go of a line that was still waiting for its flush when the view was emptied', async () => {
    const { result } = renderHook(() => useLogTower({}));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    act(() => { push({ ts: Date.now() - 10, level: 'error', text: '[voice] sidecar died again' }); });
    act(() => { result.current.clear(); });
    // Written after the clear: this one is news.
    act(() => { push({ ts: Date.now() + 10, level: 'log', text: '[RAG] late' }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(FLUSH_MS); });
    expect(result.current.tower.errors).toBe(0);
    expect(result.current.tower.lines).toBe(1);
  });

  it('empties the other open view of the same journal too', async () => {
    const one = renderHook(() => useLogTower({}));
    const other = renderHook(() => useLogTower({}));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(other.result.current.tower.errors).toBe(1);
    act(() => { one.result.current.clear(); });
    expect(other.result.current.tower.lines).toBe(0);
    // A view that is gone is told nothing.
    other.unmount();
    act(() => { one.result.current.clear(); });
    expect(one.result.current.tower.lines).toBe(0);
  });

  it('gives up on a first read that never answers, and says so', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockMnemo.logs.getRecent.mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useLogTower({}));
    await act(async () => { await vi.advanceTimersByTimeAsync(IPC_TIMEOUT_MS - 100); });
    expect(result.current.loadError).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    // Without the deadline the window waited for ever, saying nothing.
    expect(result.current.loadError).toBe('logs.getRecent timed out');
    expect(result.current.loaded).toBe(false);
  });

  it('takes a line that arrived during a REFUSED read as an answer: there is a journal, and it speaks', async () => {
    let answer: (v: unknown) => void = () => {};
    mockMnemo.logs.getRecent.mockReturnValue(new Promise(resolve => { answer = resolve; }));
    const { result } = renderHook(() => useLogTower({}));
    act(() => { push({ ts: 3, level: 'warn', text: '[RAG] slow' }); });
    await act(async () => { answer({ success: false, error: 'ring unavailable' }); await vi.advanceTimersByTimeAsync(0); });
    // The reason is kept, and the one line that did arrive is counted and known.
    expect(result.current.loadError).toBe('ring unavailable');
    expect(result.current.tower.lines).toBe(1);
    expect(result.current.loaded).toBe(true);
  });

  describe('the installed list landing after the first lines', () => {
    // A cartridge outside the two house scopes: only the installed list says it is one.
    const EXITED: Entry = { ts: 1, level: 'error', text: '[PLUGIN-MANAGER] Dev server for @tony/release-tracker exited with code 1' };
    const list = { cartridgeIds: new Set(['@tony/release-tracker']) };
    const none = {};

    beforeEach(() => { mockMnemo.logs.getRecent.mockResolvedValue({ success: true, data: [EXITED] }); });

    it('reads the whole view again with it: one app, one owner', async () => {
      const { result, rerender } = renderHook(({ ctx, settled }) => useLogTower(ctx, settled), {
        initialProps: { ctx: none as typeof list | typeof none, settled: false },
      });
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      // Read without the list: the host is all that could be named.
      expect([...result.current.tower.sources.keys()]).toEqual(['engine:cartridges']);

      rerender({ ctx: list, settled: false });
      rerender({ ctx: list, settled: true });
      act(() => { push({ ...EXITED, ts: 2 }); });
      await act(async () => { await vi.advanceTimersByTimeAsync(FLUSH_MS); });
      // Both lines under the cartridge, and no second tile for the first one.
      expect([...result.current.tower.sources.keys()]).toEqual(['cartridge:@tony/release-tracker']);
      expect(result.current.tower.sources.get('cartridge:@tony/release-tracker')).toMatchObject({ lines: 2, errors: 2 });
      expect(result.current.tower.lines).toBe(2);
    });

    it('does not bring back what was cleared before the list landed', async () => {
      const { result, rerender } = renderHook(({ ctx, settled }) => useLogTower(ctx, settled), {
        initialProps: { ctx: none as typeof list | typeof none, settled: false },
      });
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      act(() => { result.current.clear(); });
      rerender({ ctx: list, settled: true });
      expect(result.current.tower.lines).toBe(0);
    });

    it('reads nothing again once the list has settled: the lines it held are let go', async () => {
      const { result, rerender } = renderHook(({ ctx, settled }) => useLogTower(ctx, settled), {
        initialProps: { ctx: none as typeof list | typeof none, settled: false },
      });
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      // Settled WITHOUT a list (the read failed): nothing to read again.
      rerender({ ctx: none, settled: true });
      const settledTower = result.current.tower;
      // A list that would turn up later finds no held line to re-read.
      rerender({ ctx: list, settled: true });
      expect(result.current.tower).toBe(settledTower);
    });
  });
});
