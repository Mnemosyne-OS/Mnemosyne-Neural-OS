// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React, { useState, useRef, useCallback, useEffect } from 'react';
import { NoteFile, NoteTab } from './NotesAppTypes';
import { announceNoteRenamed } from './detachedNotes';

/**
 * The MIME type a tree drag carries. A drop WITHOUT it did not start in the
 * tree — a file from the OS explorer, a selection dragged out of a web page —
 * and must move nothing: the plain-text payload of such a drop used to be
 * JSON-parsed as a list of note paths, and when that failed the hook fell
 * back to whatever the LAST tree drag had left in its ref and tried to move
 * that note again.
 */
export const NOTES_DRAG_MIME = 'application/x-mnemo-note-paths';

/**
 * The note paths a drop carries, or [] when the drop is not a tree drag.
 *
 * @param dt - The drop's DataTransfer
 * @param inFlight - The paths of the drag this hook itself started, if any
 */
export function readDraggedPaths(dt: DataTransfer, inFlight: string[]): string[] {
  const types = Array.from(dt.types ?? []);
  // An OS file drop belongs to the canvas capture, never to the tree.
  if (types.includes('Files')) return [];
  const raw = dt.getData(NOTES_DRAG_MIME);
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.every(p => typeof p === 'string' && p.length > 0)) {
        return parsed as string[];
      }
    } catch (err) {
      console.warn('[NotesApp] Unreadable drag payload, using the drag in flight:', err);
    }
  }
  // Some engines strip custom types: fall back to the drag THIS hook started,
  // and only that — never to a leftover from a previous gesture.
  return inFlight;
}

interface DragAndDropProps {
  notesDir: string | null;
  /** Localisation — a failed move has to be able to say so. */
  t: (key: string, params?: Record<string, string | number>) => string;
  /** Says it without stopping the app (see useNotesNotices). */
  notify: (kind: 'error' | 'info', message: string) => void;
  files: NoteFile[];
  subFolderFiles: Record<string, NoteFile[]>;
  refreshDir: (path: string, isSubFolder?: boolean) => Promise<void>;
  setTabs: React.Dispatch<React.SetStateAction<NoteTab[]>>;
  activeLeftTabId: string | null;
  setActiveLeftTabId: React.Dispatch<React.SetStateAction<string | null>>;
  activeRightTabId: string | null;
  setActiveRightTabId: React.Dispatch<React.SetStateAction<string | null>>;
  multiSelectedPaths: Set<string>;
  setMultiSelectedPaths: React.Dispatch<React.SetStateAction<Set<string>>>;
}

/** Removes a moved leaf from its old folder's persisted order (pure localStorage helper). */
function cleanOldSavedOrder(sourcePath: string, leafName: string) {
  const oldParent = sourcePath.substring(0, sourcePath.lastIndexOf('/'));
  const oldSavedOrderJson = localStorage.getItem(`mnemo:notes_order:${oldParent}`);
  if (oldSavedOrderJson) {
    try {
      let oldOrder: string[] = JSON.parse(oldSavedOrderJson);
      oldOrder = oldOrder.filter(name => name !== leafName);
      localStorage.setItem(`mnemo:notes_order:${oldParent}`, JSON.stringify(oldOrder));
    } catch (err) {
      console.warn('Failed to parse old saved order', err);
    }
  }
}

type Position = 'before' | 'after' | 'inside';
type MoveOne = (sourcePath: string, destinationPath: string, leafName: string) => Promise<boolean>;

/** What a move reads from the hook's props. */
type MoveOps = Pick<DragAndDropProps, 'activeLeftTabId' | 'activeRightTabId' | 'setTabs' | 'setActiveLeftTabId' | 'setActiveRightTabId' | 't' | 'notify'>;

/** The paths a drag carries, the one it was started on, and what each drop changes. */
interface DragRefs {
  draggedPathsRef: { current: string[] };
  draggedPathRef: { current: string | null };
}

