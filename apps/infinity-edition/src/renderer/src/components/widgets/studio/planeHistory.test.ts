// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * planeHistory.test.ts — the way back has to be exact, or in-place editing is a
 * one-way door.
 *
 * An edit that replaces what a plane shows is only acceptable because Ctrl+Z
 * puts it back. Every rule that makes that true is held here: a snapshot covers
 * the layout as well as the file, a new edit drops the redo branch, and a step
 * about a plane that no longer exists is forgotten rather than left to do
 * nothing when pressed.
 */
import { describe, it, expect } from 'vitest';
import {
  EMPTY_HISTORY, MAX_HISTORY, MERGE_MS, forgetBoard, nextRedo, nextUndo, pathsIn, purgeBoard, pushEdit, pushFields, redo,
  restoreTree, snapshot, undo, type FieldsStep,
  type EditStep,
} from './planeHistory';
import { makeBoard, type Artboard } from './studioBoardStore';

const plane = (over: Partial<Artboard> = {}): Artboard => ({
  ...makeBoard({ id: 'p1', prompt: 'a moon', route: 'gemini', at: 1 }),
  path: 'C:/gen/a.png', status: 'ready', ...over,
});

const step = (over: Partial<EditStep> = {}): EditStep => ({
  boardId: 'p1',
  label: 'Remove the background',
  before: snapshot(plane()),
  after: snapshot(plane({ path: 'C:/gen/b.png' })),
  ...over,
});

describe('what a step remembers', () => {
  it('carries the layout, not only the file', () => {
    // 🪤 Baking writes a new file AND neutralises the rotation that went into
    // it. Restoring only the path would leave a straightened picture still
    // claiming to be turned.
    const snap = snapshot(plane({ rot: 45, flipX: true, adjust: { contrast: 130 } }));
    expect(snap).toMatchObject({
      path: 'C:/gen/a.png', rot: 45, flipX: true, adjust: { contrast: 130 },
    });
  });

  it('carries the failure state, so undoing a bad plane restores a bad plane', () => {
    const snap = snapshot(plane({ status: 'error', error: 'REFUSED', path: null }));
    expect(snap.status).toBe('error');
    expect(snap.error).toBe('REFUSED');
  });
});

describe('going back and forward', () => {
  it('has nothing to offer on an empty history', () => {
    expect(nextUndo(EMPTY_HISTORY)).toBeNull();
    expect(nextRedo(EMPTY_HISTORY)).toBeNull();
    expect(undo(EMPTY_HISTORY)).toBeNull();
    expect(redo(EMPTY_HISTORY)).toBeNull();
  });

  it('hands back the step to apply, and moves it to the future', () => {
    const h = pushEdit(EMPTY_HISTORY, step());
    const back = undo(h);
    expect((back?.step as EditStep).before.path).toBe('C:/gen/a.png');
    expect(back?.history.past).toHaveLength(0);
    expect(back?.history.future).toHaveLength(1);
  });

  it('replays exactly what it undid', () => {
    const h = pushEdit(EMPTY_HISTORY, step());
    const back = undo(h)!;
    const forward = redo(back.history)!;
    expect((forward.step as EditStep).after.path).toBe('C:/gen/b.png');
    expect(forward.history.past).toHaveLength(1);
    expect(forward.history.future).toHaveLength(0);
  });

  it('undoes the most recent edit first', () => {
    const h = pushEdit(pushEdit(EMPTY_HISTORY, step({ label: 'first' })), step({ label: 'second' }));
    expect(undo(h)?.step.label).toBe('second');
  });

  it('drops the redo branch when a new edit lands', () => {
    // Doing something new after undoing is a new branch. Keeping the old one
    // would make redo mean whichever of two things the user cannot see.
    const h = pushEdit(EMPTY_HISTORY, step({ label: 'first' }));
    const back = undo(h)!;
    expect(back.history.future).toHaveLength(1);
    const after = pushEdit(back.history, step({ label: 'other' }));
    expect(after.future).toHaveLength(0);
    expect(nextRedo(after)).toBeNull();
  });

  it('keeps the stack bounded, oldest first out', () => {
    let h = EMPTY_HISTORY;
    for (let i = 0; i < MAX_HISTORY + 5; i += 1) h = pushEdit(h, step({ label: `edit-${i}` }));
    expect(h.past).toHaveLength(MAX_HISTORY);
    expect(h.past[0]?.label).toBe('edit-5');
  });
});

