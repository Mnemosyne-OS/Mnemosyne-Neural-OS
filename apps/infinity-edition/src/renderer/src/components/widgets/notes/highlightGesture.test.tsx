// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * highlightGesture.test — highlighting the CONTENT of a note, the way it is done.
 *
 * The machinery worked and the feature did not exist: the palette lived behind
 * one grey pen among twenty grey pens in the toolbar, and nobody looks there.
 * You select the words and expect the colours to be at the words.
 *
 * So this pins the gesture end to end — select in the editor, the bubble
 * appears at the selection, a colour marks the passage — and the toolbar route,
 * which must keep working for a caret that is already inside a highlight.
 */
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { render, fireEvent, act, cleanup } from '@testing-library/react';
import { renderHook } from '@testing-library/react';
import WysiwygToolbar from './WysiwygToolbar';
import RemarkPopover from './RemarkPopover';
import { useSelectionHighlight } from './useSelectionHighlight';
import { ensureHighlight, removeHighlight, selectContentsOf } from './highlightSelection';

// jsdom has no layout: every box is 0x0 and Range has no getBoundingClientRect
// at all. The hook's job is to place a bubble, so the geometry is stubbed —
// what is under test is WHEN it reports an anchor, not the pixel it picks.
beforeAll(() => {
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ left: 100, top: 200, width: 180, height: 18, right: 280, bottom: 218 }),
  });
});

/** A contenteditable holding a paragraph, as the note editor has. */
function mountEditor(html = '<p>Ce document presente l audit fonctionnel</p>') {
  const host = document.createElement('div');
  host.contentEditable = 'true';
  host.innerHTML = html;
  document.body.appendChild(host);
  return host;
}

/** Selects everything inside one element (a mark, typically). */
function selectInside(el: HTMLElement) {
  const range = document.createRange();
  range.selectNodeContents(el);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  document.dispatchEvent(new Event('selectionchange'));
}

/** Selects the paragraph's text, as dragging across it would. */
function selectParagraph(host: HTMLElement) {
  const range = document.createRange();
  range.selectNodeContents(host.querySelector('p') as HTMLElement);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  document.dispatchEvent(new Event('selectionchange'));
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  window.getSelection()?.removeAllRanges();
});