/** Starts a tree drag: the multi-selection when the row is in it, the row alone otherwise. */
function startDrag(refs: DragRefs, e: React.DragEvent, path: string, multiSelectedPaths: Set<string>): void {
  e.stopPropagation();
  if (multiSelectedPaths.has(path)) {
    refs.draggedPathsRef.current = Array.from(multiSelectedPaths);
  } else {
    refs.draggedPathsRef.current = [path];
  }
  refs.draggedPathRef.current = path;
  e.dataTransfer.effectAllowed = 'move';
  const payload = JSON.stringify(refs.draggedPathsRef.current);
  e.dataTransfer.setData(NOTES_DRAG_MIME, payload);
  // The plain mirror is for whatever else the paths may be dropped on; the
  // tree itself only trusts its own type.
  e.dataTransfer.setData('text/plain', payload);
}

/** A row that cannot take the drag: itself, its own inside, or a row moving with it. */
function refusesDrag(dragged: string | null, file: NoteFile, multiSelectedPaths: Set<string>): boolean {
  if (!dragged || dragged === file.path) {
    return true;
  }
  if (file.isDirectory && dragged && file.path.startsWith(dragged + '/')) {
    return true;
  }
  return Boolean(dragged && multiSelectedPaths.has(file.path) && multiSelectedPaths.has(dragged));
}

/** Where on the row the pointer is: a folder has an inside band, a note only halves. */
function pointerPosition(e: React.DragEvent, file: NoteFile): Position {
  const rect = e.currentTarget.getBoundingClientRect();
  const relativeY = e.clientY - rect.top;
  const height = rect.height;

  if (file.isDirectory) {
    if (relativeY < height * 0.25) return 'before';
    if (relativeY > height * 0.75) return 'after';
    return 'inside';
  }
  return relativeY < height * 0.5 ? 'before' : 'after';
}

/** The drag passing over a row: marks where it would land. */
function dragOverRow(
  refs: DragRefs,
  e: React.DragEvent,
  file: NoteFile,
  overridePosition: Position | undefined,
  view: { dragOverReorder: { path: string; position: Position } | null; multiSelectedPaths: Set<string>; setDragOverReorder: (v: { path: string; position: Position }) => void },
): void {
  e.preventDefault();
  e.stopPropagation();

  if (refusesDrag(refs.draggedPathRef.current, file, view.multiSelectedPaths)) return;

  const position: Position = overridePosition || pointerPosition(e, file);

  const { dragOverReorder } = view;
  if (!dragOverReorder || dragOverReorder.path !== file.path || dragOverReorder.position !== position) {
    view.setDragOverReorder({ path: file.path, position });
  }
  e.dataTransfer.dropEffect = 'move';
}

/** The folder a drop lands in: the folder itself when dropped inside it, the row's folder otherwise. */
function determineTargetFolder(file: NoteFile, position: Position): string {
  if (position === 'inside' && file.isDirectory) {
    return file.path;
  }
  return file.path.substring(0, file.path.lastIndexOf('/'));
}

/** Moves one entry on disk; open tabs and detached windows follow it. */
async function moveEntry(ops: MoveOps, sourcePath: string, destinationPath: string, leafName: string): Promise<boolean> {
  const { activeLeftTabId, activeRightTabId, setTabs, setActiveLeftTabId, setActiveRightTabId, t, notify } = ops;
  const res = await window.mnemo.dialog.rename(sourcePath, destinationPath);
  if (!res.success) {
    // A move that fails — a name already taken at the destination, a locked
    // file — used to do nothing at all: the note stayed where it was, and the
    // drag looked like it had simply been ignored.
    console.error('[NotesApp] Move failed:', sourcePath, '->', destinationPath, res.error);
    notify('error', t('notes.moveFailed', { name: leafName, error: res.error ?? '' }));
    return false;
  }

  cleanOldSavedOrder(sourcePath, leafName);

  // The moved item itself, and — when it is a FOLDER — everything under it.
  // Only the exact id was remapped before, so the open tabs of the notes
  // inside a moved folder kept their old paths: the next autosave wrote each
  // one back where the folder used to be, a ghost copy per open note.
  const under = (id: string) => id === sourcePath || id.startsWith(sourcePath + '/');
  const remap = (id: string) => destinationPath + id.slice(sourcePath.length);
  setTabs(prev => prev.map(t => {
    if (!under(t.id)) return t;
    return { ...t, id: remap(t.id), path: t.path && under(t.path) ? remap(t.path) : t.path };
  }));

  if (activeLeftTabId && under(activeLeftTabId)) setActiveLeftTabId(remap(activeLeftTabId));
  if (activeRightTabId && under(activeRightTabId)) setActiveRightTabId(remap(activeRightTabId));

  // A note detached onto the board is not a tab: without this its window
  // kept writing to the old path and RECREATED the file just moved.
  announceNoteRenamed(sourcePath, destinationPath);

  return true;
}

