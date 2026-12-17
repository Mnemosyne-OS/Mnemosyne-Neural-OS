// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * layerTree.test.ts — folders, eyes, and the stacking order they must not break.
 */
import { describe, it, expect } from 'vitest';
import { makeBoard, type Artboard } from './studioBoardStore';
import {
  parseGroups, isShown, shownBoards, buildRows, moveItem, stepItem, membersOf, type LayerGroup,
  addGroup, dissolveGroup, deleteGroupDeep, renameGroup, toggleEyeOf, arrangeItem, MAX_GROUPS,
} from './layerTree';

const plane = (id: string, groupId: string | null = null, hidden = false): Artboard => ({
  ...makeBoard({ id, prompt: id, route: 'gemini', at: 1, groupId, hidden }),
});
const group = (id: string, parentId: string | null = null, over: Partial<LayerGroup> = {}): LayerGroup =>
  ({ id, name: id, parentId, ...over });
const ids = (boards: Artboard[]) => boards.map(b => b.id).join(',');
const rowIds = (boards: Artboard[], groups: LayerGroup[]) =>
  buildRows(boards, groups)
    .map(r => `${'.'.repeat(r.depth)}${r.kind === 'plane' ? r.board.id : `[${r.group.id}]`}`)
    .join(' ');

describe('reading folders back', () => {
  it('moves a folder with a missing parent to the top level', () => {
    expect(parseGroups([{ id: 'a', name: 'A', parentId: 'gone' }])[0]!.parentId).toBeNull();
  });

  it('cuts a loop loose instead of hanging on it', () => {
    const out = parseGroups([{ id: 'a', parentId: 'b' }, { id: 'b', parentId: 'a' }]);
    expect(out.some(g => g.parentId === null)).toBe(true);
  });

  it('drops what is not a folder, and a duplicate id', () => {
    expect(parseGroups([null, 'x', { id: '' }, { id: 'a' }, { id: 'a' }])).toHaveLength(1);
    expect(parseGroups('nope')).toEqual([]);
  });
});

describe('the eye', () => {
  const groups = [group('f', null, { hidden: true }), group('g', 'f')];

  it('hides a plane whose own eye is off', () => {
    expect(isShown(plane('a', null, true), [])).toBe(false);
  });

  it('hides everything inside a hidden folder, sub-folders included', () => {
    expect(isShown(plane('a', 'g'), groups)).toBe(false);
    expect(isShown(plane('b', null), groups)).toBe(true);
  });

  it('treats a plane in a folder that no longer exists as loose, never as hidden', () => {
    expect(isShown(plane('a', 'gone'), [])).toBe(true);
  });

  it('keeps only what is shown, in stacking order', () => {
    expect(ids(shownBoards([plane('a'), plane('b', 'g'), plane('c')], groups))).toBe('a,c');
    expect(ids(shownBoards([plane('a'), plane('b', null, true)], []))).toBe('a');
  });
});

describe('the rows, front first', () => {
  it('puts a folder where its frontmost plane is, its planes under it', () => {
    // Back to front: a, b(f), c, d(f)
    const boards = [plane('a'), plane('b', 'f'), plane('c'), plane('d', 'f')];
    expect(rowIds(boards, [group('f')])).toBe('[f] .d .b c a');
  });

  it('nests a folder inside a folder', () => {
    const boards = [plane('a', 'f'), plane('b', 'g')];
    expect(rowIds(boards, [group('f'), group('g', 'f')])).toBe('[f] .[g] ..b .a');
  });

  it('hides the rows of a folded folder, and counts them', () => {
    const rows = buildRows([plane('a', 'f'), plane('b', 'f')], [group('f', null, { collapsed: true })]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'group', count: 2 });
  });

  it('keeps an empty folder, so there is something to drop into', () => {
    expect(rowIds([plane('a')], [group('f')])).toBe('a [f]');
  });

  it('shows the rows of a hidden folder dimmed, so its eye can be found again', () => {
    const rows = buildRows([plane('a', 'f')], [group('f', null, { hidden: true })]);
    expect(rows.map(r => r.shown)).toEqual([false, false]);
  });
});

describe('moving', () => {
  it('drops a plane into a folder, and stacks the folder as one block', () => {
    const boards = [plane('a', 'f'), plane('b'), plane('c', 'f'), plane('d')];
    const out = moveItem(boards, [group('f')], { kind: 'plane', id: 'd' }, { parentId: 'f', index: 0 });
    expect(out.boards.find(b => b.id === 'd')!.groupId).toBe('f');
    const inF = out.boards.map(b => (b.groupId === 'f' ? 'F' : '-')).join('');
    expect(inF).toMatch(/^-*F+-*$/);
  });

  it('takes a plane out of a folder to the top level', () => {
    const out = moveItem([plane('a', 'f')], [group('f')], { kind: 'plane', id: 'a' }, { parentId: null, index: 0 });
    expect(out.boards[0]!.groupId).toBeNull();
  });

  it('moves a folder with everything in it', () => {
    const boards = [plane('a', 'f'), plane('b'), plane('c', 'g')];
    const out = moveItem(boards, [group('f'), group('g', 'f')], { kind: 'group', id: 'f' }, { parentId: null, index: 99 });
    // f (with g inside) now at the back: its planes come first in the array.
    expect(ids(out.boards)).toBe('a,c,b');
  });

  it('refuses a folder dropped into itself or one of its sub-folders', () => {
    const boards = [plane('a', 'g')];
    const groups = [group('f'), group('g', 'f')];
    expect(moveItem(boards, groups, { kind: 'group', id: 'f' }, { parentId: 'g', index: 0 }).groups).toBe(groups);
    expect(moveItem(boards, groups, { kind: 'group', id: 'f' }, { parentId: 'f', index: 0 }).groups).toBe(groups);
  });

  it('refuses an unknown item or an unknown folder', () => {
    const boards = [plane('a')];
    expect(moveItem(boards, [], { kind: 'plane', id: 'x' }, { parentId: null, index: 0 }).boards).toBe(boards);
    expect(moveItem(boards, [], { kind: 'plane', id: 'a' }, { parentId: 'x', index: 0 }).boards).toBe(boards);
  });

  it('steps one place toward the front or the back among its siblings, and stops at the ends', () => {
    const boards = [plane('a'), plane('b'), plane('c')]; // rows: c b a
    expect(ids(stepItem(boards, [], { kind: 'plane', id: 'a' }, -1).boards)).toBe('b,a,c');
    expect(ids(stepItem(boards, [], { kind: 'plane', id: 'c' }, 1).boards)).toBe('a,c,b');
    expect(stepItem(boards, [], { kind: 'plane', id: 'c' }, -1).boards).toBe(boards);
    expect(stepItem(boards, [], { kind: 'plane', id: 'a' }, 1).boards).toBe(boards);
  });

  it('lists every plane inside a folder, sub-folders included', () => {
    const boards = [plane('a', 'f'), plane('b', 'g'), plane('c')];
    expect(membersOf('f', boards, [group('f'), group('g', 'f')]).sort()).toEqual(['a', 'b']);
  });
});

