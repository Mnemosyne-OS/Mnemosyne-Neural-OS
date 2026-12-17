// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * explorerView.test.ts — the pure half of the explorer window (doc 174).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  errorKey, firstGroupOfYear, formatBytes, formatDate, formatDuration, groupByMonth, initialPath, mediaUrl,
  readViewPrefs, screenOrder, seenFromSearch, toBase64Url, withinFolder, writeViewPrefs, yearSeek,
  type ExplorerFileRow,
} from './explorerView';

const f = (name: string, mtime: number | null, kind: ExplorerFileRow['kind'] = 'image'): ExplorerFileRow => ({
  name, path: `C:\\Photos\\${name}`, kind, size: 10, mtime, memory: 'none',
});
const at = (y: number, m: number, d = 10) => new Date(y, m - 1, d, 12).getTime();

describe('media URLs', () => {
  it('spells the path as base64url of its UTF-8 bytes, the way main decodes it', () => {
    const p = 'C:\\Users\\Élise\\vacances été\\IMG_01.jpg';
    const token = toBase64Url(p);
    expect(token).not.toMatch(/[+/=]/);
    const back = new TextDecoder().decode(Uint8Array.from(atob(token.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)));
    expect(back).toBe(p);
    expect(mediaUrl(p, 'k1')).toBe(`mnemo-media://f/${token}?k=k1`);
  });
});

describe('formats', () => {
  it('prints — for what nobody measured, never a zero or 1970', () => {
    expect(formatBytes(null, 'fr')).toBe('—');
    expect(formatDate(null, 'fr')).toBe('—');
    expect(formatDuration(null)).toBe('—');
    expect(formatDuration(Number.NaN)).toBe('—');
    expect(formatDuration(3725)).toBe('1:02:05');
    expect(formatDuration(65)).toBe('1:05');
  });
});

describe('withinFolder', () => {
  it('compares a Windows path without case and with either slash', () => {
    expect(withinFolder('c:/photos/2024/a.jpg', 'C:\\Photos')).toBe(true);
    expect(withinFolder('C:\\Photos', 'C:\\Photos\\')).toBe(true);
    // A sibling whose name starts the same is NOT inside.
    expect(withinFolder('C:\\Photos-old\\a.jpg', 'C:\\Photos')).toBe(false);
  });

  it('compares any other path exactly', () => {
    expect(withinFolder('/home/a/Photos/x.jpg', '/home/a/Photos')).toBe(true);
    expect(withinFolder('/home/a/photos/x.jpg', '/home/a/Photos')).toBe(false);
  });
});

describe('initialPath', () => {
  const places = { watched: [{ path: 'C:\\W' }], declared: [{ path: 'C:\\Gone', exists: false }, { path: 'C:\\D', exists: true }] };
  it('opens the last folder, else the first watched one, else the first declared one that exists', () => {
    expect(initialPath(places, 'C:\\Last')).toBe('C:\\Last');
    expect(initialPath(places, null)).toBe('C:\\W');
    expect(initialPath({ ...places, watched: [] }, null)).toBe('C:\\D');
    expect(initialPath({ watched: [], declared: [] }, null)).toBeNull();
  });
});

describe('the timeline', () => {
  it('groups by month, newest first, and puts undated files in one group at the end', () => {
    const files = [f('a', at(2024, 3)), f('b', null), f('c', at(2025, 1)), f('d', at(2024, 3, 20))];
    const groups = groupByMonth(files, 'en');
    expect(groups.map(g => g.key)).toEqual(['2025-01', '2024-03', 'unknown']);
    expect(groups[1]!.files.map(x => x.name)).toEqual(['d', 'a']);
    expect(firstGroupOfYear(groups).get(2024)).toBe('2024-03');
  });

  it('screen order is the timeline order in the timeline, main order elsewhere', () => {
    const files = [f('old', at(2020, 1)), f('new', at(2025, 1))];
    expect(screenOrder(files, 'timeline', 'en').map(x => x.name)).toEqual(['new', 'old']);
    expect(screenOrder(files, 'grid', 'en').map(x => x.name)).toEqual(['old', 'new']);
  });

  it('the year rail stops when the year is there, or when it cannot come any more', () => {
    const page = [f('a', at(2025, 6)), f('b', at(2023, 2))];
    expect(yearSeek(page, 2025, 10)).toBe('found');
    // Dates arrive newest first: 2023 already on screen means 2024 is not coming.
    expect(yearSeek(page, 2024, 10)).toBe('gone');
    expect(yearSeek([f('a', at(2025, 6))], 2021, 10)).toBe('more');
    // Everything loaded and the year absent: gone, not an endless load.
    expect(yearSeek([f('a', at(2025, 6))], 2021, 1)).toBe('gone');
  });
});

