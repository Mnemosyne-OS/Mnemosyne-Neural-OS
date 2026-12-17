// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useStudioLayers — every change to the layers, and each one undoable.
 *
 * The layers panel, the right-click menu and the folder buttons all change the
 * same thing: the order of the planes, the folders, the eyes. Each gesture goes
 * through `commit`, which applies the new tree AND records it in the edit
 * history (planeHistory `TreeStep`), so Ctrl+Z takes back a move, an eye, a
 * rename, a new folder or a deleted one exactly like it takes back a crop
 * (doc 92 §17.3).
 *
 * Moved out of ImageStudioWidget: it is one idea, and the widget was past two
 * thousand lines.
 *
 * Folding a folder is NOT recorded: it is how the panel is looked at, not a
 * change to the work, and an undo that only unfolds a folder reads as broken.
 *
 * @module studio/useStudioLayers
 */
import { useCallback, useMemo, type Dispatch, type SetStateAction } from 'react';
import {
  addGroup, arrangeItem, deleteGroupDeep, dissolveGroup, groupPlanes, moveItem, renameGroup, reverseGroup, stepItem, toggleEyeOf,
  type DropTarget, type LayerGroup, type LayerItem, type TreeState,
} from './layerTree';
import type { Artboard } from './studioBoardStore';
import { restoreTree } from './planeHistory';