describe('the toolbar route', () => {
  it('paints the selected text of the note', () => {
    const host = mountEditor();
    selectParagraph(host);
    const onInput = vi.fn();
    const { container } = render(
      <WysiwygToolbar
        editorRef={{ current: host } as React.RefObject<HTMLDivElement>}
        onSave={vi.fn()} handleWysiwygInput={onInput} onEditRemark={vi.fn()} t={(k: string) => k}
      />,
    );

    fireEvent.mouseDown(container.querySelector('[data-toolbar-action="highlight"]') as Element);
    fireEvent.mouseDown(container.querySelector('[data-highlight-color="green"]') as Element);

    expect(host.querySelector('mark')?.className).toBe('hl-green');
    expect(host.querySelector('mark')?.textContent).toContain('Ce document');
    // The note is only saved if the editor is told the DOM changed.
    expect(onInput).toHaveBeenCalled();
  });

  it('does not lose the selection when the palette opens', () => {
    // mousedown's default action moves the caret — prevented, or the passage is
    // deselected before a colour can be picked.
    const host = mountEditor();
    selectParagraph(host);
    const { container } = render(
      <WysiwygToolbar
        editorRef={{ current: host } as React.RefObject<HTMLDivElement>}
        onSave={vi.fn()} handleWysiwygInput={vi.fn()} onEditRemark={vi.fn()} t={(k: string) => k}
      />,
    );
    const opener = container.querySelector('[data-toolbar-action="highlight"]') as Element;
    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    opener.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});

describe('useSelectionHighlight', () => {
  it('reports an anchor when text is selected in the note', () => {
    const host = mountEditor();
    const { result } = renderHook(() => useSelectionHighlight({ current: host }));

    act(() => selectParagraph(host));

    expect(result.current.anchor).not.toBeNull();
  });

  it('reports nothing for a caret with no selection', () => {
    const host = mountEditor();
    const { result } = renderHook(() => useSelectionHighlight({ current: host }));
    act(() => {
      const range = document.createRange();
      range.setStart(host.querySelector('p') as Node, 0);
      range.collapse(true);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
    });
    expect(result.current.anchor).toBeNull();
  });

  it('ignores a selection made OUTSIDE the note', () => {
    // Selecting a file name in the sidebar must not raise a highlighter over it.
    const host = mountEditor();
    const elsewhere = mountEditor('<p>a sidebar row</p>');
    const { result } = renderHook(() => useSelectionHighlight({ current: host }));

    act(() => selectParagraph(elsewhere));

    expect(result.current.anchor).toBeNull();
  });

  it('dismisses on demand, so painting closes the bubble', () => {
    const host = mountEditor();
    const { result } = renderHook(() => useSelectionHighlight({ current: host }));
    act(() => selectParagraph(host));
    act(() => result.current.dismiss());
    expect(result.current.anchor).toBeNull();
  });
});

describe('taking a highlight off', () => {
  /** The panel that clicking a highlight opens. */
  const renderPanel = (markHtml: string) => {
    const host = mountEditor(`<p>before ${markHtml} after</p>`);
    const mark = host.querySelector('mark') as HTMLElement;
    const onRemoveHighlight = vi.fn();
    const onRecolor = vi.fn();
    const view = render(
      <RemarkPopover
        mark={mark} anchor={{ left: 10, top: 10, bottom: 28 }}
        onSave={vi.fn()} onRecolor={onRecolor} onRemoveHighlight={onRemoveHighlight}
        onClose={vi.fn()} t={(k: string) => k}
      />,
    );
    return { ...view, host, mark, onRemoveHighlight, onRecolor };
  };

  it('offers the way out, in the panel clicking a highlight opens', () => {
    // It used to offer only "remove the REMARK" — a highlight was a one-way door.
    const { container, onRemoveHighlight } = renderPanel('<mark class="hl-green">marked</mark>');
    const button = container.querySelector('[data-remark-action="remove-highlight"]');
    expect(button).toBeTruthy();
    fireEvent.click(button as Element);
    expect(onRemoveHighlight).toHaveBeenCalled();
  });

  it('offers recolouring from the same panel', () => {
    const { container, onRecolor } = renderPanel('<mark class="hl-green">marked</mark>');
    fireEvent.click(container.querySelector('[data-remark-color="blue"]') as Element);
    expect(onRecolor).toHaveBeenCalledWith('blue');
  });

  it('removeHighlight keeps the text and everything formatted inside it', () => {
    const host = mountEditor('<p><mark class="hl-blue" data-remark="x">a <strong>bold</strong> bit</mark></p>');
    const mark = host.querySelector('mark') as HTMLElement;

    expect(removeHighlight(mark)).toBe(true);

    expect(host.querySelector('mark')).toBeNull();
    expect(host.querySelector('strong')?.textContent).toBe('bold');
    expect(host.querySelector('p')?.textContent).toBe('a bold bit');
  });

  it('refuses to unwrap a <mark> that is not one of ours', () => {
    const host = mountEditor('<p><mark>foreign</mark></p>');
    expect(removeHighlight(host.querySelector('mark') as HTMLElement)).toBe(false);
    expect(host.querySelector('mark')).not.toBeNull();
  });
});

describe('colour then remark, without choosing the colour twice', () => {
  it('a remark keeps the colour the passage already has', () => {
    // The complaint: pick green, ask for a remark, and the passage turned
    // yellow — so the colour had to be picked again after every remark.
    const host = mountEditor('<p><mark class="hl-green">a green passage</mark></p>');
    selectInside(host.querySelector('mark') as HTMLElement);

    const mark = ensureHighlight('yellow');

    expect(mark?.className).toBe('hl-green');
    expect(host.querySelectorAll('mark')).toHaveLength(1);
  });

  it('still highlights when there is nothing marked yet', () => {
    const host = mountEditor();
    selectParagraph(host);

    const mark = ensureHighlight('yellow');

    expect(mark?.className).toBe('hl-yellow');
    expect(host.querySelector('mark')?.textContent).toContain('Ce document');
  });

  it('the toolbar route does not repaint either', () => {
    const host = mountEditor('<p><mark class="hl-blue">marked</mark></p>');
    selectInside(host.querySelector('mark') as HTMLElement);
    const onEditRemark = vi.fn();
    const { container } = render(
      <WysiwygToolbar
        editorRef={{ current: host } as React.RefObject<HTMLDivElement>}
        onSave={vi.fn()} handleWysiwygInput={vi.fn()} onEditRemark={onEditRemark} t={(k: string) => k}
      />,
    );

    fireEvent.mouseDown(container.querySelector('[data-toolbar-action="highlight"]') as Element);
    fireEvent.mouseDown(container.querySelector('[data-highlight-action="remark"]') as Element);

    expect(host.querySelector('mark')?.className).toBe('hl-blue');
    expect(onEditRemark).toHaveBeenCalledWith(host.querySelector('mark'));
  });

  it('leaves the painted passage selected, so the bubble stays on it', () => {
    // Wrapping a selection consumes it: without this, one colour per selection
    // and every follow-up needed a fresh click on the mark.
    const host = mountEditor('<p><mark class="hl-pink">marked</mark></p>');
    const mark = host.querySelector('mark') as HTMLElement;

    selectContentsOf(mark);

    const selection = window.getSelection();
    expect(selection?.isCollapsed).toBe(false);
    expect(selection?.toString()).toBe('marked');
  });
});
