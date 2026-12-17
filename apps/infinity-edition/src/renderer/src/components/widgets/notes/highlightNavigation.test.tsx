// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * highlightNavigation.test — clicking a mark in the panel lands on that mark.
 *
 * The panel listed the highlights and clicking one did nothing: the target was
 * matched by TEXT and reached with scrollIntoView, and both were wrong. Text
 * cannot tell two identical passages apart (and a colour filter shifted the
 * count), and scrollIntoView decides for itself which of a dozen nested flex
 * panes should move — in this layout, none of them.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/react';
import { markdownToHtml } from './NoteWysiwygParser';
import { findHighlightElement } from './noteHighlights';
import NoteAnnotationsTab from './NoteAnnotationsTab';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

/** The editor's DOM for a note, built the way the editor builds it. */
function renderNote(markdown: string) {
  const host = document.createElement('div');
  host.innerHTML = markdownToHtml(markdown);
  document.body.appendChild(host);
  return host;
}

const NOTE = [
  'A paragraph with ==a yellow one== in it.',
  'Then <mark class="hl-green">a green passage</mark>,',
  'and <mark class="hl-blue" data-remark="check the figure">a blue one</mark>.',
].join('\n');

describe('findHighlightElement', () => {
  it('lands on the n-th mark of the note', () => {
    const host = renderNote(NOTE);
    expect(findHighlightElement(host, 0, 'a yellow one')?.textContent).toBe('a yellow one');
    expect(findHighlightElement(host, 1, 'a green passage')?.className).toBe('hl-green');
    expect(findHighlightElement(host, 2, 'a blue one')?.className).toBe('hl-blue');
  });

  it('tells two identical passages apart', () => {
    // Text alone cannot: both marks read the same, and the panel row that was
    // clicked is the SECOND one.
    const host = renderNote('==same== and later ==same==');
    const marks = [...host.querySelectorAll('mark')];
    expect(findHighlightElement(host, 1, 'same')).toBe(marks[1]);
  });

  it('falls back to the text when the counts drifted', () => {
    // A highlight split across a paragraph break is two marks in the DOM and
    // one entry in the list — past that point the index is off by one.
    const host = renderNote('==first== then <mark class="hl-pink">the target</mark>');
    expect(findHighlightElement(host, 7, 'the target')?.className).toBe('hl-pink');
  });

  it('returns null for a note with no highlight at all', () => {
    expect(findHighlightElement(renderNote('plain text'), 0, 'nothing')).toBeNull();
  });
});

describe('NoteAnnotationsTab — what it asks for', () => {
  it('asks for the row it displays, by position in the note', () => {
    const scroll = vi.fn();
    const { container } = render(
      <NoteAnnotationsTab markdown={NOTE} scrollToHighlight={scroll} removeHighlightAt={vi.fn()} t={(k: string) => k} />,
    );
    fireEvent.click(container.querySelector('[data-annotation-row="2"]') as Element);
    expect(scroll).toHaveBeenCalledWith(2, 'a blue one');
  });

  it('keeps the note-wide position while a colour is filtered in', () => {
    // Counting inside the filtered subset made the blue row ask for highlight 0.
    const scroll = vi.fn();
    const { container } = render(
      <NoteAnnotationsTab markdown={NOTE} scrollToHighlight={scroll} removeHighlightAt={vi.fn()} t={(k: string) => k} />,
    );
    fireEvent.click(container.querySelector('[data-annotation-filter="blue"]') as Element);
    // Only the blue row is left, and it is still the third highlight of the note.
    const rows = container.querySelectorAll('[data-annotation-row]');
    expect(rows).toHaveLength(1);
    fireEvent.click(rows[0] as Element);
    expect(scroll).toHaveBeenCalledWith(2, 'a blue one');
  });
});
