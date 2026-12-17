// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useState, useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { NoteFile, NOTE_TEMPLATES } from './NotesAppTypes';
import { buildNoteFrontmatter, getSortedFiles, readStoredList, SKIPPED_DIRS } from './NotesAppUtils';
import { useI18n } from '../../../i18n/useI18n';
import { useNotesOperations } from './useNotesOperations';

/**
 * Deep-crawl budget.
 *
 * The crawl used to run on `<vaultRoot>/notes` only — a folder the user writes
 * by hand, so its size was its own limit. It now also runs on LINKED folders,
 * which are any directory on disk (a monorepo, a Dropbox root, a home folder).
 * Unbounded there, one link could walk tens of thousands of directories and read
 * every markdown file in them, on the renderer's IPC channel.
 *
 * So it stops, and when it stops it SAYS so (`crawlTruncated`): a tree that is
 * quietly missing half its files is worse than one that admits where it stopped.
 */
const CRAWL_MAX_DIRS = 600;
/** Files whose content is preloaded (for search + previews); listing is not capped by this. */
const CRAWL_MAX_CONTENT_FILES = 1500;

/** Note reads in flight at once — enough to overlap the IPC, not enough to flood it. */
const CONTENT_CONCURRENCY = 8;

/**
 * How long DocWatch events are gathered before the tree re-lists what changed.
 *
 * Exported because the sidebar coalesces its LINKED-ROOT listener on the same
 * rail: two windows onto the same wave, gathering it for two different lengths
 * of time, is the kind of thing that only shows up as "the tree updates twice".
 */
export const DOCWATCH_COALESCE_MS = 400;

/**
 * Interface representing the state and methods returned by useNotesExplorer.
 */
export interface UseNotesExplorerResult {
  rootPath: string | null;
  notesDir: string | null;
  files: NoteFile[];
  expandedFolders: Set<string>;
  subFolderFiles: Record<string, NoteFile[]>;
  fileContents: Record<string, string>;
  setFileContents: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  loading: boolean;
  /** Last top-level listing failure (readDir error) — null when the tree is healthy. */
  lastError: string | null;
  /** Entries in the deindex list currently hiding files/folders from the tree. */
  deindexedCount: number;
  /** Clears the deindex list and re-scans, so hidden files reappear. */
  restoreDeindexed: () => void;
  refreshDir: (path: string, isSubFolder?: boolean) => Promise<void>;
  /**
   * Lists a folder AND everything under it into the tree (bounded), so one
   * declared folder surfaces every markdown file beneath it — no need to link
   * each sub-folder, which is what used to create duplicate declarations.
   */
  crawlFolderDeep: (rootPath: string) => Promise<void>;
  /** Folders whose crawl hit the budget — their tree is incomplete, and says so. */
  crawlTruncated: string[];
  toggleFolder: (folderPath: string) => Promise<void>;
  /** Expands every ancestor folder of a note so its row can be shown. */
  revealPath: (filePath: string) => void;
  createNewNote: (parentFolder?: string, templateIndex?: number) => Promise<string | null>;
  createNewFolder: (parentFolder?: string) => Promise<void>;
  deleteNote: (filePath: string) => Promise<boolean>;
  handleRenameConfirm: (file: NoteFile, newName: string) => Promise<{ oldPath: string; newPath: string; isDir: boolean } | null>;
  handleDeleteFolder: (folderPath: string) => Promise<boolean>;
  handleImportFolder: () => Promise<void>;
}

/**
 * The setters and the mounted flag every explorer step writes through. All of
 * them keep their identity for the life of the hook, so the kit is made once
 * and the callbacks built on it keep theirs.
 */
interface ExplorerKit {
  setRootPath: Dispatch<SetStateAction<string | null>>;
  setNotesDir: Dispatch<SetStateAction<string | null>>;
  setFiles: Dispatch<SetStateAction<NoteFile[]>>;
  setExpandedFolders: Dispatch<SetStateAction<Set<string>>>;
  setSubFolderFiles: Dispatch<SetStateAction<Record<string, NoteFile[]>>>;
  setFileContents: Dispatch<SetStateAction<Record<string, string>>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setLastError: Dispatch<SetStateAction<string | null>>;
  setDeindexedCount: Dispatch<SetStateAction<number>>;
  setCrawlTruncated: Dispatch<SetStateAction<string[]>>;
  isMountedRef: { current: boolean };
}

