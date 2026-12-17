// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import MiniMarkdown from './MiniMarkdown';
import { MAX_TEX_CHARS } from './markdownMath';

/** Waits for the KaTeX chunk, then returns every rendered formula. */
async function renderedMath(container: HTMLElement, count: number) {
  await waitFor(() => expect(container.querySelectorAll('[data-math]')).toHaveLength(count));
  return [...container.querySelectorAll('[data-math]')];
}

describe('MiniMarkdown — formulas', () => {
  it('draws an inline formula with KaTeX, and keeps the sentence around it', async () => {
    const { container } = render(<MiniMarkdown text="l'aire vaut $\pi r^2$ ici" />);
    const [math] = await renderedMath(container, 1);
    expect(math?.getAttribute('data-math')).toBe('inline');
    expect(math?.querySelector('.katex')).not.toBeNull();
    expect(container.textContent).toContain("l'aire vaut");
    expect(container.textContent).toContain('ici');
  });

  it('draws a displayed block over several lines', async () => {
    const { container } = render(<MiniMarkdown text={'avant\n$$\n\\int_0^1 f(x)\\,dx\n$$\naprès'} />);
    const [math] = await renderedMath(container, 1);
    expect(math?.getAttribute('data-math')).toBe('display');
    expect(math?.querySelector('.katex-display')).not.toBeNull();
    expect(container.textContent).toContain('après');
  });

  it('a code span keeps its dollars', async () => {
    const { container } = render(<MiniMarkdown text={'run `echo $HOME$` then $x$'} />);
    await renderedMath(container, 1);
    expect(container.querySelector('code')?.textContent).toBe('echo $HOME$');
  });

  it('a code block keeps its dollars', async () => {
    const { container } = render(<MiniMarkdown text={'```\n$$x$$\n```\n$y$'} />);
    await renderedMath(container, 1);
    expect(container.querySelector('pre')?.textContent).toBe('$$x$$');
  });

  it('a product is not read as italics', async () => {
    const { container } = render(<MiniMarkdown text="$a*b$ et $c*d$" />);
    await renderedMath(container, 2);
    expect(container.querySelector('em')).toBeNull();
  });

  it('money stays text', () => {
    render(<MiniMarkdown text="it costs $5 and $10" />);
    expect(screen.getByText('it costs $5 and $10')).toBeTruthy();
  });

  it('an unclosed block while streaming stays as its source, never an error box', async () => {
    const { container } = render(<MiniMarkdown text={'$$\n\\frac{a}{'} />);
    expect(container.textContent).toContain('$$');
    expect(container.querySelector('[data-math]')).toBeNull();
    expect(container.querySelector('.katex-error')).toBeNull();
  });

  it('a formula inside bold, italics or a link is drawn too', async () => {
    const { container } = render(<MiniMarkdown text={'**Résultat : $x = 2$** puis *soit $y$* et [voir $z^2$](https://example.org)'} />);
    await renderedMath(container, 3);
    expect(container.querySelector('strong [data-math]')).not.toBeNull();
    expect(container.querySelector('em [data-math]')).not.toBeNull();
    expect(container.querySelector('a [data-math]')).not.toBeNull();
    expect(container.querySelector('strong')?.textContent).toContain('Résultat');
  });

  it('a note link draws its formula too', async () => {
    const { container } = render(<MiniMarkdown text={'voir [la note $z^2$](notes/a.md)'} />);
    await renderedMath(container, 1);
    expect(container.querySelector('a [data-math]')).not.toBeNull();
  });

  it('the text after a closing $$ stays on screen once the formula is drawn', async () => {
    const { container } = render(<MiniMarkdown text={'$$\nx^2\n$$ où x est la largeur\nsuite'} />);
    await renderedMath(container, 1);
    expect(container.textContent).toContain('où x est la largeur');
    expect(container.textContent).toContain('suite');
  });

  it('an empty pair of delimiters stays as text, never a hole', async () => {
    const { container } = render(<MiniMarkdown text={String.raw`a $$ $$ b \( \) c $x$`} />);
    await renderedMath(container, 1);
    expect(container.textContent).toContain('a $$ $$ b');
    expect(container.textContent).toContain(String.raw`\( \) c`);
  });

  it('"max $$$" is text, not a formula made of one dollar', async () => {
    const { container } = render(<MiniMarkdown text="éco / standard / max $$$ et $x$" />);
    await renderedMath(container, 1);
    expect(container.textContent).toContain('max $$$');
    expect(container.querySelector('.katex-error')).toBeNull();
  });

  it('a link or a picture written in the TeX is refused (trust stays false)', async () => {
    const { container } = render(<MiniMarkdown text={String.raw`$\href{javascript:alert(1)}{x}$ et $\includegraphics{https://e.org/a.png}$`} />);
    await renderedMath(container, 2);
    expect(container.querySelector('a')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
  });

  it('the same TeX inline and displayed is drawn twice, each in its mode (the cache key holds the mode)', async () => {
    const { container } = render(<MiniMarkdown text={'$x+1$\n\n$$x+1$$'} />);
    const [inline, display] = await renderedMath(container, 2);
    expect(inline?.querySelector('.katex-display')).toBeNull();
    expect(display?.querySelector('.katex-display')).not.toBeNull();
  });

  it('a formula past the size cap is shown as its source, never handed to KaTeX', async () => {
    const { container } = render(<MiniMarkdown text="$y$" />);
    await renderedMath(container, 1);
    const long = 'a+'.repeat(MAX_TEX_CHARS);
    const second = render(<MiniMarkdown text={`$${long}a$`} />);
    expect(second.container.querySelector('[data-math]')).toBeNull();
    expect(second.container.querySelector('[data-math-source]')?.textContent).toBe(`$${long}a$`);
  });

  it('a user-set size is capped (\\rule{500em} is not a 500em block)', async () => {
    const { container } = render(<MiniMarkdown text={String.raw`$\rule{500em}{500em}$`} />);
    const [math] = await renderedMath(container, 1);
    expect(math?.querySelector('.katex-html')?.innerHTML).not.toContain('500em');
  });

  it('KaTeX is never imported statically by MiniMarkdown (it loads on the first formula)', () => {
    const src = readFileSync(resolve(__dirname, 'MiniMarkdown.tsx'), 'utf8');
    expect(src).not.toMatch(/^import[^;]*['"](?:katex|\.\/katexRender)['"]/m);
    expect(src).toContain("import('./katexRender')");
  });
});
