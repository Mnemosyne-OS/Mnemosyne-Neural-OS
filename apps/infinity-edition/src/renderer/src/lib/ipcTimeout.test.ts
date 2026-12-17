// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * ipcTimeout.test.ts — the app-wide IPC safety ceiling (rule 9).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { withIpcTimeout } from './ipcTimeout';

describe('withIpcTimeout', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('resolves with the wrapped promise when it settles before the ceiling', async () => {
    const p = withIpcTimeout(Promise.resolve('ok'), 'test.op', 1000);
    await expect(p).resolves.toBe('ok');
  });

  it('rejects with a labelled timeout error once the ceiling elapses', async () => {
    const never = new Promise<string>(() => {});
    const p = withIpcTimeout(never, 'test.op', 1000);
    const assertion = expect(p).rejects.toThrow('test.op timed out');
    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
  });

  // Regression: Promise.race never cancels its loser, so the ceiling's own
  // setTimeout kept running (and its Error object stayed alive) for the rest
  // of `ms` even after `p` won the race — a real leak, since every IPC call
  // site across the app goes through this one wrapper.
  it('🚨 clears the ceiling timer once the wrapped promise wins, instead of leaving it armed', async () => {
    const clearSpy = vi.spyOn(global, 'clearTimeout');
    await withIpcTimeout(Promise.resolve('fast'), 'test.op', 5000);
    // Let the microtask queue (the .finally callback) run before asserting.
    await Promise.resolve();
    expect(clearSpy).toHaveBeenCalled();
    clearSpy.mockRestore();
  });

  it('clears the ceiling timer on a rejection too, not just a resolution', async () => {
    const clearSpy = vi.spyOn(global, 'clearTimeout');
    await expect(withIpcTimeout(Promise.reject(new Error('boom')), 'test.op', 5000)).rejects.toThrow('boom');
    await Promise.resolve();
    expect(clearSpy).toHaveBeenCalled();
    clearSpy.mockRestore();
  });
});
