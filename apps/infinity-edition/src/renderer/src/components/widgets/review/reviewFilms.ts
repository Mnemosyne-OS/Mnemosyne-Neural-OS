// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * reviewFilms — the films of the review window, as pure functions (doc 244 §4-§5).
 *
 *  - A video is a chain of versions (`parentId`): one language and one format
 *    of a film, or one picture of a series. Its marks live on its root, the
 *    first version, like `favourite` (doc 196 §18).
 *  - A film is the videos that share a film key: the one the person or the
 *    agent gave (`film`), else the series folder (`folder`), else the file
 *    name without language, version and delivery (`familyKey`, doc 196 §22).
 *  - Only the last version of a video counts. A version a retake replaced
 *    never waits for the person: measured on 2026-11-17, 15 of 83 real
 *    reviews still said "waiting" behind a newer version.
 *  - A picture an agent sent as a thumbnail (`thumbnailOf`) is a proposal of
 *    the video it illustrates, never a video of the film (doc 244 §9).
 *
 * @module widgets/review/reviewFilms
 */
import {
  familyKey, FILM_LANGS, filmLang, fold, groupVersions, type PanelCategory, type PanelReview,
} from './reviewPanelModel';
import { PLATFORMS, type Platform } from './reviewPlatforms';

export type VideoFormat = 'landscape' | 'portrait' | 'square';

/** The piles of the library (doc 244 §5), in the order the window shows them. */
export type Pile = 'attention' | 'working' | 'ready' | 'sent' | 'all' | 'aside';
export const PILES: readonly Pile[] = ['attention', 'working', 'ready', 'sent', 'all', 'aside'];

// The platforms live in their own file, which main's test reads (doc 244 §8).
export { PLATFORMS, type Platform };

/** Each platform's name as the brand writes it: a proper noun, never translated. */
const PLATFORM_NAMES: Record<Platform, string> = {
  youtube: 'YouTube', tiktok: 'TikTok', instagram: 'Instagram', linkedin: 'LinkedIn',
  twitter: 'X', facebook: 'Facebook', threads: 'Threads', bluesky: 'Bluesky',
};

/** A platform's name, the label of its toggle and of its icon. */
export function platformName(p: Platform): string {
  return PLATFORM_NAMES[p];
}

/** A video shape as the person reads it on a pill: "16:9", "9:16", "1:1". */
export function formatRatio(f: VideoFormat): string {
  return f === 'landscape' ? '16:9' : f === 'portrait' ? '9:16' : '1:1';
}

/**
 * How long ago, in the person's language ("il y a 3 jours", "2 hours ago").
 * Empty when the engine has no such format (logged, never a wrong number).
 */
export function relativeAge(at: number, now: number, uiLang: string): string {
  const s = (at - now) / 1000;
  const abs = Math.abs(s);
  const [value, unit]: [number, Intl.RelativeTimeFormatUnit] = abs < 3_600 ? [Math.round(s / 60), 'minute']
    : abs < 86_400 ? [Math.round(s / 3_600), 'hour']
      : abs < 30 * 86_400 ? [Math.round(s / 86_400), 'day']
        : abs < 365 * 86_400 ? [Math.round(s / (30 * 86_400)), 'month']
          : [Math.round(s / (365 * 86_400)), 'year'];
  try {
    return new Intl.RelativeTimeFormat(uiLang, { numeric: 'auto' }).format(value, unit);
  } catch (err) {
    console.warn('[review] relative time not formatted:', err);
    return '';
  }
}

/** One video of a film: a chain of versions, oldest first. */
export interface FilmVideo<T extends PanelReview = PanelReview> {
  /** The first version's id: where the video's marks live. */
  root: string;
  first: T;
  versions: T[];
  /** The last version: the one whose state counts. */
  head: T;
  lang: string | null;
  format: VideoFormat | null;
  aside: boolean;
  platforms: Platform[];
  /** Pictures an agent sent as this video's thumbnail, newest first (heads of their chains). */
  proposals: T[];
  /** Every version of those pictures: they leave with the video when it is deleted, never stay behind as a film. */
  proposalVersions: T[];
}

