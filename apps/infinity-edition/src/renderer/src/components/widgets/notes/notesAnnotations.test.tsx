// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notesAnnotations.test — reading your annotations back, and finding them again.
 *
 * Marking a long note is half the gesture; the other half is re-reading what you
 * marked without walking the whole text. Two surfaces do that: the panel that
 * lists a note's highlights and their remarks, and the colour filter that finds
 * the NOTES carrying a colour.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { extractHighlights, hasHighlightColor } from './noteHighlights';
import { fileMatches, folderMatches, isFilterActive, type NotesFilter } from './notesFilter';
import NoteAnnotationsTab from './NoteAnnotationsTab';
import type { NoteFile } from './NotesAppTypes';

afterEach(cleanup);

const NOTE = [
  'A paragraph with ==a yellow one== in it.',
  'Then <mark class="hl-green">a green passage</mark>,',
  'and <mark class="hl-blue" data-remark="check the figure">a blue one</mark>.',
].join('\n');

describe('extractHighlights', () => {
  it('finds both spellings, in reading order', () => {
    expect(extractHighlights(NOTE).map(h => [h.color, h.text])).toEqual([
      ['yellow', 'a yellow one'],
      ['green', 'a green passage'],
      ['blue', 'a blue one'],
    ]);
  });

  it('carries the remark, decoded', () => {
    const [, , blue] = extractHighlights(NOTE);
    expect(blue?.remark).toBe('check the figure');
  });

  it('decodes a remark written with entities', () => {
    const [only] = extractHighlights('<mark class="hl-pink" data-remark="a &amp; b">x</mark>');
    expect(only?.remark).toBe('a & b');
  });

  it('gives identical passages distinct offsets, so two marks stay two marks', () => {
    const found = extractHighlights('==same== and ==same==');
    expect(found).toHaveLength(2);
    expect(found[0]?.offset).not.toBe(found[1]?.offset);
  });

  it('finds nothing in a note with no highlight', () => {
    expect(extractHighlights('# Title\n\nplain **text**')).toEqual([]);
  });
});

describe('hasHighlightColor', () => {
  it('matches the colour asked for', () => {
    expect(hasHighlightColor(NOTE, ['green'])).toBe(true);
    expect(hasHighlightColor(NOTE, ['purple'])).toBe(false);
  });

  it('counts the plain ==form== as yellow', () => {
    expect(hasHighlightColor('some ==marked== words', ['yellow'])).toBe(true);
  });

  it('an empty colour list is not a filter', () => {
    expect(hasHighlightColor('plain text', [])).toBe(true);
  });
});

describe('the tree filter', () => {
  const file = (name: string, path: string): NoteFile => ({ name, path, isDirectory: false });
  const filter = (over: Partial<NotesFilter> = {}): NotesFilter =>
    ({ query: '', mode: 'full', colors: [], ...over });

  it('is inactive until something is asked of it', () => {
    expect(isFilterActive(filter())).toBe(false);
    expect(isFilterActive(filter({ colors: ['green'] }))).toBe(true);
  });

  it('keeps a note carrying the colour', () => {
    expect(fileMatches(file('a.md', '/a.md'), NOTE, filter({ colors: ['green'] }))).toBe(true);
  });

  it('drops a note that has no highlight of that colour', () => {
    expect(fileMatches(file('a.md', '/a.md'), NOTE, filter({ colors: ['purple'] }))).toBe(false);
  });

  it('drops a note whose content is not loaded, rather than guessing', () => {
    // A colour filter is a claim about content. "Not read yet" is not "matches".
    expect(fileMatches(file('a.md', '/a.md'), undefined, filter({ colors: ['green'] }))).toBe(false);
  });

  it('combines with the query instead of replacing it', () => {
    expect(fileMatches(file('a.md', '/a.md'), NOTE, filter({ query: 'zebra', colors: ['green'] }))).toBe(false);
    expect(fileMatches(file('a.md', '/a.md'), NOTE, filter({ query: 'green', colors: ['green'] }))).toBe(true);
  });

  it('shows a folder when a note inside it carries the colour', () => {
    const tree = { '/notes': [file('a.md', '/notes/a.md')] };
    const contents = { '/notes/a.md': NOTE };
    const folder: NoteFile = { name: 'notes', path: '/notes', isDirectory: true };
    expect(folderMatches(folder, tree, contents, filter({ colors: ['blue'] }))).toBe(true);
    expect(folderMatches(folder, tree, contents, filter({ colors: ['pink'] }))).toBe(false);
  });

  it('never matches a folder on its NAME for a colour filter', () => {
    // "green" as a folder name says nothing about what is highlighted inside.
    const folder: NoteFile = { name: 'green', path: '/green', isDirectory: true };
    expect(folderMatches(folder, { '/green': [] }, {}, filter({ colors: ['green'] }))).toBe(false);
  });
});

describe('NoteAnnotationsTab', () => {
  const renderTab = (markdown: string, scroll = vi.fn()) => {
    const view = render(
      <NoteAnnotationsTab markdown={markdown} scrollToHighlight={scroll} removeHighlightAt={vi.fn()} t={(k: string) => k} />,
    );
    return { ...view, scroll };
  };

  it('lists every highlight, and the remarks with them', () => {
    renderTab(NOTE);
    expect(screen.getByText('a yellow one')).toBeTruthy();
    expect(screen.getByText('a green passage')).toBeTruthy();
    expect(screen.getByText('check the figure')).toBeTruthy();
  });

  it('says so when there is nothing marked, instead of showing an empty box', () => {
    renderTab('# Title\n\nplain text');
    expect(screen.getByText('notes.noAnnotations')).toBeTruthy();
  });

  it('offers only the colours the note actually uses', () => {
    const { container } = renderTab(NOTE);
    const chips = [...container.querySelectorAll('[data-annotation-filter]')]
      .map(el => el.getAttribute('data-annotation-filter'));
    expect(chips).toEqual(['yellow', 'green', 'blue']);
  });

  it('filters down to one colour, and back', () => {
    const { container } = renderTab(NOTE);
    fireEvent.click(container.querySelector('[data-annotation-filter="green"]') as Element);
    expect(screen.queryByText('a yellow one')).toBeNull();
    expect(screen.getByText('a green passage')).toBeTruthy();
    fireEvent.click(container.querySelector('[data-annotation-filter="green"]') as Element);
    expect(screen.getByText('a yellow one')).toBeTruthy();
  });

  it('asks the editor for the right one of two identical passages', () => {
    // Two identical passages are two marks; the panel must not always send the
    // editor to the first one. Position in the note is what tells them apart —
    // their text cannot (see highlightNavigation.test).
    const { container, scroll } = renderTab('==same== then ==same==');
    fireEvent.click(container.querySelector('[data-annotation-row="1"]') as Element);
    expect(scroll).toHaveBeenCalledWith(1, 'same');
  });
});
