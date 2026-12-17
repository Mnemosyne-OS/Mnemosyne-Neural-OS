// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notesFilter — what the explorer shows when a search or a colour filter is on.
 *
 * The rule lived twice, once in the file row and once in the folder row, in two
 * shapes that already disagreed on details. Adding a second dimension (filter
 * the tree by highlight colour — "show me what I marked green") to two copies
 * would have guaranteed a tree where a folder hides a file that matches.
 *
 * @module components/widgets/notes/notesFilter
 */
import type { NoteFile } from './NotesAppTypes';
import { hasHighlightColor, type HighlightColor } from './noteHighlights';

export interface NotesFilter {
  /** Free-text query; empty means "no text filter". */
  query: string;
  /** Whether the query looks at file names only, or their content too. */
  mode: 'title' | 'full';
  /** Highlight colours to keep; empty means "no colour filter". */
  colors: HighlightColor[];
}

/** True when the filter actually hides anything. */
export function isFilterActive(filter: NotesFilter): boolean {
  return filter.query !== '' || filter.colors.length > 0;
}

/**
 * Whether one file survives the filter.
 *
 * @param file - The tree entry
 * @param content - Its markdown, when the explorer has it loaded
 * @param filter - Active query and colours
 * @returns True when the file must stay visible
 */
export function fileMatches(file: NoteFile, content: string | undefined, filter: NotesFilter): boolean {
  const { query, mode, colors } = filter;
  if (colors.length > 0) {
    // A colour filter is a claim about CONTENT. A file whose content is not
    // loaded cannot be claimed to match — it is hidden by the filter, never
    // counted as a match, and the explorer says elsewhere when a folder was not
    // fully read (crawlTruncated).
    if (!content || !hasHighlightColor(content, colors)) return false;
  }
  if (query === '') return true;
  const q = query.toLowerCase();
  if (file.name?.toLowerCase().includes(q)) return true;
  return mode === 'full' && !!content?.toLowerCase().includes(q);
}

/**
 * Whether a folder holds anything that survives the filter, at any depth.
 *
 * @param dirPath - Folder to look under
 * @param subFolderFiles - The explorer's listing cache
 * @param fileContents - The explorer's content cache
 * @param filter - Active query and colours
 * @param visited - Cycle guard (symlinked trees)
 * @returns True when at least one descendant matches
 */
export function folderHasMatch(
  dirPath: string,
  subFolderFiles: Record<string, NoteFile[]>,
  fileContents: Record<string, string>,
  filter: NotesFilter,
  visited: Set<string> = new Set(),
): boolean {
  if (!isFilterActive(filter)) return false;
  if (visited.has(dirPath)) return false;
  visited.add(dirPath);
  return (subFolderFiles[dirPath] ?? []).some(item => {
    if (!item) return false;
    if (item.isDirectory) {
      // A folder NAME can answer a text query, but never a colour filter — a
      // folder carries no highlights.
      if (filter.colors.length === 0 && filter.query !== ''
        && item.name?.toLowerCase().includes(filter.query.toLowerCase())) return true;
      return item.path ? folderHasMatch(item.path, subFolderFiles, fileContents, filter, visited) : false;
    }
    return fileMatches(item, item.path ? fileContents[item.path] : undefined, filter);
  });
}

/**
 * Whether a folder row stays visible.
 *
 * @param file - The folder entry
 * @param subFolderFiles - The explorer's listing cache
 * @param fileContents - The explorer's content cache
 * @param filter - Active query and colours
 * @returns True when the folder must stay visible
 */
export function folderMatches(
  file: NoteFile,
  subFolderFiles: Record<string, NoteFile[]>,
  fileContents: Record<string, string>,
  filter: NotesFilter,
): boolean {
  if (!isFilterActive(filter)) return true;
  // Its own name only counts for a text query; a colour filter is about what
  // the folder CONTAINS.
  if (filter.colors.length === 0 && filter.query !== ''
    && file.name?.toLowerCase().includes(filter.query.toLowerCase())) return true;
  return folderHasMatch(file.path, subFolderFiles, fileContents, filter);
}
