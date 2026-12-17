// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useVaultPadTelemetry.test.ts — the Vault Pad's three live pollers.
 *
 * RAM, per-vault memory footprint, and spine stats each run on their own
 * setInterval. A leaked one silently keeps polling IPC — and for spine stats,
 * running a full GROUP BY table scan per vault — for a Pad the user already
 * closed. These pin: every interval stops at unmount, the app-sandbox and
 * human-vault spine pollers only run when they are supposed to (doc 37's
 * lesson: an "always poll everything" spine timer was a fan spinning up over
 * numbers that had not moved), and a stale in-flight read never commits after
 * its target vault list has already changed.
 *
 * 🪤 Every manifests array below is a STABLE reference (declared once, outside
 * the renderHook callback, or carried through `initialProps`). An inline
 * `[sandbox]` literal inside the callback is recreated on every internal
 * re-render — including the ones spineStats' own resolved read triggers — so
 * the app/human effects (deps include `manifests`) would tear down and restart
 * on every single render, calling spineStats again, forever. That is a bug in
 * a TEST, not in the hook, but it reproduces convincingly enough (100k+ calls
 * in one `advanceTimersByTimeAsync(0)`) that it is worth this note.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useVaultPadTelemetry, normalizePath } from './useVaultPadTelemetry';
import type { VaultManifest, SpineStatRow } from '../components/widgets/vaultTypes';