type ListDir = (path: string, deindexed: string[]) => Promise<NoteFile[] | null>;
type ReadBatch = (paths: string[]) => Promise<Record<string, string>>;
type RefreshDir = (path: string, isSubFolder?: boolean) => Promise<void>;

/** One markdown file's content, or null when it could not be read. */
async function readMarkdown(path: string): Promise<string | null> {
  try {
    const res = await window.mnemo.dialog.readFile(path);
    if (res.success && res.content !== undefined) return res.content as string;
  } catch (err) {
    console.error(`[NotesApp] Error loading content for ${path}:`, err);
  }
  return null;
}

/** The deindex list, as the tree filter reads it (paths hidden by the user). */
function readDeindexed(): string[] {
  return readStoredList('mnemo:notes_deindexed_files');
}

/** Reads many notes, a few at a time (see `readMarkdownBatch`). */
async function readMarkdownInBatches(kit: ExplorerKit, paths: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (let i = 0; i < paths.length; i += CONTENT_CONCURRENCY) {
    const slice = paths.slice(i, i + CONTENT_CONCURRENCY);
    const read = await Promise.all(slice.map(async p => [p, await readMarkdown(p)] as const));
    for (const [p, content] of read) if (content !== null) out[p] = content;
    if (!kit.isMountedRef.current) break;   // the widget closed mid-read
  }
  return out;
}

/** Preloads the contents of the markdown files of one listing. */
async function loadContents(kit: ExplorerKit, readMarkdownBatch: ReadBatch, fileList: NoteFile[]): Promise<void> {
  const mdFiles = fileList.filter(f => !f.isDirectory && f.name.endsWith('.md'));
  if (mdFiles.length === 0) return;

  const newContents = await readMarkdownBatch(mdFiles.map(f => f.path));

  if (kit.isMountedRef.current && Object.keys(newContents).length > 0) {
    kit.setFileContents(prev => ({ ...prev, ...newContents }));
  }
}

/** One directory listing, filtered the way the tree displays it. */
async function listDirFiltered(path: string, deindexed: string[]): Promise<NoteFile[] | null> {
  const res = await window.mnemo.dialog.readDir(path);
  if (!res.success || !res.files) {
    if (!res.success) console.error(`[NotesApp] readDir failed for ${path}:`, res.error);
    return null;
  }
  const filtered = res.files.filter(f => {
    if (deindexed.some(dp => f.path === dp || f.path.startsWith(dp + '/'))) return false;
    return f.isDirectory ? !SKIPPED_DIRS.has(f.name) : !f.name.endsWith('.json');
  });
  return getSortedFiles(path, filtered);
}

/** What a deep crawl has gathered so far. */
interface CrawlAcc {
  nextFolders: Record<string, NoteFile[]>;
  visited: Set<string>;
  /** Contents are read AFTER the walk, in batches — see readMarkdownBatch. */
  toRead: string[];
  dirsVisited: number;
  truncated: boolean;
}

/** Queues the markdown files of a listing for reading, within the content budget. */
function queueReads(acc: CrawlAcc, list: NoteFile[]): void {
  for (const f of list.filter(x => !x.isDirectory && x.name.endsWith('.md'))) {
    if (acc.toRead.length >= CRAWL_MAX_CONTENT_FILES) { acc.truncated = true; break; }
    acc.toRead.push(f.path);
  }
}

/** Walks the tree level by level from `start`; false when the widget closed mid-walk. */
async function walkLevels(kit: ExplorerKit, listDir: ListDir, deindexed: string[], start: NoteFile[], acc: CrawlAcc): Promise<boolean> {
  let frontier = start;
  while (frontier.length > 0) {
    const level = frontier;
    frontier = [];
    for (const dir of level) {
      // The widget closed mid-walk: the listings left are owed to nobody.
      // Without this the walk went on to its budget — up to 600 readDir
      // round trips for a tree no one would see — since the unmount check
      // only came AFTER it.
      if (!kit.isMountedRef.current) return false;
      if (acc.visited.has(dir.path)) continue;
      acc.visited.add(dir.path);
      if (acc.dirsVisited >= CRAWL_MAX_DIRS) { acc.truncated = true; break; }
      acc.dirsVisited++;

      const children = await listDir(dir.path, deindexed);
      if (!children) continue;
      acc.nextFolders[dir.path] = children;
      frontier.push(...children.filter(f => f.isDirectory));
      queueReads(acc, children);
    }
    if (acc.dirsVisited >= CRAWL_MAX_DIRS) { acc.truncated = true; break; }
  }
  return true;
}