export interface StudioLayersDeps {
  boards: Artboard[];
  groups: LayerGroup[];
  setBoards: Dispatch<SetStateAction<Artboard[]>>;
  setGroups: Dispatch<SetStateAction<LayerGroup[]>>;
  selectedId: string | null;
  setSelectedId: Dispatch<SetStateAction<string | null>>;
  recordTree: (label: string, before: TreeState, after: TreeState) => void;
  /** Files that left the board: deleted once Ctrl+Z can no longer bring them back. */
  retire: (paths: string[]) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

export interface StudioLayers {
  move: (item: LayerItem, target: DropTarget) => void;
  step: (item: LayerItem, dir: -1 | 1) => void;
  toggleEye: (item: LayerItem) => void;
  toggleFold: (groupId: string) => void;
  rename: (groupId: string, name: string) => void;
  /** A new empty folder; returns its id so the panel can open its name for typing. */
  newFolder: () => string | null;
  /** Removes the folder and keeps what it held. */
  ungroup: (groupId: string) => void;
  /** Removes the folder and every plane in it (undoable: the files stay). */
  deleteFolder: (groupId: string) => void;
  /** Right-click order, inside the plane's folder. */
  arrange: (id: string, how: 'front' | 'forward' | 'backward' | 'back') => void;
  /**
   * Takes planes off the board, undoably: their files wait for the stack.
   * `keepFiles` (a cut): the files are never deleted by this, the clipboard
   * still carries them.
   */
  removePlanes: (ids: string[], label: string, opts?: { keepFiles?: boolean }) => void;
  /** Puts new planes on top (a duplicate), undoably. */
  addPlanes: (made: Artboard[], label: string) => void;
  /** Ctrl+G: the planes into a new folder, one step. Returns the folder's id, or null. */
  groupSelection: (ids: string[]) => string | null;
  /** A folder's children front for back, one step (doc 92 §25). */
  reverseFolder: (groupId: string) => void;
}

export function useStudioLayers(deps: StudioLayersDeps): StudioLayers {
  const { boards, groups, setBoards, setGroups, selectedId, setSelectedId, recordTree, retire, t } = deps;

  /**
   * Applies a new tree and remembers the way back. Unchanged = nothing at all.
   *
   * 🚨 Applied ONTO the current state, never as a whole array: `next` was
   * computed from the planes as they were when the gesture began, and a plane
   * changed since (an erase that just swapped its file, a picture that landed)
   * would be put back as it was. `restoreTree` takes the order, the folders and
   * the eyes from `next` and everything else from the live planes (doc 92 §20:
   * the text layer added after an erase was undoing the erase).
   */
  const commit = useCallback((label: string, next: TreeState) => {
    if (next.boards === boards && next.groups === groups) return;
    const before = { boards, groups };
    recordTree(label, before, next);
    if (next.boards !== boards) setBoards(prev => restoreTree({ boards: prev, groups: [] }, next, before).boards);
    if (next.groups !== groups) setGroups(prev => restoreTree({ boards: [], groups: prev }, next, before).groups);
  }, [boards, groups, recordTree, setBoards, setGroups]);

  const move = useCallback((item: LayerItem, target: DropTarget) => {
    commit(t('imageStudio.historyMoveLayer'), moveItem(boards, groups, item, target));
  }, [commit, boards, groups, t]);

  const step = useCallback((item: LayerItem, dir: -1 | 1) => {
    commit(t('imageStudio.historyArrange'), stepItem(boards, groups, item, dir));
  }, [commit, boards, groups, t]);

  const toggleEye = useCallback((item: LayerItem) => {
    commit(t('imageStudio.historyEye'), toggleEyeOf(boards, groups, item));
  }, [commit, boards, groups, t]);

  const toggleFold = useCallback((groupId: string) => {
    setGroups(prev => prev.map(g => (g.id === groupId ? { ...g, collapsed: !g.collapsed } : g)));
  }, [setGroups]);

  const rename = useCallback((groupId: string, name: string) => {
    commit(t('imageStudio.historyRenameFolder'), renameGroup(boards, groups, groupId, name));
  }, [commit, boards, groups, t]);

  const newFolder = useCallback((): string | null => {
    const made = addGroup(boards, groups, t('imageStudio.folderNewName'), Date.now(), selectedId);
    if (!made.id) return null;
    commit(t('imageStudio.historyNewFolder'), { boards: made.boards, groups: made.groups });
    return made.id;
  }, [commit, boards, groups, selectedId, t]);

  const ungroup = useCallback((groupId: string) => {
    commit(t('imageStudio.historyUngroup'), dissolveGroup(boards, groups, groupId));
  }, [commit, boards, groups, t]);

  const deleteFolder = useCallback((groupId: string) => {
    const next = deleteGroupDeep(boards, groups, groupId);
    commit(t('imageStudio.historyDeleteFolder'), { boards: next.boards, groups: next.groups });
    // A selection on a plane that left the board would drive panels about nothing.
    if (next.removed.length > 0) setSelectedId(cur => (cur && next.removed.includes(cur) ? null : cur));
    retire(boards.filter(b => next.removed.includes(b.id)).map(b => b.path ?? '').filter(Boolean));
  }, [commit, boards, groups, setSelectedId, retire, t]);

  const removePlanes = useCallback((ids: string[], label: string, opts: { keepFiles?: boolean } = {}) => {
    const gone = new Set(ids);
    const kept = boards.filter(b => !gone.has(b.id));
    if (kept.length === boards.length) return;
    commit(label, { boards: kept, groups });
    setSelectedId(cur => (cur && gone.has(cur) ? null : cur));
    if (opts.keepFiles) return;
    retire(boards.filter(b => gone.has(b.id)).map(b => b.path ?? '').filter(Boolean));
  }, [commit, boards, groups, setSelectedId, retire]);

  const addPlanes = useCallback((made: Artboard[], label: string) => {
    if (made.length === 0) return;
    commit(label, { boards: [...boards, ...made], groups });
  }, [commit, boards, groups]);

  const arrange = useCallback((id: string, how: 'front' | 'forward' | 'backward' | 'back') => {
    commit(t('imageStudio.historyArrange'), arrangeItem(boards, groups, { kind: 'plane', id }, how));
  }, [commit, boards, groups, t]);

  const groupSelection = useCallback((ids: string[]): string | null => {
    const made = groupPlanes(boards, groups, ids, t('imageStudio.folderNewName'), Date.now());
    if (!made.id) return null;
    commit(t('imageStudio.historyGroup'), { boards: made.boards, groups: made.groups });
    return made.id;
  }, [commit, boards, groups, t]);

  const reverseFolder = useCallback((groupId: string) => {
    commit(t('imageStudio.historyReverse'), reverseGroup(boards, groups, groupId));
  }, [commit, boards, groups, t]);

  return useMemo(() => ({
    move, step, toggleEye, toggleFold, rename, newFolder, ungroup, deleteFolder, arrange, removePlanes, addPlanes,
    groupSelection, reverseFolder,
  }), [move, step, toggleEye, toggleFold, rename, newFolder, ungroup, deleteFolder, arrange, removePlanes, addPlanes,
    groupSelection, reverseFolder]);
}
