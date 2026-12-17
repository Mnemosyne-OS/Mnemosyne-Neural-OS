// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useCallback } from 'react';
import { NoteFile } from './NotesAppTypes';
import { classifyImport, readStoredList, wrapAsNote, SKIPPED_DIRS } from './NotesAppUtils';

interface UseNotesOperationsProps {
  notesDir: string | null;
  subFolderFiles: Record<string, NoteFile[]>;
  setFileContents: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  setExpandedFolders: React.Dispatch<React.SetStateAction<Set<string>>>;
  setSubFolderFiles: React.Dispatch<React.SetStateAction<Record<string, NoteFile[]>>>;
  setLoading: React.Dispatch<React.SetStateAction<boolean>>;
  refreshDir: (path: string, isSubFolder?: boolean) => Promise<void>;
  showConfirm?: (
    title: string,
    description: string,
    isDeleteConfirmation?: boolean,
    itemName?: string
  ) => Promise<{ confirmed: boolean; deleteFromDisk: boolean } | boolean>;
  /** Same signature as useI18n's — `params` fills the `{{name}}` placeholders. */
  t: (key: string, params?: Record<string, string | number>) => string;
  /** Says what happened without stopping the app (see useNotesNotices). */
  notify: (kind: 'error' | 'info', message: string) => void;
}

/**
 * Updates localStorage pinned, favorites, and order arrays when a note is deleted.
 */
function cleanupMetadataAfterDelete(filePath: string, fileName: string, parentPath: string) {
  const savedOrderJson = localStorage.getItem(`mnemo:notes_order:${parentPath}`);
  if (savedOrderJson) {
    try {
      let order: string[] = JSON.parse(savedOrderJson);
      order = order.filter(name => name !== fileName);
      localStorage.setItem(`mnemo:notes_order:${parentPath}`, JSON.stringify(order));
    } catch (err) {
      // The order is a convenience; the deletion itself has happened.
      console.warn('[NotesApp] Saved order unreadable, left as is:', parentPath, err);
    }
  }

  const pins = readStoredList('mnemo:notes_pinned_files');
  localStorage.setItem('mnemo:notes_pinned_files', JSON.stringify(pins.filter(p => p !== filePath)));

  const favs = readStoredList('mnemo:notes_fav_files');
  localStorage.setItem('mnemo:notes_fav_files', JSON.stringify(favs.filter(p => p !== filePath)));

  window.dispatchEvent(new Event('mnemo-notes-meta-change'));
}

/**
 * Handles deindexing a note from the vector database without physical deletion.
 */
async function deindexNoteOnly(filePath: string, notesDir: string | null) {
  const deindexed = readStoredList('mnemo:notes_deindexed_files');
  if (!deindexed.includes(filePath)) {
    deindexed.push(filePath);
    localStorage.setItem('mnemo:notes_deindexed_files', JSON.stringify(deindexed));
  }

  if (notesDir) {
    const cachePath = `${notesDir}/.notes_vectors.json`;
    try {
      const readRes = await window.mnemo.dialog.readFile(cachePath);
      if (readRes.success && readRes.content) {
        const cache = JSON.parse(readRes.content);
        if (cache[filePath]) {
          delete cache[filePath];
          await window.mnemo.dialog.writeFile(cachePath, JSON.stringify(cache, null, 2));
        }
      }
    } catch (err) {
      console.warn('[NotesApp] Failed to update vector cache:', err);
    }
  }
}

/**
 * Updates expanded folders, subFolderFiles and fileContents states when renaming a directory.
 */