describe('a plane that was removed', () => {
  it('takes its steps with it, from both directions', () => {
    // A Ctrl+Z that silently does nothing teaches you the shortcut is broken.
    let h = pushEdit(EMPTY_HISTORY, step({ boardId: 'p1' }));
    h = pushEdit(h, step({ boardId: 'p2' }));
    const back = undo(h)!;               // p2 is now in the future
    const cleaned = forgetBoard(back.history, 'p2');
    expect(cleaned.past.every(s => (s as EditStep).boardId !== 'p2')).toBe(true);
    expect(cleaned.future).toHaveLength(0);
    expect(cleaned.past).toHaveLength(1);
  });
});

describe('planeHistory — a change of the layers (doc 92 §17.3)', () => {
  const b = (id: string, over: Partial<Artboard> = {}): Artboard => ({
    ...makeBoard({ id, prompt: id, route: 'gemini', at: 1 }), ...over,
  });
  const ids = (list: Artboard[]): string => list.map(x => x.id).join('');

  it('puts back the order, the folder and the eye, on the planes as they are now', () => {
    const before = { boards: [b('a'), b('b', { groupId: 'g1' })], groups: [{ id: 'g1', name: 'F', parentId: null }] };
    const after = { boards: [b('b', { hidden: true }), b('a')], groups: [] };
    // Since then, "a" got a new picture: undoing the reorder must keep it.
    const now = { boards: [b('b', { hidden: true }), b('a', { path: 'C:/gen/new.png' })], groups: [] };
    const back = restoreTree(now, before, after);
    expect(ids(back.boards)).toBe('ab');
    expect(back.boards[0]?.path).toBe('C:/gen/new.png');
    expect(back.boards[1]?.groupId).toBe('g1');
    expect(back.boards[1]?.hidden).toBe(false);
    expect(back.groups.map(g => g.id)).toEqual(['g1']);
  });

  it('brings back planes a deleted folder took, and takes them again on redo', () => {
    const before = { boards: [b('a'), b('x', { groupId: 'g1' })], groups: [{ id: 'g1', name: 'F', parentId: null }] };
    const after = { boards: [b('a')], groups: [] };
    const undone = restoreTree(after, before, after);
    expect(ids(undone.boards)).toBe('ax');
    const redone = restoreTree(undone, after, before);
    expect(ids(redone.boards)).toBe('a');
  });

  it('keeps, on top, a plane made after the step', () => {
    const before = { boards: [b('b'), b('a')], groups: [] };
    const after = { boards: [b('a'), b('b')], groups: [] };
    const now = { boards: [b('a'), b('b'), b('new')], groups: [] };
    expect(ids(restoreTree(now, before, after).boards)).toBe('banew');
  });

  it('leaves each folder folded as it is now: folding is not an edit', () => {
    const before = { boards: [], groups: [{ id: 'g1', name: 'Old', parentId: null }] };
    const after = { boards: [], groups: [{ id: 'g1', name: 'New', parentId: null }] };
    const now = { boards: [], groups: [{ id: 'g1', name: 'New', parentId: null, collapsed: true }] };
    const back = restoreTree(now, before, after);
    expect(back.groups[0]).toMatchObject({ name: 'Old', collapsed: true });
  });

  it('a layers step survives forgetting a plane (it names no single plane)', () => {
    const tree = { kind: 'tree' as const, label: 'Move', before: { boards: [], groups: [] }, after: { boards: [], groups: [] } };
    const h = pushEdit(EMPTY_HISTORY, tree);
    expect(forgetBoard(h, 'p1').past).toHaveLength(1);
  });
});

