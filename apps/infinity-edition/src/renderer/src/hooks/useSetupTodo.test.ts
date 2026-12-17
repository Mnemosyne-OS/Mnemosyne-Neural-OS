// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useSetupTodo.test.ts — the deferred-setup-steps badge and its optimistic
 * dismiss.
 *
 * `dismissStep` updates the UI before the IPC round-trip lands (so clicking
 * the badge feels instant), then rolls back by reloading from the profile if
 * persistence actually failed — the optimistic update must never be left
 * standing on top of a write that did not happen.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useSetupTodo, type SetupTodo } from './useSetupTodo';

const PENDING: SetupTodo = {
  pending: [
    { step: 'byok', label: 'Add an API key', createdAt: '2026-01-01T00:00:00.000Z' },
    { step: 'engine', label: 'Install a local engine', createdAt: '2026-01-01T00:00:00.000Z' },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  // `vi.clearAllMocks()` resets call history but NOT an implementation a test
  // reassigned directly onto `window.mnemo.*` — reset both mocks to their
  // normal resolved shape here so one test's custom (e.g. never-resolving)
  // mock can never leak into the next.
  window.mnemo.profile.get = vi.fn().mockResolvedValue(null);
  window.mnemo.profile.clearSetupTodoStep = vi.fn().mockResolvedValue(true);
});

describe('useSetupTodo — load', () => {
  it('starts unloaded, then exposes the pending steps from the profile', async () => {
    window.mnemo.profile.get = vi.fn().mockResolvedValue({ _setupTodo: PENDING });
    const { result } = renderHook(() => useSetupTodo());

    expect(result.current.loaded).toBe(false);
    await waitFor(() => expect(result.current.loaded).toBe(true));

    expect(result.current.count).toBe(2);
    expect(result.current.pending.map(p => p.step)).toEqual(['byok', 'engine']);
  });

  it('resolves to an empty todo when the profile carries none', async () => {
    window.mnemo.profile.get = vi.fn().mockResolvedValue({});
    const { result } = renderHook(() => useSetupTodo());

    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.pending).toEqual([]);
    expect(result.current.count).toBe(0);
  });

  it('degrades to empty and logs when the profile read fails', async () => {
    const err = new Error('ipc down');
    window.mnemo.profile.get = vi.fn().mockRejectedValue(err);
    const warnSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { result } = renderHook(() => useSetupTodo());
    await waitFor(() => expect(result.current.loaded).toBe(true));

    expect(result.current.pending).toEqual([]);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('[useSetupTodo]'), err);
    warnSpy.mockRestore();
  });
});