/** How a video is named inside its film (doc 244 §4). */
export interface VideoLabel {
  lang: string | null;
  /** Shown only when the film's videos differ by it. */
  format: VideoFormat | null;
  /** 1, 2… when two videos of the film would carry the same name. */
  index: number | null;
  /** A picture of a series: its own title, without what the series shares. */
  title: string | null;
}

export type FilmCollection = { kind: 'category'; id: string } | { kind: 'project'; id: string } | null;

/** One film: a card of the library. */
export interface Film<T extends PanelReview = PanelReview> {
  key: string;
  /** A series of pictures from one folder. */
  series: boolean;
  name: string;
  videos: FilmVideo<T>[];
  main: FilmVideo<T>;
  labels: ReadonlyMap<string, VideoLabel>;
  piles: ReadonlySet<Pile>;
  aside: boolean;
  collection: FilmCollection;
  favourite: boolean;
  pinnedAt?: number;
  /** The newest version's creation, any video. */
  latestAt: number;
  /** Every version's title, and the film's name: the search reads them. */
  titles: string[];
  /** The languages the library uses that this film has no video in. Empty for a film without language. */
  missing: string[];
}

/** A two-letter language code, `fr-FR` read as `fr`; anything else is no language. */
export function langCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const m = /^([a-z]{2})(?:[-_][a-z]{2})?$/i.exec(raw.trim());
  return m ? (m[1] as string).toLowerCase() : null;
}

/** The words of a name or a title that say a picture's shape. */
const PORTRAIT_WORDS = /(?:^|[^a-z0-9])(shorts?|9x16|9:16|vertical|verticale|reels?)(?=$|[^a-z0-9])/;
const LANDSCAPE_WORDS = /(?:^|[^a-z0-9])(16x9|16:9|youtube|landscape|paysage)(?=$|[^a-z0-9])/;
const SQUARE_WORDS = /(?:^|[^a-z0-9])(1x1|1:1|square|carre)(?=$|[^a-z0-9])/;

/** A video's shape: what the agent gave, else what the file name or the title says, else unknown. */
export function videoFormat(file: string, title: string, given?: unknown): VideoFormat | null {
  if (given === 'landscape' || given === 'portrait' || given === 'square') return given;
  const name = fold(`${file.split(/[\\/]/).pop() ?? file} ${title}`);
  if (PORTRAIT_WORDS.test(name)) return 'portrait';
  if (SQUARE_WORDS.test(name)) return 'square';
  if (LANDSCAPE_WORDS.test(name)) return 'landscape';
  return null;
}

/** What a film's name sheds at its end, step by step (doc 244 §4). */
const TAIL_BRACKET = /\s*\(([^()]*)\)\s*$/;
const BRACKET_SAYS = /\b(FR|EN|ES|DE|PT|IT|RU|ZH)\b|\d\s*(?:m\s*\d*\s*s?|s|min)\b|\d+:\d\d|\b(9:16|16:9|1:1)\b|espa[nñ]ol|fran[cç]ais|english/i;
const TAIL_VERSION = /[\s,·\-–—]+v\d+[a-z]?$/i;
const TAIL_LANG = /[\s,·\-–—]+(FR|EN|ES|DE|PT|IT|RU|ZH)$/;
const TAIL_DELIVERY = /[\s,·\-–—]+(youtube|shorts?|share|master|web|final|9:16|16:9)$/i;

/** A title without what says a version, a language, a length or a delivery: "Vectorisation 768D (FR, 2m56s)" → "Vectorisation 768D". */
export function cleanFilmName(title: string): string {
  let s = title.trim();
  for (let i = 0; i < 6; i++) {
    const before = s;
    const bracket = TAIL_BRACKET.exec(s);
    if (bracket && BRACKET_SAYS.test(bracket[1] ?? '')) s = s.slice(0, bracket.index).trim();
    s = s.replace(TAIL_VERSION, '').replace(TAIL_LANG, '').replace(TAIL_DELIVERY, '').trim();
    if (s === before) break;
  }
  return s || title.trim();
}