/** Walks a folder and everything under it into the tree (see `crawlFolderDeep`). */
async function crawlDeep(
  kit: ExplorerKit,
  io: { listDir: ListDir; readMarkdownBatch: ReadBatch },
  rootPath: string,
  seed?: NoteFile[],
): Promise<void> {
  const deindexed = readDeindexed();
  const acc: CrawlAcc = { nextFolders: {}, visited: new Set<string>(), toRead: [], dirsVisited: 0, truncated: false };

  let frontier: NoteFile[];
  if (seed) {
    frontier = seed.filter(f => f.isDirectory);
  } else {
    const own = await io.listDir(rootPath, deindexed);
    if (!own) return;
    acc.nextFolders[rootPath] = own;
    frontier = own.filter(f => f.isDirectory);
    queueReads(acc, own);
  }

  if (!(await walkLevels(kit, io.listDir, deindexed, frontier, acc))) return;

  if (!kit.isMountedRef.current) return;
  // The listing lands first: the tree can be walked while the contents (which
  // only the search and the colour filter need) are still coming in.
  kit.setSubFolderFiles(prev => ({ ...prev, ...acc.nextFolders }));
  const nextContents = await io.readMarkdownBatch(acc.toRead);
  if (!kit.isMountedRef.current) return;
  if (Object.keys(nextContents).length > 0) {
    kit.setFileContents(prev => ({ ...prev, ...nextContents }));
  }
  const truncated = acc.truncated;
  kit.setCrawlTruncated(prev => {
    const without = prev.filter(p => p !== rootPath);
    return truncated ? [...without, rootPath] : without;
  });
}

/** Re-lists one folder: the root's listing, or an open sub-folder's. */
async function refreshListing(
  kit: ExplorerKit,
  io: { listDir: ListDir; loadFilesContents: (fileList: NoteFile[]) => Promise<void>; crawlFolderDeep: (rootPath: string, seed?: NoteFile[]) => Promise<void> },
  path: string,
  isSubFolder: boolean,
): Promise<void> {
  try {
    const deindexed = readDeindexed();
    kit.setDeindexedCount(deindexed.length);
    const sortedFiles = await io.listDir(path, deindexed);
    if (!sortedFiles) {
      // A failed listing used to be swallowed here (no else branch), which made
      // the refresh button look dead — surface it so the sidebar can show it.
      if (!isSubFolder) kit.setLastError(`readDir failed: ${path}`);
      return;
    }
    if (!isSubFolder) kit.setLastError(null);

    if (isSubFolder) {
      kit.setSubFolderFiles(prev => ({ ...prev, [path]: sortedFiles }));
      io.loadFilesContents(sortedFiles);
      return;
    }

    kit.setFiles(sortedFiles);
    io.loadFilesContents(sortedFiles);
    // Crawl sub-folders shortly after (kept off the critical path so the tree
    // paints fast and mount isn't blocked), but quickly — 250ms, not 3s — so a
    // refresh surfaces newly-added nested files almost immediately.
    setTimeout(() => { void io.crawlFolderDeep(path, sortedFiles); }, 250);
  } catch (err) {
    console.error(`[NotesApp] Failed to read dir ${path}:`, err);
    if (!isSubFolder) kit.setLastError(err instanceof Error ? err.message : String(err));
  }
}

/** Finds the notes folder from the vault's config, makes sure it exists, lists it. */
async function initFromVault(kit: ExplorerKit, refreshDir: RefreshDir): Promise<void> {
  try {
    kit.setLoading(true);
    const cfg = await window.mnemo.vault.getConfig();
    if (cfg?.rootPath) {
      kit.setRootPath(cfg.rootPath);
      const normalizedRoot = cfg.rootPath.replace(/\\/g, '/');
      const targetNotesDir = `${normalizedRoot}/notes`;
      kit.setNotesDir(targetNotesDir);

      await window.mnemo.dialog.mkdir(targetNotesDir);
      await refreshDir(targetNotesDir);
    }
  } catch (err) {
    console.error('[NotesApp] Initialization error:', err);
  } finally {
    kit.setLoading(false);
  }
}

