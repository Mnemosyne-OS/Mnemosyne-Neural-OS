// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  arrangeFilms, buildFilms, cleanFilmName, filmLangCounts, filmOfReview, filmSections, langCode, openingStep, openingVideo,
  pileCounts, projectName, rewrittenBy, shownPile, slugOf, videoFormat, type Film,
} from './reviewFilms';
import type { PanelReview } from './reviewPanelModel';

const OUT = 'C:\\Users\\ada\\.mnemosyne\\outbox\\';
let clock = 1_000;
/** A review as main sends it; ids and times are the test's own. */
const r = (id: string, over: Partial<PanelReview> = {}): PanelReview => ({
  id, file: `${OUT}${id}.mp4`, title: id, askedBy: { appId: 'mcp', label: 'Mnemosyne OS MCP' },
  createdAt: (clock += 10), state: 'waiting', version: 1, answers: [], ...over,
});
/** A chain v1…vN on files named by `file(n)`, every version waiting unless `states` says otherwise. */
const chain = (id: string, n: number, file: (v: number) => string, title: (v: number) => string, states: PanelReview['state'][] = [], extra: Partial<PanelReview> = {}) =>
  Array.from({ length: n }, (_, i) => r(`${id}${i + 1}`, {
    version: i + 1, file: `${OUT}${file(i + 1)}`, title: title(i + 1), state: states[i] ?? 'waiting',
    ...(i > 0 ? { parentId: `${id}${i}` } : {}), ...extra,
  }));
const byName = (films: Film[], name: string) => films.find((f) => f.name === name);

// Copied from a real outbox on 2026-11-17 (doc 244 §2): names, titles, chains and states.
const vecto = [
  r('vfr', { file: `${OUT}vectorization-768d-fr-share.mp4`, title: 'Vectorisation 768D & Modèles d\'Embedding (FR, 2m56s)', project: 'entreprise-memoire-locale' }),
  r('ven', { file: `${OUT}vectorization-768d-en-share.mp4`, title: 'Vectorization 768D & Embedding Models (EN, 2m56s)', project: 'entreprise-memoire-locale' }),
  r('ves', { file: `${OUT}vectorization-768d-es-share.mp4`, title: 'Vectorization 768D & Embedding Models (ES, 3m00s)', project: 'entreprise-memoire-locale' }),
];
const afterSales = chain('tr', 9, (v) => (v === 1 ? 'apres-vente-fr-youtube.mp4' : `apres-vente-fr-v${v}-youtube.mp4`), (v) => `Service après-vente v${v}`,
  ['waiting', 'waiting', 'waiting', 'changes', 'waiting', 'waiting', 'waiting', 'waiting', 'approved']);
const explainer = [
  ...chain('xf', 3, () => 'mnemosyne-os-explainer-fr-master.mp4', (v) => `Mnemosyne OS en 3 minutes, YouTube FR v${v}`, ['waiting', 'approved', 'approved']),
  ...chain('xs', 3, () => 'mnemosyne-os-explainer-es-master.mp4', (v) => `Mnemosyne OS en 3 minutos, YouTube ES v${v}`),
  r('xe1', { file: `${OUT}mnemosyne-os-explainer-en-v1.mp4`, title: 'Explainer EN v1 (3 min 51)' }),
];
const ph = [
  r('ph1', { file: `${OUT}launch-gallery-2026-11-07\\01-hero.png`, title: 'Launch gallery 1/8 · Hero (vignette)', state: 'approved', folder: 'launch-gallery-2026-11-07' }),
  ...chain('pv', 4, (v) => (v === 1 ? 'launch-gallery-2026-11-07\\02-vaults.png' : `launch-gallery-2026-11-07\\02-vaults-v${v}.png`), (v) => (v === 1 ? 'Launch gallery 2/8 · Vaults' : `Launch gallery 2/8 · Vaults v${v}`),
    ['changes', 'changes', 'changes', 'waiting'], { folder: 'launch-gallery-2026-11-07' }),
];
const almost = [
  r('ay1', { file: `${OUT}almost-human-v3-youtube-1440p.mp4`, title: 'Almost Human v3', state: 'approved' }),
  r('ay2', { file: `${OUT}almost-human-v3-cut3-youtube-1440p.mp4`, title: 'Almost Human v3 · YouTube 16:9 v3', state: 'approved', version: 2, parentId: 'ay1', project: 'almost-human-v3' }),
  ...chain('as', 3, (v) => (v === 1 ? 'almost-human-v3-shorts-1440.mp4' : `almost-human-v3-cut${v}-shorts-1440.mp4`), (v) => (v === 1 ? 'Almost Human v3 · Short' : `Almost Human v3 · Short v${v}`),
    ['changes', 'waiting', 'approved'], { project: 'almost-human-v3' }),
];
const hmm = [
  r('hm1', { file: `${OUT}hmm-15s-en.mp4`, title: 'Hummmm EN 15 s v1' }),
  r('hm2', { file: `${OUT}hmm-15s-en.mp4`, title: 'Hummmm EN 15 s v1' }),
];
const persona = r('pr', { file: `${OUT}mnemosyne-os-recherche-fr-v1.mp4`, title: 'Film chercheurs v1 (9:16)' });