/** The start every title of a series shares, cut at a word ("Product Hunt 1/8 · Hero" and "… 2/8 · Vaults" → "Product Hunt"). */
function sharedStart(titles: readonly string[]): string {
  if (titles.length < 2) return '';
  let prefix = titles[0] ?? '';
  for (const t of titles.slice(1)) {
    let i = 0;
    while (i < prefix.length && i < t.length && prefix[i] === t[i]) i += 1;
    prefix = prefix.slice(0, i);
  }
  // Cut back to a word boundary, then drop counters and separators left at the end.
  const cut = /\s/.test(prefix.slice(-1)) ? prefix : prefix.replace(/\S+$/, '');
  return cut.replace(/[\s·:,\-–—]*\d*(?:\/\d*)?[\s·:,\-–—]*$/, '').trim();
}

/** A series picture's own title: without the start the series shares, nor a leading "2/8 ·". */
function ownTitle(title: string, shared: string): string {
  const rest = shared && title.startsWith(shared) ? title.slice(shared.length) : title;
  return cleanFilmName(rest.replace(/^[\s·:,\-–—]*(?:\d+\s*\/\s*\d+)?[\s·:,\-–—]*/, '')) || title;
}

/** A film key the person can store (`review:flags { film }`): lowercase letters, digits and dashes. */
export function slugOf(text: string): string {
  const s = fold(text).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64).replace(/-+$/, '');
  return s || 'film';
}

/** The order of the videos in a film: languages in the library's order, then the shape, then the oldest. */
const FORMAT_RANK: Record<VideoFormat, number> = { landscape: 0, square: 1, portrait: 2 };
function langRank(lang: string | null): number {
  if (lang === null) return FILM_LANGS.length + 1;
  const i = (FILM_LANGS as readonly string[]).indexOf(lang);
  return i === -1 ? FILM_LANGS.length : i;
}
function videoOrder(a: FilmVideo, b: FilmVideo): number {
  return langRank(a.lang) - langRank(b.lang)
    || (a.format ? FORMAT_RANK[a.format] : 3) - (b.format ? FORMAT_RANK[b.format] : 3)
    || a.first.createdAt - b.first.createdAt
    || (a.root < b.root ? -1 : 1);
}

/** One chain as a video (its proposals are attached later). */
function toVideo<T extends PanelReview>(root: string, versions: T[]): FilmVideo<T> {
  const first = (versions.find((v) => v.id === root) ?? versions[0]) as T;
  const head = versions[versions.length - 1] as T;
  const lang = langCode(first.lang) ?? langCode(head.lang) ?? filmLang(head.file, head.title);
  return {
    root, first, versions, head, lang,
    format: videoFormat(head.file, head.title, head.format ?? first.format),
    // A version that arrived after the video was put aside brings it back:
    // its agent waits, and the person must see it (doc 244 §5).
    aside: typeof first.asideAt === 'number' && head.createdAt <= first.asideAt,
    // Main's order, and only the platforms the window draws.
    platforms: PLATFORMS.filter((p) => (first.platforms ?? []).includes(p)),
    proposals: [],
    proposalVersions: [],
  };
}

/** The key a video's film is found under. Never empty: a name with nothing left keeps its video alone. */
function keyOf(v: FilmVideo): string {
  const given = v.first.film ?? v.head.film;
  if (typeof given === 'string' && given) return `x:${given}`;
  if (v.head.folder) return `d:${v.head.folder}`;
  const family = familyKey(v.head.file);
  return family ? `f:${family}` : `r:${v.root}`;
}

/** The names of the videos of one film (doc 244 §4). */
function labelsOf(videos: readonly FilmVideo[], series: boolean, shared: string): Map<string, VideoLabel> {
  const out = new Map<string, VideoLabel>();
  if (series) {
    for (const v of videos) out.set(v.root, { lang: v.lang, format: null, index: null, title: ownTitle(v.first.title, shared) });
    return out;
  }
  // The shape names a video only when two KNOWN shapes differ: an unknown one says nothing.
  const formats = new Set(videos.map((v) => v.format).filter((f) => f !== null));
  const showFormat = formats.size > 1;
  const tag = (v: FilmVideo) => `${v.lang ?? '-'}|${showFormat ? v.format ?? '-' : ''}`;
  const seen = new Map<string, number>();
  const total = new Map<string, number>();
  for (const v of videos) total.set(tag(v), (total.get(tag(v)) ?? 0) + 1);
  for (const v of videos) {
    const n = (seen.get(tag(v)) ?? 0) + 1;
    seen.set(tag(v), n);
    out.set(v.root, { lang: v.lang, format: showFormat ? v.format : null, index: (total.get(tag(v)) ?? 0) > 1 ? n : null, title: null });
  }
  return out;
}