function updateDirectoryRenameStates(
  file: NoteFile,
  newPath: string,
  setExpandedFolders: React.Dispatch<React.SetStateAction<Set<string>>>,
  setSubFolderFiles: React.Dispatch<React.SetStateAction<Record<string, NoteFile[]>>>,
  setFileContents: React.Dispatch<React.SetStateAction<Record<string, string>>>
) {
  setExpandedFolders(prev => {
    const next = new Set(prev);
    if (next.has(file.path)) {
      next.delete(file.path);
      next.add(newPath);
    }
    return next;
  });
  
  setSubFolderFiles(prev => {
    const copy = { ...prev };
    const moved = copy[file.path];
    if (moved) {
      copy[newPath] = moved;
      delete copy[file.path];
    }
    return copy;
  });

  setFileContents(prev => {
    const next = { ...prev };
    for (const path of Object.keys(next)) {
      if (path === file.path || path.startsWith(file.path + '/')) {
        const relativePart = path.substring(file.path.length);
        next[newPath + relativePart] = next[path] ?? '';
        delete next[path];
      }
    }
    return next;
  });
}

/**
 * Updates fileContents state when renaming a file.
 */
function updateFileRenameStates(
  file: NoteFile,
  newPath: string,
  setFileContents: React.Dispatch<React.SetStateAction<Record<string, string>>>
) {
  setFileContents(prev => {
    const next = { ...prev };
    const content = next[file.path];
    if (content !== undefined) {
      next[newPath] = content;
      delete next[file.path];
    }
    return next;
  });
}

/**
 * Handles deindexing a folder from the vector database.
 */
async function deindexFolderOnly(folderPath: string, notesDir: string | null) {
  const deindexed = readStoredList('mnemo:notes_deindexed_files');
  if (!deindexed.includes(folderPath)) {
    deindexed.push(folderPath);
    localStorage.setItem('mnemo:notes_deindexed_files', JSON.stringify(deindexed));
  }

  if (notesDir) {
    const cachePath = `${notesDir}/.notes_vectors.json`;
    try {
      const readRes = await window.mnemo.dialog.readFile(cachePath);
      if (readRes.success && readRes.content) {
        const cache = JSON.parse(readRes.content);
        let cacheChanged = false;
        for (const path of Object.keys(cache)) {
          if (path === folderPath || path.startsWith(folderPath + '/')) {
            delete cache[path];
            cacheChanged = true;
          }
        }
        if (cacheChanged) {
          await window.mnemo.dialog.writeFile(cachePath, JSON.stringify(cache, null, 2));
        }
      }
    } catch (err) {
      console.warn('[NotesApp] Failed to update vector cache:', err);
    }
  }
}

/**
 * Updates localStorage pinned, favorites, and order arrays when a folder is deleted.
 */
function cleanupMetadataAfterDeleteFolder(
  folderPath: string,
  folderName: string,
  parentPath: string
) {
  const savedOrderJson = localStorage.getItem(`mnemo:notes_order:${parentPath}`);
  if (savedOrderJson) {
    try {
      let order: string[] = JSON.parse(savedOrderJson);
      order = order.filter(name => name !== folderName);
      localStorage.setItem(`mnemo:notes_order:${parentPath}`, JSON.stringify(order));
    } catch (err) {
      // The order is a convenience; the deletion itself has happened.
      console.warn('[NotesApp] Saved order unreadable, left as is:', parentPath, err);
    }
  }

  const pins = readStoredList('mnemo:notes_pinned_folders');
  localStorage.setItem('mnemo:notes_pinned_folders', JSON.stringify(
    pins.filter(p => p !== folderPath && !p.startsWith(folderPath + '/'))
  ));

  const favs = readStoredList('mnemo:notes_fav_folders');
  localStorage.setItem('mnemo:notes_fav_folders', JSON.stringify(
    favs.filter(p => p !== folderPath && !p.startsWith(folderPath + '/'))
  ));

  window.dispatchEvent(new Event('mnemo-notes-meta-change'));
}

/**
 * A note (or a folder of them) has just been REMOVED FROM DISK.
 *
 * 🚨 An open tab survives the deletion of its own file, and the tab is what
 * saves: one keystroke in it and the autosave writes the file back, so the
 * deletion the human asked for is silently undone and DocWatch ingests the
 * resurrected note. `closeTab` would not help either — it SAVES before it
 * closes, by design.
 *
 * A constant and not a typed string at two call sites: a mistyped event name
 * is a listener that never fires, which here is exactly the bug it is meant to
 * close. The detail carries the path; the listener owns what to do with it.
 *
 * 🎭 Only a delete FROM DISK raises it. "Forget it from memory" leaves the file
 * where it is, and dropping its tab would read as the app closing a document
 * it had no business closing.
 */
