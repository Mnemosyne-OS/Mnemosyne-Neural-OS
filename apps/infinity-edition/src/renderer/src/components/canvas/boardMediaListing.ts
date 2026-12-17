// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * boardMediaListing — the board's `media` agent action (doc 149 §11): the
 * pictures, videos, sounds and PDF files a remote (the PhoneBox tablet,
 * doc 258) may pick, so that `showMedia` then shows the chosen one.
 *
 * It walks nothing itself: the places come from `explorer.places` and a
 * folder from `explorer.list`, the explorer's own channels, fenced in main
 * (a watched folder or a declared place, never `~/.mnemosyne`, never a
 * credential folder). So every path it gives is one `showMedia`'s grant
 * already lets through (board/agentMedia: « a place the explorer reads »).
 *
 * Only names and metadata leave: name, path, kind, size, date. One folder
 * level per call; at most MEDIA_LIST_MAX files and MEDIA_FOLDERS_MAX folders.
 *
 * @module components/canvas/boardMediaListing
 */
import type { AgentCallResult } from '../widgets/cartridgeAgentClients';
import { withDeadlineCode } from '../../lib/ipcTimeout';
import { LISTED_AUDIO_EXTENSIONS, SHOW_MEDIA_EXTENSIONS } from '../../../../shared/plugins/boardAgentActions';

export type ListedMediaKind = 'image' | 'video' | 'audio' | 'pdf';

/** How many files one answer carries, by default and at most. */
export const MEDIA_LIST_DEFAULT = 30;
export const MEDIA_LIST_MAX = 50;
/** How many subfolders one answer carries. */
export const MEDIA_FOLDERS_MAX = 50;
/** One page asked of the explorer, filtered here to the kinds listed (its own ceiling is 400). */
const EXPLORER_PAGE = 400;

const EXTS: Record<ListedMediaKind, readonly string[]> = {
  image: SHOW_MEDIA_EXTENSIONS.image,
  video: SHOW_MEDIA_EXTENSIONS.video,
  pdf: SHOW_MEDIA_EXTENSIONS.pdf,
  audio: LISTED_AUDIO_EXTENSIONS,
};
const KINDS = Object.keys(EXTS) as ListedMediaKind[];

/** The listed kind of a file name, or null for anything `media` does not list. */
export function listedKindOf(name: string): ListedMediaKind | null {
  const ext = (name.split('.').pop() ?? '').toLowerCase();
  if (!ext || ext === name.toLowerCase()) return null;
  return KINDS.find((k) => EXTS[k].includes(ext)) ?? null;
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const fail = (error: string): AgentCallResult => ({ ok: false, error });
const done = (result: unknown): AgentCallResult => ({ ok: true, result });
const iso = (ms: number | null | undefined): string | null => (typeof ms === 'number' && Number.isFinite(ms) ? new Date(ms).toISOString() : null);

/** The places, as folders to open: watched folders, then declared places that exist, each once. */
async function listPlaces(): Promise<AgentCallResult> {
  const res = await withDeadlineCode(window.mnemo.explorer.places(), 'PLACES_TIMEOUT');
  if (!res?.success || !res.data) return fail(`PLACES_UNREADABLE: ${res?.error ?? 'the places could not be read'}`);
  const seen = new Set<string>();
  const folders: Array<{ name: string; path: string; vault?: string }> = [];
  const add = (f: { name: string; path: string; vault?: string }) => {
    const key = f.path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    folders.push(f);
  };
  for (const w of res.data.watched) add({ name: w.name, path: w.path, vault: w.vaultName });
  for (const d of res.data.declared) if (d.exists) add({ name: d.name, path: d.path });
  return done({ folder: null, parent: null, folders: folders.slice(0, MEDIA_FOLDERS_MAX), files: [], total: 0, ...(folders.length > MEDIA_FOLDERS_MAX ? { moreFolders: true } : {}) });
}

/**
 * `media`: without `folder` the places; with one, its listed files newest
 * first and its subfolders (first level only), `parent` to go up while it is
 * still a place.
 */
export async function listBoardMedia(args: Record<string, unknown>): Promise<AgentCallResult> {
  const kindArg = str(args.kind);
  const kind = (KINDS as string[]).includes(kindArg) ? kindArg as ListedMediaKind : null;
  if (kindArg && !kind) return fail(`BAD_ARG: kind is one of ${KINDS.join(', ')}`);
  const limit = typeof args.limit === 'number' && Number.isFinite(args.limit)
    ? Math.min(MEDIA_LIST_MAX, Math.max(1, Math.floor(args.limit)))
    : MEDIA_LIST_DEFAULT;
  const folder = str(args.folder);
  try {
    if (!folder) return await listPlaces();
    if (!/^(?:[a-zA-Z]:[\\/]|\/)/.test(folder)) return fail('BAD_ARG: folder is a full folder path from a previous answer');
    const query = str(args.query);
    // A PDF is a `doc` to the explorer: its name search narrows the page to them in main.
    const q = kind === 'pdf' ? `${query} .pdf`.trim() : query;
    const res = await withDeadlineCode(window.mnemo.explorer.list({
      path: folder, sort: 'date', limit: EXPLORER_PAGE,
      kind: kind === 'pdf' ? 'doc' : kind ?? 'all',
      ...(q ? { q } : {}),
    }), 'LIST_TIMEOUT');
    if (!res?.success || !res.data) {
      const code = res?.error ?? 'LIST_FAILED';
      return fail(code === 'OUTSIDE_PLACES'
        ? 'OUTSIDE_PLACES: that folder is not in a place Mnemosyne reads; call media without folder for the places'
        : `${code}: the folder could not be listed`);
    }
    const d = res.data;
    const listed = d.files.flatMap((f) => {
      const k = listedKindOf(f.name);
      return k && (!kind || k === kind) ? [{ name: f.name, path: f.path, kind: k, size: f.size, modified: iso(f.mtime), show: k !== 'audio' }] : [];
    });
    const folders = (d.folders ?? []).map((f) => ({ name: f.name, path: f.path }));
    return done({
      folder: d.path,
      name: d.name,
      parent: d.parent,
      folders: folders.slice(0, MEDIA_FOLDERS_MAX),
      ...(folders.length > MEDIA_FOLDERS_MAX ? { moreFolders: true } : {}),
      files: listed.slice(0, limit),
      total: listed.length,
      // Files left out: past the limit, or past the explorer's page in a very full folder.
      ...(listed.length > limit || d.total > d.files.length ? { more: true } : {}),
    });
  } catch (err) {
    return fail(`LIST_FAILED: ${err instanceof Error ? err.message : String(err)}`);
  }
}
