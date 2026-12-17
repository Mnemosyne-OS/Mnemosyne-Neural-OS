// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * watchModel — the pure half of the web watch on the My Day screen (doc 282
 * §3.3, §6.1, §9): what is « new », how the same subject seen by several
 * sources becomes one group, and what the dock's badge counts.
 *
 * No React, no IPC, no model.
 *
 * @module widgets/agenda/myDay/watchModel
 */
import type { FeedSource, StoredItem } from '../../../../../../shared/types/feeds/feedTypes';
import type { KeptItem } from '../../../../../../shared/myDay/myDayTypes';

/** The key ♡ and ★ use: the source and the article, stable across days. */
export function itemKey(sourceId: string, itemId: string): string {
  return `${sourceId}|${itemId}`;
}

/**
 * « New » means arrived since the last visit. An article from a source's first
 * read is never new (doc 72 invariant 1), and nothing is new before a first
 * visit was recorded.
 */
export function isNew(item: StoredItem, lastVisitAt: string | null): boolean {
  if (item.initial || !lastVisitAt) return false;
  return Date.parse(item.seenAt) > Date.parse(lastVisitAt);
}

/** The parameters a link carries for tracking, removed before two links are compared. */
const TRACKING = /^(utm_[a-z]+|ref|ref_src|fbclid|gclid|mc_cid|mc_eid|igshid|si)$/i;

/** A link reduced to what names the article: no tracking, no fragment, no trailing slash, lower-case host. */
export function canonicalLink(link: string | undefined): string | null {
  if (!link) return null;
  try {
    const u = new URL(link);
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    u.hash = '';
    const path = u.pathname.replace(/\/+$/, '');
    const q = u.searchParams.toString();
    return `${u.host.toLowerCase().replace(/^www\./, '')}${path}${q ? `?${q}` : ''}`;
  } catch {
    // An unreadable link never groups with anything: the article stays alone.
    return null;
  }
}

/** Words that carry no subject, in the languages of the feeds Tony reads. */
const STOP = new Set(('a an and are as at be by for from has have in into is it its of on or that the this to was will with ' +
  'au aux avec ce ces dans de des du en est et la le les leur lui mais ne par pas plus pour qui que se sur un une ' +
  'new how why what show hn ask').split(' '));

/** The subject words of a title: lower-case, accents off, no stop word, length ≥ 3. */
export function titleWords(title: string): Set<string> {
  return new Set(title.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9.]+/).filter((w) => w.length >= 3 && !STOP.has(w)));
}

/**
 * Two titles name the same subject when they share this share of their words
 * (Jaccard on subject words), with at least 3 words in common.
 *
 * Measured on 2026-12-01 on 240 titles from 9 real feeds (doc 282 §6.1): every
 * pair across sources was already joined by its LINK; the title pairs at 0.5
 * and above were the same title; no false pair from 0.3 up. Two real
 * same-story pairs written differently stay apart (« Amazon Ergo… » 0.36,
 * « ATProto… » 0.33): titles cannot join them, the embedder pass would.
 */
export const SAME_SUBJECT = 0.5;
const MIN_SHARED = 3;

/** Version-like words (« 4.2 », « gpt-6.1 » folds to « 6.1 »): two titles naming different ones are two releases. */
const VERSION = /^\d+(\.\d+)+[a-z0-9]*$/;

export function sameSubject(a: Set<string>, b: Set<string>): boolean {
  const va = [...a].filter((w) => VERSION.test(w));
  const vb = [...b].filter((w) => VERSION.test(w));
  // Measured by the cold review on 807 real articles: « Granite 4.2 » joined « Granite 4.1 ».
  if (va.length && vb.length && !va.some((v) => vb.includes(v))) return false;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared += 1;
  if (shared < MIN_SHARED) return false;
  return shared / (a.size + b.size - shared) >= SAME_SUBJECT;
}

export interface WatchArticle {
  sourceId: string;
  sourceLabel: string;
  item: StoredItem;
}

