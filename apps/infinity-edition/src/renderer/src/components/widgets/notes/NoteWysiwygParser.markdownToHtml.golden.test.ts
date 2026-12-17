// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * markdownToHtml, pinned before it is split (CONVENTIONS §4.3).
 *
 * KaTeX is replaced by a marker that says what it was asked (and throws on
 * demand), so the reference pins this file's reading of the note, not the
 * library's output. Each scenario is a note; lines that two readers could
 * both take sit next to each other (a rule and a bullet, a quote and a list,
 * a heading inside a list, a table after a checklist), so reordering the
 * readers changes the HTML. Recorded: the HTML, split into its lines.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi } from 'vitest';
import { join } from 'node:path';
import { markdownToHtml } from './NoteWysiwygParser';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

vi.mock('katex', () => ({
  default: {
    renderToString: (math: string, opts: { displayMode?: boolean }) => {
      if (math.includes('BOOM')) throw new Error('katex refused');
      return `<katex ${opts.displayMode ? 'block' : 'inline'}>${math}</katex>`;
    },
  },
}));

interface Scenario { name: string; md: string }

const SCENARIOS: Scenario[] = [
  { name: 'empty note', md: '' },
  { name: 'one plain line', md: 'Bonjour **tout** le *monde*' },
  { name: 'headings of every level, with a link and a highlight', md: '# Un\n## Deux [[Lien]]\n### Trois ==jaune==\n#### Quatre\n##### Cinq\n###### Six\n####### Sept' },
  {
    name: 'a heading holding a raw highlight with a remark',
    md: '## <mark class="hl-blue" data-remark="à voir">Bleu</mark> titre',
  },
  { name: 'rules and things that look like them', md: '---\n-----\n  ---  \n- - -\n***\n--' },
  { name: 'lists switching kind, then closed by each block', md: '- un\n- deux\n1. premier\n2. second\n- [ ] à faire\n- [x] fait\n* [X] aussi\n• puce\n# Titre\n- après titre\n---\n1. après règle\n> citation\n- après citation\n| a | b |\n- après table' },
  { name: 'nested and indented items', md: '  - indenté\n    1. numéroté\n\t- tab' },
  {
    name: 'math blocks: closed, unclosed, refused by katex, inline',
    md: 'avant $x^2$ et $ y $ et $a<b$\n$$\nE = mc^2\n$$\n- liste\n$$\nBOOM\n$$\ninline $BOOM$ ici\n$$\nnever closed\nstill math',
  },
  {
    name: 'callouts of every colour, and a plain quote',
    md: '> [!warning] Attention\n> ligne **un**\n> ligne deux\n\n> [!caution]\n> prudence\n\n> [!error] Erreur\n\n> [!danger] Danger\n> x\n\n> [!note] Note\n> corps\n\n> [!tip]\n\n> une citation\n> sur deux lignes\n>\n> [!notacallout because the first line] is not',
  },
  { name: 'tables', md: '| Nom | Prix |\n|---|---|\n| pain | **1** |\n| lait | 2 |\nsuite\n|seul|\n| --- | 1 |' },
  { name: 'code blocks: closed, after a list, unclosed', md: '```\nconst a = 1 < 2 && b;\n```\n- item\n```js\n# not a heading\n- not a list\n```\n```\nnever closed' },
  { name: 'blank lines between lists', md: '- a\n\n- b\n\n\n1. c' },
  { name: 'windows line ends', md: '# Titre\r\n- a\r\n\r\ntexte\r\n' },
  { name: 'inline: underline, code, wiki with label, escapes', md: '<u>sous</u> `code <b>` [[Cible|Libellé]] [[ espace ]] & <script> ==a== **b** *c*' },
  {
    name: 'a whole note',
    md: '# Courses\n\n- [ ] pain\n- [x] lait\n\n> [!info] Rappel\n> le marché ferme à 13h\n\n| Jour | Heure |\n|---|---|\n| lundi | 9h |\n\n1. un\n2. deux\n\n---\n\nFin avec $\\pi$.',
  },
];

function play(s: Scenario): unknown {
  return markdownToHtml(s.md).split('\n');
}

const GOLDEN = join(__dirname, 'NoteWysiwygParser.markdownToHtml.golden.json');

describe('markdownToHtml, pinned (golden)', () => {
  it('every scripted note renders exactly as before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
