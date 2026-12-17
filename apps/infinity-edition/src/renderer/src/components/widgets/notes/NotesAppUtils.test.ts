// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NotesAppUtils.test — the frontmatter round trip, and the storage reads that
 * must never take the tree down.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { buildNoteFrontmatter, parseFrontmatter, readStoredList, readStoredMap, getSortedFiles } from './NotesAppUtils';

describe('storage reads never throw', () => {
  beforeEach(() => { localStorage.clear(); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('a corrupt list reads as empty, and says so', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    localStorage.setItem('k', '{oops');
    expect(readStoredList('k')).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('a list keeps its strings and drops the rest', () => {
    localStorage.setItem('k', '[1, "a", null, "b"]');
    expect(readStoredList('k')).toEqual(['a', 'b']);
  });

  it('a value that is not a list is not a list', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    localStorage.setItem('k', '{"a": 1}');
    expect(readStoredList('k')).toEqual([]);
    expect(readStoredList('missing')).toEqual([]);
  });

  it('a map keeps its string entries and drops the rest', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    localStorage.setItem('m', '{"a": "#fff", "b": 3}');
    expect(readStoredMap('m')).toEqual({ a: '#fff' });
    localStorage.setItem('m', '[]');
    expect(readStoredMap('m')).toEqual({});
    localStorage.setItem('m', 'not json');
    expect(readStoredMap('m')).toEqual({});
  });

  it('the tree still sorts when the pinned list is corrupt', () => {
    // getSortedFiles ran on every listing: a corrupt pinned list threw in it
    // and the tree never listed anything again.
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    localStorage.setItem('mnemo:notes_pinned_files', '{corrupt');
    const sorted = getSortedFiles('C:/n', [
      { name: 'b.md', path: 'C:/n/b.md', isDirectory: false },
      { name: 'a.md', path: 'C:/n/a.md', isDirectory: false },
    ]);
    expect(sorted.map(f => f.name)).toEqual(['a.md', 'b.md']);
  });
});

describe('properties another tool wrote survive a save', () => {
  const notion = '---\ntitle: Dune\nRating: 5\nStatus: Read\ntags:\n  - book\n  - sf\nDate finished: 2026-11-03\n---\nThoughts.';

  it('parseFrontmatter hands back the lines it does not edit, tags list excluded', () => {
    expect(parseFrontmatter(notion).extra).toBe('Rating: 5\nStatus: Read\nDate finished: 2026-11-03');
  });

  it('a rebuilt header keeps them, and reads back the same', () => {
    const p = parseFrontmatter(notion);
    const saved = buildNoteFrontmatter(p.title, p.spine, p.tags, p.extra) + p.markdown;
    expect(saved).toContain('Rating: 5\nStatus: Read\nDate finished: 2026-11-03\n---\n');
    const again = parseFrontmatter(saved);
    expect(again).toMatchObject({ title: 'Dune', tags: ['book', 'sf'], extra: p.extra, markdown: 'Thoughts.' });
  });

  it('a note with only the app keys has no extra, and its header is unchanged', () => {
    expect(parseFrontmatter('---\ntitle: A\ntags: [x]\n---\nb').extra).toBe('');
    expect(buildNoteFrontmatter('A', '', ['x'], '')).toBe('---\ntitle: A\ntags: [x]\n---\n');
  });
});

describe('parseFrontmatter', () => {
  it('reads title, spine and tags with a body', () => {
    const parsed = parseFrontmatter('---\ntitle: Hello\nspine: bugfix\ntags: [a, b]\n---\nbody text');
    expect(parsed).toEqual({ title: 'Hello', spine: 'BUGFIX', tags: ['a', 'b'], markdown: 'body text', extra: '' });
  });

  it('a note whose body is EMPTY still has its frontmatter read', () => {
    // The closing `---` used to require a body after it: an empty note came
    // back as "no frontmatter", its title lost, and the whole header shown as
    // text. The next save then built a SECOND header in front of the first.
    const parsed = parseFrontmatter('---\ntitle: Hello\ntags: [a]\n---\n');
    expect(parsed.title).toBe('Hello');
    expect(parsed.tags).toEqual(['a']);
    expect(parsed.markdown).toBe('');
  });

  it('a header with no newline after the closing fence is still a header', () => {
    const parsed = parseFrontmatter('---\ntitle: Hello\n---');
    expect(parsed.title).toBe('Hello');
    expect(parsed.markdown).toBe('');
  });

  it('saving an empty note twice never doubles the header', () => {
    const once = buildNoteFrontmatter('Hello', '', []) + '';
    const again = buildNoteFrontmatter(parseFrontmatter(once).title, '', []) + parseFrontmatter(once).markdown;
    expect(again).toBe(once);
    expect(again.match(/^---$/gm)?.length).toBe(2);
  });

  it('keeps CRLF files readable', () => {
    const parsed = parseFrontmatter('---\r\ntitle: Win\r\n---\r\nline');
    expect(parsed.title).toBe('Win');
    expect(parsed.markdown).toBe('line');
  });

  it('a body that starts with a rule is not mistaken for the header', () => {
    const parsed = parseFrontmatter('---\ntitle: X\n---\n---\nafter the rule');
    expect(parsed.title).toBe('X');
    expect(parsed.markdown).toBe('---\nafter the rule');
  });
});