/** Writes the target folder's order with the moved names before or after the row they were dropped on. */
function saveReorder(
  listing: Pick<DragAndDropProps, 'notesDir' | 'files' | 'subFolderFiles'>,
  movedNames: string[],
  file: NoteFile,
  position: Position,
  targetFolder: string,
): void {
  if (position !== 'before' && position !== 'after') return;
  const targetName = file.path.split('/').pop() || '';
  const savedOrderJson = localStorage.getItem(`mnemo:notes_order:${targetFolder}`);
  let currentOrder: string[] = [];
  if (savedOrderJson) {
    try {
      currentOrder = JSON.parse(savedOrderJson);
    } catch (err) {
      // A corrupt saved order is rebuilt from the listing below.
      console.warn('[NotesApp] Saved order unreadable, rebuilding it:', targetFolder, err);
    }
  }

  if (currentOrder.length === 0) {
    const existingFiles = (targetFolder === listing.notesDir) ? listing.files : (listing.subFolderFiles[targetFolder] || []);
    currentOrder = existingFiles.map(f => f.name);
  }

  currentOrder = currentOrder.filter(name => !movedNames.includes(name));
  const targetIndex = currentOrder.indexOf(targetName);

  if (targetIndex === -1) {
    currentOrder.push(...movedNames);
  } else {
    const insertAt = position === 'before' ? targetIndex : targetIndex + 1;
    currentOrder.splice(insertAt, 0, ...movedNames);
  }

  localStorage.setItem(`mnemo:notes_order:${targetFolder}`, JSON.stringify(currentOrder));
}

/** Moves each path into `targetFolder`, one after the other; says which names landed and where they came from. */
async function moveAllInto(
  validSourcePaths: string[],
  targetFolder: string,
  executeRenameOperation: MoveOne,
): Promise<{ movedNames: string[]; sourceFolders: string[] }> {
  const movedNames: string[] = [];
  /** Where the moved notes came from — the only other folder that changed. */
  const sourceFolders: string[] = [];
  for (const sourcePath of validSourcePaths) {
    const leafName = sourcePath.split('/').pop() || '';
    const destinationPath = `${targetFolder}/${leafName}`;

    if (sourcePath !== destinationPath) {
      const success = await executeRenameOperation(sourcePath, destinationPath, leafName);
      if (success) {
        movedNames.push(leafName);
        sourceFolders.push(sourcePath.substring(0, sourcePath.lastIndexOf('/')));
      }
    } else {
      movedNames.push(leafName);
    }
  }
  return { movedNames, sourceFolders };
}

/** What a drop on a row reads from the render it was made in. */
interface RowDrop {
  dragOverReorder: { path: string; position: Position } | null;
  notesDir: string | null;
  refreshDir: DragAndDropProps['refreshDir'];
  setMultiSelectedPaths: DragAndDropProps['setMultiSelectedPaths'];
  executeRenameOperation: MoveOne;
  reorderMovedFiles: (movedNames: string[], file: NoteFile, position: Position, targetFolder: string) => void;
  clearDrag: () => void;
  setDragOverReorder: (v: null) => void;
}

