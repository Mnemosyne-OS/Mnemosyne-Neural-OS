// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * usePlaneEdits — editing a picture IN PLACE, and the way back.
 *
 * Every tool used to hang its result on a NEW plane, child of the one being
 * worked on. Three passes over one drawing left a queue of near-identical
 * rectangles, and the picture being edited was never the picture being looked
 * at (field 2026-08-28). An edit now replaces what the plane shows, which is
 * only acceptable because of the undo stack that comes with it.
 *
 * Gathered here rather than left in the widget because it is ONE idea with
 * several moving parts — write the file, swap it in, remember the swap, listen
 * for the keystroke that reverses it — and because it can then be read, and
 * changed, without the eight hundred lines of board around it.
 *
 * ⚠️ Its collaborators arrive as one object, and they are genuinely seven. A
 * hook pretending otherwise would either take seven positional arguments nobody
 * can read at the call site, or hide state it mutates. They are destructured
 * once, so every dependency array below names the function it really depends
 * on rather than an object whose identity changes every render.
 *
 * @module studio/usePlaneEdits
 */
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import {
  EMPTY_HISTORY, forgetBoard, isFieldsStep, isTreeStep, nextRedo, nextUndo, pathsIn, purgeBoard, pushEdit, pushFields, redo,
  restoreTree, snapshot, undo,
  type FieldChange, type History, type PlaneSnapshot,
} from './planeHistory';
import type { Artboard } from './studioBoardStore';
import type { LayerGroup, TreeState } from './layerTree';
import { withCeiling, STUDIO_CALL_CEILING_MS, STUDIO_CALL_TIMEOUT } from './callCeiling';

export interface PlaneEditDeps {
  /** The planes on the board now: a retired file still here is not deleted. */
  boards: Artboard[];
  /** True while anything is in flight: one job at a time on one board. */
  busy: boolean;
  setBusy: Dispatch<SetStateAction<boolean>>;
  setBoards: Dispatch<SetStateAction<Artboard[]>>;
  /** The plan's folders: a layers step puts them back too. */
  setGroups: Dispatch<SetStateAction<LayerGroup[]>>;
  setSelectedId: Dispatch<SetStateAction<string | null>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  /** Change some fields of one plane. */
  patch: (id: string, next: Partial<Artboard>) => void;
  /** A host code turned into a sentence. */
  errorText: (code: string) => string;
  /** Hold pixels this window produced, without reading them back off the disk. */
  seed: (path: string, dataUrl: string) => void;
  /**
   * True while the studio is where the human last worked. Absent = always
   * (a hook used on its own). Ctrl+Z pressed while working in another window
   * of the canvas belongs to that window, not to the studio.
   */
  isActive?: () => boolean;
}

export interface PlaneEdits {
  /** What Ctrl+Z would take back, NAMED — or null when there is nothing.
   *  "Undo" alone, on a board of forty planes, is a button nobody dares press. */
  undoLabel: string | null;
  redoLabel: string | null;
  step: (direction: 'undo' | 'redo') => void;
  /** Forget the steps of a plane that no longer exists. */
  forget: (boardId: string) => void;
  /**
   * Strike a plane from EVERY step, layers steps included: deleted for good,
   * its file erased, so no Ctrl+Z may bring it back (doc 92 §33).
   */
  purge: (boardId: string) => void;
  /**
   * Remembers a change of the LAYERS (order, folders, eyes, names), so Ctrl+Z
   * takes it back like an edit of a picture. Nothing is recorded when nothing
   * changed: a refused move must not become a step that undoes nothing.
   */
  recordTree: (label: string, before: TreeState, after: TreeState) => void;
  /**
   * Forgets everything: another plan is now on screen.
   *
   * 🚨 A layers step holds the planes of the plan it was taken on. Undone on a
   * different plan, it would put the first plan's layers onto the second.
   */
  reset: () => void;
  /**
   * Remembers a change of plane FIELDS (moving, sizing, turning, sliders,
   * text…). Frames of one gesture (`mergeKey`) fold into one step. Changes
   * whose before and after are equal are dropped; nothing left = nothing recorded.
   */
  recordFields: (label: string, mergeKey: string, changes: FieldChange[]) => void;
  /**
   * Picture files that left the board (a plane removed, a picture thrown away).
   *
   * 🚨 They are NOT deleted now: Ctrl+Z has to be able to bring them back. A
   * file is deleted once neither the board nor the stack can reach it — a
   * step that fell off the end, another plan opened, the studio closed.
   */
  retire: (paths: string[]) => void;
  writeStaged: (dataUrl: string, suffix: string) => Promise<string>;
  applyToPlane: (
    board: Artboard,
    produce: () => Promise<string>,
    label: string,
    neutralised?: Partial<Pick<PlaneSnapshot, 'rot' | 'flipX' | 'flipY' | 'adjust'>>,
  ) => Promise<void>;
}

