// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Doc 157 lot 2, the pure half: an HTML mail made safe to show (mailHtml), and
 * the drafts of « répondre à tous » / « continuer » (mailboxModel).
 */
import { describe, it, expect } from 'vitest';
import { buildMailFrame, FRAME_CSP, MAX_REMOTE_IMAGES } from './mailHtml';
import { htmlOf, isOwnAddress, replyAllDraft, resumeDraft, type MailMessage } from './mailboxModel';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

describe('buildMailFrame', () => {
  it('the frame carries its own CSP: nothing from the network, data: images only', () => {
    const f = buildMailFrame('<p>x</p>');
    expect(f.srcDoc).toContain(`content="${FRAME_CSP}"`);
    expect(FRAME_CSP).toMatch(/^default-src 'none'; img-src data:;/);
    expect(f.srcDoc).toContain('<meta name="referrer" content="no-referrer">');
  });
  it('⛔ scripts, forms, frames, media, base/meta/link and event handlers are gone', () => {
    const f = buildMailFrame('<script>x()</script><form action="https://e.co"><input></form><iframe src="https://e.co"></iframe><video src="https://e.co/v"></video><base href="https://e.co/"><link rel="stylesheet" href="https://e.co/a.css"><img src="x" onerror="x()"><svg><image href="https://e.co/i"/></svg>');
    expect(f.srcDoc).not.toMatch(/<script|<form|<input|<iframe|<video|<base|<link|onerror|<svg|https:\/\/e\.co/i);
  });
  it('a remote image loses its address unless main fetched it; srcset never survives', () => {
    const html = '<img src="https://t.co/p.gif" srcset="https://t.co/2x.gif 2x" alt="p">';
    const blocked = buildMailFrame(html);
    expect(blocked.remote).toEqual(['https://t.co/p.gif']);
    expect(blocked.blocked).toBe(1);
    expect(blocked.srcDoc).not.toMatch(/https:\/\/t\.co/);
    expect(blocked.srcDoc).toContain('alt="p"');
    const shown = buildMailFrame(html, { 'https://t.co/p.gif': PNG });
    expect(shown.srcDoc).toContain(`src="${PNG}"`);
    expect(shown.blocked).toBe(0);
    expect(shown.srcDoc).not.toMatch(/srcset/);
  });
  it('an image map entry that is not a raster data URL is never set as a source', () => {
    const f = buildMailFrame('<img src="https://t.co/p.gif">', { 'https://t.co/p.gif': 'https://t.co/p.gif' });
    expect(f.srcDoc).not.toMatch(/src="https/);
    expect(f.blocked).toBe(1);
  });
  it('cid: images: listed, and drawn from the data URL main gave', () => {
    const f = buildMailFrame('<img src="cid:logo@x"><img src="cid:<b@x>">', { 'cid:logo@x': PNG });
    expect(f.cids).toEqual(['logo@x', 'b@x']);
    expect(f.srcDoc).toContain(`src="${PNG}"`);
    expect(f.blocked).toBe(1);
  });
  it('the author\'s own data: images stay when raster; SVG and others go', () => {
    expect(buildMailFrame(`<img src="${PNG}">`).srcDoc).toContain(`src="${PNG}"`);
    const svg = buildMailFrame('<img src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=">');
    expect(svg.srcDoc).not.toContain('data:image/svg');
    expect(svg.blocked).toBe(1);
  });
  it('every url(…) of a style becomes none (unless a raster data: image), @import is dropped', () => {
    const f = buildMailFrame(`<style>@import url(https://e.co/a.css); @import "https://e.co/b.css"; body{background:url("https://e.co/bg.png")} i{background:url(${PNG})}</style><p style="background: url(https://e.co/x.png) no-repeat">x</p>`);
    expect(f.srcDoc).not.toMatch(/https:\/\/e\.co|@import/);
    expect(f.srcDoc).toContain(`url(${PNG})`);
    expect(f.srcDoc).toContain('background: none no-repeat');
  });
  it('🚨 a link is inert: no href, its REAL address as the tooltip and in the list, one number per address', () => {
    const f = buildMailFrame('<a href="https://evil.example/login">Votre banque</a> <a href="https://evil.example/login">ici</a> <a href="https://b.co">B</a> <a href="mailto:x@y.co">mail</a> <a href="javascript:alert(1)">js</a>');
    expect(f.srcDoc).not.toMatch(/href=/);
    expect(f.srcDoc).toContain('title="https://evil.example/login"');
    expect(f.links).toEqual([{ n: 1, href: 'https://evil.example/login', label: 'Votre banque' }, { n: 2, href: 'https://b.co', label: 'B' }]);
    expect(f.srcDoc.match(/\[1\]/g)).toHaveLength(2);
    expect(f.srcDoc).not.toContain('javascript:');
  });
  it('the remote images offered are capped', () => {
    const many = Array.from({ length: MAX_REMOTE_IMAGES + 5 }, (_, i) => `<img src="https://c.co/${i}.png">`).join('');
    const f = buildMailFrame(many);
    expect(f.remote).toHaveLength(MAX_REMOTE_IMAGES);
    expect(f.blocked).toBe(MAX_REMOTE_IMAGES + 5);
  });
  it('building never touches the live document (no element, no request)', () => {
    const before = document.querySelectorAll('img').length;
    buildMailFrame('<img src="https://t.co/p.gif">');
    expect(document.querySelectorAll('img').length).toBe(before);
  });
});

const MSG: MailMessage = {
  uid: 7, from: { name: 'Léa', address: 'lea@ex.com' }, to: [{ address: 'ada@gmail.com' }, { address: 'bob@ex.com' }],
  cc: [{ address: 'A.D.A+news@googlemail.com' }, { address: 'bob@ex.com' }, { address: 'cid@ex.com' }], bcc: [], replyTo: null,
  subject: 'Devis', date: '2026-10-10T09:00:00.000Z', messageId: '<abc@ex.com>', bodyKind: 'text', body: 'b', truncated: false,
  html: null, htmlTruncated: false, inline: [], attachments: [], seen: 'marked',
};
const t = (k: string) => k;

describe('« répondre à tous » and « continuer »', () => {
  it('« self » is the account, its +tag, and for Gmail its dotted / googlemail forms', () => {
    expect(isOwnAddress('ada+x@gmail.com', 'ada@gmail.com')).toBe(true);
    expect(isOwnAddress('a.d.a@googlemail.com', 'ada@gmail.com')).toBe(true);
    expect(isOwnAddress('TONY@ex.com', 'tony@ex.com')).toBe(true);
    expect(isOwnAddress('t.ony@ex.com', 'tony@ex.com')).toBe(false);
    expect(isOwnAddress('tony@ex.com', null)).toBe(false);
  });
  it('reply-all: To = the sender, Cc = the others once, never the account', () => {
    const d = replyAllDraft(MSG, 'b', 'ada@gmail.com', t, 'fr');
    expect(d.to).toBe('lea@ex.com');
    expect(d.cc).toBe('bob@ex.com, cid@ex.com');
    expect(d.inReplyTo).toBe('<abc@ex.com>');
  });
  it('reply-all on a mail the account sent: it goes back to the recipients', () => {
    const sent = { ...MSG, from: { address: 'ada@gmail.com' }, to: [{ address: 'a@ex.com' }, { address: 'b@ex.com' }], cc: [] };
    const d = replyAllDraft(sent, 'b', 'ada@gmail.com', t, 'fr');
    expect(d.to).toBe('a@ex.com');
    expect(d.cc).toBe('b@ex.com');
  });
  it('« continuer »: the draft whole, the thread rebuilt from its In-Reply-To, the old one to supersede', () => {
    const draft = { ...MSG, to: [{ address: 'a@ex.com' }], cc: [{ address: 'c@ex.com' }], bcc: [{ address: 'b@ex.com' }], inReplyTo: '<o@ex.com>' };
    expect(resumeDraft(draft, 'texte', { uidValidity: '9', uid: 3 })).toEqual({
      kind: 'draft', to: 'a@ex.com', cc: 'c@ex.com', bcc: 'b@ex.com', subject: 'Devis', body: 'texte',
      inReplyTo: '<o@ex.com>', references: ['<o@ex.com>'], supersedes: { uidValidity: '9', uid: 3 },
    });
    const plain = resumeDraft({ ...MSG, cc: [], to: [] }, '', { uidValidity: '', uid: 1 });
    expect(plain).not.toHaveProperty('inReplyTo');
    expect(plain).not.toHaveProperty('cc');
  });
  it('htmlOf: the body when it IS the HTML, the alternative otherwise', () => {
    expect(htmlOf({ bodyKind: 'html', body: '<p>', html: null })).toBe('<p>');
    expect(htmlOf({ bodyKind: 'text', body: 't', html: '<b>' })).toBe('<b>');
    expect(htmlOf({ bodyKind: 'text', body: 't', html: null })).toBeNull();
  });
});