describe('a film is its languages, formats and versions (doc 244 §4)', () => {
  it('three languages of one film make one film, named without the language and the length', () => {
    const films = buildFilms(vecto);
    expect(films).toHaveLength(1);
    const f = films[0]!;
    expect(f.name).toBe('Vectorisation 768D & Modèles d\'Embedding');
    expect(f.videos.map((v) => v.lang)).toEqual(['fr', 'en', 'es']);
    expect([...f.labels.values()].map((l) => [l.lang, l.format, l.index])).toEqual([['fr', null, null], ['en', null, null], ['es', null, null]]);
  });

  it('only the last version of a video counts: nine retakes are one video, approved, never waiting', () => {
    const [f] = buildFilms(afterSales);
    expect(f!.videos).toHaveLength(1);
    expect(f!.videos[0]!.head.id).toBe('tr9');
    expect([...f!.piles].sort()).toEqual(['all', 'ready']);
    expect(pileCounts([f!]).attention).toBe(0);
  });

  it('a film waiting in one language and approved in another is in both piles, and opens on what waits', () => {
    const [f] = buildFilms(explainer);
    expect(f!.name).toBe('Mnemosyne OS en 3 minutes');
    expect(f!.videos.map((v) => `${v.lang}:v${v.head.version}:${v.head.state}`)).toEqual(['fr:v3:approved', 'en:v1:waiting', 'es:v3:waiting']);
    expect(f!.piles.has('attention') && f!.piles.has('ready')).toBe(true);
    expect(openingVideo(f!).head.state).toBe('waiting');
    expect(openingStep(f!.videos[0]!)).toBe('prepare');
    expect(openingStep(openingVideo(f!))).toBe('review');
  });

  it('pictures of one folder are one series card, each named by its own title', () => {
    const [f] = buildFilms(ph);
    expect(f!.series).toBe(true);
    expect(f!.name).toBe('Launch gallery');
    expect([...f!.labels.values()].map((l) => l.title)).toEqual(['Hero (vignette)', 'Vaults']);
    expect([...f!.piles].sort()).toEqual(['all', 'attention', 'ready']);
  });

  it('a folder holding the languages of ONE film is that film, named by its languages', () => {
    const films = buildFilms([
      r('a', { file: `${OUT}explainer\\explainer-fr.mp4`, folder: 'explainer' }),
      r('b', { file: `${OUT}explainer\\explainer-en.mp4`, folder: 'explainer' }),
    ]);
    expect(films).toHaveLength(1);
    expect(films[0]!.series).toBe(false);
    expect([...films[0]!.labels.values()].map((l) => l.lang)).toEqual(['fr', 'en']);
  });

  it('a 16:9 and a Short of the same film are two videos named by their shape', () => {
    const [f] = buildFilms(almost);
    expect(f!.name).toBe('Almost Human');
    expect(f!.videos.map((v) => v.format)).toEqual(['landscape', 'portrait']);
    expect([...f!.labels.values()].map((l) => l.format)).toEqual(['landscape', 'portrait']);
    expect(f!.collection).toEqual({ kind: 'project', id: 'almost-human-v3' });
  });

  it('two videos that would carry the same name are numbered', () => {
    const [f] = buildFilms(hmm);
    expect([...f!.labels.values()].map((l) => [l.lang, l.index])).toEqual([['en', 1], ['en', 2]]);
  });

  it('the film key the person or the agent gave joins what the names cannot', () => {
    const argon = [
      r('ar', { file: `${OUT}argon-entreprise-fr-share.mp4`, title: 'Argon Kinetic Cinema — Entreprise & Mémoire Locale v1' }),
      r('em', { file: `${OUT}empresa-master.mp4`, title: 'Empresa ES, scène serveur' }),
    ];
    expect(buildFilms(argon)).toHaveLength(2);
    const joined = buildFilms([{ ...argon[0]!, film: 'argon' }, { ...argon[1]!, film: 'argon' }]);
    expect(joined).toHaveLength(1);
    expect(joined[0]!.videos.map((v) => v.lang)).toEqual(['fr', 'es']);
    // The person's key lives on the root and wins over the agent's on a later version.
    const moved = buildFilms([
      r('k1', { film: 'mine' }), r('k2', { parentId: 'k1', version: 2, film: 'agents' }), r('k3', { film: 'agents' }),
    ]);
    expect(moved.map((f) => f.key).sort()).toEqual(['x:agents', 'x:mine']);
  });

  it('a language the person set on the root wins over the agent and over the file name', () => {
    const [f] = buildFilms([r('l1', { file: `${OUT}clip-fr.mp4`, lang: 'es' }), r('l2', { parentId: 'l1', version: 2, file: `${OUT}clip-fr-v2.mp4`, lang: 'en' })]);
    expect(f!.videos[0]!.lang).toBe('es');
    const [g] = buildFilms([r('m1', { file: `${OUT}clip-fr.mp4` }), r('m2', { parentId: 'm1', version: 2, file: `${OUT}clip-fr-v2.mp4`, lang: 'en-GB' })]);
    expect(g!.videos[0]!.lang).toBe('en');
  });

  it('a name with nothing left after language and version keeps its video alone', () => {
    expect(buildFilms([r('n1', { file: `${OUT}v1.mp4` }), r('n2', { file: `${OUT}fr-v2.mp4` })])).toHaveLength(2);
  });

  it('a picture sent as a thumbnail is a proposal of its video, never a video of the film', () => {
    const thumbs = [r('tp', { file: `${OUT}vecto-thumb-fr.png`, title: 'Miniature FR', thumbnailOf: 'vfr' })];
    const [f] = buildFilms([...vecto, ...thumbs]);
    expect(f!.videos).toHaveLength(3);
    expect(f!.videos[0]!.proposals.map((p) => p.id)).toEqual(['tp']);
    expect(filmOfReview([f!], 'tp')?.video.root).toBe('vfr');
    // Its video gone, the picture is a video again: the person can still see and delete it.
    expect(buildFilms(thumbs)).toHaveLength(1);
  });

  it('platforms are read on the root, in the list order, unknown ones dropped', () => {
    const [f] = buildFilms([r('p1', { platforms: ['linkedin', 'myspace', 'youtube', 'youtube'] })]);
    expect(f!.videos[0]!.platforms).toEqual(['youtube', 'linkedin']);
  });
});