/** A drop on a row: before, after, or inside it. */
async function dropOnRow(refs: DragRefs, drop: RowDrop, e: React.DragEvent, file: NoteFile, overridePosition?: Position): Promise<void> {
  const { notesDir, refreshDir } = drop;
  e.preventDefault();
  e.stopPropagation();
  const position = overridePosition || drop.dragOverReorder?.position || 'inside';
  drop.setDragOverReorder(null);

  const sourcePaths = readDraggedPaths(e.dataTransfer, refs.draggedPathsRef.current);
  drop.clearDrag();
  if (sourcePaths.length === 0) return;

  const targetFolder = determineTargetFolder(file, position);

  const validSourcePaths = sourcePaths.filter(src => src !== targetFolder && !targetFolder.startsWith(src + '/'));
  if (validSourcePaths.length === 0) return;

  const { movedNames, sourceFolders } = await moveAllInto(validSourcePaths, targetFolder, drop.executeRenameOperation);

  drop.reorderMovedFiles(movedNames, file, position, targetFolder);
  drop.setMultiSelectedPaths(new Set());

  // The folders a move actually changes: where the notes came from, and where
  // they went. This used to re-list every folder the explorer had ever seen —
  // hundreds of them, each re-reading all its notes — for one dragged file.
  if (notesDir) {
    await refreshDir(targetFolder, targetFolder !== notesDir);
    for (const dir of new Set(sourceFolders)) {
      if (dir && dir !== targetFolder) await refreshDir(dir, dir !== notesDir);
    }
  }
  // subFolderFiles is no longer read here: a move re-lists the two folders it
  // touched, not every folder the explorer has ever seen.
}

/** What a drop on the root reads from the render it was made in. */
type RootDrop = Pick<RowDrop, 'notesDir' | 'refreshDir' | 'setMultiSelectedPaths' | 'executeRenameOperation' | 'clearDrag'> & {
  setDragOverRoot: (v: boolean) => void;
};

/** A drop on the root: everything dragged that is not already there moves to it. */
async function dropOnRoot(refs: DragRefs, drop: RootDrop, e: React.DragEvent): Promise<void> {
  const { notesDir, refreshDir, executeRenameOperation } = drop;
  e.preventDefault();
  drop.setDragOverRoot(false);
  if (!notesDir) return;

  const sourcePaths = readDraggedPaths(e.dataTransfer, refs.draggedPathsRef.current);
  drop.clearDrag();
  if (sourcePaths.length === 0) return;

  const movedFrom: string[] = [];
  for (const sourcePath of sourcePaths) {
    const parentPath = sourcePath.substring(0, sourcePath.lastIndexOf('/'));
    if (parentPath === notesDir) continue;

    const leafName = sourcePath.split('/').pop() || '';
    const destinationPath = `${notesDir}/${leafName}`;
    if (await executeRenameOperation(sourcePath, destinationPath, leafName)) {
      movedFrom.push(parentPath);
    }
  }

  drop.setMultiSelectedPaths(new Set());
  // The root is the destination here; the sources are the folders they left.
  await refreshDir(notesDir);
  for (const dir of new Set(movedFrom)) {
    if (dir && dir !== notesDir) await refreshDir(dir, true);
  }
}

/** Moves one note into a folder (see `moveInto`). */
async function moveIntoFolder(
  move: { executeRenameOperation: MoveOne; refreshDir: DragAndDropProps['refreshDir']; notesDir: string | null },
  sourcePath: string,
  destFolder: string,
): Promise<string | null> {
  const { executeRenameOperation, refreshDir, notesDir } = move;
  const src = sourcePath.replace(/\\/g, '/');
  const dest = destFolder.replace(/\\/g, '/').replace(/\/+$/, '');
  const fromDir = src.substring(0, src.lastIndexOf('/'));
  if (fromDir.toLowerCase() === dest.toLowerCase()) return null;
  const leafName = src.split('/').pop() || '';
  const destinationPath = `${dest}/${leafName}`;
  if (!(await executeRenameOperation(src, destinationPath, leafName))) return null;
  if (fromDir) await refreshDir(fromDir, fromDir !== notesDir);
  await refreshDir(dest, dest !== notesDir);
  return destinationPath;
}

/**
 * Custom hook to handle drag and drop tree operations.
 * Implements reordering, folder nesting, and root-level moving.
 * Ensures every function stays well below the 80-line SWEEP limit.
 */