describe('useSetupTodo — dismissStep', () => {
  it('removes the step optimistically before the IPC call resolves', async () => {
    window.mnemo.profile.get = vi.fn().mockResolvedValue({ _setupTodo: PENDING });
    let resolveClear: (v: boolean) => void = () => {};
    window.mnemo.profile.clearSetupTodoStep = vi.fn(() => new Promise<boolean>((resolve) => { resolveClear = resolve; }));

    const { result } = renderHook(() => useSetupTodo());
    await waitFor(() => expect(result.current.loaded).toBe(true));

    act(() => { void result.current.dismissStep('byok'); });
    // Gone from the list immediately — before the promise above ever resolves.
    expect(result.current.pending.map(p => p.step)).toEqual(['engine']);

    await act(async () => { resolveClear(true); await Promise.resolve(); });
    expect(result.current.pending.map(p => p.step)).toEqual(['engine']);
  });

  it('clears the whole todo (never a stray empty-array state) once the last step is dismissed', async () => {
    window.mnemo.profile.get = vi.fn().mockResolvedValue({
      _setupTodo: { pending: [PENDING.pending[0]!] },
    });
    const { result } = renderHook(() => useSetupTodo());
    await waitFor(() => expect(result.current.loaded).toBe(true));

    let removed: boolean | undefined;
    await act(async () => { removed = await result.current.dismissStep('byok'); });
    expect(result.current.pending).toEqual([]);
    expect(result.current.count).toBe(0);
    // Main dropped it: the page may leave for Profile.
    expect(removed).toBe(true);
  });

  it('rolls back the optimistic removal and logs when persistence fails', async () => {
    window.mnemo.profile.get = vi.fn().mockResolvedValue({ _setupTodo: PENDING });
    window.mnemo.profile.clearSetupTodoStep = vi.fn().mockRejectedValue(new Error('disk full'));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { result } = renderHook(() => useSetupTodo());
    await waitFor(() => expect(result.current.loaded).toBe(true));

    await act(async () => { await result.current.dismissStep('byok'); });

    // The reload (a fresh profile.get) restores the step the optimistic update
    // had removed, because it was never actually persisted.
    expect(result.current.pending.map(p => p.step)).toEqual(['byok', 'engine']);
    expect(errSpy).toHaveBeenCalledWith(expect.stringContaining('[useSetupTodo]'), expect.any(Error));
    errSpy.mockRestore();
  });

  it('reloads from the profile when main answers that it did not drop the step', async () => {
    // `false` is main refusing (no profile, no such list): what is on disk wins.
    window.mnemo.profile.get = vi.fn().mockResolvedValue({ _setupTodo: PENDING });
    window.mnemo.profile.clearSetupTodoStep = vi.fn().mockResolvedValue(false);
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { result } = renderHook(() => useSetupTodo());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    let removed: boolean | undefined;
    await act(async () => { removed = await result.current.dismissStep('byok'); });

    expect(result.current.pending.map(p => p.step)).toEqual(['byok', 'engine']);
    // The page stays and says so, instead of leaving for Profile.
    expect(removed).toBe(false);
    errSpy.mockRestore();
  });
});

describe('useSetupTodo — a profile read that fails (2026-11-14, second pass)', () => {
  it('publishes nothing: the list the other instances show stays', async () => {
    window.mnemo.profile.get = vi.fn().mockResolvedValue({ _setupTodo: PENDING });
    const rail = renderHook(() => useSetupTodo());
    await waitFor(() => expect(rail.result.current.count).toBe(2));

    // Another instance mounts while the profile does not read (locked by OneDrive).
    window.mnemo.profile.get = vi.fn().mockRejectedValue(new Error('profile locked'));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const page = renderHook(() => useSetupTodo());
    await waitFor(() => expect(page.result.current.loaded).toBe(true));

    // It used to publish an empty list: the rail lost its entry while the steps were on disk.
    expect(rail.result.current.count).toBe(2);
    expect(page.result.current.count).toBe(2);
    errSpy.mockRestore();
  });

  it('a removal main refuses, whose re-read fails too, puts the list back for every instance', async () => {
    window.mnemo.profile.get = vi.fn().mockResolvedValue({ _setupTodo: PENDING });
    window.mnemo.profile.clearSetupTodoStep = vi.fn().mockResolvedValue(false);
    const rail = renderHook(() => useSetupTodo());
    const page = renderHook(() => useSetupTodo());
    await waitFor(() => expect(rail.result.current.loaded && page.result.current.loaded).toBe(true));

    window.mnemo.profile.get = vi.fn().mockRejectedValue(new Error('profile locked'));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let removed: boolean | undefined;
    await act(async () => { removed = await page.result.current.dismissStep('byok'); });

    expect(removed).toBe(false);
    expect(rail.result.current.pending.map(p => p.step)).toEqual(['byok', 'engine']);
    expect(page.result.current.pending.map(p => p.step)).toEqual(['byok', 'engine']);
    errSpy.mockRestore();
  });
});

describe('useSetupTodo — one list for every instance (2026-11-14, setup-todo-stale-never-clears)', () => {
  it('a step removed through the page leaves the rail badge at the same moment', async () => {
    window.mnemo.profile.get = vi.fn().mockResolvedValue({ _setupTodo: PENDING });
    const rail = renderHook(() => useSetupTodo());
    const page = renderHook(() => useSetupTodo());
    await waitFor(() => expect(rail.result.current.loaded && page.result.current.loaded).toBe(true));

    await act(async () => { await page.result.current.dismissStep('byok'); });

    expect(rail.result.current.pending.map(p => p.step)).toEqual(['engine']);
    expect(rail.result.current.count).toBe(1);
  });
});
