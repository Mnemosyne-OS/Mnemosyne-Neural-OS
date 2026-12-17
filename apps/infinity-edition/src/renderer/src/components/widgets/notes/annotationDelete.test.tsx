// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * annotationDelete.test — taking a mark off from the panel, once, with a way
 * to stop being asked.
 *
 * The list showed the marks and could not remove one: the only delete lived in
 * the popover you reach by clicking the passage in the text, which is the thing
 * the panel exists to save you from. And a confirmation in front of the note
 * would hide the very passage being removed, so it asks inside the row.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import NoteAnnotationsTab from './NoteAnnotationsTab';
import { extractHighlights, withoutHighlight } from './noteHighlights';

const NOTE = [
  'A paragraph with ==a yellow one== in it.',
  'and <mark class="hl-blue" data-remark="check the figure">a blue one</mark>.',
].join('\n');

beforeEach(() => localStorage.clear());
afterEach(cleanup);

function renderTab(markdown = NOTE) {
  const remove = vi.fn();
  const view = render(
    <NoteAnnotationsTab
      markdown={markdown} scrollToHighlight={vi.fn()} removeHighlightAt={remove}
      t={(k: string) => k}
    />,
  );
  return { ...view, remove };
}

describe('removing a mark from the panel', () => {
  it('asks before removing — the row says so, in place', () => {
    const { container, remove } = renderTab();
    fireEvent.click(container.querySelector('[data-annotation-delete="1"]') as Element);

    expect(screen.getByText('notes.removeAnnotationAskRemark')).toBeTruthy();
    expect(remove).not.toHaveBeenCalled();
  });

  it('names the remark when there is one to lose', () => {
    const { container } = renderTab();
    fireEvent.click(container.querySelector('[data-annotation-delete="0"]') as Element);
    // Highlight 0 has no remark: the question must not promise to remove one.
    expect(screen.getByText('notes.removeAnnotationAsk')).toBeTruthy();
  });

  it('removes the one that was asked about', () => {
    const { container, remove } = renderTab();
    fireEvent.click(container.querySelector('[data-annotation-delete="1"]') as Element);
    fireEvent.click(container.querySelector('[data-annotation-confirm="1"]') as Element);
    expect(remove).toHaveBeenCalledWith(1, 'a blue one');
  });

  it('cancels without touching anything', () => {
    const { container, remove } = renderTab();
    fireEvent.click(container.querySelector('[data-annotation-delete="0"]') as Element);
    fireEvent.click(container.querySelector('[data-annotation-cancel="1"]') as Element);
    expect(remove).not.toHaveBeenCalled();
    expect(screen.queryByText('notes.removeAnnotationAsk')).toBeNull();
  });

  it('stops asking when told to, and remembers it', () => {
    const { container, remove } = renderTab();
    fireEvent.click(container.querySelector('[data-annotation-delete="0"]') as Element);
    fireEvent.click(container.querySelector('[data-annotation-dont-ask="1"]') as Element);
    fireEvent.click(container.querySelector('[data-annotation-confirm="1"]') as Element);
    expect(remove).toHaveBeenCalledWith(0, 'a yellow one');

    // The next delete goes straight through, in this session…
    fireEvent.click(container.querySelector('[data-annotation-delete="1"]') as Element);
    expect(remove).toHaveBeenCalledTimes(2);
    // …and in the next one.
    expect(localStorage.getItem('mnemo:notes_annotation_delete_skip_confirm')).toBe('true');
  });

  it('honours the remembered choice from a previous session', () => {
    localStorage.setItem('mnemo:notes_annotation_delete_skip_confirm', 'true');
    const { container, remove } = renderTab();
    fireEvent.click(container.querySelector('[data-annotation-delete="0"]') as Element);
    expect(remove).toHaveBeenCalledWith(0, 'a yellow one');
    expect(screen.queryByText('notes.removeAnnotationAsk')).toBeNull();
  });
});

describe('withoutHighlight', () => {
  /** The n-th highlight of NOTE, or a failure that names what is missing. */
  const highlightAt = (index: number) => {
    const found = extractHighlights(NOTE)[index];
    if (!found) throw new Error(`NOTE has no highlight at ${index}`);
    return found;
  };

  it('keeps the text and drops the mark around it', () => {
    expect(withoutHighlight(NOTE, highlightAt(0))).toContain('A paragraph with a yellow one in it.');
  });

  it('drops the remark with the highlight it was attached to', () => {
    const out = withoutHighlight(NOTE, highlightAt(1));
    expect(out).toContain('and a blue one.');
    expect(out).not.toContain('data-remark');
  });

  it('refuses to cut when the offset no longer points at that highlight', () => {
    // The note was edited elsewhere since the panel read it; cutting blind would
    // mangle a different passage.
    const edited = 'Some words added.\n' + NOTE;
    expect(withoutHighlight(edited, highlightAt(0))).toBe(edited);
  });
});