export const NOTE_DELETED_EVENT = 'mnemo:note-deleted';

/** Raises {@link NOTE_DELETED_EVENT} for a file or folder that is now gone. */
function announceDeleted(path: string): void {
  window.dispatchEvent(new CustomEvent(NOTE_DELETED_EVENT, { detail: { path } }));
}

/** What the operations read from the hook's props, picked per operation. */
type Ops = UseNotesOperationsProps;
type DeleteNoteOps = Pick<Ops, 'notesDir' | 'subFolderFiles' | 'refreshDir' | 'showConfirm' | 't' | 'notify' | 'setFileContents'>;
type RenameOps = Pick<Ops, 'notesDir' | 'subFolderFiles' | 'refreshDir' | 'setFileContents' | 'setExpandedFolders' | 'setSubFolderFiles' | 't' | 'notify'>;
type DeleteFolderOps = Pick<Ops, 'notesDir' | 'subFolderFiles' | 'refreshDir' | 'showConfirm' | 't' | 'notify' | 'setFileContents' | 'setExpandedFolders' | 'setSubFolderFiles'>;
type ImportOps = Pick<Ops, 'notesDir' | 'subFolderFiles' | 'refreshDir' | 'setLoading' | 'setFileContents' | 't' | 'notify'>;

/**
 * Asks whether to delete, and how: the app's dialog when there is one (its
 * answer may carry « from disk » or not), the browser's confirm otherwise.
 */
async function askToDelete(
  ops: Pick<Ops, 'showConfirm' | 't'>,
  titleKey: string,
  confirmKey: string,
  name: string,
): Promise<{ confirmed: boolean; deleteFromDisk: boolean }> {
  const { showConfirm, t } = ops;
  let confirmed = false;
  let deleteFromDisk = false;
  if (showConfirm) {
    const res = await showConfirm(t(titleKey), t(confirmKey), true, name);
    if (typeof res === 'object') {
      confirmed = res.confirmed;
      deleteFromDisk = res.deleteFromDisk;
    } else {
      confirmed = res;
      deleteFromDisk = true;
    }
  } else {
    confirmed = window.confirm(t(confirmKey));
    deleteFromDisk = true;
  }
  return { confirmed, deleteFromDisk };
}

/** Re-reads the root, then every open sub-folder. */
async function refreshAll(refreshDir: Ops['refreshDir'], notesDir: string, subFolderFiles: Ops['subFolderFiles']): Promise<void> {
  await refreshDir(notesDir);
  for (const subPath of Object.keys(subFolderFiles)) {
    await refreshDir(subPath, true);
  }
}

/** Deletes a note from disk, or only forgets it from memory, as the person chose. */
async function deleteNoteFlow(ops: DeleteNoteOps, filePath: string): Promise<boolean> {
  const { notesDir, subFolderFiles, refreshDir, t, notify, setFileContents } = ops;
  const fileName = filePath.split('/').pop() || '';
  const { confirmed, deleteFromDisk } = await askToDelete(ops, 'notes.deleteNote', 'notes.deleteNoteConfirm', fileName);
  if (!confirmed) return false;

  try {
    let success = false;
    if (deleteFromDisk) {
      const res = await window.mnemo.dialog.deleteFile(filePath);
      success = res.success;
      if (!success) {
        notify('error', t('notes.errorDeletingNote').replace('{error}', res.error || ''));
      }
    } else {
      await deindexNoteOnly(filePath, notesDir);
      success = true;
    }

    if (success) {
      // Before anything else re-renders: an editor still holding this file
      // must let go of it, or its next autosave writes it back.
      if (deleteFromDisk) announceDeleted(filePath);
      setFileContents(prev => {
        const next = { ...prev };
        delete next[filePath];
        return next;
      });
      const parentPath = filePath.substring(0, filePath.lastIndexOf('/'));
      cleanupMetadataAfterDelete(filePath, fileName, parentPath);

      if (notesDir) await refreshAll(refreshDir, notesDir, subFolderFiles);
      return true;
    }
  } catch (err) {
    console.error('[NotesApp] Deletion error:', err);
  }
  return false;
}