describe('piles and aside (doc 244 §5)', () => {
  it('a film put aside leaves every pile but its own; a new video of it brings it back', () => {
    // Put aside after both versions arrived, as a click always is.
    const old = [r('i1', { file: `${OUT}irina-test-share.mp4`, asideAt: 1e9 }), r('i2', { file: `${OUT}irina-test-v2-share.mp4`, parentId: 'i1', version: 2 })];
    const [f] = buildFilms(old);
    expect([...f!.piles]).toEqual(['aside']);
    expect(pileCounts([f!])).toMatchObject({ attention: 0, all: 0, aside: 1 });
    const [back] = buildFilms([...old, r('i3', { file: `${OUT}irina-test-en-share.mp4` })]);
    expect(back!.aside).toBe(false);
    expect(back!.piles.has('attention')).toBe(true);
    // The video put aside does not count in the piles of the film that came back.
    const [only] = buildFilms([{ ...old[0]!, state: 'approved' }, r('i4', { file: `${OUT}irina-test-en-share.mp4`, state: 'changes' })]);
    expect([...only!.piles].sort()).toEqual(['all', 'working']);
  });

  it('a retake that arrives after the video was put aside brings it back: its agent waits', () => {
    const v1 = r('d1', { file: `${OUT}delta-fr.mp4`, createdAt: 100, asideAt: 150 });
    const [f] = buildFilms([v1, r('d2', { file: `${OUT}delta-fr-v2.mp4`, parentId: 'd1', version: 2, createdAt: 200 })]);
    expect(f!.aside).toBe(false);
    expect(f!.piles.has('attention')).toBe(true);
    expect(pileCounts([f!])).toMatchObject({ attention: 1, aside: 0 });
  });

  it('a thumbnail proposal that waits puts its film in "to review", even on an approved video', () => {
    const v = r('e1', { file: `${OUT}eps-fr.mp4`, state: 'approved' });
    const [ready] = buildFilms([v]);
    expect([...ready!.piles].sort()).toEqual(['all', 'ready']);
    const [asked] = buildFilms([v, r('e2', { file: `${OUT}eps-thumb.png`, thumbnailOf: 'e1' })]);
    expect([...asked!.piles].sort()).toEqual(['all', 'attention', 'ready']);
    const [taken] = buildFilms([v, r('e2', { file: `${OUT}eps-thumb.png`, thumbnailOf: 'e1', state: 'approved' })]);
    expect(taken!.piles.has('attention')).toBe(false);
  });

  it('a film waiting only on a thumbnail proposal opens on the video that carries it', () => {
    const fr = r('o1', { file: `${OUT}opus-fr.mp4`, state: 'approved' });
    const es = r('o2', { file: `${OUT}opus-es.mp4`, state: 'approved' });
    const [film] = buildFilms([fr, es, r('o3', { file: `${OUT}opus-es-thumb.png`, thumbnailOf: 'o2' })]);
    expect(film!.videos.map((v) => v.root)).toEqual(['o1', 'o2']);
    expect(openingVideo(film!).root).toBe('o2');
    expect(openingStep(openingVideo(film!))).toBe('prepare');
  });

  it('a video in Buffer is sent, not ready; an approved one hosted only is still ready', () => {
    const sent = buildFilms([r('s1', { state: 'approved', publish: { step: 'queued', url: 'u', publicId: 'p', posts: [], at: 1 } })]);
    expect([...sent[0]!.piles].sort()).toEqual(['all', 'sent']);
    const hosted = buildFilms([r('s2', { state: 'approved', publish: { step: 'hosted', url: 'u', publicId: 'p', at: 1 } })]);
    expect([...hosted[0]!.piles].sort()).toEqual(['all', 'ready']);
  });

  it('the window opens on what waits; a pile clicked in this run holds while it has films; else the last pile, else everything', () => {
    const counts = pileCounts(buildFilms([...afterSales, ...vecto]));
    expect(counts).toMatchObject({ attention: 1, ready: 1, all: 2, working: 0 });
    // Opening: what waits comes first, whatever pile was chosen last time (doc 244 §5).
    expect(shownPile('ready', counts)).toBe('attention');
    // Clicked in this run: it holds, while it has films.
    expect(shownPile('ready', counts, true)).toBe('ready');
    expect(shownPile('working', counts, true)).toBe('attention');
    // Nothing waits: the last pile chosen, else everything.
    const readyOnly = pileCounts(buildFilms([r('z1', { state: 'approved' })]));
    expect(shownPile('ready', readyOnly)).toBe('ready');
    expect(shownPile(null, readyOnly)).toBe('all');
    expect(shownPile(null, pileCounts(buildFilms(afterSales)))).toBe('all');
  });

  it('a pile shows pinned films first, finds a film by any title without accents, and keeps a language chip', () => {
    const films = buildFilms([...vecto, ...afterSales, ...explainer, { ...persona, pinnedAt: 3 }]);
    const shown = arrangeFilms(films, { pile: 'all' });
    expect(shown[0]!.name).toBe('Film chercheurs');
    expect(arrangeFilms(films, { pile: 'all' }, 'apres VENTE').map((f) => f.name)).toEqual(['Service après-vente']);
    expect(arrangeFilms(films, { pile: 'all' }, 'minutos').map((f) => f.name)).toEqual(['Mnemosyne OS en 3 minutes']);
    expect(arrangeFilms(films, { pile: 'all', lang: 'es' }).map((f) => f.name).sort()).toEqual(['Mnemosyne OS en 3 minutes', 'Vectorisation 768D & Modèles d\'Embedding']);
    expect(arrangeFilms(films, { pile: 'all', lang: 'missing' }).map((f) => f.name).sort()).toEqual(['Film chercheurs', 'Service après-vente']);
    expect(filmLangCounts(films)).toMatchObject({ all: 4, fr: 4, en: 2, es: 2, missing: 2, none: 0 });
  });

  it('a film lacks the languages the library uses that it has not; a film without language lacks nothing', () => {
    const films = buildFilms([...vecto, persona, ...almost]);
    expect(byName(films, 'Film chercheurs')?.missing).toEqual(['en', 'es']);
    expect(byName(films, 'Almost Human')?.missing).toEqual([]);
  });
});

