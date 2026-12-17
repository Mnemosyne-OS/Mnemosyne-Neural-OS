// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * codeHighlight.test.ts — the colours of the code a model writes on the
 * Création screen (doc 270 §14.13): nothing of the text lost or added, a JSX
 * tag told from a comparison, a CSS selector from a declaration, a JSON key
 * from a value, and a text cut anywhere still coloured.
 */
import { describe, expect, it } from 'vitest';
import { codeLang, highlight, tokenLines, type Token, type TokenKind } from './codeHighlight';

/** The texts of the tokens of `kind`, in order. */
const of = (tokens: Token[], kind: TokenKind) => tokens.filter((tok) => tok.k === kind).map((tok) => tok.s);

const SECTION = `function ItemList({ state, setState }) {
  // The items, newest first
  const items = state.items.filter((i) => i.qty > 0 && i.label !== "");
  return (
    <ul className="sec-ItemList" aria-label='list'>
      {items.map((i) => <li key={i.id}>{i.label} × {i.qty}</li>)}
      {items.length < 1 && <p>Rien encore</p>}
    </ul>
  );
}`;

describe('highlight', () => {
  it('gives back every character, in every language, cut anywhere', () => {
    const css = '.sec-A .item:hover { color: var(--accent); margin: 4px 0 !important; }\n@media (max-width: 700px) { .sec-A { gap: 2px; } }';
    const json = '{"name": "Ma liste", "rows": 3, "persist": true, "state": [null]}';
    for (const [code, lang] of [[SECTION, 'jsx'], [css, 'css'], [json, 'json'], ['<!DOCTYPE html><html><body>x</body></html>', 'html']] as const) {
      for (let cut = 0; cut <= code.length; cut += 7) {
        const part = code.slice(0, cut);
        expect(highlight(part, lang).map((tok) => tok.s).join('')).toBe(part);
      }
    }
  });

  it('colours a JSX section: keywords, strings, tags, attributes, functions, comments, and a < that compares', () => {
    const tokens = highlight(SECTION, 'jsx');
    expect(of(tokens, 'kw')).toEqual(['function', 'const', 'return']);
    expect(of(tokens, 'com')).toEqual(['// The items, newest first']);
    expect(of(tokens, 'fn')).toEqual(['ItemList', 'filter', 'map']);
    expect(of(tokens, 'str')).toEqual(['""', '"sec-ItemList"', "'list'"]);
    expect(of(tokens, 'attr')).toEqual(['className', 'aria-label', 'key']);
    expect(of(tokens, 'tag')).toEqual(['<ul', '>', '<li', '>', '</li>', '<p>', '</p>', '</ul>']);
    // `i.qty > 0` and `items.length < 1` compare: no tag opens there, and the text between tags stays text.
    expect(tokens.find((tok) => tok.s.includes('Rien encore'))!.k).toBeNull();
    expect(of(tokens, 'num')).toEqual(['0', '1']);
  });

  it('tells a selector from a declaration in CSS, nested or not', () => {
    const tokens = highlight('.sec-A .item:hover { color: var(--accent); margin: 4px 0 !important; }\n@media (max-width: 700px) { .sec-A { gap: 2px; } }', 'css');
    expect(of(tokens, 'tag')).toEqual(['.sec-A .item:hover', '.sec-A']);
    expect(of(tokens, 'attr')).toEqual(['color', '--accent', 'margin', 'gap']);
    expect(of(tokens, 'fn')).toEqual(['var']);
    expect(of(tokens, 'num')).toEqual(['4px', '0', '700px', '2px']);
    expect(of(tokens, 'kw')).toEqual(['!important', '@media']);
  });

  it('tells a JSON key from a value', () => {
    const tokens = highlight('{"name": "Ma liste", "rows": 3, "persist": true, "x": null}', 'json');
    expect(of(tokens, 'attr')).toEqual(['"name"', '"rows"', '"persist"', '"x"']);
    expect(of(tokens, 'str')).toEqual(['"Ma liste"']);
    expect(of(tokens, 'num')).toEqual(['3', 'true', 'null']);
  });

  it('colours a string still open at the end to the end, and an unknown language as plain text', () => {
    expect(highlight('const a = "pas fini', 'jsx').at(-1)).toEqual({ k: 'str', s: '"pas fini' });
    expect(highlight('<div className="a', 'jsx').at(-1)).toEqual({ k: 'str', s: '"a' });
    expect(highlight('du texte', codeLang('brainfuck'))).toEqual([{ k: null, s: 'du texte' }]);
    expect([codeLang('JSX'), codeLang('javascript'), codeLang('css'), codeLang('json'), codeLang('html')]).toEqual(['jsx', 'jsx', 'css', 'json', 'html']);
  });
});

describe('tokenLines', () => {
  it('cuts the tokens at each line break and keeps an empty line', () => {
    const lines = tokenLines(highlight('/* a\nb */\n\nconst x = 1;', 'jsx'));
    expect(lines.map((l) => l.map((tok) => tok.s).join(''))).toEqual(['/* a', 'b */', '', 'const x = 1;']);
    expect(lines[1]![0]!.k).toBe('com');
  });
});