/** The renamed entry takes the old one's place in its folder's saved order. */
function renameInSavedOrder(parentPath: string, oldName: string, newLeaf: string): void {
  const savedOrderJson = localStorage.getItem(`mnemo:notes_order:${parentPath}`);
  if (!savedOrderJson) return;
  try {
    const order: string[] = JSON.parse(savedOrderJson);
    const oldIndex = order.indexOf(oldName);
    if (oldIndex !== -1) {
      order[oldIndex] = newLeaf;
      localStorage.setItem(`mnemo:notes_order:${parentPath}`, JSON.stringify(order));
    }
  } catch (err) {
    // The order is a convenience; the rename itself has happened.
    console.warn('[NotesApp] Saved order unreadable, left as is:', parentPath, err);
  }
}

/** Re-reads the root and every open sub-folder, under its new name when it moved. */
async function refreshAfterRename(ops: RenameOps, file: NoteFile, newPath: string, notesDir: string): Promise<void> {
  const { subFolderFiles, refreshDir } = ops;
  await refreshDir(notesDir);
  for (const subPath of Object.keys(subFolderFiles)) {
    if (file.isDirectory && (subPath === file.path || subPath.startsWith(file.path + '/'))) {
      const relativePart = subPath.substring(file.path.length);
      await refreshDir(newPath + relativePart, true);
    } else {
      await refreshDir(subPath, true);
    }
  }
}

/** Renames a note or a folder; null when nothing was renamed. */
async function renameFlow(
  ops: RenameOps,
  file: NoteFile,
  newName: string,
): Promise<{ oldPath: string; newPath: string; isDir: boolean } | null> {
  const { notesDir, setFileContents, setExpandedFolders, setSubFolderFiles, t, notify } = ops;
  const cleanName = newName.trim();
  if (!cleanName) return null;

  // Only a TRAILING `.md` is the extension the tree hides; whatever else a
  // file is called stays. `replace('.md', '')` took the first occurrence
  // ("a.md.bak.md" read as "a.bak.md"), and every rename appended `.md`, so
  // a `readme.txt` renamed in the tree came out as `readme.txt.md`.
  const hidesMd = !file.isDirectory && /\.md$/i.test(file.name);
  const currentName = hidesMd ? file.name.replace(/\.md$/i, '') : file.name;
  if (cleanName === currentName) return null;

  const parentPath = file.path.substring(0, file.path.lastIndexOf('/'));
  const newLeaf = hidesMd ? `${cleanName}.md` : cleanName;
  const newPath = `${parentPath}/${newLeaf}`;

  try {
    const res = await window.mnemo.dialog.rename(file.path, newPath);
    if (res.success) {
      renameInSavedOrder(parentPath, file.name, newLeaf);

      if (file.isDirectory) {
        updateDirectoryRenameStates(file, newPath, setExpandedFolders, setSubFolderFiles, setFileContents);
      } else {
        updateFileRenameStates(file, newPath, setFileContents);
      }

      if (notesDir) await refreshAfterRename(ops, file, newPath, notesDir);
      return { oldPath: file.path, newPath, isDir: file.isDirectory };
    } else {
      notify('error', t('notes.renameFailed', { error: res.error ?? '' }));
    }
  } catch (err) {
    console.error('[NotesApp] Rename error:', err);
  }
  return null;
}

/** Whether `path` is the folder or lies inside it. */
function inFolder(path: string, folderPath: string): boolean {
  return path === folderPath || path.startsWith(folderPath + '/');
}

