// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * buildMailFrame, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario is one mail body and the images main fetched for it: styles
 * with remote and data `url(…)`, `@import`, cid / remote / data / SVG / empty
 * images (asked for or not, repeated, past the cap), links (http, mailto,
 * javascript, repeated, long labels), and attributes that name an address on
 * other elements. The record is the whole frame: the document, the links, the
 * remote images, the cids and the blocked count.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { buildMailFrame } from './mailHtml';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const GIF = 'data:image/gif;base64,R0lGODlh';
const SVG = 'data:image/svg+xml;base64,PHN2Zz4=';

interface Scenario { name: string; html: string; images?: Record<string, string> }

const SCENARIOS: Scenario[] = [
  { name: 'an empty body', html: '' },
  { name: 'plain text', html: 'Hello <b>world</b>' },
  {
    name: 'styles: an import, remote and data urls, inline and in a block',
    html: `<style>@import url("https://x.io/a.css"); .a{background:url('https://x.io/bg.png')} .b{background:url(${PNG})}</style>`
      + `<div style="background-image:url(https://x.io/t.gif); color: red">styled</div>`
      + `<p style="background:url( '${GIF}' )">data kept</p><span style="">empty style</span>`,
  },
  {
    name: 'images of every kind, some asked for',
    html: '<img src="cid:logo@x"><img src=" cid:<banner> "><img src="cid:logo@x"><img src="cid:">'
      + '<img src="https://x.io/a.png" alt="a"><img src="http://x.io/b.png"><img src="https://x.io/a.png">'
      + `<img src="${PNG}"><img src="${SVG}"><img src="/relative.png"><img>`
      + '<img src="https://x.io/c.png" width="10" usemap="#m" longdesc="https://x.io/d">',
    images: { 'cid:logo@x': PNG, 'cid:banner': SVG, 'https://x.io/a.png': GIF, 'https://x.io/c.png': 'not a data url' },
  },
  {
    name: 'more remote images than the cap',
    html: Array.from({ length: 45 }, (_, i) => `<img src="https://x.io/${i}.png">`).join(''),
    images: { 'https://x.io/44.png': PNG },
  },
  {
    name: 'links: http, https, repeated, mailto, javascript, empty, long label',
    html: '<a href="https://x.io/one">First   link\n here</a> <a href=" http://x.io/two ">Two</a>'
      + '<a href="https://x.io/one">again</a><a href="mailto:a@b.c">mail</a><a href="javascript:alert(1)">js</a>'
      + `<a>no href</a><a href="https://x.io/long" ping="https://t.io" target="_blank">${'word '.repeat(30)}</a>`
      + '<a href="HTTPS://X.IO/UPPER"><img src="https://x.io/in-link.png"></a>',
  },
  {
    name: 'other elements that name an address',
    html: '<table background="https://x.io/bg.png"><tr><td>cell</td></tr></table>'
      + '<blockquote cite="https://x.io/src">quoted</blockquote><div data-x="1" data="https://x.io">d</div>'
      + '<object data="https://x.io/o"></object><form action="https://x.io/f"><input></form>',
  },
  {
    name: 'forbidden tags and scripts',
    html: '<script>alert(1)</script><iframe src="https://x.io"></iframe><svg><circle/></svg><video src="https://x.io/v.mp4"></video>'
      + '<meta http-equiv="refresh" content="0;url=https://x.io"><link rel="stylesheet" href="https://x.io/s.css"><base href="https://x.io/">'
      + '<p onclick="x()">kept text</p>',
  },
];

function play(s: Scenario): unknown {
  return s.images ? buildMailFrame(s.html, s.images) : buildMailFrame(s.html);
}

const GOLDEN = join(__dirname, 'mailHtml.buildMailFrame.golden.json');

describe('buildMailFrame, pinned (golden)', () => {
  it('every mail body builds exactly the frame it built before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
