// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useLayoutPersistence — how a whole layout reaches ALREADY-MOUNTED widgets.
 *
 * A widget's size lives in a motion value seeded once at mount, so setting the
 * canvas state is not enough: the hook must broadcast LAYOUT_APPLIED_EVENT and
 * record the sizes, or an open widget silently ignores a loaded preset. Both the
 * boot restore and the preset path are pinned here.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import {
  useLayoutPersistence,
  LAYOUT_APPLIED_EVENT,
  type LayoutAppliedDetail,
  type PersistedWidget,
} from './useLayoutPersistence';
import { loadWidgetGeometry, saveWidgetGeometry } from '../components/widgets/widgetGeometryStore';

const SAVE_INTERVAL_MS = 60_000;

const widget = (id: string, w: number, h: number): PersistedWidget =>
  ({ id, x: 10, y: 20, w, h, visible: true, zIndex: 1 });

/** Captured LAYOUT_APPLIED_EVENT payloads. */
let applied: LayoutAppliedDetail[] = [];
const capture = (e: Event) => { applied.push((e as CustomEvent<LayoutAppliedDetail>).detail); };

const layoutApi = () => window.mnemo.layout as unknown as {
  get: ReturnType<typeof vi.fn>;
  loadPreset: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  localStorage.clear();
  applied = [];
  window.addEventListener(LAYOUT_APPLIED_EVENT, capture);
  layoutApi().get.mockResolvedValue(null);
  layoutApi().loadPreset.mockResolvedValue(null);
});

afterEach(() => {
  window.removeEventListener(LAYOUT_APPLIED_EVENT, capture);
  vi.clearAllMocks();
});

const mount = () => {
  const setWidgets = vi.fn();
  const hook = renderHook(() => useLayoutPersistence({ widgets: [], setWidgets }));
  return { ...hook, setWidgets };
};

describe('useLayoutPersistence — layout hand-off', () => {
  it('broadcasts and records the sizes of a restored layout at boot', async () => {
    layoutApi().get.mockResolvedValue({ widgets: [widget('mnemohub', 420, 380)] });
    const { setWidgets } = mount();

    await waitFor(() => expect(setWidgets).toHaveBeenCalled());
    expect(applied).toHaveLength(1);
    expect(applied[0]?.sizes).toEqual([{ id: 'mnemohub', w: 420, h: 380 }]);
    expect(loadWidgetGeometry('mnemohub')).toMatchObject({ w: 420, h: 380 });
  });

  it('stays silent when there is no saved layout', async () => {
    const { setWidgets } = mount();
    await waitFor(() => expect(layoutApi().get).toHaveBeenCalled());
    expect(setWidgets).not.toHaveBeenCalled();
    expect(applied).toHaveLength(0);
  });

  it('broadcasts and records the sizes a preset carries', async () => {
    const { result, setWidgets } = mount();
    await waitFor(() => expect(layoutApi().get).toHaveBeenCalled());
    layoutApi().loadPreset.mockResolvedValue({
      widgets: [widget('mnemohub', 800, 600), widget('notes', 500, 450)],
    });

    let ok: boolean | undefined;
    await act(async () => { ok = await result.current.loadPreset('preset-1'); });

    expect(ok).toBe(true);
    expect(setWidgets).toHaveBeenCalledTimes(1);
    expect(applied.at(-1)?.sizes).toEqual([
      { id: 'mnemohub', w: 800, h: 600 },
      { id: 'notes', w: 500, h: 450 },
    ]);
    expect(loadWidgetGeometry('notes')).toMatchObject({ w: 500, h: 450 });
  });

  it('a preset resizes a collapsed widget without unrolling it', async () => {
    saveWidgetGeometry('mnemohub', { w: 420, h: 380, mini: true });
    const { result } = mount();
    await waitFor(() => expect(layoutApi().get).toHaveBeenCalled());
    layoutApi().loadPreset.mockResolvedValue({ widgets: [widget('mnemohub', 800, 600)] });

    await act(async () => { await result.current.loadPreset('preset-1'); });

    expect(loadWidgetGeometry('mnemohub')).toEqual({ w: 800, h: 600, mini: true });
  });

  it('reports failure and broadcasts nothing when the preset is missing', async () => {
    const { result } = mount();
    await waitFor(() => expect(layoutApi().get).toHaveBeenCalled());
    const before = applied.length;

    let ok: boolean | undefined;
    await act(async () => { ok = await result.current.loadPreset('gone'); });

    expect(ok).toBe(false);
    expect(applied).toHaveLength(before);
  });

  describe('beforeunload', () => {
    // `save()` is `ipcRenderer.invoke`, fired without an await (a beforeunload
    // handler cannot usefully await one) — it can lose the race against the
    // window closing, silently dropping a resize made seconds before quit. The
    // safety net has to be the SYNC channel, which blocks until the write is
    // actually on disk.
    it('flushes over the SYNC channel, not the async one, when dirty', async () => {
      const { result } = mount();
      await waitFor(() => expect(layoutApi().get).toHaveBeenCalled());
      act(() => { result.current.markDirty(); });

      window.dispatchEvent(new Event('beforeunload'));

      expect(window.mnemo.layout.saveSync).toHaveBeenCalledTimes(1);
      expect(window.mnemo.layout.save).not.toHaveBeenCalled();
    });

    it('writes nothing when there is nothing dirty to lose', async () => {
      mount();
      await waitFor(() => expect(layoutApi().get).toHaveBeenCalled());

      window.dispatchEvent(new Event('beforeunload'));

      expect(window.mnemo.layout.saveSync).not.toHaveBeenCalled();
    });
  });
});

