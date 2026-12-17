// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * usePluginBridge.metrics.test.tsx — the system-metrics push gate.
 *
 * This push used to run for EVERY open cartridge, every 2s, unconditionally.
 * `metrics:get` walks the Windows process table via WMI, so opening a cartridge
 * that never wanted metrics set the CPU on fire — and handed it the machine's
 * CPU/RAM/GPU, bypassing the `metrics:read` gate the metrics.get ACTION enforces.
 * These tests pin the gate shut.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, cleanup, waitFor } from '@testing-library/react';
import { usePluginBridge } from './usePluginBridge';
import { mockMnemo } from '../../../test/setup';

/** A live-enough iframe ref: the push bails out without a contentWindow. */
const iframeRef = () => {
  const el = document.createElement('iframe');
  el.src = 'http://localhost:5199/index.html';
  document.body.appendChild(el);
  return { current: el };
};

const withPermissions = (perms: string[]) =>
  mockMnemo.plugins.getInstalled.mockResolvedValue({
    success: true,
    plugins: [{ id: '@test/cartridge', manifest: { permissions: perms } }],
  });

beforeEach(() => {
  vi.clearAllMocks();
  mockMnemo.metrics.get.mockResolvedValue({
    cpuLoad: 10, memUsed: 50, memUsedBytes: 1024 ** 3, memTotal: 16,
  });
});
afterEach(() => { cleanup(); document.body.innerHTML = ''; vi.useRealTimers(); });

describe('usePluginBridge — system metrics push', () => {
  it('never polls metrics for a cartridge that did not ask for them', async () => {
    // L'Archipel's real permission set — no metrics:read.
    withPermissions(['vault:read', 'vault:write', 'model:infer']);

    renderHook(() => usePluginBridge('@test/cartridge', iframeRef(), true));
    await waitFor(() => expect(mockMnemo.plugins.getInstalled).toHaveBeenCalled());

    vi.useFakeTimers();
    await act(async () => { vi.advanceTimersByTime(10_000); });

    expect(mockMnemo.metrics.get).not.toHaveBeenCalled();
  });

  it('polls for a cartridge that declares metrics:read', async () => {
    withPermissions(['model:infer', 'metrics:read']);

    renderHook(() => usePluginBridge('@test/cartridge', iframeRef(), true));

    // One immediate push, so the widget isn't blank for its first 2 seconds.
    await waitFor(() => expect(mockMnemo.metrics.get).toHaveBeenCalledTimes(1));
  });

  it('fails closed when the plugin list cannot be read', async () => {
    // An unreadable manifest must not be treated as consent.
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockMnemo.plugins.getInstalled.mockRejectedValue(new Error('ipc down'));

    renderHook(() => usePluginBridge('@test/cartridge', iframeRef(), true));
    await waitFor(() => expect(console.warn).toHaveBeenCalled());

    vi.useFakeTimers();
    await act(async () => { vi.advanceTimersByTime(10_000); });

    expect(mockMnemo.metrics.get).not.toHaveBeenCalled();
  });

  it('does not poll while the widget is inactive', async () => {
    withPermissions(['metrics:read']);

    renderHook(() => usePluginBridge('@test/cartridge', iframeRef(), false));
    vi.useFakeTimers();
    await act(async () => { vi.advanceTimersByTime(10_000); });

    expect(mockMnemo.metrics.get).not.toHaveBeenCalled();
  });

  it('stops polling when the cartridge closes', async () => {
    withPermissions(['metrics:read']);

    const { unmount } = renderHook(() => usePluginBridge('@test/cartridge', iframeRef(), true));
    await waitFor(() => expect(mockMnemo.metrics.get).toHaveBeenCalledTimes(1));

    unmount();
    vi.useFakeTimers();
    await act(async () => { vi.advanceTimersByTime(20_000); });

    // A timer surviving the widget would poll WMI forever, invisibly.
    expect(mockMnemo.metrics.get).toHaveBeenCalledTimes(1);
  });
});