/**
 * Re-lists the folders DocWatch touched under the notes folder, gathered over
 * DOCWATCH_COALESCE_MS; returns the cleanup, nothing when there is no folder.
 */
function watchNotesDir(notesDir: string | null, refreshDir: RefreshDir): (() => void) | undefined {
  if (!notesDir) return;
  const normalizedNotesDir = notesDir.replace(/\\/g, '/');
  const pending = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = () => {
    timer = null;
    const dirs = [...pending];
    pending.clear();
    for (const dir of dirs) void refreshDir(dir, dir !== normalizedNotesDir);
  };

  try {
    const stop = window.mnemo.docwatch.onEvent((evt: { filePath?: string }) => {
      if (!evt.filePath) return;
      const normalizedPath = evt.filePath.replace(/\\/g, '/');
      if (!normalizedPath.startsWith(normalizedNotesDir)) return;
      const lastSlash = normalizedPath.lastIndexOf('/');
      if (lastSlash <= 0) return;
      pending.add(normalizedPath.substring(0, lastSlash));
      if (!timer) timer = setTimeout(flush, DOCWATCH_COALESCE_MS);
    });
    return () => {
      stop?.();
      if (timer) clearTimeout(timer);
    };
  } catch (err) {
    console.warn('[NotesExplorer] Failed to setup DocWatch listener:', err);
    return;
  }
}

/** Expands every ancestor folder of a note (see `revealPath`). */
function revealAncestors(kit: ExplorerKit, notesDir: string | null, refreshDir: RefreshDir, filePath: string): void {
  if (!filePath) return;
  const norm = filePath.replace(/\\/g, '/');
  const stopAt = (notesDir ?? '').replace(/\\/g, '/');
  const ancestors: string[] = [];
  let dir = norm.slice(0, norm.lastIndexOf('/'));
  for (let depth = 0; depth < 12 && dir && dir !== stopAt && dir.includes('/'); depth++) {
    ancestors.push(dir);
    dir = dir.slice(0, dir.lastIndexOf('/'));
  }
  if (ancestors.length === 0) return;
  kit.setExpandedFolders(prev => {
    const missing = ancestors.filter(a => !prev.has(a));
    if (missing.length === 0) return prev;
    const next = new Set(prev);
    for (const a of missing) {
      next.add(a);
      refreshDir(a, true);
    }
    return next;
  });
}

/** Adds a new entry at the end of its folder's saved order, once. */
function appendToSavedOrder(baseDir: string, name: string): void {
  const order = readStoredList(`mnemo:notes_order:${baseDir}`);
  if (!order.includes(name)) {
    order.push(name);
    localStorage.setItem(`mnemo:notes_order:${baseDir}`, JSON.stringify(order));
  }
}

type T = (key: string, params?: Record<string, string | number>) => string;

/** Writes a new note from a template, lists it and opens it; its path, or null. */
async function createNote(
  ctx: { notesDir: string | null; refreshDir: RefreshDir; openNote: (filePath: string) => void; setFileContents: ExplorerKit['setFileContents']; t: T },
  parentFolder: string | undefined,
  templateIndex: number,
): Promise<string | null> {
  const { notesDir, refreshDir, openNote, setFileContents, t } = ctx;
  const baseDir = parentFolder || notesDir;
  if (!baseDir) return null;

  try {
    const template = NOTE_TEMPLATES[templateIndex] ?? NOTE_TEMPLATES[0];
    if (!template) return null;
    // The name is the file's name too — localised, like the title it becomes.
    const tempTitle = `${t('notes.untitledNote')} ${Date.now().toString().slice(-4)}`;
    const filePath = `${baseDir}/${tempTitle}.md`.replace(/\\/g, '/');

    const templateContent = template.content.replace('{{DATE}}', new Date().toLocaleDateString());
    const initialContent = `${buildNoteFrontmatter(tempTitle, template.spine, template.tags)}
# ${tempTitle}
${templateContent}
`;

    const res = await window.mnemo.dialog.writeFile(filePath, initialContent);
    if (res.success) {
      setFileContents(prev => ({ ...prev, [filePath]: initialContent }));
      appendToSavedOrder(baseDir, `${tempTitle}.md`);

      if (parentFolder) {
        await refreshDir(parentFolder, true);
      } else {
        await refreshDir(baseDir);
      }
      openNote(filePath);
      return filePath;
    }
  } catch (err) {
    console.error('[NotesApp] Failed to create note:', err);
  }
  return null;
}