describe('useLayoutPersistence — nothing is written before the saved layout is read', () => {
  // 2026-10-28: a board remounted 1 s before a reload, dirty from its first
  // measurement, wrote the default single desktop over a file holding eight.
  it('a dirty board closed before the read writes nothing', async () => {
    layoutApi().get.mockReturnValue(new Promise(() => {}));
    const { result } = mount();
    act(() => { result.current.markDirty(); });

    window.dispatchEvent(new Event('beforeunload'));
    act(() => { result.current.saveNow(); });

    expect(window.mnemo.layout.saveSync).not.toHaveBeenCalled();
    expect(window.mnemo.layout.save).not.toHaveBeenCalled();
  });

  it('a read that failed keeps the file as it is for the session', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    layoutApi().get.mockRejectedValue(new Error('ipc down'));
    const { result } = mount();
    await waitFor(() => expect(console.error).toHaveBeenCalled());
    act(() => { result.current.markDirty(); });

    window.dispatchEvent(new Event('beforeunload'));

    expect(window.mnemo.layout.saveSync).not.toHaveBeenCalled();
  });

  it('a change made before the read is saved on the first tick after it', async () => {
    vi.useFakeTimers();
    try {
      let answer: (v: unknown) => void = () => {};
      layoutApi().get.mockReturnValue(new Promise(r => { answer = r; }));
      const { result } = mount();
      act(() => { result.current.markDirty(); });

      await act(async () => { await vi.advanceTimersByTimeAsync(SAVE_INTERVAL_MS); });
      expect(window.mnemo.layout.save).not.toHaveBeenCalled();

      await act(async () => { answer(null); await vi.advanceTimersByTimeAsync(0); });
      await act(async () => { await vi.advanceTimersByTimeAsync(SAVE_INTERVAL_MS); });
      expect(window.mnemo.layout.save).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('useLayoutPersistence — the 60s autosave and its cleanup', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not save on a tick when nothing has been marked dirty', async () => {
    renderHook(() => useLayoutPersistence({ widgets: [], setWidgets: vi.fn() }));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });

    await act(async () => { await vi.advanceTimersByTimeAsync(SAVE_INTERVAL_MS); });
    expect(window.mnemo.layout.save).not.toHaveBeenCalled();
  });

  it('saves once on the next tick after markDirty(), then resets the flag', async () => {
    const { result } = renderHook(() => useLayoutPersistence({ widgets: [], setWidgets: vi.fn() }));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });

    act(() => { result.current.markDirty(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(SAVE_INTERVAL_MS); });
    expect(window.mnemo.layout.save).toHaveBeenCalledTimes(1);

    // Nothing marked it dirty again — the next tick must stay silent.
    await act(async () => { await vi.advanceTimersByTimeAsync(SAVE_INTERVAL_MS); });
    expect(window.mnemo.layout.save).toHaveBeenCalledTimes(1);
  });

  it('stops autosaving once unmounted, even with a pending dirty flag', async () => {
    const { result, unmount } = renderHook(() => useLayoutPersistence({ widgets: [], setWidgets: vi.fn() }));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    act(() => { result.current.markDirty(); });

    unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(SAVE_INTERVAL_MS * 2); });
    expect(window.mnemo.layout.save).not.toHaveBeenCalled();
  });

  // NOTE (orchestrator, quality-sweep merge): the original version of this test
  // asserted window.mnemo.layout.save was called on beforeunload — but
  // handleUnload's safety net uses the SYNC channel (saveSync), same as the
  // sibling 'beforeunload' describe block above already covers correctly.
  // Fixed to match the real code path instead of duplicating the wrong one.
  it('flushes over the sync channel immediately on beforeunload when dirty, and stays silent when clean', async () => {
    const { result } = renderHook(() => useLayoutPersistence({ widgets: [], setWidgets: vi.fn() }));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });

    window.dispatchEvent(new Event('beforeunload'));
    expect(window.mnemo.layout.saveSync).not.toHaveBeenCalled();

    act(() => { result.current.markDirty(); });
    window.dispatchEvent(new Event('beforeunload'));
    expect(window.mnemo.layout.saveSync).toHaveBeenCalledTimes(1);
  });

  it('removes its beforeunload listener on unmount', async () => {
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    const { result, unmount } = renderHook(() => useLayoutPersistence({ widgets: [], setWidgets: vi.fn() }));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    act(() => { result.current.markDirty(); });

    unmount();
    expect(removeSpy).toHaveBeenCalledWith('beforeunload', expect.any(Function));

    // A leaked listener would still fire the save the unmounted hook queued.
    window.dispatchEvent(new Event('beforeunload'));
    expect(window.mnemo.layout.saveSync).not.toHaveBeenCalled();
    removeSpy.mockRestore();
  });
});
