// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * feedCatalog — the known feeds a person can tick in « + Module » › Feed
 * instead of pasting an address (doc 282 §5.2, §18).
 *
 * Every row was fetched on 2026-12-03 with the app's own User-Agent and run
 * through `parseRss`: each gave items with a link and a date. Left out on that
 * day: franceinfo and RFI (no answer), Les Echos (410), The Guardian (403),
 * Euronews (406), Reuters (no feed left), Le Parisien (no dates), Reddit and
 * VentureBeat (429 to a robot, lot 0), Anthropic (no feed).
 *
 * Addresses are written as `new URL().toString()` writes them, so main's
 * ALREADY_THERE match and the « already there » tick both hold. A redirect is
 * stored at its end (GitHub's blog, Google AI, La Tribune).
 *
 * Source names are proper nouns and stay as they are in every language; the
 * category names go through `t('myDay.catalog.cat.<id>')`.
 *
 * @module widgets/agenda/myDay/feedCatalog
 */

export const CATALOG_CATEGORIES = ['fr', 'world', 'techFr', 'tech', 'ai', 'science'] as const;
export type CatalogCategory = (typeof CATALOG_CATEGORIES)[number];

export interface CatalogFeed {
  /** Shown as it is, in every language. */
  label: string;
  url: string;
  category: CatalogCategory;
}

export const FEED_CATALOG: readonly CatalogFeed[] = [
  { category: 'fr', label: 'Le Monde', url: 'https://www.lemonde.fr/rss/une.xml' },
  { category: 'fr', label: 'Libération', url: 'https://www.liberation.fr/arc/outboundfeeds/rss-all/?outputType=xml' },
  { category: 'fr', label: 'Le Figaro', url: 'https://www.lefigaro.fr/rss/figaro_actualites.xml' },
  { category: 'fr', label: '20 Minutes', url: 'https://www.20minutes.fr/feeds/rss-une.xml' },
  { category: 'fr', label: 'France 24', url: 'https://www.france24.com/fr/rss' },
  { category: 'fr', label: 'Ouest-France', url: 'https://www.ouest-france.fr/rss/une' },
  { category: 'fr', label: 'La Tribune', url: 'https://www.latribune.fr/rss/homepage' },

  { category: 'world', label: 'BBC News', url: 'https://feeds.bbci.co.uk/news/rss.xml' },
  { category: 'world', label: 'New York Times', url: 'https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml' },
  { category: 'world', label: 'Al Jazeera', url: 'https://www.aljazeera.com/xml/rss/all.xml' },
  { category: 'world', label: 'NPR', url: 'https://feeds.npr.org/1001/rss.xml' },
  { category: 'world', label: 'DW', url: 'https://rss.dw.com/rdf/rss-en-all' },
  { category: 'world', label: 'CNBC', url: 'https://www.cnbc.com/id/100003114/device/rss/rss.html' },

  { category: 'techFr', label: 'Numerama', url: 'https://www.numerama.com/feed/' },
  { category: 'techFr', label: 'Korben', url: 'https://korben.info/feed' },
  { category: 'techFr', label: 'Next', url: 'https://next.ink/feed/' },
  { category: 'techFr', label: 'Frandroid', url: 'https://www.frandroid.com/feed' },
  { category: 'techFr', label: '01net', url: 'https://www.01net.com/feed/' },
  { category: 'techFr', label: 'Journal du Geek', url: 'https://www.journaldugeek.com/feed/' },

  { category: 'tech', label: 'Hacker News', url: 'https://hnrss.org/frontpage' },
  { category: 'tech', label: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index' },
  { category: 'tech', label: 'The Verge', url: 'https://www.theverge.com/rss/index.xml' },
  { category: 'tech', label: 'Wired', url: 'https://www.wired.com/feed/rss' },
  { category: 'tech', label: 'GitHub blog', url: 'https://blog.github.com/feed/' },
  { category: 'tech', label: 'Lobsters', url: 'https://lobste.rs/rss' },

  { category: 'ai', label: 'OpenAI', url: 'https://openai.com/news/rss.xml' },
  { category: 'ai', label: 'Google DeepMind', url: 'https://deepmind.google/blog/rss.xml' },
  { category: 'ai', label: 'Google AI', url: 'https://blog.google/innovation-and-ai/technology/ai/rss/' },
  { category: 'ai', label: 'Hugging Face blog', url: 'https://huggingface.co/blog/feed.xml' },
  { category: 'ai', label: 'Simon Willison', url: 'https://simonwillison.net/atom/everything/' },
  { category: 'ai', label: 'The Verge AI', url: 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml' },
  { category: 'ai', label: 'TechCrunch AI', url: 'https://techcrunch.com/category/artificial-intelligence/feed/' },
  { category: 'ai', label: 'MIT Tech Review AI', url: 'https://www.technologyreview.com/topic/artificial-intelligence/feed' },
  { category: 'ai', label: 'arXiv cs.AI', url: 'https://rss.arxiv.org/rss/cs.AI' },

  { category: 'science', label: 'Nature', url: 'https://www.nature.com/nature.rss' },
  { category: 'science', label: 'Quanta', url: 'https://www.quantamagazine.org/feed/' },
  { category: 'science', label: 'NASA', url: 'https://www.nasa.gov/feed/' },
  { category: 'science', label: 'Science Daily', url: 'https://www.sciencedaily.com/rss/all.xml' },
  { category: 'science', label: 'Futura', url: 'https://www.futura-sciences.com/rss/actualites.xml' },
];

/**
 * The ticked rows as an OPML text, so they go through main's OPML import: one
 * call, one read pass, and the refused ones named, instead of N adds that each
 * start a pass of their own.
 */
export function catalogOpml(feeds: readonly CatalogFeed[]): string {
  // Main's reader decodes `&amp;` only; no row carries `"` or `<` (feedCatalog.test).
  const attr = (s: string) => s.replace(/&/g, '&amp;');
  const lines = feeds.map((f) => `<outline type="rss" text="${attr(f.label)}" xmlUrl="${attr(f.url)}"/>`);
  return `<?xml version="1.0" encoding="UTF-8"?><opml version="2.0"><body>${lines.join('')}</body></opml>`;
}

/** The catalogue rows already in the store, by address as main keeps it. */
export function presentUrls(sources: readonly { url: string }[]): Set<string> {
  return new Set(sources.map((s) => s.url));
}

/**
 * The catalogue rows to add: ticked, not already in the store. Ticks past the
 * room left are refused here, before any add, rather than one by one by main.
 */
export function toAdd(ticked: ReadonlySet<string>, present: ReadonlySet<string>, room: number): { add: CatalogFeed[]; over: CatalogFeed[] } {
  const wanted = FEED_CATALOG.filter((f) => ticked.has(f.url) && !present.has(f.url));
  return { add: wanted.slice(0, Math.max(0, room)), over: wanted.slice(Math.max(0, room)) };
}
