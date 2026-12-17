// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useBetaJourney — the poll behind the beta quest HUD.
 *
 * The trap this guards: the HUD retires itself at 5/5 and renders nothing
 * after that, but the hook underneath kept gathering six IPC calls a minute
 * (the whole conversation list among them) for the rest of the app's life, on
 * every machine that had finished the quest. `enabled: false` must mean NO
 * call at all — not a first gather and then silence.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useBetaJourney } from './useBetaJourney';
import { recordLaunch } from '../widgets/launchApp';

const w = window as unknown as { mnemo: Record<string, Record<string, unknown>> };

function installSpies() {
  const getConfig = vi.fn().mockResolvedValue({ mode: 'cloud' });
  const hasWorkspace = vi.fn().mockResolvedValue(true);
  const memoryStats = vi.fn().mockResolvedValue({ success: true, stats: [] });
  const getInstalled = vi.fn().mockResolvedValue({ success: true, plugins: [] });
  const list = vi.fn().mockResolvedValue([]);
  const getCloudKeyStatus = vi.fn().mockResolvedValue({ providers: [] });
  w.mnemo = {
    ...w.mnemo,
    model: { ...(w.mnemo?.model ?? {}), getConfig, getCloudKeyStatus },
    vault: { ...(w.mnemo?.vault ?? {}), hasWorkspace, memoryStats },
    plugins: { ...(w.mnemo?.plugins ?? {}), getInstalled },
    conversation: { ...(w.mnemo?.conversation ?? {}), list },
  };
  return { getConfig, hasWorkspace, memoryStats, getInstalled, list, getCloudKeyStatus };
}

describe('useBetaJourney', () => {
  let saved: typeof w.mnemo;
  beforeEach(() => {
    saved = w.mnemo;
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    w.mnemo = saved;
  });

  it('gathers on mount and again every minute when enabled', async () => {
    const spies = installSpies();
    const { result } = renderHook(() => useBetaJourney());
    expect(spies.list).toHaveBeenCalledTimes(1);
    await act(async () => { await Promise.resolve(); });
    expect(result.current.loading).toBe(false);
    await act(async () => { vi.advanceTimersByTime(60_000); });
    expect(spies.list).toHaveBeenCalledTimes(2);
  });

  it('disabled = not one call, no poll, and not "loading" either', async () => {
    const spies = installSpies();
    const { result } = renderHook(() => useBetaJourney({ enabled: false }));
    await act(async () => { vi.advanceTimersByTime(5 * 60_000); });
    expect(spies.getConfig).not.toHaveBeenCalled();
    expect(spies.list).not.toHaveBeenCalled();
    expect(spies.memoryStats).not.toHaveBeenCalled();
    // Nothing is being fetched, so nothing is loading: a spinner here would
    // wait for a fetch that never starts.
    expect(result.current.loading).toBe(false);
    expect(result.current.journey).toBeNull();
  });

  it('the cartridge step waits for an OPENED cartridge, then ticks on the launch', async () => {
    localStorage.removeItem('mnemo:hub_launch_counts');
    const spies = installSpies();
    // A dev build lists every cartridge of the repo as installed: that alone
    // must not tick « open a cartridge ».
    spies.getInstalled.mockResolvedValue({ success: true, plugins: [{ id: 'mnemo-atlas' }, { id: 'mnemo-clio' }] });
    const { result } = renderHook(() => useBetaJourney());
    await act(async () => { await Promise.resolve(); });
    const cartridgeDone = () => result.current.journey?.milestones.find(m => m.id === 'cartridge')?.done;
    expect(cartridgeDone()).toBe(false);

    await act(async () => { recordLaunch('mnemo-atlas'); await Promise.resolve(); });
    expect(cartridgeDone()).toBe(true);
    localStorage.removeItem('mnemo:hub_launch_counts');
  });

  // 02/11: localStorage wiped, the launch counts with it, and the step stayed
  // undone under cartridge windows open on the board.
  it('a cartridge window saved in the layout ticks the step when the launch counts are gone', async () => {
    localStorage.removeItem('mnemo:hub_launch_counts');
    installSpies();
    const get = window.mnemo.layout.get;
    window.mnemo.layout.get = vi.fn().mockResolvedValue({
      widgets: [],
      desktops: [{ id: 'main', widgets: [{ id: 'plugin-x', isPlugin: true, pluginId: '@mnemosyne-plugins/artisan-studio' }] }],
    });
    try {
      const { result } = renderHook(() => useBetaJourney());
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      expect(result.current.journey?.milestones.find(m => m.id === 'cartridge')?.done).toBe(true);
    } finally {
      window.mnemo.layout.get = get;
    }
  });

  it('a hook that turns disabled stops its poll', async () => {
    const spies = installSpies();
    const { rerender } = renderHook(({ enabled }) => useBetaJourney({ enabled }), {
      initialProps: { enabled: true },
    });
    expect(spies.list).toHaveBeenCalledTimes(1);
    rerender({ enabled: false });
    await act(async () => { vi.advanceTimersByTime(3 * 60_000); });
    expect(spies.list).toHaveBeenCalledTimes(1);
  });
});