describe('« Montre-moi » as the strip draws it', () => {
  const r = (filePath: string | null) => ({
    workspaceId: 'w', vault: 'V', chronicleId: 1, fileName: filePath ?? 'x', filePath, score: 0.1,
    width: 1, height: 1, thumbDataUrl: null, spine: null,
  });

  it('keeps the folder, COUNTS what it dropped, and keeps main rank order', () => {
    const out = seenFromSearch(
      { state: 'searched', results: [r('C:\\P\\b.jpg'), r('C:\\Other\\a.jpg'), r('C:\\P\\a.jpg'), r(null)], allPaths: [], pendingVaults: 0, vaults: 1, ms: 3 },
      (p) => withinFolder(p, 'C:\\P'),
      (p) => `thumb:${p}`,
    );
    expect(out.seen).toMatchObject({ state: 'searched', elsewhere: 2 });
    expect(out.paths).toEqual(['C:\\P\\b.jpg', 'C:\\P\\a.jpg']);
    if (out.seen.state === 'searched') expect(out.seen.items[0]!.thumb).toBe('thumb:C:\\P\\b.jpg');
  });

  it('says WHY no search ran instead of an empty row', () => {
    expect(seenFromSearch({ state: 'absent', reason: 'disabled', vaults: 0, ms: 0 }, () => true, () => null).seen)
      .toEqual({ state: 'absent', reason: 'disabled' });
    expect(seenFromSearch({ state: 'transient', reason: 'warming', vaults: 1, ms: 0 }, () => true, () => null).seen)
      .toEqual({ state: 'transient', reason: 'warming' });
  });
});

describe('view prefs', () => {
  beforeEach(() => { localStorage.clear(); });

  it('returns the defaults for junk and keeps what is valid', () => {
    localStorage.setItem('mnemo:explorer-view', JSON.stringify({ layout: 'carousel', size: 'l', sort: 42 }));
    expect(readViewPrefs()).toEqual({ layout: 'mosaic', size: 'l', sort: 'name' });
    localStorage.setItem('mnemo:explorer-view', '{not json');
    expect(readViewPrefs()).toEqual({ layout: 'mosaic', size: 'm', sort: 'name' });
    writeViewPrefs({ layout: 'timeline', size: 's', sort: 'date' });
    expect(readViewPrefs()).toEqual({ layout: 'timeline', size: 's', sort: 'date' });
  });
});

describe('error codes', () => {
  it('a deadline\'s technical English becomes the TIMEOUT sentence', () => {
    expect(errorKey('explorer.list timed out')).toEqual({ key: 'explorer.error.TIMEOUT', raw: null });
    expect(errorKey('shell thumbnail timed out after 10s')).toEqual({ key: 'explorer.error.TIMEOUT', raw: null });
  });

  it('a known code has its sentence, anything else is shown raw', () => {
    expect(errorKey('OUTSIDE_PLACES')).toEqual({ key: 'explorer.error.OUTSIDE_PLACES', raw: null });
    expect(errorKey('EBUSY')).toEqual({ key: 'explorer.error.generic', raw: 'EBUSY' });
    expect(errorKey(undefined)).toEqual({ key: 'explorer.error.generic', raw: '?' });
  });
});
