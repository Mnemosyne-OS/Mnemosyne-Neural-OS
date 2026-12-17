// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useStudioLayers.test.ts — a change of the layers is undone like an edit.
 *
 * Both hooks together, on one state, as the widget wires them: the layers
 * hook records, the edits hook's Ctrl+Z restores (doc 92 §17.3).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import { useStudioLayers } from './useStudioLayers';
import { usePlaneEdits } from './usePlaneEdits';
import { makeBoard, type Artboard } from './studioBoardStore';
import type { LayerGroup } from './layerTree';

const p = (id: string, groupId: string | null = null): Artboard => ({
  ...makeBoard({ id, prompt: id, route: 'gemini', at: 1 }), groupId, path: `C:/gen/${id}.png`, status: 'ready',
});

function harness(boards: Artboard[], groups: LayerGroup[], selected: string | null = null) {
  const state = { boards, groups, selected };
  const setBoards = (v: Artboard[] | ((x: Artboard[]) => Artboard[])) => { state.boards = typeof v === 'function' ? v(state.boards) : v; };
  const setGroups = (v: LayerGroup[] | ((x: LayerGroup[]) => LayerGroup[])) => { state.groups = typeof v === 'function' ? v(state.groups) : v; };
  const setSelectedId = (v: string | null | ((x: string | null) => string | null)) => {
    state.selected = typeof v === 'function' ? v(state.selected) : v;
  };
  const view = renderHook(() => {
    const edits = usePlaneEdits({
      boards: state.boards, busy: false, setBusy: vi.fn(), setBoards, setGroups, setSelectedId, setNotice: vi.fn(),
      patch: vi.fn(), errorText: (c: string) => c, seed: vi.fn(),
    });
    const layers = useStudioLayers({
      boards: state.boards, groups: state.groups, setBoards, setGroups, selectedId: state.selected, setSelectedId,
      recordTree: edits.recordTree, retire: edits.retire, t: (k: string) => k,
    });
    return { edits, layers };
  });
  /** Re-renders so the hooks read the state the last gesture wrote. */
  const sync = () => view.rerender();
  return { state, view, sync };
}

afterEach(cleanup);

const key = (k: string, extra: KeyboardEventInit = {}) =>
  window.dispatchEvent(new KeyboardEvent('keydown', { key: k, ctrlKey: true, ...extra }));