/** Makes a new folder and lists it, its parent expanded. */
async function createFolder(
  kit: ExplorerKit,
  ctx: { notesDir: string | null; refreshDir: RefreshDir; t: T },
  parentFolder: string | undefined,
): Promise<void> {
  const { notesDir, refreshDir, t } = ctx;
  const baseDir = parentFolder || notesDir;
  if (!baseDir) return;

  try {
    const folderName = `${t('notes.newFolder')} ${Date.now().toString().slice(-4)}`;
    const folderPath = `${baseDir}/${folderName}`.replace(/\\/g, '/');

    const res = await window.mnemo.dialog.mkdir(folderPath);
    if (res.success) {
      appendToSavedOrder(baseDir, folderName);

      if (parentFolder) {
        await refreshDir(parentFolder, true);
        kit.setExpandedFolders(prev => {
          const next = new Set(prev);
          next.add(parentFolder);
          return next;
        });
      } else {
        await refreshDir(baseDir);
      }
    }
  } catch (err) {
    console.error('[NotesApp] Failed to create folder:', err);
  }
}

/**
 * Custom React hook managing the notes workspace directory traversal and operations.
 * 
 * @param openNote - Callback to open a note in a tab
 * @param showConfirm - Optional callback to request confirmation before delete operations
 * @returns State and operations for the file explorer tree
 */
