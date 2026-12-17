// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCanvasZoom.test.ts — the committed canvas zoom, as React state.
 *
 * Small hook, easy to get wrong in two specific ways: reading the zoom only
 * from the event (missing a widget that opens onto an already-zoomed canvas),
 * and leaking its window listener past unmount (every widget shell subscribes
 * — a leaked one is a re-render tax that never gets removed).
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useCanvasZoom } from './useCanvasZoom';
import { setCanvasZoom, setCanvasNeutralized, CANVAS_ZOOM_EVENT } from '../components/canvas/canvasPan';

/** The zoom event is coalesced to one dispatch per painted frame. */
function frame() {
  return act(async () => {
    await new Promise(resolve => requestAnimationFrame(() => resolve(null)));
  });
}

afterEach(() => {
  setCanvasNeutralized(false);
  setCanvasZoom(1);
});

describe('useCanvasZoom', () => {
  it('reads the current zoom on mount, even set before the hook existed', async () => {
    setCanvasZoom(0.5);
    await frame();
    const { result } = renderHook(() => useCanvasZoom());
    expect(result.current).toBe(0.5);
  });

  it('updates when the canvas zoom changes', async () => {
    const { result } = renderHook(() => useCanvasZoom());
    expect(result.current).toBe(1);

    setCanvasZoom(1.5);
    await frame();
    expect(result.current).toBe(1.5);
  });

  // Field 2026-12-08: a cartridge zoomed out to its distance view, then put
  // fullscreen, kept drawing the distance view. Fullscreen makes the zoom read
  // 1 without changing the scale, and says so as a VIEW change only.
  it('reads 1 when a window goes fullscreen, and the zoom again when it leaves', async () => {
    setCanvasZoom(0.4);
    await frame();
    const { result } = renderHook(() => useCanvasZoom());
    expect(result.current).toBe(0.4);

    setCanvasNeutralized(true, 'plugin-x-main');
    await frame();
    expect(result.current).toBe(1);

    setCanvasNeutralized(false);
    await frame();
    expect(result.current).toBe(0.4);
  });

  it('removes its zoom listener on unmount', () => {
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    const { unmount } = renderHook(() => useCanvasZoom());

    unmount();

    expect(removeSpy).toHaveBeenCalledWith(CANVAS_ZOOM_EVENT, expect.any(Function));
    removeSpy.mockRestore();
  });

  it('stops updating once unmounted', async () => {
    const { result, unmount } = renderHook(() => useCanvasZoom());
    unmount();

    setCanvasZoom(1.8);
    await frame();

    // The hook's last-known value is frozen at whatever it was when it stopped
    // listening — it must never have been told about the change after unmount.
    expect(result.current).toBe(1);
  });
});
