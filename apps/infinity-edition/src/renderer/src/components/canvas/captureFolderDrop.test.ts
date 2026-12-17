// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * captureFolderDrop.test.ts — the pure half of the folder drop (sweep G25).
 * What it owes: a directory is only what the runtime DECLARES one; a folder
 * without a path is reported as such, never invented; the watched target
 * carries the capture types; sandboxes and path-less vaults never adopt.
 */
import { describe, it, expect } from 'vitest';
import { classifyDrop, folderWatchTarget, flattenAdoptable, folderBaseName } from './captureFolderDrop';

const file = (name: string, type = 'image/png', path?: string): File => {
  const f = new File([Uint8Array.from([1, 2, 3])], name, { type });
  if (path !== undefined) Object.defineProperty(f, 'path', { value: path });
  return f;
};
const entry = (isDirectory: boolean) => ({ webkitGetAsEntry: () => ({ isDirectory }) });

describe('classifyDrop', () => {
  it('splits a mixed drop into files and folders by what the entries DECLARE, in order', () => {
    const c = classifyDrop({
      files: [file('a.png'), file('Vacances', '', 'C:\\Photos\\Vacances'), file('b.jpg', 'image/jpeg')],
      items: [entry(false), entry(true), entry(false)],
    });
    expect(c.files.map(f => f.name)).toEqual(['a.png', 'b.jpg']);
    expect(c.folders).toEqual([{ name: 'Vacances', path: 'C:\\Photos\\Vacances' }]);
  });

  it('an empty, typeless file is NOT a folder unless the entry says so', () => {
    const c = classifyDrop({ files: [file('empty.bin', '')], items: [entry(false)] });
    expect(c.folders).toEqual([]);
    expect(c.files.map(f => f.name)).toEqual(['empty.bin']);
  });

  it('a folder without a runtime path reports null, never a fabricated path', () => {
    const c = classifyDrop({ files: [file('Vacances', '')], items: [entry(true)] });
    expect(c.folders).toEqual([{ name: 'Vacances', path: null }]);
  });

  it('with no entries API at all, everything is a file (the pre-G25 behaviour)', () => {
    const c = classifyDrop({ files: [file('a.png'), file('Vacances', '')] });
    expect(c.folders).toEqual([]);
    expect(c.files).toHaveLength(2);
  });
});

describe('folderWatchTarget', () => {
  it('watches the folder itself, enabled, never synced, with images + pdf + md + txt', () => {
    const t = folderWatchTarget('C:\\Photos\\Vacances');
    expect(t.path).toBe('C:\\Photos\\Vacances');
    expect(t.enabled).toBe(true);
    expect(t.lastSyncAt).toBeNull();
    expect(t.depth).toBe(5);
    for (const e of ['.png', '.jpg', '.pdf', '.md', '.txt']) expect(t.extensions).toContain(e);
    expect(t.extensions).toEqual([...t.extensions].sort());
  });
});

describe('flattenAdoptable', () => {
  const node = (manifest: Record<string, unknown>, children: unknown[] = []) => ({ manifest, children });

  it('flattens the tree, keeps id + name + path, skips sandboxes and path-less vaults', () => {
    const nodes = [
      node({ id: 'a', displayName: 'A', absolutePath: '/v/a' }, [
        node({ id: 'b', displayName: 'B', absolutePath: '/v/a/b' }),
        node({ id: 'app', displayName: 'app-x', absolutePath: '/v/a/app', appSandbox: { appId: 'x' } }),
      ]),
      node({ id: 'nopath', displayName: 'Ghost' }),
    ];
    expect(flattenAdoptable(nodes)).toEqual([
      { id: 'a', displayName: 'A', absolutePath: '/v/a' },
      { id: 'b', displayName: 'B', absolutePath: '/v/a/b' },
    ]);
  });

  it('a non-array or a malformed node yields nothing and throws nothing', () => {
    expect(flattenAdoptable(undefined)).toEqual([]);
    expect(flattenAdoptable([null, {}, { manifest: null }])).toEqual([]);
  });
});

describe('folderBaseName', () => {
  it('takes the last segment on either separator, with a fallback for a bare root', () => {
    expect(folderBaseName('C:\\Photos\\Vacances\\')).toBe('Vacances');
    expect(folderBaseName('/home/t/photos')).toBe('photos');
    expect(folderBaseName('/')).toBe('Captures');
  });
});