describe('layerTree — folders made, undone and removed (doc 92 §17.3)', () => {
  const p = (id: string, groupId: string | null = null, over: Partial<Artboard> = {}): Artboard => ({
    ...makeBoard({ id, prompt: id, route: 'gemini', at: 1 }), groupId, ...over,
  });
  const G = (id: string, parentId: string | null = null): LayerGroup => ({ id, name: id, parentId });

  it('a new folder sits beside the selected plane, in its folder; at the top level otherwise', () => {
    const boards = [p('a', 'g1'), p('b')];
    const groups = [G('g1')];
    const inside = addGroup(boards, groups, 'New', 1, 'a');
    expect(inside.groups.find(g => g.id === inside.id)?.parentId).toBe('g1');
    const loose = addGroup(boards, groups, 'New', 1, 'b');
    expect(loose.groups.find(g => g.id === loose.id)?.parentId).toBeNull();
    expect(addGroup(boards, groups, 'New', 1).groups).toHaveLength(2);
  });

  it('refuses a new folder past the cap', () => {
    const many = Array.from({ length: MAX_GROUPS }, (_, i) => G(`g${i}`));
    expect(addGroup([], many, 'x', 1).id).toBeNull();
  });

  it('ungrouping keeps the planes and sub-folders, one level up, in place', () => {
    const boards = [p('a'), p('b', 'g1'), p('c', 'g2')];
    const groups = [G('g0'), G('g1', 'g0'), G('g2', 'g1')];
    const next = dissolveGroup(boards, groups, 'g1');
    expect(next.boards.map(b => b.id)).toEqual(['a', 'b', 'c']);
    expect(next.boards.find(b => b.id === 'b')?.groupId).toBe('g0');
    expect(next.groups.find(g => g.id === 'g2')?.parentId).toBe('g0');
    expect(next.groups.some(g => g.id === 'g1')).toBe(false);
  });

  it('deleting a folder takes its planes and sub-folders, and says which planes', () => {
    const boards = [p('a'), p('b', 'g1'), p('c', 'g2')];
    const groups = [G('g1'), G('g2', 'g1'), G('g3')];
    const next = deleteGroupDeep(boards, groups, 'g1');
    expect(next.boards.map(b => b.id)).toEqual(['a']);
    expect(next.groups.map(g => g.id)).toEqual(['g3']);
    expect(next.removed.sort()).toEqual(['b', 'c']);
  });

  it('unknown folders and unchanged names hand back the same arrays', () => {
    const boards = [p('a')];
    const groups = [G('g1')];
    expect(dissolveGroup(boards, groups, 'zz').groups).toBe(groups);
    expect(deleteGroupDeep(boards, groups, 'zz').boards).toBe(boards);
    expect(renameGroup(boards, groups, 'g1', 'g1').groups).toBe(groups);
    expect(renameGroup(boards, groups, 'g1', '   ').groups).toBe(groups);
    expect(renameGroup(boards, groups, 'g1', 'Sky').groups[0]?.name).toBe('Sky');
    expect(toggleEyeOf(boards, groups, { kind: 'plane', id: 'zz' }).boards).toBe(boards);
  });

  it('the right-click order stays inside the plane\'s folder', () => {
    // Stacking order, back first: x (loose), then the folder's a, b, then y (loose, on top).
    const boards = [p('x'), p('a', 'g1'), p('b', 'g1'), p('y')];
    const groups = [G('g1')];
    const front = arrangeItem(boards, groups, { kind: 'plane', id: 'a' }, 'front');
    expect(front.boards.map(b => b.id)).toEqual(['x', 'b', 'a', 'y']);
    const back = arrangeItem(boards, groups, { kind: 'plane', id: 'b' }, 'back');
    expect(back.boards.map(b => b.id)).toEqual(['x', 'b', 'a', 'y']);
    // Already at the front of its folder: nothing moves, and nothing leaves the folder.
    expect(arrangeItem(boards, groups, { kind: 'plane', id: 'b' }, 'front').boards).toBe(boards);
    expect(front.boards.every(b => (b.id === 'a' || b.id === 'b' ? b.groupId === 'g1' : !b.groupId))).toBe(true);
  });
});
