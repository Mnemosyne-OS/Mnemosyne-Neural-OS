// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The pure half of a task's folders (doc 170 §5): what a folder shows first,
 * and that every refusal of the bridge keeps its own name.
 */
import { describe, it, expect } from 'vitest';
import { dirView, dirRefusal, openRefusal, parentDir, isInside, type DirEntry } from './todoAttachmentModel';

const e = (name: string, extra: Partial<DirEntry> = {}): DirEntry => ({ name, isDirectory: false, path: `C:/x/${name}`, ...extra });

describe('dirView', () => {
  it('folders first, then newest first, dot files counted and left out', () => {
    const view = dirView([
      e('old.pdf', { mtime: 1 }), e('new.pdf', { mtime: 5 }), e('Sub', { isDirectory: true, mtime: 0 }), e('.git', { isDirectory: true }),
    ]);
    expect(view.shown.map(x => x.name)).toEqual(['Sub', 'new.pdf', 'old.pdf']);
    expect(view.hidden).toBe(1);
    expect(view.total).toBe(4);
  });

  it('an entry whose stat failed sorts last, not as the oldest file in the world', () => {
    const view = dirView([e('a', { mtime: 0, statFailed: true }), e('b', { mtime: 3 })]);
    expect(view.shown.map(x => x.name)).toEqual(['b', 'a']);
  });

  it('cuts at the visible count and says how many more', () => {
    const view = dirView(Array.from({ length: 35 }, (_, i) => e(`f${i}`, { mtime: i })), 30);
    expect(view.shown).toHaveLength(30);
    expect(view.more).toBe(5);
  });
});

describe('refusals keep their names', () => {
  it('reads the bridge sentences', () => {
    expect(dirRefusal('Access denied: path outside user home directory')).toBe('denied');
    expect(dirRefusal('Directory does not exist')).toBe('missing');
    expect(dirRefusal('Path is not a directory')).toBe('notDir');
    expect(dirRefusal('dialog.readDir timed out')).toBe('timeout');
    expect(dirRefusal('EIO')).toBe('other');
    expect(openRefusal('Extension .exe not allowed for OS open — security restriction')).toBe('extension');
    expect(openRefusal('File does not exist')).toBe('missing');
  });
});

describe('paths', () => {
  it('goes up one folder and keeps a drive root listable', () => {
    expect(parentDir('C:\\Users\\me\\Factures')).toBe('C:\\Users\\me');
    expect(parentDir('C:\\Users')).toBe('C:\\');
    expect(parentDir('/home/me')).toBe('/home');
  });

  it('browsing never climbs above the attached folder', () => {
    expect(isInside('C:/Users/me/Factures', 'C:\\Users\\me\\Factures\\2026')).toBe(true);
    expect(isInside('C:/Users/me/Factures', 'C:/Users/me')).toBe(false);
    expect(isInside('C:/Users/me/Factures', 'C:/Users/me/Factures-old')).toBe(false);
  });
});
