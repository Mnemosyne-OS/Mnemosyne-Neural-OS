// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * noteHighlights.test — a highlight has to survive being saved.
 *
 * Everything in this editor round-trips through Markdown: what you see is
 * parsed to HTML, edited as HTML, and serialised back to the file. A colour or
 * a remark that the serialiser does not know about does not "look wrong" — it
 * is silently gone at the next keystroke, which is the worst way to lose an
 * annotation you spent a reading on.
 */
import { describe, it, expect } from 'vitest';
import { markdownToHtml, htmlToMarkdown } from './NoteWysiwygParser';
import { HIGHLIGHT_COLORS, highlightMarkdown, colorOfMark, decodeAttribute, escapeAttribute } from './noteHighlights';

/** md → html → md, the trip a note makes every time it is opened and saved. */
const roundTrip = (md: string) => htmlToMarkdown(markdownToHtml(md)).trim();

describe('highlightMarkdown', () => {
  it('keeps the short form for a plain yellow highlight', () => {
    // Every note already written in the workspace uses it, and so does every
    // other markdown editor.
    expect(highlightMarkdown('yellow', 'text')).toBe('==text==');
  });

  it('writes a colour as inline HTML — which is still Markdown', () => {
    expect(highlightMarkdown('green', 'text')).toBe('<mark class="hl-green">text</mark>');
  });

  it('carries the remark on the highlight itself', () => {
    expect(highlightMarkdown('blue', 'text', 'check this'))
      .toBe('<mark class="hl-blue" data-remark="check this">text</mark>');
  });

  it('escapes a remark that would break out of its attribute', () => {
    const md = highlightMarkdown('pink', 'text', 'he said "no" & <left>');
    expect(md).toContain('data-remark="he said &quot;no&quot; &amp; &lt;left&gt;"');
  });
});

describe('the Markdown round trip', () => {
  it.each([...HIGHLIGHT_COLORS])('keeps a %s highlight', color => {
    const md = highlightMarkdown(color, 'a passage');
    expect(roundTrip(md)).toBe(md);
  });

  it('keeps a remark attached to its passage', () => {
    const md = highlightMarkdown('green', 'a passage', 'why it matters');
    expect(roundTrip(md)).toBe(md);
  });

  it('keeps a remark containing quotes and an ampersand', () => {
    const md = highlightMarkdown('blue', 'a passage', 'he said "yes" & meant it');
    expect(roundTrip(md)).toBe(md);
  });

  it('leaves an old ==highlight== exactly as it was', () => {
    expect(roundTrip('some ==marked== words')).toBe('some ==marked== words');
  });

  it('survives a highlight sitting inside a sentence with other formatting', () => {
    const md = `**bold** and <mark class="hl-purple">marked</mark> and *italic*`;
    expect(roundTrip(md)).toBe(md);
  });
});

describe('markdownToHtml', () => {
  it('paints the colour with a class, not an inline style', () => {
    // The inline style it used to emit could not be themed, and pinned every
    // highlight to one yellow.
    const html = markdownToHtml('<mark class="hl-green">x</mark>');
    expect(html).toContain('class="hl-green"');
    expect(html).not.toContain('background: rgba(255, 235, 59');
  });

  it('decodes the remark back into a real attribute value', () => {
    const html = markdownToHtml('<mark class="hl-blue" data-remark="a &amp; b">x</mark>');
    const el = document.createElement('div');
    el.innerHTML = html;
    expect(el.querySelector('mark')?.getAttribute('data-remark')).toBe('a & b');
  });
});

describe('colorOfMark', () => {
  it('reads the colour off a live element', () => {
    const el = document.createElement('mark');
    el.className = 'hl-pink';
    expect(colorOfMark(el)).toBe('pink');
  });

  it('returns null for a mark that is not one of ours', () => {
    const el = document.createElement('mark');
    el.className = 'something-else';
    expect(colorOfMark(el)).toBeNull();
  });
});

describe('attribute encoding', () => {
  it('is reversible', () => {
    const text = 'quotes " ampersand & angle < >';
    expect(decodeAttribute(escapeAttribute(text))).toBe(text);
  });

  it('decodes &amp; last, so an escaped entity is not double-decoded', () => {
    // "&amp;quot;" must come back as the literal text &quot;, not as a quote.
    expect(decodeAttribute(escapeAttribute('&quot;'))).toBe('&quot;');
  });
});