export function useNotesDragAndDrop({
  notesDir,
  t,
  notify,
  files,
  subFolderFiles,
  refreshDir,
  setTabs,
  activeLeftTabId,
  setActiveLeftTabId,
  activeRightTabId,
  setActiveRightTabId,
  multiSelectedPaths,
  setMultiSelectedPaths,
}: DragAndDropProps) {
  const draggedPathsRef = useRef<string[]>([]);
  const draggedPathRef = useRef<string | null>(null);
  const [dragOverReorder, setDragOverReorder] = useState<{ path: string; position: 'before' | 'after' | 'inside' } | null>(null);
  const [dragOverRoot, setDragOverRoot] = useState(false);
  const [refs] = useState<DragRefs>(() => ({ draggedPathsRef, draggedPathRef }));

  const clearDrag = useCallback(() => {
    draggedPathsRef.current = [];
    draggedPathRef.current = null;
  }, []);

  // A drag released anywhere — on the canvas, on another window, with Escape
  // — must not leave its paths behind for the next drop to pick up. dragend
  // is the one event that always arrives.
  useEffect(() => {
    document.addEventListener('dragend', clearDrag);
    return () => document.removeEventListener('dragend', clearDrag);
  }, [clearDrag]);

  const handleDragStart = useCallback(
    (e: React.DragEvent, path: string) => { startDrag(refs, e, path, multiSelectedPaths); },
    [refs, multiSelectedPaths],
  );

  const handleDragOver = useCallback(
    (e: React.DragEvent, file: NoteFile, overridePosition?: 'before' | 'after' | 'inside') => {
      dragOverRow(refs, e, file, overridePosition, { dragOverReorder, multiSelectedPaths, setDragOverReorder });
    },
    [refs, dragOverReorder, multiSelectedPaths],
  );

  const executeRenameOperation = useCallback(
    (sourcePath: string, destinationPath: string, leafName: string): Promise<boolean> =>
      moveEntry({ activeLeftTabId, activeRightTabId, setTabs, setActiveLeftTabId, setActiveRightTabId, t, notify }, sourcePath, destinationPath, leafName),
    [activeLeftTabId, activeRightTabId, setTabs, setActiveLeftTabId, setActiveRightTabId, t, notify],
  );

  const reorderMovedFiles = useCallback(
    (movedNames: string[], file: NoteFile, position: 'before' | 'after' | 'inside', targetFolder: string) => {
      saveReorder({ notesDir, files, subFolderFiles }, movedNames, file, position, targetFolder);
    },
    [notesDir, files, subFolderFiles],
  );

  const handleDrop = useCallback(
    (e: React.DragEvent, file: NoteFile, overridePosition?: 'before' | 'after' | 'inside') => dropOnRow(
      refs,
      { dragOverReorder, notesDir, refreshDir, setMultiSelectedPaths, executeRenameOperation, reorderMovedFiles, clearDrag, setDragOverReorder },
      e, file, overridePosition,
    ),
    [refs, dragOverReorder, notesDir, refreshDir, setMultiSelectedPaths, executeRenameOperation, reorderMovedFiles, clearDrag],
  );

  const handleDragOverRoot = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    if (!draggedPathRef.current) return;
    const parentPath = draggedPathRef.current.substring(0, draggedPathRef.current.lastIndexOf('/'));
    if (parentPath === notesDir) return;

    setDragOverRoot(true);
    e.dataTransfer.dropEffect = 'move';
  }, [notesDir]);

  const handleDropRoot = useCallback(
    (e: React.DragEvent) => dropOnRoot(refs, { notesDir, refreshDir, setMultiSelectedPaths, executeRenameOperation, clearDrag, setDragOverRoot }, e),
    [refs, notesDir, refreshDir, setMultiSelectedPaths, executeRenameOperation, clearDrag],
  );

  /**
   * Moves one note into a folder, with everything a drag move does (open tabs
   * and detached windows follow the file). Used by the inspector's "change
   * vault": the destination folder is what decides the vault.
   *
   * @returns The note's new path, or null when nothing moved (already there,
   *          or the move failed — which `executeRenameOperation` has said).
   */
  const moveInto = useCallback(
    (sourcePath: string, destFolder: string): Promise<string | null> =>
      moveIntoFolder({ executeRenameOperation, refreshDir, notesDir }, sourcePath, destFolder),
    [executeRenameOperation, refreshDir, notesDir],
  );

  return {
    moveInto,
    dragOverReorder,
    setDragOverReorder,
    dragOverRoot,
    setDragOverRoot,
    handleDragStart,
    handleDragOver,
    handleDrop,
    handleDragOverRoot,
    handleDropRoot
  };
}
