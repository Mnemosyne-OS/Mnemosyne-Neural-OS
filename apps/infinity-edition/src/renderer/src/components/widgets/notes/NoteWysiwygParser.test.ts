// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect } from 'vitest';
import { sanitizeEditorHtml, markdownToHtml, htmlToMarkdown, domToMarkdown } from './NoteWysiwygParser';

describe('sanitizeEditorHtml (HIGH-5 — WYSIWYG XSS)', () => {
  it('strips event-handler attributes', () => {
    const dirty = '<span data-target="x" onmouseover="alert(1)">[[x]]</span>';
    const clean = sanitizeEditorHtml(dirty);
    expect(clean).not.toContain('onmouseover');
    expect(clean).not.toContain('alert(1)');
    // The legitimate data attribute and content survive.
    expect(clean).toContain('data-target="x"');
  });

  it('removes <script> and <img onerror> payloads', () => {
    const dirty = '<div>hi</div><script>steal()</script><img src=x onerror="evil()">';
    const clean = sanitizeEditorHtml(dirty);
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('onerror');
    expect(clean).toContain('hi');
  });

  it('neutralizes attribute injection coming through a WikiLink target', () => {
    // The markdown pass escapes < > & but not quotes, so this breaks out of
    // data-target="..." into a live onmouseover *attribute* in the raw parse.
    const raw = document.createElement('div');
    raw.innerHTML = markdownToHtml('[[a" onmouseover="alert(1)]]');
    expect(raw.querySelector('[onmouseover]')).not.toBeNull(); // unsafe before sanitize

    // After sanitize, no element carries the event handler (the literal text
    // "onmouseover" may remain inert inside the visible label — that's fine).
    const clean = document.createElement('div');
    clean.innerHTML = sanitizeEditorHtml(markdownToHtml('[[a" onmouseover="alert(1)]]'));
    expect(clean.querySelector('[onmouseover]')).toBeNull();
    expect(clean.querySelector('.wysiwyg-wikilink')?.getAttribute('onmouseover')).toBeNull();
  });

  it('renders a highlight inside a heading without leaking the tag into the title', () => {
    // A heading whose text IS a highlight, as written in a real note. The
    // remark is long and holds spaces and dots: unescaped, its quotes ended
    // the data-heading attribute early and the tag's tail ("…Clustering">)
    // showed up inside the visible title.
    const remark = 'First contact at the meetup. To re-read v2.1';
    const md = `# <mark class="hl-blue" data-remark="${remark}">Léa Martin</mark> — Collaboration`;

    const container = document.createElement('div');
    container.innerHTML = sanitizeEditorHtml(markdownToHtml(md));

    // Heading level detection survives.
    const h1 = container.querySelector('h1');
    expect(h1).not.toBeNull();

    // The mark renders exactly like in a body paragraph: colour class + remark.
    const mark = h1?.querySelector('mark.hl-blue');
    expect(mark).not.toBeNull();
    expect(mark?.getAttribute('data-remark')).toBe(remark);
    expect(mark?.textContent).toBe('Léa Martin');

    // The visible title is ONLY the heading text — no attribute tail, no `">`.
    expect(h1?.textContent).toBe('Léa Martin — Collaboration');

    // The outline anchor holds the plain text, stripped of highlight syntax.
    expect(h1?.getAttribute('data-heading')).toBe('Léa Martin — Collaboration');
  });

  it('round-trips a highlighted heading back to the same markdown', () => {
    const md = '## <mark class="hl-green" data-remark="key person. follow up">Ada</mark> and others';
    expect(htmlToMarkdown(markdownToHtml(md)).trim()).toBe(md);
  });

  it('preserves the editor formatting vocabulary', () => {
    const html = markdownToHtml('# Title\n\n**bold** *italic* `code` ==hl==\n\n- [ ] todo');
    const clean = sanitizeEditorHtml(html);
    expect(clean).toContain('<strong>bold</strong>');
    expect(clean).toContain('<em>italic</em>');
    expect(clean).toContain('<code>code</code>');
    expect(clean).toContain('<mark');
    expect(clean).toContain('data-heading="Title"');
    // Checklist checkbox input survives sanitization.
    expect(clean).toContain('type="checkbox"');
  });
});

describe('checklist state comes from the live checkbox, never from its markup', () => {
  // The `checked` CONTENT attribute never changes when the human clicks: only
  // the `checked` property does. Reading the attribute back (through
  // innerHTML) made every uncheck re-serialise as `[x]`, so a task could be
  // done but never undone.
  const li = (html: string) => {
    const host = document.createElement('div');
    host.innerHTML = `<ul class="wysiwyg-checklist"><li>${html}<span>task</span></li></ul>`;
    return host;
  };

  it('an unchecked box that was rendered checked serialises as open', () => {
    const host = li('<input type="checkbox" checked/>');
    (host.querySelector('input') as HTMLInputElement).checked = false;
    expect(domToMarkdown(host)).toBe('- [ ] task');
  });

  it('a checked box that was rendered unchecked serialises as done', () => {
    const host = li('<input type="checkbox"/>');
    (host.querySelector('input') as HTMLInputElement).checked = true;
    expect(domToMarkdown(host)).toBe('- [x] task');
  });

  it('an untouched checked box stays done', () => {
    expect(domToMarkdown(li('<input type="checkbox" checked/>'))).toBe('- [x] task');
  });
});