/** The piles a film is in (doc 244 §5). A film put aside is in the "aside" pile only. */
function pilesOf(videos: readonly FilmVideo[], aside: boolean): Set<Pile> {
  if (aside) return new Set<Pile>(['aside']);
  const piles = new Set<Pile>(['all']);
  for (const v of videos) {
    if (v.aside) continue;
    const h = v.head;
    // A thumbnail an agent proposes waits for the person too, even on a video already approved.
    if (h.state === 'waiting' || v.proposals.some((p) => p.state === 'waiting')) piles.add('attention');
    if (h.state === 'changes') piles.add('working');
    if (h.publish?.step === 'queued') piles.add('sent');
    else if (h.state === 'approved') piles.add('ready');
  }
  return piles;
}

export interface BuildOptions {
  /** The category ids that exist: a removed one sorts nothing. */
  categories?: ReadonlySet<string>;
}

/**
 * Every film of the window, newest activity first. Thumbnail proposals are
 * attached to the video they illustrate; one whose video is gone stays a video
 * of its own, so the person can still see and delete it.
 */
export function buildFilms<T extends PanelReview>(reviews: readonly T[], opts: BuildOptions = {}): Film<T>[] {
  const chains = groupVersions(reviews).map((g) => toVideo(g.root, g.versions));
  const videos = attachProposals(chains);
  for (const v of videos) v.proposals.sort((a, b) => b.createdAt - a.createdAt);

  const groups = new Map<string, FilmVideo<T>[]>();
  for (const v of videos) {
    const k = keyOf(v);
    const g = groups.get(k);
    if (g) g.push(v); else groups.set(k, [v]);
  }
  const used = new Set<string>();
  for (const v of videos) if (v.lang && !v.aside) used.add(v.lang);

  const films: Film<T>[] = [];
  for (const [key, list] of groups) films.push(filmOf(key, list, used, opts));
  return films.sort((a, b) => b.latestAt - a.latestAt);
}

/** The chains that are videos; a thumbnail proposal goes onto the video it illustrates. */
function attachProposals<T extends PanelReview>(chains: FilmVideo<T>[]): FilmVideo<T>[] {
  const chainOf = new Map<string, FilmVideo<T>>();
  for (const v of chains) for (const r of v.versions) chainOf.set(r.id, v);
  const isProposal = (v: FilmVideo<T>) => {
    const of = v.first.thumbnailOf ?? v.head.thumbnailOf;
    const target = of ? chainOf.get(of) : undefined;
    return target !== undefined && target !== v ? target : null;
  };
  const videos: FilmVideo<T>[] = [];
  for (const v of chains) {
    const target = isProposal(v);
    if (target) {
      target.proposals.push(v.head);
      target.proposalVersions.push(...v.versions);
    } else videos.push(v);
  }
  return videos;
}

const langOrder = (s: Iterable<string>) => [...s].sort((a, b) => langRank(a) - langRank(b) || (a < b ? -1 : 1));