function manifest(overrides: Partial<VaultManifest> = {}): VaultManifest {
  return {
    id: 'vault-1',
    displayName: 'Dev',
    type: 'DEV',
    absolutePath: 'C:/vaults/dev',
    permissions: { protection: 'NORMAL' },
    docWatchTargets: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  window.mnemo.metrics.get = vi.fn().mockResolvedValue({
    cpuLoad: 0, memUsed: 50, memTotal: 16,
    memUsedBytes: 8 * 1024 ** 3, memFreeBytes: 8 * 1024 ** 3, tempCpu: null,
  });
  window.mnemo.vault.memoryStats = vi.fn().mockResolvedValue({ success: true, stats: [] });
  window.mnemo.vault.spineStats = vi.fn().mockResolvedValue({ success: true, stats: [] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useVaultPadTelemetry — RAM poll (5s)', () => {
  it('reads immediately, then every 5s, and stops on unmount', async () => {
    const { result, unmount } = renderHook(() => useVaultPadTelemetry([], false));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(window.mnemo.metrics.get).toHaveBeenCalledTimes(1);
    expect(result.current.ram).toEqual({ usedGB: 8, totalGB: 16, pct: 50 });

    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(window.mnemo.metrics.get).toHaveBeenCalledTimes(2);

    unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(window.mnemo.metrics.get).toHaveBeenCalledTimes(2);
  });
});

describe('useVaultPadTelemetry — per-vault memory-footprint poll (8s)', () => {
  it('reads immediately, then every 8s, and stops on unmount', async () => {
    window.mnemo.vault.memoryStats = vi.fn().mockResolvedValue({
      success: true, stats: [{ vaultId: 'C:/vaults/dev', estimatedBytes: 1024 }],
    });
    const { result, unmount } = renderHook(() => useVaultPadTelemetry([], false));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(window.mnemo.vault.memoryStats).toHaveBeenCalledTimes(1);
    expect(result.current.vaultMemStats[normalizePath('C:/vaults/dev')]).toBe(1024);

    await act(async () => { await vi.advanceTimersByTimeAsync(8000); });
    expect(window.mnemo.vault.memoryStats).toHaveBeenCalledTimes(2);

    unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(window.mnemo.vault.memoryStats).toHaveBeenCalledTimes(2);
  });
});

describe('useVaultPadTelemetry — app-sandbox spine stats (8s)', () => {
  it('never reads spine stats when there are no vaults at all', async () => {
    renderHook(() => useVaultPadTelemetry([], false));
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(window.mnemo.vault.spineStats).not.toHaveBeenCalled();
  });

  it('polls every 8s for a sandbox vault, and stops on unmount', async () => {
    const sandbox = manifest({ id: 'app-1', appSandbox: { appId: 'muse' } });
    const manifests = [sandbox]; // stable reference — see file header
    const { unmount } = renderHook(() => useVaultPadTelemetry(manifests, false));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(window.mnemo.vault.spineStats).toHaveBeenCalledTimes(1);

    await act(async () => { await vi.advanceTimersByTimeAsync(8000); });
    expect(window.mnemo.vault.spineStats).toHaveBeenCalledTimes(2);

    unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(window.mnemo.vault.spineStats).toHaveBeenCalledTimes(2);
  });
});

describe('useVaultPadTelemetry — human-vault spine stats (once, then follows DocWatch)', () => {
  it('reads once while DocWatch is idle, and never again on its own', async () => {
    const manifests = [manifest()]; // stable reference — see file header
    renderHook(() => useVaultPadTelemetry(manifests, false));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(window.mnemo.vault.spineStats).toHaveBeenCalledTimes(1);

    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(window.mnemo.vault.spineStats).toHaveBeenCalledTimes(1);
  });

  it('polls every 8s while DocWatch is active, and the timer stops when it goes quiet', async () => {
    const manifests = [manifest()]; // stable reference, closed over below
    const { rerender, unmount } = renderHook(
      ({ dwActive }: { dwActive: boolean }) => useVaultPadTelemetry(manifests, dwActive),
      { initialProps: { dwActive: true } },
    );
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(window.mnemo.vault.spineStats).toHaveBeenCalledTimes(1);

    await act(async () => { await vi.advanceTimersByTimeAsync(8000); });
    expect(window.mnemo.vault.spineStats).toHaveBeenCalledTimes(2);

    // DocWatch goes quiet: the effect re-runs one last time to land the final
    // count, but the 8s timer must not survive it.
    rerender({ dwActive: false });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(window.mnemo.vault.spineStats).toHaveBeenCalledTimes(3);

    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(window.mnemo.vault.spineStats).toHaveBeenCalledTimes(3);

    unmount();
  });
});

describe('useVaultPadTelemetry — stale-read protection', () => {
  it('never commits a spine-stats read whose target vault has since left the list', async () => {
    const vaultA = manifest({ id: 'vault-a', absolutePath: 'C:/vaults/a', appSandbox: { appId: 'a' } });
    const vaultB = manifest({ id: 'vault-b', absolutePath: 'C:/vaults/b', appSandbox: { appId: 'b' } });

    let resolveA: (v: { success: boolean; stats?: SpineStatRow[] }) => void = () => {};
    window.mnemo.vault.spineStats = vi.fn((path: string) => {
      if (path === vaultA.absolutePath) return new Promise<{ success: boolean; stats?: SpineStatRow[] }>((resolve) => { resolveA = resolve; });
      return Promise.resolve({ success: true, stats: [] });
    });

    const { result, rerender } = renderHook(
      ({ manifests }: { manifests: VaultManifest[] }) => useVaultPadTelemetry(manifests, false),
      { initialProps: { manifests: [vaultA] } },
    );
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(window.mnemo.vault.spineStats).toHaveBeenCalledWith(vaultA.absolutePath);

    // The vault list changes before A's read comes back: the effect cleans up
    // (its `cancelled` flips true) and a fresh cycle starts for B.
    rerender({ manifests: [vaultB] });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(result.current.spineStatsByVault[vaultB.id]).toEqual([]);

    // A's read finally resolves, late — it must be dropped, not merged in.
    await act(async () => { resolveA({ success: true, stats: [{ spine_type: 'X', total: 1, vectorized: 1 }] }); });

    expect(result.current.spineStatsByVault[vaultA.id]).toBeUndefined();
  });
});
