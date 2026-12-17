// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * usePlaneEdits.test.ts — in place is only safe if the way back is exact.
 *
 * This is the reason the logic left the widget: an edit, its failure path and
 * its undo can be exercised here in milliseconds, without a board, a canvas or
 * a host. What is held is the contract the field asked for — the plane you edit
 * is the plane that changes, a failure costs nothing, and Ctrl+Z is real.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import { usePlaneEdits, type PlaneEditDeps } from './usePlaneEdits';
import { makeBoard, type Artboard } from './studioBoardStore';
import type { LayerGroup } from './layerTree';
import { mockMnemo } from '../../../../../test/setup';

const plane = (over: Partial<Artboard> = {}): Artboard => ({
  ...makeBoard({ id: 'p1', prompt: 'a moon', route: 'gemini', at: 1 }),
  path: 'C:/gen/a.png', status: 'ready', ...over,
});

/** A deps object with a real board behind it, so patches are observable. */
function harness(initial: Artboard = plane()) {
  const state = {
    boards: [initial], groups: [] as LayerGroup[], busy: false, notice: null as string | null, selected: null as string | null,
  };
  const deps: PlaneEditDeps = {
    get boards() { return state.boards; },
    get busy() { return state.busy; },
    setBusy: (v) => { state.busy = typeof v === 'function' ? v(state.busy) : v; },
    setBoards: (v) => { state.boards = typeof v === 'function' ? v(state.boards) : v; },
    setGroups: (v) => { state.groups = typeof v === 'function' ? v(state.groups) : v; },
    setSelectedId: (v) => { state.selected = typeof v === 'function' ? v(state.selected) : v; },
    setNotice: (v) => { state.notice = typeof v === 'function' ? v(state.notice) : v; },
    patch: (id, next) => { state.boards = state.boards.map(b => (b.id === id ? { ...b, ...next } : b)); },
    errorText: (code) => `said: ${code}`,
    seed: vi.fn(),
  };
  const view = renderHook(() => usePlaneEdits(deps));
  return { state, deps, view, board: () => state.boards[0] as Artboard };
}

beforeEach(() => { mockMnemo.theia.generationWrite.mockReset(); });
afterEach(cleanup);

describe('an edit lands on the plane being edited', () => {
  it('swaps the file in, and offers a named way back', async () => {
    const h = harness();
    await act(async () => {
      await h.view.result.current.applyToPlane(plane(), async () => 'C:/gen/cut.png', 'Remove background');
    });
    expect(h.board().path).toBe('C:/gen/cut.png');
    expect(h.board().status).toBe('ready');
    expect(h.view.result.current.undoLabel).toBe('Remove background');
  });

  it('puts the picture back, and forward again', async () => {
    const h = harness();
    await act(async () => {
      await h.view.result.current.applyToPlane(plane(), async () => 'C:/gen/cut.png', 'Remove background');
    });
    act(() => { h.view.result.current.step('undo'); });
    expect(h.board().path).toBe('C:/gen/a.png');
    expect(h.view.result.current.undoLabel).toBeNull();
    expect(h.view.result.current.redoLabel).toBe('Remove background');

    act(() => { h.view.result.current.step('redo'); });
    expect(h.board().path).toBe('C:/gen/cut.png');
  });

  it('restores the layout an edit baked into the pixels', async () => {
    // 🪤 Baking writes a new file AND neutralises the rotation that went into
    // it. Undoing half of that leaves a straightened picture still claiming to
    // be turned.
    const h = harness(plane({ rot: 45, adjust: { contrast: 130 } }));
    await act(async () => {
      await h.view.result.current.applyToPlane(
        plane({ rot: 45, adjust: { contrast: 130 } }),
        async () => 'C:/gen/flat.png',
        'Bake',
        { rot: 0, flipX: false, flipY: false, adjust: {} },
      );
    });
    expect(h.board()).toMatchObject({ path: 'C:/gen/flat.png', rot: 0, adjust: {} });

    act(() => { h.view.result.current.step('undo'); });
    expect(h.board()).toMatchObject({ path: 'C:/gen/a.png', rot: 45, adjust: { contrast: 130 } });
  });
});

describe('an edit that fails', () => {
  it('gives the picture back, and leaves nothing to undo', async () => {
    // 🚨 In place, a failure is not an empty new plane you can ignore — it is
    // the picture you had, gone.
    const h = harness();
    await act(async () => {
      await h.view.result.current.applyToPlane(plane(), async () => { throw new Error('ENGINE_COLD'); }, 'Remove background');
    });
    expect(h.board().path).toBe('C:/gen/a.png');
    expect(h.board().status).toBe('ready');
    expect(h.view.result.current.undoLabel).toBeNull();
    expect(h.state.notice).toBe('said: ENGINE_COLD');
  });

  it('lets go of the busy flag either way', async () => {
    const h = harness();
    await act(async () => {
      await h.view.result.current.applyToPlane(plane(), async () => { throw new Error('X'); }, 'op');
    });
    expect(h.state.busy).toBe(false);
  });

  it('refuses to start on a plane with no picture', async () => {
    const h = harness(plane({ path: null }));
    const produce = vi.fn();
    await act(async () => {
      await h.view.result.current.applyToPlane(plane({ path: null }), produce, 'op');
    });
    expect(produce).not.toHaveBeenCalled();
  });
});

describe('writing a picture this window made', () => {
  it('holds the pixels instead of reading them back off the disk', async () => {
    mockMnemo.theia.generationWrite.mockResolvedValue({ success: true, data: { path: 'C:/gen/new.png' } });
    const h = harness();
    let out = '';
    await act(async () => { out = await h.view.result.current.writeStaged('data:image/png;base64,AAA', 'crop'); });
    expect(out).toBe('C:/gen/new.png');
    expect(h.deps.seed).toHaveBeenCalledWith('C:/gen/new.png', 'data:image/png;base64,AAA');
  });

  it('throws the host reason rather than returning a path that is not one', async () => {
    mockMnemo.theia.generationWrite.mockResolvedValue({ success: false, error: 'TOO_LARGE' });
    const h = harness();
    await expect(h.view.result.current.writeStaged('data:image/png;base64,AAA', 'crop')).rejects.toThrow('TOO_LARGE');
  });
});

describe('a plane that is removed', () => {
  it('takes its steps with it', async () => {
    const h = harness();
    await act(async () => {
      await h.view.result.current.applyToPlane(plane(), async () => 'C:/gen/cut.png', 'Remove background');
    });
    expect(h.view.result.current.undoLabel).toBe('Remove background');
    act(() => { h.view.result.current.forget('p1'); });
    expect(h.view.result.current.undoLabel).toBeNull();
  });
});