export function useNotesExplorer(
  openNote: (filePath: string) => void,
  /** Required on purpose: a default no-op would put the silence back. */
  notify: (kind: 'error' | 'info', message: string) => void,
  showConfirm?: (
    title: string,
    description: string,
    isDeleteConfirmation?: boolean,
    itemName?: string
  ) => Promise<{ confirmed: boolean; deleteFromDisk: boolean } | boolean>
): UseNotesExplorerResult {
  const { t } = useI18n();
  const [rootPath, setRootPath] = useState<string | null>(null);
  const [notesDir, setNotesDir] = useState<string | null>(null);
  const [files, setFiles] = useState<NoteFile[]>([]);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [subFolderFiles, setSubFolderFiles] = useState<Record<string, NoteFile[]>>({});
  const [fileContents, setFileContents] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [lastError, setLastError] = useState<string | null>(null);
  const [deindexedCount, setDeindexedCount] = useState(0);
  const [crawlTruncated, setCrawlTruncated] = useState<string[]>([]);

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const [kit] = useState<ExplorerKit>(() => ({
    setRootPath, setNotesDir, setFiles, setExpandedFolders, setSubFolderFiles, setFileContents,
    setLoading, setLastError, setDeindexedCount, setCrawlTruncated, isMountedRef,
  }));

  /**
   * Reads many notes, a few at a time.
   *
   * One `await` per file meant one IPC round trip per file, strictly in a row:
   * a thousand notes was a thousand serialised hops before the tree could be
   * searched. Small batches keep the channel busy without flooding it — the
   * point is to overlap the waiting, not to fire a thousand reads at once.
   *
   * @param paths - Files to read
   * @returns path → content, missing entries for what could not be read
   */
  const readMarkdownBatch = useCallback((paths: string[]): Promise<Record<string, string>> => readMarkdownInBatches(kit, paths), [kit]);

  const loadFilesContents = useCallback((fileList: NoteFile[]) => loadContents(kit, readMarkdownBatch, fileList), [kit, readMarkdownBatch]);

  /** One directory listing, filtered the way the tree displays it. */
  const listDir = useCallback((path: string, deindexed: string[]): Promise<NoteFile[] | null> => listDirFiltered(path, deindexed), []);

  /**
   * Walks a folder and everything under it into `subFolderFiles`, preloading
   * markdown contents for search and previews.
   *
   * Breadth-first on purpose: when the budget runs out, what is missing is the
   * DEEPEST part of the tree rather than a random branch, and the shallow files
   * — the ones a person actually looks for — are all there.
   *
   * @param rootPath - Folder to walk (its own listing included)
   * @param seed - Already-listed children of rootPath, to avoid re-reading it
   */
  const crawlFolderDeep = useCallback(
    (rootPath: string, seed?: NoteFile[]) => crawlDeep(kit, { listDir, readMarkdownBatch }, rootPath, seed),
    [kit, listDir, readMarkdownBatch],
  );

  const refreshDir = useCallback(
    (path: string, isSubFolder = false) => refreshListing(kit, { listDir, loadFilesContents, crawlFolderDeep }, path, isSubFolder),
    [kit, listDir, loadFilesContents, crawlFolderDeep],
  );

  /** Un-hides everything the deindex list was filtering out of the tree. */
  const restoreDeindexed = useCallback(() => {
    localStorage.removeItem('mnemo:notes_deindexed_files');
    setDeindexedCount(0);
    if (notesDir) refreshDir(notesDir);
  }, [notesDir, refreshDir]);

  const initNotes = useCallback(() => initFromVault(kit, refreshDir), [kit, refreshDir]);

  useEffect(() => {
    initNotes();
  }, [initNotes]);

  // Subscribe to DocWatch events for real-time filesystem synchronization.
  //
  // Coalesced on purpose: DocWatch does not send one event, it sends WAVES —
  // an ingest of a few hundred files fired a full re-listing (plus a content
  // read per note) for every single one of them, nearly all landing on the same
  // handful of directories. The touched directories are gathered and re-listed
  // once per window instead.
  useEffect(() => watchNotesDir(notesDir, refreshDir), [notesDir, refreshDir]);

  // Subscribe to metadata change events (pinned, favorite, color updates)
  useEffect(() => {
    const handleMetaChange = () => {
      if (notesDir) {
        refreshDir(notesDir);
        for (const subPath of Object.keys(subFolderFiles)) {
          refreshDir(subPath, true);
        }
      }
    };
    window.addEventListener('mnemo-notes-meta-change', handleMetaChange);
    return () => {
      window.removeEventListener('mnemo-notes-meta-change', handleMetaChange);
    };
  }, [notesDir, subFolderFiles, refreshDir]);

  const toggleFolder = useCallback(async (folderPath: string) => {
    setExpandedFolders(prev => {
      const next = new Set(prev);
      if (next.has(folderPath)) {
        next.delete(folderPath);
      } else {
        next.add(folderPath);
        refreshDir(folderPath, true);
      }
      return next;
    });
  }, [refreshDir]);

  /**
   * [FOLLOW-ACTIVE] Expands every ancestor folder of a note so the tree can
   * show its row, loading the lazy sub-listings on the way. Only tree STATE —
   * scrolling the row into view is the caller's job (it owns the DOM). Walks
   * at most 12 levels and never past the notes root; ancestors above a linked
   * root that are not in the tree are harmless extra keys.
   */
  const revealPath = useCallback(
    (filePath: string) => { revealAncestors(kit, notesDir, refreshDir, filePath); },
    [kit, notesDir, refreshDir],
  );

  const createNewNote = useCallback(
    (parentFolder?: string, templateIndex = 0): Promise<string | null> =>
      createNote({ notesDir, refreshDir, openNote, setFileContents, t }, parentFolder, templateIndex),
    [notesDir, refreshDir, openNote, setFileContents, t],
  );

  const createNewFolder = useCallback(
    (parentFolder?: string) => createFolder(kit, { notesDir, refreshDir, t }, parentFolder),
    [kit, notesDir, refreshDir, t],
  );

  // Delegate CRUD operations to the custom hook useNotesOperations
  const {
    deleteNote,
    handleRenameConfirm,
    handleDeleteFolder,
    handleImportFolder,
  } = useNotesOperations({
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
  });

  return {
    rootPath,
    notesDir,
    files,
    crawlFolderDeep,
    crawlTruncated,
    expandedFolders,
    subFolderFiles,
    fileContents,
    setFileContents,
    loading,
    lastError,
    deindexedCount,
    restoreDeindexed,
    refreshDir,
    toggleFolder,
    revealPath,
    createNewNote,
    createNewFolder,
    deleteNote,
    handleRenameConfirm,
    handleDeleteFolder,
    handleImportFolder
  };
}
