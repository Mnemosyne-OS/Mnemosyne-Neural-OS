// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * mailHtml — an HTML mail made safe to SHOW (doc 157): sanitized, emptied of
 * every address that would make a request, and wrapped in a document for a
 * sandboxed `srcdoc` frame.
 *
 * Three walls, each enough on its own for one threat:
 *  1. The frame (MailHtmlView): `sandbox=""` — no script, no form, no popup,
 *     no navigation of the window, and an OPAQUE origin (no access to the app).
 *  2. The CSP. A srcdoc document inherits the window's policy (img-src 'self'
 *     data: …), and the meta below narrows it further: `default-src 'none'`,
 *     images from `data:` only. No network request can leave the frame.
 *  3. This file. DOMPurify (its safe defaults, plus forms, frames, media and
 *     `<base>`/`<meta>`/`<link>` forbidden), then a pass over the result in an
 *     INERT document (DOMParser: nothing it holds ever loads): every remote
 *     image loses its address unless the person asked for it (and then it is a
 *     `data:` URL fetched by main), every `url(…)` in a style becomes `none`,
 *     every link loses its `href`.
 *
 * 🚨 Links. A frame without scripts cannot tell the window it was clicked, and
 * a sandboxed frame CAN still navigate itself to an `href` (a request). So a
 * link inside the frame is inert: its real address is its tooltip and a number
 * `[n]` beside its words, and the clickable list under the frame (in the
 * window, not in the frame) shows that real address and opens it through the
 * host's openExternal (which checks the URL again).
 *
 * Pure apart from DOMPurify; the sanitized string never touches the live
 * document (DOMPurify's string mode and DOMParser both work in inert documents).
 *
 * @module widgets/mail/mailHtml
 */
import DOMPurify from 'dompurify';

/** The frame's own policy: nothing from the network, images and fonts from data: only. */
export const FRAME_CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'";

/** At most this many remote images are offered for « Afficher les images ». */
export const MAX_REMOTE_IMAGES = 40;

/** The raster `data:` images an author may inline; anything else (SVG included) is dropped. */
const DATA_IMAGE = /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i;

/** Attributes that name an address the browser would fetch or navigate to. */
const URL_ATTRS = ['href', 'src', 'srcset', 'background', 'poster', 'action', 'formaction', 'xlink:href', 'cite', 'longdesc', 'usemap', 'data', 'ping', 'lowsrc', 'dynsrc'];

/** One link of the mail, as the list under the frame shows it. */
export interface MailLink { n: number; href: string; label: string }

export interface MailFrame {
  /** The document for the frame. */
  srcDoc: string;
  /** The http(s) links, numbered in reading order, one per address. */
  links: MailLink[];
  /** The remote images (http and https), in order, deduplicated, capped. */
  remote: string[];
  /** The `cid:` images the HTML points at (without `cid:`). */
  cids: string[];
  /** Images drawn without a picture in THIS build (not asked, not found, not allowed). */
  blocked: number;
}

/** A `url(…)` in CSS: kept only when it is a raster data: image. */
function neuterCss(css: string): string {
  return css
    .replace(/@import[^;]*;?/gi, '')
    .replace(/url\(\s*(['"]?)([\s\S]*?)\1\s*\)/gi, (whole, _q: string, inner: string) => (DATA_IMAGE.test(inner.trim()) ? whole : 'none'));
}

/** The base styles of the frame. Fixed colours ON PURPOSE: the host's CSS variables do not reach a sandboxed document, and mail HTML is written for a white page. */
const FRAME_STYLE = [
  'html{color-scheme:light}',
  'body{margin:12px;font:13px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:#202124;background:#fff;overflow-wrap:anywhere}',
  'img{max-width:100%;height:auto}',
  'img:not([src]){outline:1px dashed #b0b0b0;min-width:14px;min-height:14px}',
  'a{color:#1a5fb4;text-decoration:underline;cursor:help}',
  'sup.mnemo-n{font-size:9px;color:#5f6368;margin-left:1px}',
].join('');

/**
 * Build the frame of an HTML mail. `images` maps a remote URL, or `cid:<id>`,
 * to the data URL main fetched for it; an image absent from the map is drawn
 * without a picture. Never fetches anything.
 */
export function buildMailFrame(html: string, images: Readonly<Record<string, string>> = {}): MailFrame {
  const clean = DOMPurify.sanitize(html, {
    FORCE_BODY: true,
    FORBID_TAGS: [
      'form', 'input', 'button', 'select', 'textarea', 'option', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet',
      'base', 'meta', 'link', 'script', 'noscript', 'svg', 'math', 'audio', 'video', 'source', 'track', 'picture', 'portal', 'map', 'area',
    ],
    FORBID_ATTR: ['srcset', 'ping', 'action', 'formaction', 'background', 'poster', 'xlink:href', 'lowsrc', 'dynsrc', 'target'],
    ALLOW_DATA_ATTR: false,
  });
  const doc = new DOMParser().parseFromString(`<!doctype html><html><body>${clean}</body></html>`, 'text/html');
  const f: FrameRead = { links: [], remote: [], cids: [], blocked: 0 };

  for (const el of Array.from(doc.body.querySelectorAll('*'))) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'style') { el.textContent = neuterCss(el.textContent ?? ''); continue; }
    const style = el.getAttribute('style');
    if (style) el.setAttribute('style', neuterCss(style));

    if (tag === 'img') {
      frameImage(f, el, images);
      continue;
    }

    if (tag === 'a') {
      frameLink(f, el, doc);
      continue;
    }
    for (const a of URL_ATTRS) el.removeAttribute(a);
  }
  const { links, remote, cids, blocked } = f;

  const srcDoc = '<!doctype html><html><head><meta charset="utf-8">'
    + `<meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}">`
    + '<meta name="referrer" content="no-referrer">'
    + `<style>${FRAME_STYLE}</style></head><body>${doc.body.innerHTML}</body></html>`;
  return { srcDoc, links, remote, cids, blocked };
}

/** What the pass over the mail gathers, in reading order. */
type FrameRead = Omit<MailFrame, 'srcDoc'>;

/** An image: its address noted and removed; drawn only from a data: picture, else counted as blocked. */
function frameImage(f: FrameRead, el: Element, images: Readonly<Record<string, string>>): void {
  const src = (el.getAttribute('src') ?? '').trim();
  let shown: string | null = null;
  if (/^cid:/i.test(src)) {
    const cid = src.slice(4).trim().replace(/^<|>$/g, '');
    if (cid && !f.cids.includes(cid)) f.cids.push(cid);
    shown = images[`cid:${cid}`] ?? null;
  } else if (/^https?:\/\//i.test(src)) {
    if (!f.remote.includes(src) && f.remote.length < MAX_REMOTE_IMAGES) f.remote.push(src);
    shown = images[src] ?? null;
  } else if (DATA_IMAGE.test(src)) {
    shown = src;
  }
  for (const a of URL_ATTRS) el.removeAttribute(a);
  if (shown && DATA_IMAGE.test(shown)) el.setAttribute('src', shown);
  else f.blocked += 1;
}

/** A link: inert in the frame, its http(s) address numbered for the list under it. */
function frameLink(f: FrameRead, el: Element, doc: Document): void {
  const href = (el.getAttribute('href') ?? '').trim();
  for (const a of URL_ATTRS) el.removeAttribute(a);
  if (/^https?:\/\//i.test(href)) {
    let link = f.links.find((l) => l.href === href);
    if (!link) {
      const label = (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
      link = { n: f.links.length + 1, href, label };
      f.links.push(link);
    }
    // The real address is the tooltip, and the number points at the list under the frame.
    el.setAttribute('title', href);
    const sup = doc.createElement('sup');
    sup.className = 'mnemo-n';
    sup.textContent = `[${link.n}]`;
    el.appendChild(sup);
  }
}