/** One film: its videos in order, its name, piles, collection and what it lacks. */
function filmOf<T extends PanelReview>(key: string, list: FilmVideo<T>[], used: ReadonlySet<string>, opts: BuildOptions): Film<T> {
  const vids = [...list].sort(videoOrder);
  const main = vids[0] as FilmVideo<T>;
  // A folder of different pictures is a series; a folder holding the
  // languages of ONE film is that film, named by its languages.
  const series = key.startsWith('d:') && vids.length > 1 && new Set(vids.map((v) => familyKey(v.head.file))).size > 1;
  const shared = series ? sharedStart(vids.map((v) => v.first.title)) : '';
  const name = series
    ? shared || (main.head.folder ?? '').replace(/[-_]+/g, ' ').trim() || cleanFilmName(main.first.title)
    : cleanFilmName(main.first.title);
  const aside = vids.every((v) => v.aside);
  const roots = vids.map((v) => v.first);
  const category = roots.map((r) => r.category).find((c): c is string => typeof c === 'string' && (!opts.categories || opts.categories.has(c)));
  const newest = [...vids].sort((a, b) => b.head.createdAt - a.head.createdAt);
  const project = newest.map((v) => v.head.project ?? v.first.project).find((p): p is string => typeof p === 'string' && p !== '');
  const pins = roots.map((r) => r.pinnedAt).filter((p): p is number => typeof p === 'number');
  const langs = new Set(vids.filter((v) => !v.aside && v.lang).map((v) => v.lang as string));
  return {
    key, series, name, videos: vids, main,
    labels: labelsOf(vids, series, shared),
    piles: pilesOf(vids, aside),
    aside,
    collection: category ? { kind: 'category', id: category } : project ? { kind: 'project', id: project } : null,
    favourite: roots.some((r) => r.favourite === true),
    ...(pins.length ? { pinnedAt: Math.max(...pins) } : {}),
    latestAt: Math.max(...vids.flatMap((v) => v.versions.map((r) => r.createdAt))),
    titles: [name, ...vids.flatMap((v) => v.versions.map((r) => r.title))],
    missing: langs.size ? langOrder([...used].filter((l) => !langs.has(l))) : [],
  };
}

/** How many films each pile holds, over the whole library: a search never moves these numbers. */
export function pileCounts(films: readonly Film[]): Record<Pile, number> {
  const out = { attention: 0, working: 0, ready: 0, sent: 0, all: 0, aside: 0 } as Record<Pile, number>;
  for (const f of films) for (const p of f.piles) out[p] += 1;
  return out;
}

/**
 * The pile the window shows (doc 244 §5). The window opens on "to review"
 * when something waits; a pile the person clicks in this run of the app
 * holds while it has films. Otherwise the last pile chosen, while it has
 * films, else everything. Never an empty library behind a chip.
 */
export function shownPile(asked: Pile | null, counts: Readonly<Record<Pile, number>>, chosenThisRun = false): Pile {
  if (!chosenThisRun && counts.attention > 0) return 'attention';
  if (asked && counts[asked] > 0) return asked;
  return counts.attention > 0 ? 'attention' : 'all';
}

/** Which films a language chip keeps (doc 196 §22): one language, films without any, or films missing one. */
export type FilmLangFilter = 'all' | 'none' | 'missing' | string;

/** Whether a film passes the language chip. */
export function filmInLang(film: Film, filter: FilmLangFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'missing') return film.missing.length > 0;
  const langs = film.videos.filter((v) => !v.aside).map((v) => v.lang);
  if (filter === 'none') return langs.every((l) => l === null);
  return langs.includes(filter);
}

/** How many films each language chip holds, over the films of the pile shown. */
export function filmLangCounts(films: readonly Film[]): Record<string, number> {
  const out: Record<string, number> = { all: films.length, none: 0, missing: 0 };
  for (const f of films) {
    const langs = new Set(f.videos.filter((v) => !v.aside).map((v) => v.lang));
    if ([...langs].every((l) => l === null)) out['none'] = (out['none'] ?? 0) + 1;
    if (f.missing.length) out['missing'] = (out['missing'] ?? 0) + 1;
    for (const l of langs) if (l) out[l] = (out[l] ?? 0) + 1;
  }
  return out;
}

