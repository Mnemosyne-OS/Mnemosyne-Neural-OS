// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CapturedMarkdown.test.tsx — a captured page read, not parsed by eye (doc 87
 * §7.9). What it owes: every block the extractor emits renders as its
 * element, an image is a chip with its alt (never an <img> — the CSP allows
 * no remote image), a link shows its text and never navigates, an image
 * inside a link stays inside the link, front matter becomes a provenance
 * line, and nested lists nest.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import CapturedMarkdown from './CapturedMarkdown';

afterEach(cleanup);

const md = [
  '---',
  'source: https://ghibli-park.jp/en/',
  'title: "Ghibli Park"',
  'captured: 2026-09-02T20:37:44.000Z',
  '---',
  '',
  '# Ghibli Park',
  '',
  'Opening **hours** and *tickets* with `code`.',
  'Second line of the same paragraph.',
  '',
  '## Areas',
  '',
  '- [![warehouse](https://x/mark01.png) Grand Warehouse](https://x/about/warehouse.html)',
  '- Hill of Youth',
  '  - Nested item',
  '',
  '1. first',
  '2. second',
  '',
  '> quoted line',
  '',
  '```',
  'raw code',
  '```',
  '',
  '| A | B |',
  '| --- | --- |',
  '| 1 | 2\\|3 |',
  '',
  '![ghibli park map](https://x/map.webp)',
  '',
  '---',
  '',
  '#### Deep heading',
].join('\n');

describe('CapturedMarkdown', () => {
  it('renders every block as its element, and no raw markup survives', () => {
    const { container } = render(<CapturedMarkdown text={md} />);
    expect(container.querySelector('h1')!.textContent).toBe('Ghibli Park');
    expect(container.querySelector('h2')!.textContent).toBe('Areas');
    expect(container.querySelector('h4')!.textContent).toBe('Deep heading');
    expect(container.querySelector('strong')!.textContent).toBe('hours');
    expect(container.querySelector('em')!.textContent).toBe('tickets');
    expect(container.querySelector('code')!.textContent).toBe('code');
    expect(container.querySelector('blockquote')!.textContent).toBe('quoted line');
    expect(container.querySelector('pre')!.textContent).toBe('raw code');
    expect(container.querySelector('table th')!.textContent).toBe('A');
    expect(container.querySelectorAll('table td')[1]!.textContent).toBe('2|3');
    expect(container.querySelector('ol')!.querySelectorAll('li')).toHaveLength(2);
    expect(container.querySelector('hr')).not.toBeNull();
    // The source is gone: no bracket syntax, no fence, no pipe row reaches the reader.
    const text = container.textContent ?? '';
    expect(text).not.toMatch(/\]\(|```|\| --- \|/);
  });

  it('an image is a chip with its alt — never an <img>; inside a link it stays inside the link', () => {
    const { container } = render(<CapturedMarkdown text={md} />);
    expect(container.querySelector('img')).toBeNull();
    const chips = container.querySelectorAll('[data-md="image"]');
    expect(Array.from(chips).map(c => c.textContent)).toEqual(['🖼 warehouse', '🖼 ghibli park map']);
    const link = container.querySelector('[data-md="link"]')!;
    expect(link.getAttribute('title')).toBe('https://x/about/warehouse.html');
    expect(link.querySelector('[data-md="image"]')).not.toBeNull();
    expect(link.textContent).toBe('🖼 warehouse Grand Warehouse');
    // The link IS an anchor now (it opens in the system browser), but a review is
    // still not a browser: the click handler never lets the page navigate.
    expect(link.tagName).toBe('A');
  });

  it('nested lists nest, and a soft line break stays inside the paragraph', () => {
    const { container } = render(<CapturedMarkdown text={md} />);
    const ul = container.querySelector('ul')!;
    expect(ul.children).toHaveLength(2);
    expect(ul.children[1]!.querySelector('ul li')!.textContent).toBe('Nested item');
    const p = container.querySelector('p')!;
    expect(p.querySelector('br')).not.toBeNull();
    expect(p.textContent).toContain('Second line of the same paragraph.');
  });

  it('a link opens in the system browser on click, and never navigates the page', () => {
    // Field 2026-09-02: « liens non cliquables ». The renderer must not
    // navigate (the review dialog would go with the page), so the OS opens it.
    const open = window.mnemo.openExternal as unknown as { mock: { calls: unknown[][] }; mockClear: () => void };
    open.mockClear();
    const { container } = render(<CapturedMarkdown text="See [the docs](https://docs.mnemosyne-os.io/) and [mail](mailto:a@b.c)." />);
    const links = container.querySelectorAll('[data-md="link"]');
    expect(links).toHaveLength(2);
    fireEvent.click(links[0]!);
    expect(open.mock.calls).toEqual([['https://docs.mnemosyne-os.io/']]);
    // Not http(s): nothing is handed to the OS, and no href sits in the DOM.
    fireEvent.click(links[1]!);
    expect(open.mock.calls).toHaveLength(1);
    expect(links[0]!.getAttribute('href')).toBe('https://docs.mnemosyne-os.io/');
    expect(links[1]!.getAttribute('href')).toBeNull();
  });

  it('front matter becomes a provenance line, not a raw block', () => {
    render(<CapturedMarkdown text={md} />);
    const front = screen.getByText(/ghibli-park\.jp\/en\//).closest('[data-md="front-matter"]')!;
    expect(front.textContent).toContain('source: https://ghibli-park.jp/en/');
    expect(front.textContent).toContain('title: Ghibli Park');
    expect(front.textContent).not.toContain('---');
  });

  it('plain text without any markup is a paragraph', () => {
    const { container } = render(<CapturedMarkdown text="Just words." />);
    expect(container.querySelector('p')!.textContent).toBe('Just words.');
    expect(container.querySelector('[data-md="front-matter"]')).toBeNull();
  });

  /**
   * A line that every block branch refuses AND the paragraph guard matches
   * used to leave `i` where it was: the loop spun forever, `blocks` grew
   * without bound, and the window stopped responding. The preview tab is the
   * DEFAULT one in the review, so a captured page carrying such a line froze
   * before anyone could reach Cancel — no error, no boundary, nothing to
   * catch. `"## "` is a heading marker the heading branch declines (it needs
   * a title) and the guard's `#{1,6}\s` still matches.
   *
   * These render at all, which is the whole assertion. A regression hangs the
   * worker instead of failing an expect.
   */
  it.each([
    ['a heading marker with no title', '## '],
    ['a lone hash and a tab', '#\t'],
    ['the deepest one', '###### '],
    ['it between real blocks', 'Before.\n\n### \n\nAfter.'],
  ])('never spins on %s', (_label, text) => {
    const { container } = render(<CapturedMarkdown text={text} />);
    expect(container.querySelector('[data-testid="captured-markdown"]')).not.toBeNull();
    // The line nothing claimed is SHOWN, not swallowed.
    expect(container.textContent).toContain('#');
  });

  it('the blocks around a bare marker still render', () => {
    const { container } = render(<CapturedMarkdown text={'Before.\n\n### \n\nAfter.'} />);
    const paras = [...container.querySelectorAll('p')].map(n => n.textContent);
    expect(paras).toContain('Before.');
    expect(paras).toContain('After.');
  });
});
