// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * parseHtmlNode, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario is a piece of the editor's DOM built with innerHTML (and,
 * where the live editor differs from its markup, changed by hand: a checkbox
 * clicked off). Recorded: the Markdown of every top-level node, and of the
 * whole piece through domToMarkdown, or the error a node throws. Covers every
 * tag of the switch, the empty-children rungs, the marks with and without
 * colour and remark, the math and callout divs and blockquotes, lists with
 * whitespace between items, a wiki link by class, by target and by colour.
 *
 * jsdom has no `innerText`: it is read as `textContent` here, so the table,
 * the `$$` div, the PRE and the span-without-target paths give text instead
 * of throwing.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, beforeAll } from 'vitest';
import { join } from 'node:path';
import { parseHtmlNode, domToMarkdown } from './NoteWysiwygParser';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

beforeAll(() => {
  if (!('innerText' in HTMLElement.prototype)) {
    Object.defineProperty(HTMLElement.prototype, 'innerText', {
      configurable: true,
      get(this: HTMLElement) { return this.textContent ?? ''; },
    });
  }
});

interface Scenario { name: string; html: string; touch?: (root: HTMLElement) => void; extra?: () => Node[] }

const SCENARIOS: Scenario[] = [
  { name: 'inline marks', html: '<strong>gras</strong><b>bold</b><em>it</em><i>i</i><u>sous</u><code>x = 1</code>' },
  { name: 'inline marks with nothing inside', html: '<strong></strong><b></b><em></em><i></i><u></u><code></code><mark></mark>' },
  { name: 'nested inline marks', html: '<strong>a <em>b <code>c</code></em> d</strong>' },
  {
    name: 'marks: yellow, coloured, with a remark, yellow with a remark, no class',
    html: '<mark class="hl-yellow">jaune</mark><mark class="hl-green">vert</mark>'
      + '<mark class="hl-blue" data-remark="à revoir &quot;vite&quot; &amp; bien">bleu</mark>'
      + '<mark class="hl-yellow" data-remark="  note  ">jaune noté</mark><mark>sans classe</mark>'
      + '<mark class="hl-pink" data-remark="   ">rose vide</mark>',
  },
  { name: 'headings', html: '<h1>Titre</h1><h2>Deux</h2><h3>Trois <em>it</em></h3><h4>4</h4><h5>5</h5><h6>6</h6>' },
  { name: 'paragraphs and divs', html: '<p>para</p><p><br></p><div>ligne</div><div><br></div><div></div>' },
  {
    name: 'math: a block div, a $$ div, an inline span',
    html: '<div class="obsidian-math" data-math="  E = mc^2  "><span>rendered</span></div>'
      + '<div>$$ a^2 + b^2 $$</div>'
      + '<div class="obsidian-math"></div>'
      + '<p>avant <span class="obsidian-math-inline" data-math="x_1">r</span> après</p>'
      + '<span class="obsidian-math-inline">no data</span>',
  },
  {
    name: 'callouts and quotes',
    html: '<blockquote class="obsidian-callout" data-callout-type="WARNING" data-callout-title="Attention"><strong>💡 Attention</strong><div>ligne un<br>ligne deux</div></blockquote>'
      + '<blockquote data-callout-type="TIP"><div><em>astuce</em></div></blockquote>'
      + '<blockquote class="obsidian-callout"><strong>no body</strong></blockquote>'
      + '<blockquote>citation<br>sur deux lignes</blockquote>'
      + '<blockquote></blockquote>',
  },
  { name: 'breaks and rules', html: 'texte<br>suite<hr>fin' },
  {
    name: 'lists: bullets, ordered, whitespace between items',
    html: '<ul>\n<li>un</li>\n<li>deux <strong>gras</strong></li>\n</ul><ol>\n<li>premier</li>\n<li>second</li>\n</ol><ul>texte libre<li>item</li></ul>',
  },
  {
    name: 'checklist: checked, unchecked, clicked off after rendering',
    html: '<ul class="wysiwyg-checklist"><li><input type="checkbox" checked><span>fait</span></li><li><input type="checkbox"><span>à faire</span></li><li id="clicked"><input type="checkbox" checked><span>décoché</span></li></ul>',
    touch: (root) => { (root.querySelector('#clicked input') as HTMLInputElement).checked = false; },
  },
  { name: 'a lone li outside any list', html: '<li>orphelin</li>' },
  { name: 'pre', html: '<pre><code>const a = 1;\nconst b = 2;</code></pre><pre></pre>' },
  {
    name: 'spans: wiki link by class, by target, by colour, plain',
    html: '<span class="wysiwyg-wikilink" data-target="Lyon">[[Lyon]]</span>'
      + '<span data-target="">[[Vide]]</span>'
      + '<span class="wysiwyg-wikilink">[[Sans cible]]</span>'
      + '<span style="color: var(--accent-info-text)">[[Coloré]]</span>'
      + '<span style="color: red">rouge</span><span>simple</span>',
  },
  {
    name: 'tables',
    html: '<table><tbody><tr><th>Nom</th><th>Prix</th></tr><tr><td>pain</td><td>1|2</td></tr><tr><td> lait </td><td></td></tr></tbody></table>'
      + '<table></table>',
  },
  { name: 'unknown tags fall through to their children', html: '<section><article>dedans <b>gras</b></article></section><a href="#">lien</a>' },
  {
    name: 'not elements: a comment and a bare text node',
    html: '<!-- note -->texte',
    extra: () => [document.createComment('alone'), document.createTextNode('nu'), document.createTextNode('')],
  },
  {
    name: 'a whole note',
    html: '<h2>Courses</h2><ul class="wysiwyg-checklist"><li><input type="checkbox" checked><span>pain</span></li></ul>'
      + '<div>Voir <span class="wysiwyg-wikilink" data-target="Recettes">[[Recettes]]</span> et <mark class="hl-green">ça</mark>.</div>'
      + '<blockquote class="obsidian-callout" data-callout-type="NOTE" data-callout-title="Rappel"><div>le marché ferme à 13h</div></blockquote>'
      + '<p><br></p><ol><li>un</li></ol><hr><pre>code</pre>',
  },
];

const outcome = (f: () => string): unknown => {
  try { return f(); } catch (err) { return { threw: (err as Error).message }; }
};

function play(s: Scenario): unknown {
  const root = document.createElement('div');
  root.innerHTML = s.html;
  s.touch?.(root);
  const nodes = [...root.childNodes, ...(s.extra?.() ?? [])];
  return {
    nodes: nodes.map((n) => outcome(() => parseHtmlNode(n))),
    whole: outcome(() => domToMarkdown(root)),
  };
}

const GOLDEN = join(__dirname, 'NoteWysiwygParser.parseHtmlNode.golden.json');

describe('parseHtmlNode, pinned (golden)', () => {
  it('every scripted piece of the editor reads back exactly as before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
