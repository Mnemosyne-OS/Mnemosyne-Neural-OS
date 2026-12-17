// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * connectorsModel — the tiles of Settings › Connectors, computed from what
 * main READ (watched folders and their marks, the Notion token, AFFiNE's
 * install), never from what the onboarding was told.
 *
 * A tile's state is one of four, each with a different next step:
 * - `connected`: at least one folder of this system is watched and present;
 * - `issue`: a folder of this system is declared but gone, or not watched
 *   right now, or Notion refused the token;
 * - `off`: nothing of this system is set up;
 * - `unknown`: DocWatch did not start, so the folders are not known. 🎭 Never
 *   « off » in that case: it would tell someone their notes are not connected
 *   when the app simply could not look.
 *
 * graphify (doc 208 §5.11) is a tile like the others: a watched folder that
 * holds `graphify-out/graph.json`. A watched `graphify-out/` ITSELF is an
 * issue: the map is watched instead of the code (doc 208 §3.3).
 *
 * @module settings/pages/connectorsModel
 */

type NotesSources = NonNullable<Awaited<ReturnType<Window['mnemo']['connectors']['notesSources']>>['data']>;
export type SourceFolder = NotesSources['folders'][number];
export type SourceKind = SourceFolder['kind'];

export type TileId = 'notion' | 'obsidian' | 'affine' | 'logseq' | 'graphify' | 'folder';
export type TileState = 'connected' | 'issue' | 'off' | 'unknown';

/** Order on screen: Notion first, the plain folders last. */
export const TILE_ORDER: TileId[] = ['notion', 'obsidian', 'affine', 'logseq', 'graphify', 'folder'];

/**
 * The folder kinds each tile gathers. ONE Notion tile for both ways in (the
 * direct import and a Markdown export): for the person it is one source, and
 * two Notion tiles read as a duplicate (Tony, 2026-11-03).
 */
const KINDS_OF: Record<TileId, SourceKind[]> = {
  notion: ['notion-direct', 'notion-export'],
  obsidian: ['obsidian'],
  affine: ['affine'],
  logseq: ['logseq'],
  graphify: ['graphify'],
  folder: ['folder'],
};

export interface TileInput {
  sources: NotesSources;
  /** Whether a Notion token is saved; null when it could not be read. */
  notionToken: boolean | null;
  /** Notion refused the token the last time this window asked. */
  notionRefused: boolean;
}

export interface Tile {
  id: TileId;
  state: TileState;
  folders: SourceFolder[];
  /** Names of the vaults these folders feed, each once. */
  vaults: string[];
  /** The most recent of the folders' last import and last file event, or null. */
  lastSeen: string | null;
  /** Why the state is `issue`, as a code the screen translates. */
  issue: 'folder-gone' | 'not-watched' | 'token-refused' | 'graphify-output' | null;
  /** Notion only: a token is saved but no watched folder holds its pages yet. */
  tokenWithoutFolder: boolean;
}

/** A folder that IS graphify's output, not the project it maps. */
export function isGraphifyOutput(path: string): boolean {
  return /(^|[\\/])graphify-out[\\/]*$/i.test(path);
}

function latest(dates: (string | null)[]): string | null {
  let best: string | null = null;
  for (const d of dates) {
    if (!d || Number.isNaN(Date.parse(d))) continue;
    if (best === null || Date.parse(d) > Date.parse(best)) best = d;
  }
  return best;
}

/** One tile, from what main read. */
export function tileFor(id: TileId, input: TileInput): Tile {
  const folders = input.sources.folders.filter((f) => KINDS_OF[id].includes(f.kind));
  const vaults = [...new Set(folders.map((f) => f.vaultName))];
  const lastSeen = latest(folders.flatMap((f) => [f.lastSync, f.lastEventAt]));
  const base = { id, folders, vaults, lastSeen, tokenWithoutFolder: false };

  if (id === 'notion' && input.notionRefused) return { ...base, state: 'issue', issue: 'token-refused' };
  if (!input.sources.engineLive) return { ...base, state: 'unknown', issue: null };

  const gone = folders.some((f) => !f.exists);
  const idle = folders.some((f) => f.exists && f.enabled && !f.watchedNow);
  if (gone) return { ...base, state: 'issue', issue: 'folder-gone' };
  if (idle) return { ...base, state: 'issue', issue: 'not-watched' };
  if (id === 'graphify' && folders.some((f) => f.exists && f.enabled && isGraphifyOutput(f.path)))
    return { ...base, state: 'issue', issue: 'graphify-output' };
  if (folders.some((f) => f.exists && f.enabled)) return { ...base, state: 'connected', issue: null };
  if (id === 'notion' && input.notionToken) return { ...base, state: 'off', issue: null, tokenWithoutFolder: true };
  return { ...base, state: 'off', issue: null };
}

/** Every tile, in screen order. */
export function tilesFor(input: TileInput): Tile[] {
  return TILE_ORDER.map((id) => tileFor(id, input));
}