/** The tree forgets every expanded flag, listing and content under a deleted folder. */
function forgetFolderState(ops: DeleteFolderOps, folderPath: string): void {
  const { setExpandedFolders, setSubFolderFiles, setFileContents } = ops;
  setExpandedFolders(prev => {
    const copy = new Set(prev);
    for (const path of copy) {
      if (inFolder(path, folderPath)) {
        copy.delete(path);
      }
    }
    return copy;
  });

  setSubFolderFiles(prev => {
    const copy = { ...prev };
    for (const path of Object.keys(copy)) {
      if (inFolder(path, folderPath)) {
        delete copy[path];
      }
    }
    return copy;
  });

  setFileContents(prev => {
    const next = { ...prev };
    for (const path of Object.keys(next)) {
      if (inFolder(path, folderPath)) {
        delete next[path];
      }
    }
    return next;
  });
}

/** Deletes a folder from disk, or only forgets it from memory, as the person chose. */
async function deleteFolderFlow(ops: DeleteFolderOps, folderPath: string): Promise<boolean> {
  const { notesDir, subFolderFiles, refreshDir, t, notify } = ops;
  const folderName = folderPath.split('/').pop() || '';
  const { confirmed, deleteFromDisk } = await askToDelete(ops, 'notes.deleteFolder', 'notes.deleteFolderConfirm', folderName);
  if (!confirmed) return false;

  try {
    let success = false;
    if (deleteFromDisk) {
      const res = await window.mnemo.dialog.deleteDirectory(folderPath);
      success = res.success;
      if (!success) {
        notify('error', t('notes.errorDeletingFolder').replace('{error}', res.error || ''));
      }
    } else {
      await deindexFolderOnly(folderPath, notesDir);
      success = true;
    }

    if (success) {
      // Same reason as a single note, one level up: every editor inside this
      // folder has to let go before its autosave recreates the folder.
      if (deleteFromDisk) announceDeleted(folderPath);
      const parentPath = folderPath.substring(0, folderPath.lastIndexOf('/'));
      cleanupMetadataAfterDeleteFolder(folderPath, folderName, parentPath);
      forgetFolderState(ops, folderPath);

      if (notesDir) {
        await refreshDir(notesDir);
        for (const subPath of Object.keys(subFolderFiles)) {
          if (subPath !== folderPath && !subPath.startsWith(folderPath + '/')) {
            await refreshDir(subPath, true);
          }
        }
      }
      return true;
    }
  } catch (err) {
    console.error('[NotesApp] Folder deletion error:', err);
  }
  return false;
}

/** Imports a folder of notes into the workspace (see `handleImportFolder`). */
async function importFolderFlow(ops: ImportOps): Promise<void> {
  const { notesDir, subFolderFiles, refreshDir, setLoading, setFileContents, t, notify } = ops;
  if (!notesDir) return;
  try {
    let sourceFolder = await window.mnemo.dialog.selectFolder();
    if (!sourceFolder) return;
    sourceFolder = sourceFolder.replace(/\\/g, '/');

    setLoading(true);
    let filesImported = 0;
    let foldersCreated = 0;
    /** Extension → how many files of it were left where they are. */
    const skipped = new Map<string, number>();

    const copyRecursive = async (srcDir: string, destDir: string) => {
      const res = await window.mnemo.dialog.readDir(srcDir);
      if (!res.success || !res.files) return;

      for (const item of res.files) {
        const relativePath = item.path.substring(srcDir.length);
        const targetPath = `${destDir}${relativePath}`;

        if (item.isDirectory) {
          // Same prune as the tree: a notes folder that happens to contain a
          // repo must not drag node_modules' READMEs into the workspace.
          if (SKIPPED_DIRS.has(item.name.toLowerCase())) continue;
          const mkdirRes = await window.mnemo.dialog.mkdir(targetPath);
          if (mkdirRes.success) foldersCreated++;
          await copyRecursive(item.path, targetPath);
          continue;
        }

        const verdict = classifyImport(item.name);
        if (verdict.kind === 'skip') {
          skipped.set(verdict.ext, (skipped.get(verdict.ext) ?? 0) + 1);
          continue;
        }

        const fileRes = await window.mnemo.dialog.readFile(item.path);
        if (!fileRes.success || fileRes.content === undefined) {
          // A note we MEANT to take and could not read is still a note the
          // user does not have — it belongs in the same honest tally.
          console.error(`[NotesApp] Import could not read ${item.path}:`, fileRes.error);
          skipped.set('unreadable', (skipped.get('unreadable') ?? 0) + 1);
          continue;
        }
        const raw = fileRes.content as string;
        const written = verdict.kind === 'wrap'
          ? { path: `${destDir}${relativePath.slice(0, relativePath.length - item.name.length)}${verdict.targetName}`,
              content: wrapAsNote(item.name, verdict.language, raw) }
          : { path: targetPath, content: raw };

        const writeRes = await window.mnemo.dialog.writeFile(written.path, written.content);
        if (writeRes.success) {
          filesImported++;
          setFileContents(prev => ({ ...prev, [written.path]: written.content }));
        }
      }
    };

    await copyRecursive(sourceFolder, notesDir);

    await refreshAll(refreshDir, notesDir, subFolderFiles);

    const skippedTotal = [...skipped.values()].reduce((a, b) => a + b, 0);
    const summary = t('notes.importComplete', { files: filesImported, folders: foldersCreated });
    // Never a silent drop: the formats left behind are named, so "0 imported"
    // can be read as "wrong folder" or "nothing I can read", never as a bug.
    const left = skippedTotal > 0
      ? '\n' + t('notes.importSkipped', {
          count: skippedTotal,
          formats: [...skipped.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([ext]) => `.${ext}`).join(', '),
        })
      : '';
    notify('info', summary + left);
  } catch (err) {
    console.error('[NotesApp] Import folder error:', err);
    notify('error', t('notes.importError', { error: String(err) }));
  } finally {
    setLoading(false);
  }
}