/** Text as the search compares it: accents, case and punctuation off ("après-troll" is found by "apres troll"). */
function searchable(s: string): string {
  return fold(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/**
 * The films a pile shows: the pile, the favourites when asked, the language
 * chip, the search (any title, accents, case and punctuation ignored). Pinned
 * films first, the last pinned first, then the newest activity.
 */
export function arrangeFilms<T extends PanelReview>(
  films: readonly Film<T>[],
  view: { pile: Pile; favouritesOnly?: boolean; lang?: FilmLangFilter },
  query = '',
): Film<T>[] {
  const q = searchable(query);
  return films
    .filter((f) => f.piles.has(view.pile)
      && (!view.favouritesOnly || f.favourite)
      && filmInLang(f, view.lang ?? 'all')
      && (!q || f.titles.some((t) => searchable(t).includes(q))))
    .sort((a, b) => (b.pinnedAt ?? -1) - (a.pinnedAt ?? -1) || b.latestAt - a.latestAt);
}

/** One section of the library: a collection and its films, or the films without one. */
export interface FilmSection<T extends PanelReview = PanelReview> {
  collection: FilmCollection;
  name: string | null;
  films: Film<T>[];
}

/**
 * The library's sections (doc 244 §6). Categories first in the person's
 * order, then projects by their newest film, then the films without a
 * collection. Without any collection on screen, one section with no title.
 * `withEmpty` keeps the categories that hold no film, so a card can be dropped on them.
 */
export function filmSections<T extends PanelReview>(
  films: readonly Film<T>[],
  categories: readonly PanelCategory[],
  projectTitle: (id: string) => string,
  withEmpty = false,
): FilmSection<T>[] {
  const out: FilmSection<T>[] = [];
  for (const c of categories) {
    const list = films.filter((f) => f.collection?.kind === 'category' && f.collection.id === c.id);
    if (list.length || withEmpty) out.push({ collection: { kind: 'category', id: c.id }, name: c.name, films: list });
  }
  const projects = new Map<string, Film<T>[]>();
  for (const f of films) {
    if (f.collection?.kind !== 'project') continue;
    const g = projects.get(f.collection.id);
    if (g) g.push(f); else projects.set(f.collection.id, [f]);
  }
  for (const [id, list] of projects) out.push({ collection: { kind: 'project', id }, name: projectTitle(id), films: list });
  const rest = films.filter((f) => f.collection === null);
  // No collection on screen: one section, and the window draws no title for it.
  if (!out.length) return [{ collection: null, name: null, films: rest }];
  if (rest.length) out.push({ collection: null, name: null, films: rest });
  return out;
}

/** A project id as a title when the registry has none: "entreprise-memoire-locale" → "Entreprise memoire locale". */
export function projectName(id: string): string {
  const words = id.replace(/[-_]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : id;
}

/** The video a film opens on: the first one waiting for the person (a version, or a thumbnail proposal), else its main video. */
export function openingVideo<T extends PanelReview>(film: Film<T>): FilmVideo<T> {
  // A thumbnail proposal waits too: the page opens on the video that carries it.
  return film.videos.find((v) => !v.aside && (v.head.state === 'waiting' || v.proposals.some((p) => p.state === 'waiting'))) ?? film.main;
}

/** The film holding a video, by the video's root or any of its versions. */
export function filmOfReview<T extends PanelReview>(films: readonly Film<T>[], id: string): { film: Film<T>; video: FilmVideo<T> } | null {
  for (const film of films) {
    for (const video of film.videos) {
      if (video.root === id || video.versions.some((r) => r.id === id) || video.proposals.some((r) => r.id === id)) return { film, video };
    }
  }
  return null;
}

/**
 * The newer version that rewrote this version's file, when one did: the
 * explainer's versions all point at one file the agent rendered again each
 * time (doc 244 §2), so an old version no longer shows what it was.
 */
export function rewrittenBy(chain: readonly PanelReview[], id: string): PanelReview | null {
  const i = chain.findIndex((r) => r.id === id);
  if (i === -1) return null;
  const file = chain[i]?.file;
  return chain.slice(i + 1).reverse().find((r) => r.file === file) ?? null;
}

/** A step of a film's page: reviewing the video, preparing it, or publishing it. */
export type FilmStep = 'review' | 'prepare' | 'publish';
/** The step a video opens on: an approved video is prepared, any other is reviewed. */
export function openingStep(video: FilmVideo): FilmStep {
  return video.head.state === 'approved' ? 'prepare' : 'review';
}

/** The ids of the roots of a film's videos: where a film-wide mark is written (`review:flags { ids }`). */
export function rootIds(film: Film): string[] {
  return film.videos.map((v) => v.root);
}
