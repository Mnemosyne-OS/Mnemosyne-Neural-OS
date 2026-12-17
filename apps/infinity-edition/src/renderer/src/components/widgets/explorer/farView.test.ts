// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * farView.test.ts — what the explorer shows from afar, and in which order (doc 174 §21).
 */
import { describe, it, expect } from 'vitest';
import { farDocFormat, farMode, farNotes, nextVideo, noteExcerpt, noteTitle, NOTES_MAX } from './farView';
import type { ExplorerFileRow, ExplorerKind } from './explorerView';

const row = (name: string, kind: ExplorerKind): ExplorerFileRow =>
  ({ name, path: `C:\\F\\${name}`, kind, size: 1, mtime: 1, memory: 'none' });

describe('farMode', () => {
  const song = row('a.mp3', 'audio');
  const pic = row('b.jpg', 'image');
  const film = row('c.mp4', 'video');
  const note = row('d.md', 'doc');
  const pdf = row('e.pdf', 'doc');

  it('a film started from afar comes before everything, music included', () => {
    expect(farMode([song, film], true, film.path)).toBe('video');
  });

  it('a film that is not in the folder on screen is not drawn', () => {
    expect(farMode([song], true, 'C:\\Other\\x.mp4')).toBe('player');
    expect(farMode([pic], false, 'C:\\Other\\x.mp4')).toBe('sheet');
  });

  it('a queue is the deck, even when the folder on screen holds no sound', () => {
    // The queue outlives a change of folder (§14): the far view follows it.
    expect(farMode([pic, note], true, null)).toBe('player');
    expect(farMode([], true, null)).toBe('player');
  });

  it('sounds come before pictures, pictures before notes', () => {
    expect(farMode([pic, song, note], false, null)).toBe('sounds');
    expect(farMode([note, pic], false, null)).toBe('sheet');
    expect(farMode([note, pdf], false, null)).toBe('notes');
  });

  it('a folder of documents alone (PDF, Word, PowerPoint) gets its cards', () => {
    expect(farMode([pdf, row('f.zip', 'other')], false, null)).toBe('notes');
    expect(farMode([row('g.docx', 'doc')], false, null)).toBe('notes');
    expect(farMode([row('h.pptx', 'doc')], false, null)).toBe('notes');
  });

  it('a folder without sound, picture, note or document says its name alone', () => {
    expect(farMode([row('f.zip', 'other'), row('i.xlsx', 'doc')], false, null)).toBe('empty');
    expect(farMode([], false, null)).toBe('empty');
  });
});

describe('farNotes', () => {
  it('keeps notes and documents, nothing else, and no more than the cap', () => {
    const files = [row('x.pdf', 'doc'), row('y.zip', 'other'), ...Array.from({ length: NOTES_MAX + 3 }, (_, i) => row(`${i}.md`, 'doc'))];
    const notes = farNotes(files);
    expect(notes).toHaveLength(NOTES_MAX);
    expect(notes[0]?.name).toBe('x.pdf');
    expect(notes.some(n => n.name === 'y.zip')).toBe(false);
  });
});

describe('farDocFormat', () => {
  it('names the format of a PDF, a Word file and a deck, and nothing else', () => {
    expect(farDocFormat('a.PDF')).toBe('PDF');
    expect(farDocFormat('b.docx')).toBe('WORD');
    expect(farDocFormat('c.doc')).toBe('WORD');
    expect(farDocFormat('d.pptx')).toBe('PPT');
    expect(farDocFormat('e.md')).toBeNull();
    expect(farDocFormat('f.xlsx')).toBeNull();
  });
});

describe('nextVideo', () => {
  const v = [row('1.mp4', 'video'), row('2.mp4', 'video')];
  it('the next film, then nothing after the last', () => {
    expect(nextVideo(v, v[0]!.path)).toBe(v[1]!.path);
    expect(nextVideo(v, v[1]!.path)).toBeNull();
    expect(nextVideo(v, 'C:\\F\\gone.mp4')).toBeNull();
  });
});

describe('noteExcerpt', () => {
  it('takes the marks off and keeps the words', () => {
    const body = '# Titre\n\n> une citation\n- [x] fait **gras**\n1. voir [[Autre note|là]] et [site](https://x.y)\n`code` my_var';
    expect(noteExcerpt(body)).toEqual(['Titre', 'une citation', 'fait gras', 'voir là et site', 'code my_var']);
  });

  it('skips fenced code and blank lines, and stops at the line count', () => {
    const body = '```\nsecret()\n```\n\na\nb\nc';
    expect(noteExcerpt(body, 2)).toEqual(['a', 'b']);
  });

  it('an empty body gives no line', () => {
    expect(noteExcerpt('\n  \n')).toEqual([]);
  });
});

describe('noteTitle', () => {
  it('drops the extension only', () => {
    expect(noteTitle('Plan.v2.md')).toBe('Plan.v2');
    expect(noteTitle('Idée.MARKDOWN')).toBe('Idée');
  });
});
