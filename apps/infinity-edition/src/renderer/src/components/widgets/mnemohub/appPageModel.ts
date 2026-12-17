// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * appPageModel — the pure half of MnemoHub's app page: which site page belongs
 * to which app, which language to show, and how the site's prose is rendered
 * without ever being treated as HTML.
 */

export type SiteLocale = 'en' | 'fr' | 'es';

type SitePagesData = NonNullable<Awaited<ReturnType<Window['mnemo']['catalog']['sitePages']>>['data']>;
export type SitePage = SitePagesData['pages'][number];

/**
 * The site page for an app. Matched by the ids the site declares (catalog id
 * or plugin id); then by slug against the id's last segment, so a renamed
 * catalog id still finds a page whose slug is its short name.
 */
export function findSitePage(pages: SitePage[], appId: string): SitePage | null {
  const exact = pages.find(p => p.ids.includes(appId));
  if (exact) return exact;
  const short = appId.split('/').pop()?.replace(/^mnemo-/, '').toLowerCase() ?? '';
  return pages.find(p => p.slug === short) ?? null;
}

/**
 * The prose in the reader's language, else English, else any. `fallback` is
 * true when the text is NOT in the reader's language, so the page can say so.
 */
export function pickCopy(
  copy: SitePage['copy'],
  lang: string,
): { copy: { tag: string; body: string[] }; locale: SiteLocale; fallback: boolean } | null {
  const want = (['en', 'fr', 'es'] as const).find(l => l === lang);
  const mine = want ? copy[want] : undefined;
  if (want && mine) return { copy: mine, locale: want, fallback: false };
  for (const l of ['en', 'fr', 'es'] as const) {
    const c = copy[l];
    if (c) return { copy: c, locale: l, fallback: true };
  }
  return null;
}

/**
 * "3 days ago" in the reader's language, from an ISO date; `null` when the
 * date cannot be read (🎭 never "today" for an unknown).
 */
export function relativeDate(iso: string, lang: string, now: number = Date.now()): string | null {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return null;
  const days = Math.round((at - now) / 86_400_000);
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
  if (Math.abs(days) < 30) return rtf.format(days, 'day');
  if (Math.abs(days) < 365) return rtf.format(Math.round(days / 30), 'month');
  return rtf.format(Math.round(days / 365), 'year');
}

/** The average as the reader writes decimals: "4,6" in French, "4.6" in English. */
export function formatAverage(avg: number, lang: string): string {
  return new Intl.NumberFormat(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(avg);
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ' };

/** Decodes the few entities prose uses; an unknown one is left as written. */
function decodeEntities(s: string): string {
  return s.replace(/&(#?\w+);/g, (m, name: string) => ENTITIES[name] ?? m);
}

/**
 * The site's paragraph as text runs. `<strong>` becomes a bold run; every
 * other tag is dropped (its text kept). Rendered as React text, never as HTML,
 * so nothing the site serves can run in the app.
 */
export function richSegments(text: string): { text: string; strong: boolean }[] {
  const out: { text: string; strong: boolean }[] = [];
  let strong = false;
  for (const part of text.split(/(<\/?[a-z][^>]*>)/i)) {
    if (!part) continue;
    const tag = /^<(\/?)([a-z]+)/i.exec(part);
    if (tag) {
      if ((tag[2] ?? '').toLowerCase() === 'strong') strong = tag[1] !== '/';
      continue;
    }
    const decoded = decodeEntities(part);
    const last = out[out.length - 1];
    if (last && last.strong === strong) last.text += decoded;
    else out.push({ text: decoded, strong });
  }
  return out;
}