describe('sections, names and helpers', () => {
  const cats = [{ id: 'c1', name: 'Formations' }];
  it('categories first, then projects, then the films without one; no title at all without any collection', () => {
    const films = buildFilms([{ ...vecto[0]!, category: 'c1' }, ...vecto.slice(1), ...almost, persona], { categories: new Set(['c1']) });
    const sections = filmSections(films, cats, projectName);
    expect(sections.map((s) => s.name)).toEqual(['Formations', 'Almost human v3', null]);
    expect(sections[0]!.films[0]!.name).toBe('Vectorisation 768D & Modèles d\'Embedding');
    expect(filmSections(buildFilms([persona]), [], projectName)).toEqual([{ collection: null, name: null, films: expect.any(Array) }]);
    // A category removed elsewhere sorts nothing: the film falls back to its project.
    const gone = buildFilms([{ ...almost[0]!, category: 'gone' }, ...almost.slice(1)], { categories: new Set(['c1']) });
    expect(gone[0]!.collection).toEqual({ kind: 'project', id: 'almost-human-v3' });
    expect(filmSections(gone, cats, projectName, true).map((s) => [s.name, s.films.length])).toEqual([['Formations', 0], ['Almost human v3', 1]]);
  });

  it('a film name sheds versions, languages, lengths and deliveries, nothing else', () => {
    expect(cleanFilmName('Vectorisation 768D & Modèles d\'Embedding (FR, 2m56s)')).toBe('Vectorisation 768D & Modèles d\'Embedding');
    expect(cleanFilmName('Mnemosyne OS en 3 minutes, YouTube FR v1')).toBe('Mnemosyne OS en 3 minutes');
    expect(cleanFilmName('Film MnemoLaw v1 (9:16, 1 min 09)')).toBe('Film MnemoLaw');
    expect(cleanFilmName('🎓 Formation Core Engine — Subtilités du Code (2m39s · 7 Sections)')).toBe('🎓 Formation Core Engine — Subtilités du Code');
    expect(cleanFilmName('Argon Kinetic Cinema — Empresa & Memoria Local (Español · 2m00s)')).toBe('Argon Kinetic Cinema — Empresa & Memoria Local');
    expect(cleanFilmName('Logo Infinity — Showcase des 4 Modèles d\'Outro (A · B · C · D)')).toBe('Logo Infinity — Showcase des 4 Modèles d\'Outro (A · B · C · D)');
    expect(cleanFilmName('Café productores ES v1')).toBe('Café productores');
    expect(cleanFilmName('v2')).toBe('v2');
  });

  it('a shape is what the agent gave, else what the name says; a language code is two letters', () => {
    expect(videoFormat('a.mp4', 'x', 'square')).toBe('square');
    expect(videoFormat('C:\\o\\almost-human-v3-shorts-1440.mp4', 'Almost Human')).toBe('portrait');
    expect(videoFormat('a.mp4', 'Film chercheurs v1 (9:16)')).toBe('portrait');
    expect(videoFormat('apres-vente-fr-youtube.mp4', 't')).toBe('landscape');
    expect(videoFormat('velvet-manifesto-fr-share.mp4', 'Velvet')).toBeNull();
    expect([langCode('FR'), langCode('pt-BR'), langCode('french'), langCode(3)]).toEqual(['fr', 'pt', null, null]);
    expect(slugOf('Argon — Entreprise & Mémoire!')).toBe('argon-entreprise-memoire');
    expect(slugOf('???')).toBe('film');
  });

  it('an old version whose file a newer one rewrote says which', () => {
    const fr = explainer.slice(0, 3);
    expect(rewrittenBy(fr, 'xf1')?.id).toBe('xf3');
    expect(rewrittenBy(fr, 'xf3')).toBeNull();
    expect(rewrittenBy(afterSales, 'tr1')).toBeNull();
  });
});
