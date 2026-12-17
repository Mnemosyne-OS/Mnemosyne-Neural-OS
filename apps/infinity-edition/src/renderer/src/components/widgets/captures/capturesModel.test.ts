// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { burstOf, filterCaptures, headlineOf, picturePath, type CaptureItem } from './capturesModel';

function item(id: string, over: Partial<CaptureItem> = {}): CaptureItem {
  return {
    id, folder: 'inbox', createdAt: 0, updatedAt: 0, title: '', note: '', width: 10, height: 10,
    region: { x: 0, y: 0, w: 10, h: 10, displayId: '1', scaleFactor: 1 }, marks: [], forAgent: null,
    status: 'new', seenBy: [], done: null, hasMarked: false, dir: 'C:\\h\\.mnemosyne\\captures\\inbox', ...over,
  };
}

describe('capturesModel', () => {
  it('shows the marked picture when there is one', () => {
    expect(picturePath(item('a', { hasMarked: true }))).toBe('C:\\h\\.mnemosyne\\captures\\inbox\\a.marked.png');
    expect(picturePath(item('a', { hasMarked: true }), false)).toBe('C:\\h\\.mnemosyne\\captures\\inbox\\a.png');
    expect(picturePath(item('b', { dir: '/h/c/ui' }))).toBe('/h/c/ui/b.png');
  });
  it('filters by folder and status', () => {
    const xs = [item('a'), item('b', { folder: 'ui', status: 'done' }), item('c', { folder: 'ui' })];
    expect(filterCaptures(xs, 'ui', 'all').map((c) => c.id)).toEqual(['b', 'c']);
    expect(filterCaptures(xs, null, 'new').map((c) => c.id)).toEqual(['a', 'c']);
  });
  it('the headline is the title, else the first comment, else the note', () => {
    expect(headlineOf({ title: '', note: 'n', marks: [{ n: 1, kind: 'pin', x: 0, y: 0, color: '#000000', comment: '  ' }, { n: 2, kind: 'pin', x: 0, y: 0, color: '#000000', comment: 'deux\ntrois' }] })).toBe('deux');
    expect(headlineOf({ title: '', note: 'la note', marks: [] })).toBe('la note');
  });
  it('the burst is the newest first, capped, with the count of new', () => {
    const xs = [item('a', { createdAt: 1 }), item('b', { createdAt: 3, status: 'seen' }), item('c', { createdAt: 2 })];
    const b = burstOf(xs, 2);
    expect(b.tiles.map((c) => c.id)).toEqual(['b', 'c']);
    expect(b).toMatchObject({ fresh: 2, total: 3 });
  });
});
