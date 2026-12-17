// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * planeHistory — undo for an edit that happens IN PLACE.
 *
 * Every tool that changed a picture used to hang the result on a NEW plane,
 * child of the one you were working on. After three passes on one drawing the
 * board was a queue of near-identical rectangles, and the picture you were
 * editing was never the picture you were looking at (field 2026-08-28: « faut
 * changer la photo qui est en demande de modif, la créé une autre ça va pas »).
 *
 * So an edit now REPLACES what the plane shows, and this is what makes that
 * safe: the way back. Ctrl+Z, and the picture you had is the picture you have.
 *
 * What a step carries is a SNAPSHOT of the fields an edit can move, never the
 * pixels: the file is already in the staging vault and stays there, so undo is
 * a path swap and costs nothing. It carries the layout too, because baking is
 * an edit that both writes a new file AND neutralises the rotation that went
 * into it — undoing half of that would leave a straightened picture still
 * claiming to be turned.
 *
 * ⚠️ Nothing here deletes a file. A path that fell out of the stack is still on
 * disk in staging, where the sweep owns it. An undo that had to un-delete would
 * be an undo that can fail.
 */
import type { Artboard } from './studioBoardStore';
import type { PlaneAdjust } from './planeFilters';
import type { LayerGroup, TreeState } from './layerTree';

/** The fields an edit is allowed to move, and therefore has to restore. */
export interface PlaneSnapshot {
  path: string | null;
  status: Artboard['status'];
  error: string | null;
  rot: number;
  flipX: boolean;
  flipY: boolean;
  adjust: PlaneAdjust;
}

export interface EditStep {
  boardId: string;
  /** Named for the person reading the button, not for the code. */
  label: string;
  before: PlaneSnapshot;
  after: PlaneSnapshot;
}

/**
 * A change to the LAYERS: order, folders, eyes, names (doc 92 §17.3).
 *
 * It carries both halves of the tree as they were and as they became. The
 * board objects are shared, not copied (they are immutable), so a step costs
 * two arrays of references. Restoring puts back the order, each plane's folder
 * and eye, and the folders — never the planes' pixels or places, which have
 * their own steps and their own gestures.
 */
export interface TreeStep {
  kind: 'tree';
  label: string;
  before: TreeState;
  after: TreeState;
}

/** What one plane had and got: only the fields the gesture touched. */
export interface FieldChange {
  id: string;
  before: Partial<Artboard>;
  after: Partial<Artboard>;
}

/**
 * A gesture on planes that changes FIELDS, not the picture: moving, sizing,
 * turning, flipping, the sliders, the text, throwing the picture away.
 *
 * A drag or a slider changes the plane on every frame. Each frame is not a
 * step: frames of the same gesture (`mergeKey`) less than MERGE_MS apart fold
 * into ONE step, which keeps the first `before` and the last `after`. One
 * gesture, one Ctrl+Z.
 */
export interface FieldsStep {
  kind: 'fields';
  label: string;
  mergeKey: string;
  /** When the gesture last moved, for folding the next frame into it. */
  at: number;
  changes: FieldChange[];
}

/** Frames of one gesture closer than this are one step. */
export const MERGE_MS = 1000;

/** One step of the stack: an edit of a picture, a change of the layers, or of a plane's fields. */
export type HistoryStep = EditStep | TreeStep | FieldsStep;

export function isTreeStep(step: HistoryStep): step is TreeStep {
  return (step as TreeStep).kind === 'tree';
}

export function isFieldsStep(step: HistoryStep): step is FieldsStep {
  return (step as FieldsStep).kind === 'fields';
}

/**
 * Records a fields step, folding it into the last one when it is the same
 * gesture still going (same `mergeKey`, less than MERGE_MS since its last
 * frame). A folded step keeps its FIRST before, so Ctrl+Z goes back to where
 * the gesture started, not to the frame before the last.
 */
export function pushFields(history: History, step: FieldsStep): History {
  const top = history.past[history.past.length - 1];
  if (top && isFieldsStep(top) && top.mergeKey === step.mergeKey && step.at - top.at < MERGE_MS) {
    const byId = new Map(top.changes.map(c => [c.id, c]));
    for (const c of step.changes) {
      const had = byId.get(c.id);
      byId.set(c.id, had ? { id: c.id, before: { ...c.before, ...had.before }, after: { ...had.after, ...c.after } } : c);
    }
    const merged: FieldsStep = { ...top, at: step.at, changes: [...byId.values()] };
    return { past: [...history.past.slice(0, -1), merged], future: [] };
  }
  return pushEdit(history, step);
}

/**
 * Every picture file the stack can still bring back. A file of a plane that
 * was removed or thrown away may only be deleted once it is in none of these
 * (and not on the board): until then, Ctrl+Z needs it.
 */
export function pathsIn(history: History): Set<string> {
  const out = new Set<string>();
  const add = (p: string | null | undefined): void => { if (p) out.add(p); };
  for (const step of [...history.past, ...history.future]) {
    if (isTreeStep(step)) {
      step.before.boards.forEach(b => add(b.path));
      step.after.boards.forEach(b => add(b.path));
    } else if (isFieldsStep(step)) {
      step.changes.forEach(c => { add(c.before.path); add(c.after.path); });
    } else {
      add(step.before.path);
      add(step.after.path);
    }
  }
  return out;
}

