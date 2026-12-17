// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readDisplayBlock, splitInlineMath, type MathSegment } from './markdownMath';

const maths = (line: string) =>
  splitInlineMath(line).filter((s): s is Extract<MathSegment, { kind: 'math' }> => s.kind === 'math');

describe('splitInlineMath — the four spellings', () => {
  it.each([
    ['soit $x^2$ ici', 'x^2', false],
    [String.raw`soit \(x^2\) ici`, 'x^2', false],
    ['soit $$x^2$$ ici', 'x^2', true],
    [String.raw`soit \[x^2\] ici`, 'x^2', true],
  ])('%s', (line, tex, display) => {
    const found = maths(line);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ tex, display });
  });

  it('keeps the text around a formula, in order', () => {
    expect(splitInlineMath('a $b$ c').map(s => s.kind)).toEqual(['text', 'math', 'text']);
  });

  it('reads two formulas on one line', () => {
    expect(maths('$a$ et $b$').map(m => m.tex)).toEqual(['a', 'b']);
  });
});

describe('splitInlineMath — a dollar is also money', () => {
  it.each([
    'it costs $5 and $10',
    'ça coûte 5$ ou 10$',
    'from $5-$10 per month',
    'a $ b $ c',
    String.raw`an escaped \$x\$ stays text`,
    '$$ alone',
    String.raw`price \$a$ ok`,
    '$x $ y',
  ])('%s stays text', (line) => {
    expect(maths(line)).toHaveLength(0);
  });

  it('a formula that starts with a digit is still a formula', () => {
    expect(maths('soit $2x+1$')).toHaveLength(1);
  });
});

describe('readDisplayBlock', () => {
  it('reads $$ … $$ over several lines', () => {
    const lines = ['intro', '$$', String.raw`\sum_{i=1}^n i`, '$$', 'after'];
    expect(readDisplayBlock(lines, 1)).toEqual({ tex: String.raw`\sum_{i=1}^n i`, next: 4, after: '' });
  });

  it(String.raw`reads \[ … \] with content on the delimiter lines`, () => {
    const lines = [String.raw`\[ a +`, String.raw`b \]`];
    expect(readDisplayBlock(lines, 0)).toEqual({ tex: 'a +\nb', next: 2, after: '' });
  });

  it('an unclosed block (still streaming) is not a formula yet', () => {
    expect(readDisplayBlock(['$$', 'x^2'], 0)).toBeNull();
  });

  it('a block closed on its own line is left to the inline pattern', () => {
    expect(readDisplayBlock(['$$x$$'], 0)).toBeNull();
  });

  it('an empty block is not a formula', () => {
    expect(readDisplayBlock(['$$', '$$'], 0)).toBeNull();
  });
});

describe('doc 136 pass — the edges found on 05/10', () => {
  it('an escaped dollar inside a formula does not close it', () => {
    expect(maths(String.raw`$\$5 + \$10$`).map(m => m.tex)).toEqual([String.raw`\$5 + \$10`]);
    expect(maths(String.raw`$a\$b$ c`).map(m => m.tex)).toEqual([String.raw`a\$b`]);
  });

  it('"max $$$" is no formula', () => {
    expect(maths('éco / standard / max $$$')).toEqual([]);
  });

  it('readDisplayBlock returns the text after the closing delimiter', () => {
    expect(readDisplayBlock(['$$', 'x^2', '$$ où x est la largeur'], 0)).toEqual({ tex: 'x^2', next: 3, after: ' où x est la largeur' });
  });

  it('a block closed on its first line is the inline pattern\'s, even with a $$ further down', () => {
    expect(readDisplayBlock(['$$x$$ suite', 'texte', '$$'], 0)).toBeNull();
  });
});

