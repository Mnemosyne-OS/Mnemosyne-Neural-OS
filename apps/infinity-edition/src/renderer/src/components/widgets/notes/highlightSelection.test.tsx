// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * highlightSelection.test — painting, repainting and erasing a highlight.
 *
 * The old handler had two bugs the palette would have inherited: recolouring
 * replaced the mark with a plain text node built from `innerText` (dropping any
 * formatting inside it), and it could only ever paint one yellow.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { applyHighlight, clearHighlight, markAtSelection } from './highlightSelection';
import HighlightPalette from './HighlightPalette';
import { renderInlineWithAssociation } from './NoteMarkdownRenderer';

/** Puts a real selection over the text inside `host`, as the editor would. */
function selectInside(host: HTMLElement) {
  const range = document.createRange();
  range.selectNodeContents(host);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  return range;
}

function mountEditor(html: string) {
  const host = document.createElement('div');
  host.innerHTML = html;
  document.body.appendChild(host);
  return host;
}

// These tests put real nodes in the real document (a Selection needs them) —
// leaving them behind makes the NEXT test's query ambiguous.
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  window.getSelection()?.removeAllRanges();
});

describe('applyHighlight', () => {
  it('wraps the selection in a coloured mark', () => {
    const host = mountEditor('<p>a passage</p>');
    selectInside(host.querySelector('p') as HTMLElement);

    const mark = applyHighlight('green');

    expect(mark?.tagName).toBe('MARK');
    expect(mark?.className).toBe('hl-green');
    expect(host.querySelector('mark')?.textContent).toBe('a passage');
  });

  it('recolours in place, keeping the remark and the formatting inside', () => {
    const host = mountEditor('<p><mark class="hl-green" data-remark="why"><strong>bold</strong> bit</mark></p>');
    selectInside(host.querySelector('mark') as HTMLElement);

    const mark = applyHighlight('pink');

    expect(mark?.className).toBe('hl-pink');
    expect(mark?.getAttribute('data-remark')).toBe('why');
    expect(host.querySelector('mark strong')?.textContent).toBe('bold');
  });

  it('does nothing on an empty selection outside a highlight', () => {
    const host = mountEditor('<p>a passage</p>');
    window.getSelection()?.removeAllRanges();
    expect(applyHighlight('blue')).toBeNull();
    expect(host.querySelector('mark')).toBeNull();
  });
});

describe('clearHighlight', () => {
  it('keeps the text and the formatting, drops the mark', () => {
    const host = mountEditor('<p><mark class="hl-blue" data-remark="x">a <em>passage</em></mark></p>');
    selectInside(host.querySelector('mark') as HTMLElement);

    expect(clearHighlight()).toBe(true);
    expect(host.querySelector('mark')).toBeNull();
    expect(host.querySelector('em')?.textContent).toBe('passage');
    expect(host.querySelector('p')?.textContent).toBe('a passage');
  });

  it('leaves a mark that is not one of ours alone', () => {
    const host = mountEditor('<p><mark>foreign</mark></p>');
    selectInside(host.querySelector('mark') as HTMLElement);
    expect(clearHighlight()).toBe(false);
    expect(host.querySelector('mark')).not.toBeNull();
  });
});

describe('markAtSelection', () => {
  it('finds the highlight the caret sits inside', () => {
    const host = mountEditor('<p><mark class="hl-yellow">here</mark></p>');
    selectInside(host.querySelector('mark') as HTMLElement);
    expect(markAtSelection(window.getSelection())?.className).toBe('hl-yellow');
  });
});

describe('HighlightPalette', () => {
  it('offers every colour, plus a remark and an eraser', () => {
    const { container } = render(
      <HighlightPalette onPick={vi.fn()} onClear={vi.fn()} onRemark={vi.fn()} t={(k: string) => k} />,
    );
    const colors = [...container.querySelectorAll('[data-highlight-color]')]
      .map(el => el.getAttribute('data-highlight-color'));
    expect(colors).toEqual(['yellow', 'green', 'blue', 'pink', 'purple']);
    expect(container.querySelector('[data-highlight-action="remark"]')).toBeTruthy();
    expect(container.querySelector('[data-highlight-action="clear"]')).toBeTruthy();
  });
});

describe('the read-only renderer', () => {
  it('shows the colour, not just the text', () => {
    render(<div>{renderInlineWithAssociation('a <mark class="hl-green">passage</mark>', vi.fn())}</div>);
    expect(screen.getByText('passage').className).toBe('hl-green');
  });

  it('shows the remark without an editor — it is why the passage is marked', () => {
    render(<div>{renderInlineWithAssociation('<mark class="hl-blue" data-remark="a &amp; b">x</mark>', vi.fn())}</div>);
    expect(screen.getByText('x').getAttribute('title')).toBe('a & b');
  });

  it('still renders the plain ==highlight== form', () => {
    render(<div>{renderInlineWithAssociation('some ==marked== words', vi.fn())}</div>);
    expect(screen.getByText('marked').className).toBe('hl-yellow');
  });
});
