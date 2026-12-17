// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoAttachmentModel — the pure half of a task's files and folders (doc 170 §5).
 *
 * Kept out of TodoAttachments.tsx: a module that exports a component AND a
 * function is the pair React Fast Refresh refuses (doc 59 §6.8).
 *
 * 🎭 Every refusal the bridge can give is NAMED, because each one sends the
 * person somewhere else: a folder that is gone (it moved — reattach it), one
 * outside the home folder (the app is not allowed to look there — nothing to
 * fix in the task), a path that turned out to be a file (it was attached as a
 * folder by a guess). Folding them into « error » is how all three end in the
 * same shrug.
 */

import { attachmentPathKey } from './todoShared';

/** One entry as `dialog.readDir` hands it back. */
export interface DirEntry {
  name: string;
  isDirectory: boolean;
  path: string;
  sizeBytes?: number;
  mtime?: number;
  statFailed?: true;
}

/** How many entries a folder shows before « N more ». A folder is a glance, not a file manager. */
export const DIR_VISIBLE = 30;

export interface DirView {
  shown: DirEntry[];
  /** Visible entries past {@link DIR_VISIBLE}. */
  more: number;
  /** Entries whose name starts with a dot, left out and counted. */
  hidden: number;
  total: number;
}

/**
 * Folders first, then files, each newest first — what was touched last is
 * what a task about this folder is usually about. An entry whose stat failed
 * sorts last, never as « the oldest file in the world » (its 0 is unmeasured).
 */
export function dirView(entries: readonly DirEntry[], visible: number = DIR_VISIBLE): DirView {
  const hidden = entries.filter(e => e.name.startsWith('.')).length;
  const kept = entries.filter(e => !e.name.startsWith('.'));
  const when = (e: DirEntry) => (e.statFailed || !e.mtime ? -1 : e.mtime);
  const sorted = kept.slice().sort((a, b) =>
    Number(b.isDirectory) - Number(a.isDirectory)
    || when(b) - when(a)
    || a.name.localeCompare(b.name));
  return { shown: sorted.slice(0, visible), more: Math.max(0, sorted.length - visible), hidden, total: entries.length };
}

export type DirRefusal = 'denied' | 'missing' | 'notDir' | 'timeout' | 'other';

/** The bridge's sentence → the reason the screen names. */
export function dirRefusal(error: string | undefined): DirRefusal {
  const e = (error ?? '').toLowerCase();
  if (e.includes('timed out') || e.includes('timeout')) return 'timeout';
  if (e.includes('access denied') || e.includes('outside')) return 'denied';
  if (e.includes('does not exist') || e.includes('enoent')) return 'missing';
  if (e.includes('not a directory')) return 'notDir';
  return 'other';
}

export type OpenRefusal = 'denied' | 'missing' | 'extension' | 'timeout' | 'other';

/** The open / reveal bridge's sentence → the reason the screen names. */
export function openRefusal(error: string | undefined): OpenRefusal {
  const e = (error ?? '').toLowerCase();
  if (e.includes('timed out') || e.includes('timeout')) return 'timeout';
  if (e.includes('extension')) return 'extension';
  if (e.includes('access denied') || e.includes('outside')) return 'denied';
  if (e.includes('does not exist') || e.includes('enoent')) return 'missing';
  return 'other';
}

/** The folder a path sits in, keeping its separator style; null at a root. */
export function parentDir(path: string): string | null {
  const trimmed = path.replace(/[\\/]+$/, '');
  const at = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  if (at <= 0) return null;
  const up = trimmed.slice(0, at);
  // « C: » alone is not a folder anyone can list; keep its root separator.
  return /^[a-zA-Z]:$/.test(up) ? `${up}${trimmed[at]}` : up;
}

/** Is `path` the attached folder itself or inside it (separators and case folded)? */
export function isInside(root: string, path: string): boolean {
  const r = attachmentPathKey(root);
  const p = attachmentPathKey(path);
  return p === r || p.startsWith(`${r}/`);
}
