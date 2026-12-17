// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The tiles of Settings › Connectors: each state from what main read, and the
 * two states a lazy model would merge (« off » and « unknown »).
 */
import { describe, it, expect } from 'vitest';
import { tileFor, tilesFor, TILE_ORDER, type SourceFolder } from './connectorsModel';

const folder = (over: Partial<SourceFolder> = {}): SourceFolder => ({
  kind: 'obsidian', path: 'C:/Vault', vaultId: 'v1', vaultName: 'Notes', enabled: true, exists: true,
  watchedNow: true, lastEventAt: null, lastSync: null, ...over,
});
const input = (folders: SourceFolder[], over: { engineLive?: boolean; notionToken?: boolean | null; notionRefused?: boolean } = {}) => ({
  sources: { engineLive: over.engineLive ?? true, folders },
  notionToken: over.notionToken ?? null,
  notionRefused: over.notionRefused ?? false,
});

describe('tileFor', () => {
  it('is connected when a folder of that system is watched and present', () => {
    expect(tileFor('obsidian', input([folder()])).state).toBe('connected');
  });

  it('is off when nothing of that system is set up', () => {
    expect(tileFor('logseq', input([folder()])).state).toBe('off');
  });

  it('is UNKNOWN, never off, when DocWatch did not start', () => {
    const tile = tileFor('obsidian', input([], { engineLive: false }));
    expect(tile.state).toBe('unknown');
  });

  it('says a declared folder that is gone', () => {
    const tile = tileFor('obsidian', input([folder(), folder({ path: 'C:/Old', exists: false, watchedNow: false })]));
    expect(tile).toMatchObject({ state: 'issue', issue: 'folder-gone' });
  });

  it('says a present folder that is not watched right now', () => {
    expect(tileFor('obsidian', input([folder({ watchedNow: false })]))).toMatchObject({ state: 'issue', issue: 'not-watched' });
  });

  it('does not call a disabled folder connected', () => {
    expect(tileFor('obsidian', input([folder({ enabled: false, watchedNow: false })])).state).toBe('off');
  });

  it('says Notion refused the token, even when DocWatch is down', () => {
    expect(tileFor('notion', input([], { engineLive: false, notionRefused: true }))).toMatchObject({ state: 'issue', issue: 'token-refused' });
  });

  it('tells a saved Notion token without any watched folder apart from nothing at all', () => {
    expect(tileFor('notion', input([], { notionToken: true }))).toMatchObject({ state: 'off', tokenWithoutFolder: true });
    expect(tileFor('notion', input([], { notionToken: false }))).toMatchObject({ state: 'off', tokenWithoutFolder: false });
  });

  it('names each vault once and keeps the latest of import and file event', () => {
    const tile = tileFor('notion', input([
      folder({ kind: 'notion-direct', lastSync: '2026-11-03T07:00:00.000Z', lastEventAt: '2026-11-02T07:00:00.000Z' }),
      folder({ kind: 'notion-direct', path: 'C:/B', lastSync: null, lastEventAt: '2026-11-03T09:00:00.000Z' }),
      folder({ kind: 'notion-direct', path: 'C:/C', vaultName: 'Work', lastSync: 'garbage' }),
    ]));
    expect(tile.vaults).toEqual(['Notes', 'Work']);
    expect(tile.lastSeen).toBe('2026-11-03T09:00:00.000Z');
  });

  it('says no last time rather than inventing one', () => {
    expect(tileFor('obsidian', input([folder()])).lastSeen).toBeNull();
    expect(tileFor('obsidian', input([folder({ lastSync: 'garbage' })])).lastSeen).toBeNull();
  });
});

describe('one Notion tile', () => {
  it('gathers the direct import and a Markdown export', () => {
    const tile = tileFor('notion', input([
      folder({ kind: 'notion-direct', path: 'C:/Direct' }),
      folder({ kind: 'notion-export', path: 'C:/Export' }),
    ]));
    expect(tile.folders.map((f) => f.path)).toEqual(['C:/Direct', 'C:/Export']);
    expect(tile.state).toBe('connected');
  });
});

describe('tilesFor', () => {
  it('gives every tile, in screen order, each folder in exactly one', () => {
    const folders = [folder(), folder({ kind: 'folder', path: 'C:/F' }), folder({ kind: 'notion-export', path: 'C:/E' })];
    const tiles = tilesFor(input(folders));
    expect(tiles.map((t) => t.id)).toEqual(TILE_ORDER);
    expect(tiles.reduce((n, t) => n + t.folders.length, 0)).toBe(folders.length);
  });
});

describe('the graphify tile (doc 208 §5.11)', () => {
  const g = (path: string): SourceFolder => ({
    kind: 'graphify', path, vaultId: 'v1', vaultName: 'Code', enabled: true, exists: true,
    watchedNow: true, lastEventAt: null, lastSync: '2026-11-08T09:30:00.000Z',
  });
  const input = (folders: SourceFolder[]) => ({ sources: { engineLive: true, folders }, notionToken: false, notionRefused: false });

  it('is connected when a project folder is watched, and dated by its graph', () => {
    const tile = tileFor('graphify', input([g('C:/code/app')]));
    expect(tile).toMatchObject({ state: 'connected', issue: null, lastSeen: '2026-11-08T09:30:00.000Z' });
  });

  it('says so when graphify-out is watched instead of the project', () => {
    expect(tileFor('graphify', input([g('C:/code/app/graphify-out')])).issue).toBe('graphify-output');
    expect(tileFor('graphify', input([g('C:\\code\\app\\graphify-out\\')])).issue).toBe('graphify-output');
    // A project whose name merely contains the word is a project.
    expect(tileFor('graphify', input([g('C:/code/my-graphify-out-tool')])).state).toBe('connected');
  });
});