/**
 * Custom React hook exposing file system operations for the Notes Explorer.
 */
export function useNotesOperations({
  notesDir,
  subFolderFiles,
  setFileContents,
  setExpandedFolders,
  setSubFolderFiles,
  setLoading,
  refreshDir,
  showConfirm,
  t,
  notify,
}: UseNotesOperationsProps) {

  const deleteNote = useCallback(
    (filePath: string): Promise<boolean> => deleteNoteFlow({ notesDir, subFolderFiles, refreshDir, showConfirm, t, notify, setFileContents }, filePath),
    [notesDir, subFolderFiles, refreshDir, showConfirm, t, notify, setFileContents],
  );

  const handleRenameConfirm = useCallback(
    (file: NoteFile, newName: string): Promise<{ oldPath: string; newPath: string; isDir: boolean } | null> =>
      renameFlow({ notesDir, subFolderFiles, refreshDir, setFileContents, setExpandedFolders, setSubFolderFiles, t, notify }, file, newName),
    [notesDir, subFolderFiles, refreshDir, setFileContents, setExpandedFolders, setSubFolderFiles, t, notify],
  );

  const handleDeleteFolder = useCallback(
    (folderPath: string): Promise<boolean> =>
      deleteFolderFlow({ notesDir, subFolderFiles, refreshDir, showConfirm, t, notify, setFileContents, setExpandedFolders, setSubFolderFiles }, folderPath),
    [notesDir, subFolderFiles, refreshDir, showConfirm, t, notify, setFileContents, setExpandedFolders, setSubFolderFiles],
  );

  /**
   * Imports a folder of notes into the workspace.
   *
   * It used to be "Import Obsidian Vault", and it took `.md` and `.txt` — every
   * other file was dropped without a word, so importing a folder of exported
   * JSON notes reported "Import completed!" and produced an empty tree. Now it
   * takes every note format it can read, wraps the ones the tree cannot show
   * under their own extension (see classifyImport), and the summary NAMES what
   * it left behind instead of implying there was nothing.
   */
  const handleImportFolder = useCallback(
    () => importFolderFlow({ notesDir, subFolderFiles, refreshDir, setLoading, setFileContents, t, notify }),
    [notesDir, subFolderFiles, refreshDir, setLoading, setFileContents, t, notify],
  );

  return {
    deleteNote,
    handleRenameConfirm,
    handleDeleteFolder,
    handleImportFolder,
  };
}
