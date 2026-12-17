// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * mailText — a mail body as TEXT the window can show without a single network
 * request (doc 157).
 *
 * An HTML-only mail is turned into text through `DOMParser`: a parsed document
 * is inert (no script runs, no image, stylesheet or font is fetched), so
 * reading a mail never tells its sender it was opened. Images become an
 * `[image: alt]` mark. A link keeps its REAL address next to its words
 * (« texte <https://…> »): the label of an HTML link is whatever the sender
 * wanted it to say.
 *
 * Then the text is cut into segments; an `http(s)` address becomes a link
 * segment the window draws as a button showing that address, opened only on a
 * click (lib linkOpen → the host's openExternal, which checks the URL again).
 *
 * @module widgets/mail/mailText
 */

const BLOCK = new Set(['P', 'DIV', 'BR', 'LI', 'TR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE', 'TABLE', 'UL', 'OL', 'HR', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER']);
const SKIP = new Set(['SCRIPT', 'STYLE', 'HEAD', 'TITLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'IFRAME', 'OBJECT', 'EMBED']);

/** An HTML body as readable text. Never fetches anything. */
export function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: string[] = [];
  const visit = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      out.push((node.textContent ?? '').replace(/\s+/g, ' '));
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    const tag = el.tagName.toUpperCase();
    if (SKIP.has(tag)) return;
    if (tag === 'IMG') {
      const alt = (el.getAttribute('alt') ?? '').trim();
      out.push(alt ? `[image: ${alt}]` : '[image]');
      return;
    }
    if (tag === 'BR') { out.push('\n'); return; }
    const block = BLOCK.has(tag);
    if (block) out.push('\n');
    if (tag === 'LI') out.push('• ');
    const before = out.length;
    for (const c of Array.from(el.childNodes)) visit(c);
    if (tag === 'A') {
      const href = (el.getAttribute('href') ?? '').trim();
      const label = out.slice(before).join('').trim();
      // The real address beside the words, unless the words ARE the address.
      if (/^https?:\/\//i.test(href) && label !== href) out.push(` <${href}>`);
    }
    if (block) out.push('\n');
  };
  visit(doc.body ?? doc.documentElement);
  return out.join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** A piece of the body: text, or an address the window draws as a link button. */
export type MailSegment = { kind: 'text'; text: string } | { kind: 'link'; href: string };

const URL_RE = /https?:\/\/[^\s<>"'`]+/gi;

/** Cut text into text and link segments. Trailing punctuation stays out of the address. */
export function segmentsOf(text: string): MailSegment[] {
  const out: MailSegment[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const start = m.index ?? 0;
    let href = m[0];
    const trail = /[.,;:!?)\]}>]+$/.exec(href);
    if (trail) href = href.slice(0, -trail[0].length);
    if (start > last) out.push({ kind: 'text', text: text.slice(last, start) });
    out.push({ kind: 'link', href });
    last = start + href.length;
  }
  if (last < text.length) out.push({ kind: 'text', text: text.slice(last) });
  return out;
}

/** The text of a message, whatever its body kind. */
export function bodyText(m: { bodyKind: 'text' | 'html' | 'none'; body: string }): string {
  if (m.bodyKind === 'html') return htmlToText(m.body);
  if (m.bodyKind === 'text') return m.body.replace(/\r\n/g, '\n');
  return '';
}