describe('useStudioLayers — Ctrl+Z on the layers', () => {
  it('a deleted folder comes back with its planes, and goes again on redo', () => {
    const h = harness([p('a'), p('x', 'g1'), p('y', 'g1')], [{ id: 'g1', name: 'Split', parentId: null }], 'x');
    act(() => { h.view.result.current.layers.deleteFolder('g1'); });
    h.sync();
    expect(h.state.boards.map(b => b.id)).toEqual(['a']);
    expect(h.state.groups).toHaveLength(0);
    expect(h.state.selected).toBeNull();
    expect(h.view.result.current.edits.undoLabel).toBe('imageStudio.historyDeleteFolder');
    act(() => { key('z'); });
    h.sync();
    expect(h.state.boards.map(b => b.id)).toEqual(['a', 'x', 'y']);
    expect(h.state.groups.map(g => g.id)).toEqual(['g1']);
    act(() => { key('y'); });
    h.sync();
    expect(h.state.boards.map(b => b.id)).toEqual(['a']);
  });

  it('a move, an eye and a rename are each one step back', () => {
    const h = harness([p('a'), p('b')], [{ id: 'g1', name: 'F', parentId: null }]);
    act(() => { h.view.result.current.layers.toggleEye({ kind: 'plane', id: 'a' }); });
    h.sync();
    act(() => { h.view.result.current.layers.rename('g1', 'Sky'); });
    h.sync();
    act(() => { h.view.result.current.layers.move({ kind: 'plane', id: 'a' }, { parentId: 'g1', index: 0 }); });
    h.sync();
    expect(h.state.boards.find(b => b.id === 'a')?.groupId).toBe('g1');
    act(() => { h.view.result.current.edits.step('undo'); });
    h.sync();
    expect(h.state.boards.find(b => b.id === 'a')?.groupId).toBeNull();
    expect(h.state.groups[0]?.name).toBe('Sky');
    act(() => { h.view.result.current.edits.step('undo'); });
    h.sync();
    expect(h.state.groups[0]?.name).toBe('F');
    expect(h.state.boards.find(b => b.id === 'a')?.hidden).toBe(true);
    act(() => { h.view.result.current.edits.step('undo'); });
    h.sync();
    expect(h.state.boards.find(b => b.id === 'a')?.hidden).toBe(false);
  });

  it('a refused move records nothing: no step that undoes nothing', () => {
    const h = harness([p('a')], []);
    act(() => { h.view.result.current.layers.move({ kind: 'plane', id: 'nope' }, { parentId: null, index: 0 }); });
    h.sync();
    expect(h.view.result.current.edits.undoLabel).toBeNull();
  });

  it('folding a folder is not a step', () => {
    const h = harness([p('a', 'g1')], [{ id: 'g1', name: 'F', parentId: null }]);
    act(() => { h.view.result.current.layers.toggleFold('g1'); });
    h.sync();
    expect(h.state.groups[0]?.collapsed).toBe(true);
    expect(h.view.result.current.edits.undoLabel).toBeNull();
  });

  it('a new folder is one step, and the right-click order is another', () => {
    const h = harness([p('a'), p('b')], [], 'a');
    let id: string | null = null;
    act(() => { id = h.view.result.current.layers.newFolder(); });
    h.sync();
    expect(id).not.toBeNull();
    expect(h.state.groups).toHaveLength(1);
    act(() => { h.view.result.current.layers.arrange('a', 'front'); });
    h.sync();
    expect(h.state.boards.map(b => b.id)).toEqual(['b', 'a']);
    act(() => { h.view.result.current.edits.step('undo'); });
    h.sync();
    expect(h.state.boards.map(b => b.id)).toEqual(['a', 'b']);
    act(() => { h.view.result.current.edits.step('undo'); });
    h.sync();
    expect(h.state.groups).toHaveLength(0);
  });

  it('🚨 another plan on screen forgets the stack', () => {
    const h = harness([p('a'), p('b')], []);
    act(() => { h.view.result.current.layers.arrange('a', 'front'); });
    h.sync();
    expect(h.view.result.current.edits.undoLabel).not.toBeNull();
    act(() => { h.view.result.current.edits.reset(); });
    h.sync();
    expect(h.view.result.current.edits.undoLabel).toBeNull();
  });
});

describe('useStudioLayers — a removed plane, and its file (doc 92 §17.4)', () => {
  it('Ctrl+Z brings a removed plane back, and its file was never deleted meanwhile', () => {
    const discard = vi.spyOn(window.mnemo.theia, 'generationDiscard');
    discard.mockClear();
    const h = harness([p('a'), p('b')], [], 'b');
    act(() => { h.view.result.current.layers.removePlanes(['b'], 'Remove'); });
    h.sync();
    expect(h.state.boards.map(b => b.id)).toEqual(['a']);
    expect(h.state.selected).toBeNull();
    expect(discard).not.toHaveBeenCalled();
    act(() => { h.view.result.current.edits.step('undo'); });
    h.sync();
    expect(h.state.boards.map(b => b.id)).toEqual(['a', 'b']);
    expect(discard).not.toHaveBeenCalled();
  });

  it('the file goes once nothing can bring it back: another plan', () => {
    const discard = vi.spyOn(window.mnemo.theia, 'generationDiscard');
    discard.mockClear();
    const h = harness([p('a'), p('b')], []);
    act(() => { h.view.result.current.layers.removePlanes(['b'], 'Remove'); });
    h.sync();
    act(() => { h.view.result.current.edits.reset(); });
    h.sync();
    expect(discard).toHaveBeenCalledWith('C:/gen/b.png');
    expect(discard).not.toHaveBeenCalledWith('C:/gen/a.png');
  });

  it('the file goes when the studio closes, unless the plane is back on the board', () => {
    const discard = vi.spyOn(window.mnemo.theia, 'generationDiscard');
    discard.mockClear();
    const h = harness([p('a'), p('b'), p('c')], []);
    act(() => { h.view.result.current.layers.removePlanes(['b'], 'Remove'); });
    h.sync();
    act(() => { h.view.result.current.layers.removePlanes(['c'], 'Remove'); });
    h.sync();
    act(() => { h.view.result.current.edits.step('undo'); });
    h.sync();
    h.view.unmount();
    expect(discard).toHaveBeenCalledWith('C:/gen/b.png');
    expect(discard).not.toHaveBeenCalledWith('C:/gen/c.png');
  });

  it('a duplicate is one step: undo takes it away, redo brings it back', () => {
    const h = harness([p('a')], []);
    act(() => { h.view.result.current.layers.addPlanes([p('copy')], 'Duplicate'); });
    h.sync();
    expect(h.state.boards.map(b => b.id)).toEqual(['a', 'copy']);
    act(() => { h.view.result.current.edits.step('undo'); });
    h.sync();
    expect(h.state.boards.map(b => b.id)).toEqual(['a']);
    act(() => { h.view.result.current.edits.step('redo'); });
    h.sync();
    expect(h.state.boards.map(b => b.id)).toEqual(['a', 'copy']);
  });
});

