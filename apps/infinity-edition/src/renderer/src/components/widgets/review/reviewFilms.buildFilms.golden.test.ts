// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * buildFilms, pinned before it is split (CONVENTIONS §4.3).
 *
 * Libraries built by hand: chains of versions, a thumbnail proposal on its
 * video and one whose video is gone, films keyed by a given name, a folder, a
 * file family or alone, a series folder, an aside film, categories (one
 * removed), projects, pins, favourites and missing languages. The record is
 * every film in order with its labels, piles, collection and counters; a
 * video is recorded by its ids and what was read of it.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { buildFilms, type BuildOptions, type Film } from './reviewFilms';
import type { PanelReview } from './reviewPanelModel';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

const OUT = 'C:\\out\\';
let clock = 0;
const r = (id: string, over: Partial<PanelReview> = {}): PanelReview => ({
  id, file: `${OUT}${id}.mp4`, title: id, askedBy: { appId: 'mcp', label: 'MCP' },
  createdAt: (clock += 10), state: 'waiting', version: 1, answers: [], ...over,
});

function library(): PanelReview[] {
  clock = 1_000;
  return [
    // One film in three languages and two shapes, a pin, a favourite, a project on its newest head.
    r('tfr1', { file: `${OUT}tour-fr-youtube.mp4`, title: 'Grand tour (FR, 3m)', favourite: true, pinnedAt: 50, platforms: ['tiktok', 'youtube', 'myspace'] }),
    r('tfr2', { file: `${OUT}tour-fr-v2-youtube.mp4`, title: 'Grand tour v2', version: 2, parentId: 'tfr1', state: 'approved', project: 'tour' }),
    r('ten1', { file: `${OUT}tour-en-shorts.mp4`, title: 'Grand tour (EN)', format: 'portrait', pinnedAt: 90, state: 'changes' }),
    r('tes1', { file: `${OUT}tour-es-youtube.mp4`, title: 'Grand tour ES', lang: 'es', publish: { step: 'queued', url: 'u', publicId: 'p', posts: [], at: 1 } }),
    r('tde1', { file: `${OUT}tour-de-youtube.mp4`, title: 'Grand tour DE', lang: 'de', asideAt: 999_999 }),
    // Two thumbnails proposed for the French video (one of them a chain), one for a video that is gone.
    r('th1', { file: `${OUT}tour-thumb.png`, title: 'Thumbnail A', thumbnailOf: 'tfr2', state: 'waiting' }),
    r('th2a', { file: `${OUT}tour-thumb-b.png`, title: 'Thumbnail B', thumbnailOf: 'tfr1', state: 'approved' }),
    r('th2b', { file: `${OUT}tour-thumb-b-v2.png`, title: 'Thumbnail B v2', version: 2, parentId: 'th2a', state: 'approved' }),
    r('thx', { file: `${OUT}orphan-thumb.png`, title: 'Orphan thumbnail', thumbnailOf: 'gone' }),
    r('self', { file: `${OUT}self-thumb.png`, title: 'Self thumbnail', thumbnailOf: 'self' }),
    // A series in a folder: different pictures, a shared start.
    r('s1', { file: `${OUT}gallery\\01-hero.png`, title: 'Launch gallery 1/3 · Hero', folder: 'launch-gallery', state: 'approved', category: 'cat-a' }),
    r('s2', { file: `${OUT}gallery\\02-vaults.png`, title: 'Launch gallery 2/3 · Vaults', folder: 'launch-gallery', category: 'removed' }),
    r('s3', { file: `${OUT}gallery\\03-map.png`, title: 'Launch gallery 3/3 · Map', folder: 'launch-gallery', format: 'square' }),
    // A series with no shared start: named by its folder.
    r('n1', { file: `${OUT}misc\\alpha.png`, title: 'Alpha', folder: 'my_misc-folder' }),
    r('n2', { file: `${OUT}misc\\beta.png`, title: 'Beta', folder: 'my_misc-folder' }),
    // A folder holding the languages of ONE film: that film, not a series.
    r('f1', { file: `${OUT}promo\\promo-fr.mp4`, title: 'Promo FR', folder: 'promo' }),
    r('f2', { file: `${OUT}promo\\promo-en.mp4`, title: 'Promo EN', folder: 'promo' }),
    // A film named by the person, across two unrelated files, one carrying the name on its head only.
    r('g1', { file: `${OUT}one.mp4`, title: 'One', film: 'named-film', category: 'removed', project: 'p-one' }),
    r('g2a', { file: `${OUT}two.mp4`, title: 'Two' }),
    r('g2b', { file: `${OUT}two-v2.mp4`, title: 'Two v2', version: 2, parentId: 'g2a', film: 'named-film', project: '' }),
    // Put aside, then a newer version arrived: back in the piles.
    r('b1', { file: `${OUT}back-fr.mp4`, title: 'Back FR', asideAt: 1_090 }),
    r('b2', { file: `${OUT}back-fr-v2.mp4`, title: 'Back FR v2', version: 2, parentId: 'b1' }),
    // A whole film aside.
    r('a1', { file: `${OUT}shelved-fr.mp4`, title: 'Shelved', asideAt: 999_999, state: 'approved' }),
    // Two videos with the same tag: numbered.
    r('d1', { file: `${OUT}dup-en.mp4`, title: 'Dup EN', film: 'dup' }),
    r('d2', { file: `${OUT}dup-en-take2.mp4`, title: 'Dup EN take 2', film: 'dup' }),
    r('d3', { file: `${OUT}dup-xx.mp4`, title: 'Dup unknown', film: 'dup' }),
    // A file whose name gives no family: alone, under its root.
    r('z1', { file: '', title: 'No file at all' }),
  ];
}

function digestFilm(f: Film<PanelReview>): unknown {
  return {
    key: f.key, series: f.series, name: f.name,
    videos: f.videos.map(v => ({
      root: v.root, first: v.first.id, head: v.head.id, versions: v.versions.map(x => x.id), lang: v.lang, format: v.format,
      aside: v.aside, platforms: v.platforms, proposals: v.proposals.map(p => p.id), proposalVersions: v.proposalVersions.map(p => p.id),
    })),
    main: f.main.root, labels: f.labels, piles: f.piles, aside: f.aside, collection: f.collection, favourite: f.favourite,
    pinnedAt: 'pinnedAt' in f ? f.pinnedAt : 'absent', latestAt: f.latestAt, titles: f.titles, missing: f.missing,
    keys: Object.keys(f),
  };
}

interface Scenario { name: string; reviews: () => PanelReview[]; opts?: BuildOptions }

const SCENARIOS: Scenario[] = [
  { name: 'an empty library', reviews: () => [] },
  { name: 'the whole library, no options', reviews: library },
  { name: 'the whole library, categories known', reviews: library, opts: { categories: new Set(['cat-a']) } },
  { name: 'the whole library, no category known', reviews: library, opts: { categories: new Set() } },
  { name: 'the library backwards', reviews: () => library().reverse() },
  { name: 'only the proposals', reviews: () => library().filter(x => x.id.startsWith('th')) },
];

function play(s: Scenario): unknown {
  const films = s.opts ? buildFilms(s.reviews(), s.opts) : buildFilms(s.reviews());
  return films.map(digestFilm);
}

const GOLDEN = join(__dirname, 'reviewFilms.buildFilms.golden.json');

describe('buildFilms, pinned (golden)', () => {
  it('every library builds exactly the films it built before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