export interface HeadlineGroup {
  /** The key of the group's first article: stable while that article stays. */
  key: string;
  title: string;
  articles: WatchArticle[];
  /** Distinct sources: the first signal shown (doc 282 §6.1). */
  sources: number;
  /** The newest date among its articles (published, else first seen). */
  latest: string;
}

/**
 * Groups the articles of the last `sinceMs` into subjects: same canonical link
 * first, then close titles. Sorted by number of sources, then newest.
 */
export function groupHeadlines(articles: readonly WatchArticle[], now: number, sinceMs = 36 * 3_600_000): HeadlineGroup[] {
  const recent = articles.filter((a) => Date.parse(a.item.published ?? a.item.seenAt) >= now - sinceMs);
  const groups: Array<HeadlineGroup & { words: Set<string>; links: Set<string> }> = [];
  for (const a of recent) {
    const link = canonicalLink(a.item.link);
    const words = titleWords(a.item.title);
    const when = a.item.published ?? a.item.seenAt;
    const hit = groups.find((g) => (link && g.links.has(link)) || sameSubject(g.words, words));
    if (hit) {
      hit.articles.push(a);
      if (link) hit.links.add(link);
      for (const w of words) hit.words.add(w);
      if (when > hit.latest) hit.latest = when;
    } else {
      groups.push({
        key: itemKey(a.sourceId, a.item.id), title: a.item.title, articles: [a], sources: 0, latest: when,
        words, links: new Set(link ? [link] : []),
      });
    }
  }
  return groups
    .map(({ words: _w, links: _l, ...g }) => ({ ...g, sources: new Set(g.articles.map((a) => a.sourceId)).size }))
    .sort((a, b) => b.sources - a.sources || b.latest.localeCompare(a.latest));
}

/** Every stored article of the given sources, with their label. */
export function articlesOf(sources: readonly FeedSource[], items: Readonly<Record<string, StoredItem[]>>, formats?: readonly string[]): WatchArticle[] {
  const out: WatchArticle[] = [];
  for (const s of sources) {
    if (!s.enabled || (formats && !formats.includes(s.format))) continue;
    for (const item of items[s.id] ?? []) out.push({ sourceId: s.id, sourceLabel: s.label, item });
  }
  return out;
}

/** What a ♡ or ★ keeps of an article. */
export function keptOf(a: WatchArticle, extra?: { topic?: string; quote?: string }): Omit<KeptItem, 'at'> {
  return {
    key: itemKey(a.sourceId, a.item.id),
    title: a.item.title,
    source: a.sourceLabel,
    ...(a.item.link ? { link: a.item.link } : {}),
    ...(a.item.published ? { published: a.item.published } : {}),
    ...(a.item.summary ? { excerpt: a.item.summary } : {}),
    ...(extra?.topic ? { topic: extra.topic } : {}),
    ...(extra?.quote ? { quote: extra.quote } : {}),
  };
}

/**
 * The dock's badge (doc 282 §9): the new articles of the modules marked
 * important, the new groups that touch a topic, and the appointments still to
 * come today. Never the whole watch: a badge that is always full says nothing.
 */
export function badgeCount(input: {
  importantNew: number;
  touchingNew: number;
  upcomingAppointments: number;
}): number {
  return Math.max(0, input.importantNew) + Math.max(0, input.touchingNew) + Math.max(0, input.upcomingAppointments);
}

/** A word the likes propose as a topic: liked this many times in the window. */
export const PROPOSE_MIN = 3;
const PROPOSE_WINDOW_MS = 30 * 86_400_000;

/**
 * Topics the ♡ propose (doc 282 §8.1): the subject words of the titles liked
 * in the last 30 days, seen at least PROPOSE_MIN times, not already in a
 * topic, the five most frequent. A proposal only: the person adds it or not.
 */
export function proposeTopics(likes: readonly KeptItem[], topics: readonly string[], now: number): string[] {
  const counts = new Map<string, number>();
  for (const l of likes) {
    if (Date.parse(l.at) < now - PROPOSE_WINDOW_MS) continue;
    for (const w of titleWords(l.title)) counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  const taken = topics.join(' ').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return [...counts.entries()]
    .filter(([w, n]) => n >= PROPOSE_MIN && !taken.includes(w))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([w]) => w);
}