export function usePlaneEdits(deps: PlaneEditDeps): PlaneEdits {
  const { boards, busy, setBusy, setBoards, setGroups, setSelectedId, setNotice, patch, errorText, seed, isActive } = deps;
  const [history, setHistory] = useState<History>(EMPTY_HISTORY);
  /** Files waiting for the stack to let go of them. */
  const retired = useRef<Set<string>>(new Set());
  /** Read at unmount, when the state of this render is gone. */
  const boardsRef = useRef(boards);
  boardsRef.current = boards;

  /** Writes a picture this window produced into staging. Returns its path. */
  const writeStaged = useCallback((dataUrl: string, suffix: string): Promise<string> => writeStagedFile(seed, dataUrl, suffix), [seed]);

  /**
   * Runs an edit ON the plane, instead of hanging the result on a new one.
   *
   * Every tool used to produce a child: three passes on one drawing left a
   * queue of near-identical rectangles, and the picture being edited was never
   * the picture being looked at (field 2026-08-28). The plane you are working
   * on is the plane that changes, and `history` is the way back.
   *
   * 🚨 A failed edit RESTORES what was there. In place, an error is not an
   * empty new plane you can ignore — it is the picture you had, gone. So the
   * snapshot is taken before anything moves and put back on any throw.
   */
  const applyToPlane = useCallback(async (
    board: Artboard,
    produce: () => Promise<string>,
    label: string,
    /** What the edit BAKED into the pixels, and must therefore stop claiming. */
    neutralised?: Partial<Pick<PlaneSnapshot, 'rot' | 'flipX' | 'flipY' | 'adjust'>>,
  ) => {
    if (!board.path || busy) return;
    const before = snapshot(board);
    setBusy(true);
    // The spinner belongs on the plane being worked on, which is now the same
    // plane you are looking at.
    patch(board.id, { status: 'pending', error: null });
    try {
      const nextPath = await produce();
      const after: PlaneSnapshot = {
        ...before, ...neutralised, path: nextPath, status: 'ready', error: null,
      };
      setBoards(prev => prev.map(b => (b.id === board.id ? { ...b, ...after } : b)));
      setHistory(h => pushEdit(h, { boardId: board.id, label, before, after }));
    } catch (err) {
      console.error('[STUDIO] edit failed:', label, err);
      setBoards(prev => prev.map(b => (b.id === board.id ? { ...b, ...before } : b)));
      setNotice(errorText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }, [busy, patch, errorText, setBusy, setBoards, setNotice]);

  /** Steps one edit back, or forward. Both restore a snapshot, nothing else. */
  const stepHistory = useCallback((direction: 'undo' | 'redo') => {
    setHistory(h => stepped(h, direction, setBoards, setGroups, setSelectedId));
  }, [setBoards, setGroups, setSelectedId]);

  /**
   * Ctrl+Z, and Ctrl+Shift+Z or Ctrl+Y to come back.
   *
   * 🪤 A text box owns its own undo. Stealing Ctrl+Z from the prompt or from
   * the remark field would make typing in this window worse than typing
   * anywhere else, so an event that started in an editable element is left
   * alone — the browser's own undo is the right one there.
   *
   * On `window` rather than a focused div: the gesture follows the board you
   * are looking at, and a board is dragged and clicked, never tabbed into.
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || el?.isContentEditable) return;
      if (isActive && !isActive()) return;
      e.preventDefault();
      stepHistory(key === 'y' || e.shiftKey ? 'redo' : 'undo');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stepHistory, isActive]);

  const forget = useCallback((boardId: string) => {
    setHistory(h => forgetBoard(h, boardId));
  }, []);

  const reset = useCallback(() => setHistory(EMPTY_HISTORY), []);

  /** A plane deleted for good: out of every step, so no Ctrl+Z brings it back (doc 92 §33). */
  const purge = useCallback((boardId: string) => {
    setHistory(h => purgeBoard(h, boardId));
  }, []);

  const recordFields = useCallback((label: string, mergeKey: string, changes: FieldChange[]) => {
    const real = changes.filter(c => Object.keys(c.after).some(
      k => JSON.stringify(c.after[k as keyof typeof c.after]) !== JSON.stringify(c.before[k as keyof typeof c.before]),
    ));
    if (real.length === 0) return;
    setHistory(h => pushFields(h, { kind: 'fields', label, mergeKey, at: Date.now(), changes: real }));
  }, []);

  const retire = useCallback((paths: string[]) => {
    for (const p of paths) if (p) retired.current.add(p);
  }, []);

  /** Deletes the retired files nothing can reach any more. */
  const sweep = useCallback((reachable: Set<string>) => {
    for (const path of [...retired.current]) {
      if (reachable.has(path)) continue;
      retired.current.delete(path);
      window.mnemo.theia.generationDiscard(path).catch((err: unknown) => {
        // The file stays in staging, where the human can still see and clear it.
        console.error('[STUDIO] discard of a retired picture failed:', path, err);
      });
    }
  }, []);

  useEffect(() => {
    if (retired.current.size === 0) return;
    // 🚨 A picture back on the board is alive again, not merely "reachable":
    // Ctrl+Z brought it back, and it now belongs to the plan it sits on. Left
    // retired, the next plan switch (which empties the stack) deleted the
    // file of a plane that was still on the plan being left.
    for (const b of boards) if (b.path) retired.current.delete(b.path);
    sweep(pathsIn(history));
  }, [history, boards, sweep]);

  // Closing the studio ends the stack: what only it could bring back goes.
  useEffect(() => () => {
    const onBoard = new Set<string>();
    for (const b of boardsRef.current) if (b.path) onBoard.add(b.path);
    sweep(onBoard);
  }, [sweep]);

  const recordTree = useCallback((label: string, before: TreeState, after: TreeState) => {
    if (before.boards === after.boards && before.groups === after.groups) return;
    setHistory(h => pushEdit(h, { kind: 'tree', label, before, after }));
  }, []);

  // Memoised because callers legitimately depend on the whole object, and a
  // fresh literal every render would make every one of their callbacks fresh
  // too — the exact cost this hook was extracted to make visible.
  return useMemo(() => ({
    undoLabel: nextUndo(history)?.label ?? null,
    redoLabel: nextRedo(history)?.label ?? null,
    step: stepHistory,
    forget,
    purge,
    recordTree,
    reset,
    recordFields,
    retire,
    writeStaged,
    applyToPlane,
  }), [history, stepHistory, forget, purge, recordTree, reset, recordFields, retire, writeStaged, applyToPlane]);
}

// ── Steps of the edits ───────────────────────────────────────────────────────

/** `step`'s updater: the history moved one step, its snapshot restored on the board. */
function stepped(
  h: History, direction: 'undo' | 'redo',
  setBoards: PlaneEditDeps['setBoards'], setGroups: PlaneEditDeps['setGroups'], setSelectedId: PlaneEditDeps['setSelectedId'],
): History {
  const moved = direction === 'undo' ? undo(h) : redo(h);
  if (!moved) return h;
  const step = moved.step;
  if (isTreeStep(step)) {
    const target = direction === 'undo' ? step.before : step.after;
    const other = direction === 'undo' ? step.after : step.before;
    // Each half reads only its own current state, so the two setters stay
    // independent and each is safe to run twice (StrictMode).
    setBoards(prev => restoreTree({ boards: prev, groups: [] }, target, other).boards);
    setGroups(prev => restoreTree({ boards: [], groups: prev }, target, other).groups);
    return moved.history;
  }
  if (isFieldsStep(step)) {
    const byId = new Map(step.changes.map(c => [c.id, direction === 'undo' ? c.before : c.after]));
    setBoards(prev => prev.map(b => {
      const fields = byId.get(b.id);
      return fields ? { ...b, ...fields } : b;
    }));
    const first = step.changes[0]?.id;
    if (first) setSelectedId(first);
    return moved.history;
  }
  const target = direction === 'undo' ? step.before : step.after;
  setBoards(prev => prev.map(b => (b.id === step.boardId ? { ...b, ...target } : b)));
  setSelectedId(step.boardId);
  return moved.history;
}

/** `writeStaged`: a picture this window produced, written into staging; returns its path. */
async function writeStagedFile(seed: PlaneEditDeps['seed'], dataUrl: string, suffix: string): Promise<string> {
  const res = await withCeiling(window.mnemo.theia.generationWrite(dataUrl, suffix), STUDIO_CALL_CEILING_MS, STUDIO_CALL_TIMEOUT);
  const outPath = res?.success ? (res.data?.path ?? null) : null;
  if (!outPath) throw new Error(res?.error ?? 'FAILED');
  // Seeded rather than read back: this window already holds the pixels, and
  // a round trip to the disk for bytes we just sent there is a visible pause.
  seed(outPath, dataUrl);
  return outPath;
}