describe('usePlaneEdits — a gesture on fields is one step', () => {
  it('a drag of many frames is undone in one press, to where it started', () => {
    const h = harness([p('a')], []);
    const frame = (x: number) => {
      h.view.result.current.edits.recordFields('Move', 'move:a', [{ id: 'a', before: { x: h.state.boards[0]!.x }, after: { x } }]);
      h.state.boards = h.state.boards.map(b => ({ ...b, x }));
    };
    const start = h.state.boards[0]!.x;
    act(() => { frame(start + 10); frame(start + 20); frame(start + 30); });
    h.sync();
    act(() => { h.view.result.current.edits.step('undo'); });
    h.sync();
    expect(h.state.boards[0]!.x).toBe(start);
    expect(h.view.result.current.edits.undoLabel).toBeNull();
    act(() => { h.view.result.current.edits.step('redo'); });
    h.sync();
    expect(h.state.boards[0]!.x).toBe(start + 30);
  });

  it('a change that changes nothing is not a step', () => {
    const h = harness([p('a')], []);
    act(() => { h.view.result.current.edits.recordFields('Move', 'k', [{ id: 'a', before: { x: 5 }, after: { x: 5 } }]); });
    h.sync();
    expect(h.view.result.current.edits.undoLabel).toBeNull();
  });

  it('a picture thrown away comes back, and its file stays until the stack lets go', () => {
    const discard = vi.spyOn(window.mnemo.theia, 'generationDiscard');
    discard.mockClear();
    const h = harness([p('a')], []);
    act(() => {
      h.view.result.current.edits.recordFields('Discard', 'once', [{ id: 'a', before: { path: 'C:/gen/a.png' }, after: { path: null } }]);
      h.state.boards = h.state.boards.map(b => ({ ...b, path: null }));
      h.view.result.current.edits.retire(['C:/gen/a.png']);
    });
    h.sync();
    expect(discard).not.toHaveBeenCalled();
    act(() => { h.view.result.current.edits.step('undo'); });
    h.sync();
    expect(h.state.boards[0]!.path).toBe('C:/gen/a.png');
  });
});

describe('usePlaneEdits — a picture brought back is alive again', () => {
  it('🚨 removed, brought back, then another plan: its file is NOT deleted', () => {
    const discard = vi.spyOn(window.mnemo.theia, 'generationDiscard');
    discard.mockClear();
    const h = harness([p('a'), p('b')], []);
    act(() => { h.view.result.current.layers.removePlanes(['b'], 'Remove'); });
    h.sync();
    act(() => { h.view.result.current.edits.step('undo'); });
    h.sync();
    // The plan is left: the stack empties and the board is another plan's.
    act(() => { h.view.result.current.edits.reset(); });
    h.state.boards = [];
    h.sync();
    h.view.unmount();
    expect(discard).not.toHaveBeenCalledWith('C:/gen/b.png');
  });
});