/**
 * How many steps back you can go.
 *
 * A step is a handful of strings, so this is not about memory: it is about a
 * stack that still means something. Thirty edits ago is not a place anyone is
 * navigating back to one Ctrl+Z at a time.
 */
export const MAX_HISTORY = 30;

export interface History {
  past: HistoryStep[];
  future: HistoryStep[];
}

export const EMPTY_HISTORY: History = { past: [], future: [] };

/** Everything an edit can move, read off a plane. */
export function snapshot(board: Artboard): PlaneSnapshot {
  return {
    path: board.path,
    status: board.status,
    error: board.error,
    rot: board.rot,
    flipX: board.flipX,
    flipY: board.flipY,
    adjust: board.adjust,
  };
}

/**
 * Records an edit.
 *
 * The future is dropped, as in every editor: doing something new after undoing
 * is a new branch, and keeping the old one would make redo mean whichever of
 * two things the user cannot see.
 */
export function pushEdit(history: History, step: HistoryStep): History {
  return { past: [...history.past, step].slice(-MAX_HISTORY), future: [] };
}

/** What Ctrl+Z would undo, or null. Used to name the button and to disable it. */
export function nextUndo(history: History): HistoryStep | null {
  return history.past[history.past.length - 1] ?? null;
}

export function nextRedo(history: History): HistoryStep | null {
  return history.future[history.future.length - 1] ?? null;
}

/** Moves one step from past to future, and says what to apply. */
export function undo(history: History): { history: History; step: HistoryStep } | null {
  const step = nextUndo(history);
  if (!step) return null;
  return {
    history: { past: history.past.slice(0, -1), future: [...history.future, step] },
    step,
  };
}

export function redo(history: History): { history: History; step: HistoryStep } | null {
  const step = nextRedo(history);
  if (!step) return null;
  return {
    history: { past: [...history.past, step], future: history.future.slice(0, -1) },
    step,
  };
}

/**
 * Forgets every step touching a plane that no longer exists.
 *
 * A plane can be removed while its edits sit in the stack, and a Ctrl+Z that
 * silently does nothing is worse than a button that went grey: it teaches you
 * the shortcut is broken.
 */
export function forgetBoard(history: History, boardId: string): History {
  // A layers step names no single plane, and puts back what it can find.
  const keep = (s: HistoryStep): boolean => {
    if (isTreeStep(s)) return true;
    if (isFieldsStep(s)) return s.changes.some(c => c.id !== boardId);
    return s.boardId !== boardId;
  };
  return { past: history.past.filter(keep), future: history.future.filter(keep) };
}

/**
 * Takes a plane out of the WHOLE stack, its places in layers steps included
 * (doc 92 §33).
 *
 * `forgetBoard` keeps every layers step, since such a step names no single
 * plane, and restoring one puts back every plane it holds. So a picture
 * deleted for good from the far view (its file erased) came back on a later
 * Ctrl+Z of an unrelated step, ready, pointing at a file that no longer
 * exists. This strips it from both halves of every layers step, drops its
 * edit steps, and drops the field changes that were its own.
 */
export function purgeBoard(history: History, boardId: string): History {
  const strip = (t: TreeState): TreeState => (
    t.boards.some(b => b.id === boardId) ? { ...t, boards: t.boards.filter(b => b.id !== boardId) } : t
  );
  const clean = (s: HistoryStep): HistoryStep | null => {
    if (isTreeStep(s)) return { ...s, before: strip(s.before), after: strip(s.after) };
    if (isFieldsStep(s)) {
      const changes = s.changes.filter(c => c.id !== boardId);
      return changes.length > 0 ? { ...s, changes } : null;
    }
    return s.boardId === boardId ? null : s;
  };
  const pass = (list: HistoryStep[]): HistoryStep[] =>
    list.map(clean).filter((s): s is HistoryStep => s !== null);
  return { past: pass(history.past), future: pass(history.future) };
}

/**
 * The layers put back as `target` says, on the board as it is NOW.
 *
 * - Every plane of `target` comes back in its order, folder and eye; one that
 *   has since left the board comes back whole (a folder deleted with its
 *   planes, undone).
 * - A plane that is in `other` but not in `target` is taken off (redoing that
 *   deletion).
 * - A plane in neither was made after the step: it stays, on top, untouched.
 *   Undoing a reorder must not eat the picture generated since.
 * - Folding is a display choice, not an edit: each folder keeps how it is
 *   folded now.
 */
export function restoreTree(
  current: TreeState, target: TreeState, other: TreeState,
): TreeState {
  const now = new Map(current.boards.map(b => [b.id, b]));
  const inTarget = new Set(target.boards.map(b => b.id));
  const inOther = new Set(other.boards.map(b => b.id));
  const boards: Artboard[] = target.boards.map(t => {
    const live = now.get(t.id);
    return live ? { ...live, groupId: t.groupId ?? null, hidden: t.hidden === true } : t;
  });
  for (const b of current.boards) {
    if (!inTarget.has(b.id) && !inOther.has(b.id)) boards.push(b);
  }
  const folded = new Map(current.groups.map(g => [g.id, g.collapsed]));
  const groups: LayerGroup[] = target.groups.map(g => (
    folded.has(g.id) ? { ...g, collapsed: folded.get(g.id) === true } : g
  ));
  return { boards, groups };
}
