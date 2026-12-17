// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * folderSounds — every sound of a folder, for the play queue (doc 174 §14).
 *
 * The wall loads 120 files at a time; a queue needs the whole folder. Main
 * filters by kind and sorts, so this asks for the sounds only, in pages of
 * the largest size main accepts, until the folder's total is reached.
 *
 * A folder of more than `SOUNDS_MAX` sounds is cut, and the cut is SAID
 * (`cut: true`): a queue that silently stops after 5 000 tracks reads as a
 * player that skipped the rest.
 *
 * @module components/widgets/explorer/folderSounds
 */
import type { Track } from './musicQueue';

/** The page size main's `explorer:list` accepts at most. */
export const SOUNDS_PAGE = 400;
export const SOUNDS_MAX = 5000;

export interface SoundsPage {
  files: Array<{ path: string; name: string }>;
  total: number;
}

export type ListSounds = (offset: number, limit: number) => Promise<
  { success: true; data: SoundsPage } | { success: false; error: string }
>;

export type FolderSounds =
  | { ok: true; tracks: Track[]; cut: boolean }
  | { ok: false; error: string };

export async function folderSounds(list: ListSounds, isCancelled: () => boolean = () => false): Promise<FolderSounds> {
  const tracks: Track[] = [];
  let total = Infinity;
  while (tracks.length < Math.min(total, SOUNDS_MAX)) {
    const res = await list(tracks.length, SOUNDS_PAGE);
    if (isCancelled()) return { ok: false, error: 'CANCELLED' };
    if (!res.success) return { ok: false, error: res.error };
    total = res.data.total;
    // An empty page before the total means the folder shrank under us: stop, keep what came.
    if (res.data.files.length === 0) break;
    for (const f of res.data.files) tracks.push({ path: f.path, name: f.name });
  }
  const kept = tracks.slice(0, SOUNDS_MAX);
  return { ok: true, tracks: kept, cut: total > kept.length && kept.length >= SOUNDS_MAX };
}
