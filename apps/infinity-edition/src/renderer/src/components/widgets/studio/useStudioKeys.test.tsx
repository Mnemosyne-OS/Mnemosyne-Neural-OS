// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, render, screen, fireEvent, cleanup } from '@testing-library/react';
import { useStudioKeys, NUDGE, NUDGE_BIG, type StudioKeysDeps } from './useStudioKeys';
import AlignBar from './AlignBar';
import { groupPlanes, reverseGroup, stackFrontFirst } from './layerTree';
import { makeBoard, type Artboard } from './studioBoardStore';

afterEach(cleanup);

function mount(over: Partial<StudioKeysDeps> = {}) {
  const yes = () => vi.fn(() => true);
  const deps: StudioKeysDeps = {
    isActive: () => true, onDelete: yes(), onDuplicate: yes(), onNudge: vi.fn(() => true), onSelectAll: yes(),
    onDeselect: yes(), onGroup: yes(), ...over,
  };
  renderHook(() => useStudioKeys(deps));
  return deps;
}
const key = (k: string, init: KeyboardEventInit = {}, target: EventTarget = window): KeyboardEvent => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
};

describe("useStudioKeys — the board's keyboard (doc 92 §17.6)", () => {
  it('each key reaches its gesture', () => {
    const d = mount();
    key('Delete');
    key('Backspace');
    expect(d.onDelete).toHaveBeenCalledTimes(2);
    key('d', { ctrlKey: true });
    expect(d.onDuplicate).toHaveBeenCalled();
    key('a', { ctrlKey: true });
    expect(d.onSelectAll).toHaveBeenCalled();
    key('g', { ctrlKey: true });
    expect(d.onGroup).toHaveBeenCalled();
    key('Escape');
    expect(d.onDeselect).toHaveBeenCalled();
  });

  it('arrows nudge by one point, ten with Shift', () => {
    const d = mount();
    key('ArrowLeft');
    key('ArrowDown', { shiftKey: true });
    expect(d.onNudge).toHaveBeenNthCalledWith(1, -NUDGE, 0);
    expect(d.onNudge).toHaveBeenNthCalledWith(2, 0, NUDGE_BIG);
  });

  it('a key that did nothing is left to the app; one that did is kept', () => {
    mount({ onDelete: () => false });
    expect(key('Delete').defaultPrevented).toBe(false);
    expect(key('d', { ctrlKey: true }).defaultPrevented).toBe(true);
  });

  it('🚨 never from a text field, never while working elsewhere', () => {
    const d = mount();
    const input = document.createElement('input');
    document.body.appendChild(input);
    key('Backspace', {}, input);
    input.remove();
    expect(d.onDelete).not.toHaveBeenCalled();
    cleanup();
    const away = mount({ isActive: () => false });
    key('Delete');
    key('ArrowUp');
    expect(away.onDelete).not.toHaveBeenCalled();
    expect(away.onNudge).not.toHaveBeenCalled();
  });
});

describe('AlignBar — only when it can do something', () => {
  const h = () => ({ onAlign: vi.fn(), onDistribute: vi.fn(), onGroup: vi.fn() });

  it('absent for one plane', () => {
    render(<AlignBar count={1} {...h()} />);
    expect(screen.queryByTestId('align-bar')).toBeNull();
  });

  it('two planes: align and group; spacing waits for a third', () => {
    const f = h();
    render(<AlignBar count={2} {...f} />);
    fireEvent.click(screen.getByTestId('align-left'));
    expect(f.onAlign).toHaveBeenCalledWith('left');
    expect(screen.getByTestId('distribute-horizontal')).toBeDisabled();
    fireEvent.click(screen.getByTestId('align-group'));
    expect(f.onGroup).toHaveBeenCalled();
  });

  it('three planes: spacing works', () => {
    const f = h();
    render(<AlignBar count={3} {...f} />);
    fireEvent.click(screen.getByTestId('distribute-vertical'));
    expect(f.onDistribute).toHaveBeenCalledWith('vertical');
  });
});

describe('layerTree — Ctrl+G', () => {
  const p = (id: string, groupId: string | null = null): Artboard => ({
    ...makeBoard({ id, prompt: id, route: 'gemini', at: 1 }), groupId,
  });

  it('the chosen planes become one block in a new folder, where the front-most was', () => {
    // Back to front: a, x, b, y, c. Picking a and c.
    const boards = [p('a'), p('x'), p('b'), p('y'), p('c')];
    const made = groupPlanes(boards, [], ['a', 'c'], 'New', 1);
    expect(made.id).not.toBeNull();
    expect(made.boards.map(b => b.id)).toEqual(['x', 'b', 'y', 'a', 'c']);
    expect(made.boards.filter(b => b.groupId === made.id).map(b => b.id)).toEqual(['a', 'c']);
    expect(made.groups.find(g => g.id === made.id)?.parentId).toBeNull();
  });

  it('inside their folder when they share one, at the top level when they do not', () => {
    const G = [{ id: 'g1', name: 'F', parentId: null }];
    const same = groupPlanes([p('a', 'g1'), p('b', 'g1')], G, ['a', 'b'], 'New', 1);
    expect(same.groups.find(g => g.id === same.id)?.parentId).toBe('g1');
    const mixed = groupPlanes([p('a', 'g1'), p('b')], G, ['a', 'b'], 'New', 1);
    expect(mixed.groups.find(g => g.id === mixed.id)?.parentId).toBeNull();
  });

  it('nothing chosen: the same arrays and no folder', () => {
    const boards = [p('a')];
    const made = groupPlanes(boards, [], ['zz'], 'New', 1);
    expect(made.id).toBeNull();
    expect(made.boards).toBe(boards);
  });
});

describe('layerTree — the order of a split (doc 92 §25)', () => {
  const p = (id: string, groupId: string | null = null): Artboard => ({
    ...makeBoard({ id, prompt: id, route: 'gemini', at: 1 }), groupId,
  });

  it('a model answers front first; the board stacks back first', () => {
    // Measured on real splits: the one fully opaque layer, the background, is the LAST path.
    expect(stackFrontFirst(['front', 'middle', 'background'])).toEqual(['background', 'middle', 'front']);
  });

  it('reverses a folder front for back, and moves nothing outside it', () => {
    const boards = [p('x'), p('a', 'g'), p('b', 'g'), p('c', 'g'), p('y')];
    const next = reverseGroup(boards, [{ id: 'g', name: 'Split', parentId: null }], 'g');
    expect(next.boards.map(b => b.id)).toEqual(['x', 'c', 'b', 'a', 'y']);
  });

  it('a sub-folder moves as one block', () => {
    const G = [{ id: 'g', name: 'G', parentId: null }, { id: 's', name: 'S', parentId: 'g' }];
    const boards = [p('a', 'g'), p('s1', 's'), p('s2', 's'), p('b', 'g')];
    expect(reverseGroup(boards, G, 'g').boards.map(b => b.id)).toEqual(['b', 's1', 's2', 'a']);
  });

  it('nothing to turn: the same arrays', () => {
    const boards = [p('a', 'g')];
    const G = [{ id: 'g', name: 'G', parentId: null }];
    expect(reverseGroup(boards, G, 'g').boards).toBe(boards);
    expect(reverseGroup(boards, G, 'zz').boards).toBe(boards);
  });
});
