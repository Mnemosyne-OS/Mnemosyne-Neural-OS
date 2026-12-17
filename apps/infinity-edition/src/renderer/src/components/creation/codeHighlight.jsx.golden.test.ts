// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * jsx (through `highlight(code, 'jsx' | 'html')`), pinned before it is split
 * (CONVENTIONS §4.3).
 *
 * Each scenario is a piece of code a model writes; the longer ones are also
 * coloured at many cut points, the way the screen colours a stream. Pieces
 * where two rungs compete: `<` after a value and after an operator, a `{`
 * inside a tag and among children, a `}` that closes an expression or a
 * block, `/>` against `/` alone, a closing tag at the root, a keyword against
 * a value word, a function name against a plain word.
 * Recorded: the tokens as `[kind, text]` pairs.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { highlight, type CodeLang } from './codeHighlight';
import { checkGolden, playTwice } from '../../testing/goldenKit';

const COMPONENT = `import { useState } from 'react';

// The list of books, filtered by author.
export default function Books({ items, onPick }) {
  const [author, setAuthor] = useState("");
  /* a block
     comment */
  const shown = items.filter((b) => b.author.includes(author) && b.year < 2000 || b.rating > 4);
  if (shown.length === 0) return <p className="empty">Rien à montrer</p>;
  return (
    <div className="books" data-count={shown.length}>
      <input value={author} onChange={(e) => setAuthor(e.target.value)} disabled />
      {shown.map((b) => (
        <Book key={b.id} {...b} onClick={() => onPick(b)}>
          {b.title} — {b.author} ({b.year ?? 'n/a'})
        </Book>
      ))}
      <>fragment {true ? <em>oui</em> : null}</>
    </div>
  );
}
`;

const HTML_DOC = `<!DOCTYPE html>
<html lang="fr">
<head><meta charset="utf-8"><title>Carnet</title></head>
<body class='main' hidden>
  <p>Texte {expr + 1} et <b>gras</b></p>
  <br/>
  <img src="a.png" alt='it\\'s' />
</body>
</html>`;

interface Scenario { name: string; code: string; lang: CodeLang; step?: number }

const SCENARIOS: Scenario[] = [
  { name: 'empty', code: '', lang: 'jsx' },
  { name: 'a component', code: COMPONENT, lang: 'jsx' },
  { name: 'a component, streamed', code: COMPONENT, lang: 'jsx', step: 37 },
  { name: 'an html document', code: HTML_DOC, lang: 'html' },
  { name: 'an html document, streamed', code: HTML_DOC, lang: 'html', step: 11 },
  { name: 'comparisons never open a tag', code: 'a < b; x<y; f() < 3; arr[0] < n; (a) <b; this < that; null<a; 1<2; "s" < t; `t` <u', lang: 'jsx' },
  { name: 'a tag after an operator or a keyword', code: 'x = <A/>; y = c ? <B/> : <C/>; z = d && <D/>; return <E/>; yield <F/>; [<G/>]; f(<H/>); {<I/>}; < J', lang: 'jsx' },
  { name: 'braces: blocks, objects, expressions in kids', code: 'if (a) { b = { c: 1 }; } <p>{ { d: 2 }.d }{ () => { return 1; } }</p> }', lang: 'jsx' },
  { name: 'a stray closing brace and a closing tag at the root', code: '} </div> x', lang: 'jsx' },
  { name: 'html: a closing tag at the root', code: '</div>text<p>in</p>', lang: 'html' },
  { name: 'strings: open at the end, escapes, template over lines', code: 'a = "x\\"y"; b = \'open\nc = `multi\nline ${v}`; d = "never closed', lang: 'jsx' },
  { name: 'numbers and value words', code: '0x1F 1.5e3 42n NaN Infinity undefined true false this', lang: 'jsx' },
  { name: 'keywords and functions', code: 'async function go() { await fetch (url); new Map(); typeof x; class K extends J {} }', lang: 'jsx' },
  { name: 'a tag left open at the end', code: 'return <div className="a" data-x={1', lang: 'jsx' },
  { name: 'a tag with odd characters', code: '<x:y a-b.c="1" @at #h $d=2 !e>', lang: 'html' },
  { name: 'comments: line at the end, block unclosed, a slash alone', code: 'a / b // tail\nc /* open', lang: 'jsx' },
  { name: 'html with a comment-like run among children', code: '<p>// not a comment /* nor this */</p>', lang: 'html' },
];

function cuts(code: string, step: number): number[] {
  const out: number[] = [];
  for (let k = step; k < code.length; k += step) out.push(k);
  return out;
}

const tokens = (code: string, lang: CodeLang) => highlight(code, lang).map((t) => [t.k, t.s]);

function play(s: Scenario): unknown {
  if (!s.step) return tokens(s.code, s.lang);
  // A cut changes only the end of the colouring: its count and its last tokens are what move.
  return cuts(s.code, s.step).map((k) => {
    const all = tokens(s.code.slice(0, k), s.lang);
    return { k, n: all.length, tail: all.slice(-4) };
  });
}

const GOLDEN = join(__dirname, 'codeHighlight.jsx.golden.json');

describe('jsx highlighting, pinned (golden)', () => {
  it('every scripted piece of code is coloured exactly as before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