describe('planeHistory — a gesture on plane fields (doc 92 §17.4)', () => {
  const f = (over: Partial<FieldsStep> = {}): FieldsStep => ({
    kind: 'fields', label: 'Move', mergeKey: 'move:p1', at: 1000,
    changes: [{ id: 'p1', before: { x: 0 }, after: { x: 10 } }], ...over,
  });

  it('frames of one gesture fold into one step: the first before, the last after', () => {
    let h = pushFields(EMPTY_HISTORY, f());
    h = pushFields(h, f({ at: 1016, changes: [{ id: 'p1', before: { x: 10 }, after: { x: 20 } }] }));
    h = pushFields(h, f({ at: 1032, changes: [{ id: 'p1', before: { x: 20 }, after: { x: 30 } }] }));
    expect(h.past).toHaveLength(1);
    expect((h.past[0] as FieldsStep).changes[0]).toEqual({ id: 'p1', before: { x: 0 }, after: { x: 30 } });
  });

  it('another gesture, or the same one after a pause, is a new step', () => {
    let h = pushFields(EMPTY_HISTORY, f());
    h = pushFields(h, f({ mergeKey: 'size:p1', at: 1010 }));
    expect(h.past).toHaveLength(2);
    h = pushFields(h, f({ mergeKey: 'size:p1', at: 1010 + MERGE_MS }));
    expect(h.past).toHaveLength(3);
  });

  it('folding never folds into a different kind of step', () => {
    const tree = { kind: 'tree' as const, label: 'x', before: { boards: [], groups: [] }, after: { boards: [], groups: [] } };
    const h = pushFields(pushEdit(EMPTY_HISTORY, tree), f());
    expect(h.past).toHaveLength(2);
  });

  it('knows every file the stack can still bring back', () => {
    const tree = {
      kind: 'tree' as const, label: 'x',
      before: { boards: [makeBoard({ id: 'a', prompt: '', route: 'gemini', at: 1 })].map(b => ({ ...b, path: 'C:/t.png' })), groups: [] },
      after: { boards: [], groups: [] },
    };
    let h = pushEdit(EMPTY_HISTORY, tree);
    h = pushFields(h, f({ changes: [{ id: 'p1', before: { path: 'C:/f.png' }, after: { path: null } }] }));
    h = pushEdit(h, step());
    expect([...pathsIn(h)].sort()).toEqual(['C:/f.png', 'C:/gen/a.png', 'C:/gen/b.png', 'C:/t.png']);
  });

  it('forgetting a plane keeps a gesture that moved others with it', () => {
    let h = pushFields(EMPTY_HISTORY, f({ changes: [{ id: 'p1', before: {}, after: {} }, { id: 'p2', before: {}, after: {} }] }));
    h = pushFields(h, f({ mergeKey: 'other', changes: [{ id: 'p1', before: {}, after: {} }] }));
    expect(forgetBoard(h, 'p1').past).toHaveLength(1);
  });
});

describe('purgeBoard: a plane deleted for good (doc 92 §33)', () => {
  const plane = (id: string) => makeBoard({ id, prompt: id, route: 'gemini', at: 1 });

  it('takes the plane out of both halves of every layers step', () => {
    const a = plane('a');
    const b = plane('b');
    const tree = { kind: 'tree' as const, label: 'Remove b', before: { boards: [a, b], groups: [] }, after: { boards: [a], groups: [] } };
    const h = purgeBoard(pushEdit(EMPTY_HISTORY, tree), 'a');
    const step = h.past[0] as typeof tree;
    expect(step.before.boards.map(x => x.id)).toEqual(['b']);
    expect(step.after.boards.map(x => x.id)).toEqual([]);
    // Undoing that step now puts b back, and never a.
    expect(restoreTree({ boards: [], groups: [] }, step.before, step.after).boards.map(x => x.id)).toEqual(['b']);
  });

  it('drops its edit steps and its own field changes, keeps everyone else', () => {
    let h = pushEdit(EMPTY_HISTORY, { boardId: 'a', label: 'Matte', before: snapshot(plane('a')), after: snapshot(plane('a')) });
    h = pushEdit(h, { boardId: 'b', label: 'Matte', before: snapshot(plane('b')), after: snapshot(plane('b')) });
    h = pushFields(h, {
      kind: 'fields', label: 'Move', mergeKey: 'm', at: 1,
      changes: [{ id: 'a', before: { x: 0 }, after: { x: 9 } }, { id: 'b', before: { x: 0 }, after: { x: 9 } }],
    });
    const out = purgeBoard(h, 'a');
    expect(out.past).toHaveLength(2);
    expect(JSON.stringify(out.past)).not.toContain('"a"');
  });

  it('reaches the redo side too', () => {
    const tree = { kind: 'tree' as const, label: 't', before: { boards: [plane('a')], groups: [] }, after: { boards: [], groups: [] } };
    const h = { past: [], future: [tree] };
    expect((purgeBoard(h, 'a').future[0] as typeof tree).before.boards).toHaveLength(0);
  });
});
