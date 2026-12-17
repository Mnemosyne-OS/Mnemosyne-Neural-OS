// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * filmStatus.test.ts — where a film stands, on a fake disk (doc 200).
 */
import { describe, expect, it } from 'vitest';
import { filmStatus, matchGenerations, stageOf, wavSeconds, wordMatch, type CallRecord, type FilmFs, type FilmReview, type Piece } from './filmStatus';

/** A PCM WAV of `seconds` at 48 kHz mono 16-bit (byte rate 96 000). */
function wav(seconds: number): Uint8Array {
  const data = Math.round(seconds * 96000);
  const b = new Uint8Array(44 + data);
  const dv = new DataView(b.buffer);
  const put = (o: number, s: string) => [...s].forEach((c, i) => (b[o + i] = c.charCodeAt(0)));
  put(0, 'RIFF'); dv.setUint32(4, 36 + data, true); put(8, 'WAVE');
  put(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, 48000, true); dv.setUint32(28, 96000, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  put(36, 'data'); dv.setUint32(40, data, true);
  return b;
}

type Entry = { bytes: Uint8Array; mtime: number };
function fakeFs(files: Record<string, string | Uint8Array | { bytes: Uint8Array | string; mtime: number }>): FilmFs & { hashed: string[] } {
  const m = new Map<string, Entry>();
  for (const [p, v] of Object.entries(files)) {
    const raw = typeof v === 'string' || v instanceof Uint8Array ? { bytes: v, mtime: 1 } : v;
    m.set(p, { bytes: typeof raw.bytes === 'string' ? new TextEncoder().encode(raw.bytes) : raw.bytes, mtime: raw.mtime });
  }
  const hashed: string[] = [];
  const get = (p: string) => {
    const e = m.get(p);
    if (!e) throw new Error(`ENOENT ${p}`);
    return e;
  };
  return {
    hashed,
    exists: (p) => m.has(p),
    readText: (p) => new TextDecoder().decode(get(p).bytes),
    readHead: (p, n) => get(p).bytes.slice(0, n),
    size: (p) => get(p).bytes.length,
    mtime: (p) => get(p).mtime,
    list: (dir) => [...m.keys()].filter((k) => k.startsWith(dir + '/') && !k.slice(dir.length + 1).includes('/')).map((k) => k.slice(dir.length + 1)),
    sha1: (p) => {
      hashed.push(p);
      return Array.from(get(p).bytes).join(',');
    },
  };
}

const D = 'C:/films/gadgets/film';
const script = (over: Record<string, unknown> = {}) => JSON.stringify({
  title: 'Stop aux gadgets',
  voice: { engine: 'qwen3', clone: 'Voilé-Chaleureux-Doux-9' },
  lines: [{ id: 'l01', text: 'Encore.', say: 'Encore !' }, { id: 'l02', text: 'Stop.' }],
  ...over,
});
const film = (over: Record<string, unknown> = {}) => JSON.stringify({
  total: 6,
  lang: 'fr',
  shots: [{ shape: 'woman', at: 0, until: 6 }],
  lines: [{ id: 'l01', at: 0.3, end: 3, text: 'Encore.' }, { id: 'l02', at: 3.5, end: 5.8, text: 'Stop.' }],
  overlays: [{ kind: 'prop', at: 0.5, end: 3, image: 'props/carton.png', label: 'CARTON' }],
  ...over,
});
const PNG = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);

function wholeFilm(extra: Record<string, string | Uint8Array | { bytes: Uint8Array | string; mtime: number }> = {}) {
  return {
    [`${D}/script.fr.json`]: script(),
    [`${D}/film.json`]: { bytes: film(), mtime: 10 },
    [`${D}/voice/fr/trim/l01.wav`]: wav(2.7),
    [`${D}/voice/fr/trim/l02.wav`]: wav(2.3),
    [`${D}/out/audio.wav`]: wav(6),
    [`${D}/props/carton.png`]: PNG,
    ...extra,
  };
}
const piece = (pieces: Piece[], kind: Piece['kind']) => pieces.find((p) => p.kind === kind)!;
const check = (p: Piece, code: string) => p.checks.find((c) => c.code === code)!;

describe('wavSeconds', () => {
  it('reads the length from the header', () => {
    const w = wav(2.5);
    expect(wavSeconds(w.slice(0, 4096), w.length)).toBeCloseTo(2.5, 3);
  });
  it('is null for anything that is not a WAV', () => {
    expect(wavSeconds(PNG, PNG.length)).toBeNull();
  });
});

describe('filmStatus', () => {
  it('a whole film: verified pieces, the stage is the render, nothing invented', () => {
    const s = filmStatus(D, { fs: fakeFs(wholeFilm()) });
    expect(s.title).toBe('Stop aux gadgets');
    expect(s.lang).toBe('fr');
    expect(piece(s.pieces, 'script').state).toBe('verified');
    expect(piece(s.pieces, 'montage').state).toBe('verified');
    expect(piece(s.pieces, 'soundtrack').state).toBe('verified');
    expect(piece(s.pieces, 'render').state).toBe('missing');
    expect(s.stage).toBe('render');
    expect(s.lines.map((l) => [l.id, l.takeSeconds !== null, l.at])).toEqual([['l01', true, 0.3], ['l02', true, 3.5]]);
    expect(s.lines[0]?.say).toBe('Encore !');
    expect(s.images[0]?.mtime).toBe(1);
    expect(s.lines[1]?.say).toBeUndefined();
  });

  it('pronunciation is never checked here: the voice stays a draft, never verified', () => {
    const v = piece(filmStatus(D, { fs: fakeFs(wholeFilm()) }).pieces, 'voice');
    expect(check(v, 'pronunciation').ok).toBeNull();
    expect(check(v, 'takesAll').ok).toBe(true);
    expect(v.state).toBe('draft');
  });

  it('a voice still to choose is a fault of the script, even with takes on disk', () => {
    const s = filmStatus(D, { fs: fakeFs(wholeFilm({ [`${D}/script.fr.json`]: script({ voice: { engine: 'qwen3', clone: 'TO_CHOOSE_FROM_VOICE_LIST' } }) })) });
    const sc = piece(s.pieces, 'script');
    expect(sc.state).toBe('fault');
    expect(check(sc, 'voiceNamed').ok).toBe(false);
    // A fault does not move the stage: the takes and the soundtrack are there.
    expect(s.stage).toBe('render');
  });

  it('a loop promised by the script is unchecked, never a pass', () => {
    const sc = piece(filmStatus(D, { fs: fakeFs(wholeFilm({ [`${D}/script.fr.json`]: script({ loop: 'l02 ends where l01 starts' }) })) }).pieces, 'script');
    expect(check(sc, 'loop').ok).toBeNull();
    expect(sc.state).toBe('draft');
  });

  it('a missing take, a take longer than its window, a text that drifted: each is said', () => {
    const files = wholeFilm({
      [`${D}/voice/fr/trim/l01.wav`]: wav(3.5),
      [`${D}/film.json`]: { bytes: film({ lines: [{ id: 'l01', at: 0.3, end: 3, text: 'Encore.' }, { id: 'l02', at: 3.5, end: 5.8, text: 'Stop là.' }] }), mtime: 10 },
    });
    delete (files as Record<string, unknown>)[`${D}/voice/fr/trim/l02.wav`];
    const s = filmStatus(D, { fs: fakeFs(files) });
    const v = piece(s.pieces, 'voice');
    expect(check(v, 'takesAll')).toMatchObject({ ok: false, params: { missing: 'l02' } });
    expect(check(v, 'takesFit')).toMatchObject({ ok: false, params: { ids: 'l01' } });
    expect(check(piece(s.pieces, 'montage'), 'linesSameText')).toMatchObject({ ok: false, params: { ids: 'l02' } });
  });

  it('a soundtrack shorter than the film is a fault', () => {
    const s = filmStatus(D, { fs: fakeFs(wholeFilm({ [`${D}/out/audio.wav`]: wav(5) })) });
    expect(check(piece(s.pieces, 'soundtrack'), 'soundLength').ok).toBe(false);
    expect(check(piece(s.pieces, 'soundtrack'), 'soundCovers').ok).toBe(false);
  });

  it('an image of unknown origin is a fault; no inlaid video planned is `none`, not missing', () => {
    const s = filmStatus(D, { fs: fakeFs(wholeFilm()) });
    expect(piece(s.pieces, 'images').state).toBe('fault');
    expect(check(piece(s.pieces, 'images'), 'imagesOrigin').params).toEqual({ files: 'props/carton.png' });
    expect(piece(s.pieces, 'inlays').state).toBe('none');
  });

  it('a placeholder whose picture is not made yet is missing', () => {
    const files = wholeFilm();
    delete (files as Record<string, unknown>)[`${D}/props/carton.png`];
    expect(piece(filmStatus(D, { fs: fakeFs(files) }).pieces, 'images').state).toBe('missing');
  });

  it('a render older than film.json is a fault', () => {
    const s = filmStatus(D, { fs: fakeFs(wholeFilm({ [`${D}/out/gadgets.mp4`]: { bytes: 'mp4', mtime: 5 } })) });
    expect(piece(s.pieces, 'render').state).toBe('fault');
    expect(s.stage).toBe('review');
    const fresh = filmStatus(D, { fs: fakeFs(wholeFilm({ [`${D}/out/gadgets.mp4`]: { bytes: 'mp4', mtime: 20 } })) });
    expect(piece(fresh.pieces, 'render').state).toBe('verified');
  });

  it('a broken film.json is a fault that says why, not a crash', () => {
    const s = filmStatus(D, { fs: fakeFs(wholeFilm({ [`${D}/film.json`]: '{ nope' })) });
    expect(piece(s.pieces, 'montage').state).toBe('fault');
    expect(check(piece(s.pieces, 'montage'), 'unreadable').params?.file).toBe('film.json');
  });

  it('an empty folder: everything missing, the stage is the script, no cost', () => {
    const s = filmStatus(D, { fs: fakeFs({}) });
    expect(s.stage).toBe('script');
    expect(s.cost.knownUsd).toBeNull();
    expect(piece(s.pieces, 'reviews').state).toBe('missing');
  });

  it('the voice engine says local only when it is a local one', () => {
    expect(filmStatus(D, { fs: fakeFs(wholeFilm()) }).cost).toMatchObject({ voiceEngine: 'qwen3', voiceLocal: true });
    const cloud = filmStatus(D, { fs: fakeFs(wholeFilm({ [`${D}/script.fr.json`]: script({ voice: { engine: 'elevenlabs', clone: 'x' } }) })) });
    expect(cloud.cost.voiceLocal).toBe(false);
  });
});

describe('matchGenerations (origin and cost of a picture)', () => {
  const G = 'C:/home/.mnemosyne/generations';
  const born = 1793759253777;
  const files = wholeFilm({
    [`${G}/gen-${born}-059c6d2b.png`]: PNG,
    [`${G}/gen-1793759386593-a2e19f8e.png`]: new Uint8Array([9, 9, 9, 9, 9, 9, 9]), // same size, other picture
    [`${G}/gen-1793759390821-fcac951d.png`]: new Uint8Array([1, 2]),
  });
  const call = (over: Partial<CallRecord>): CallRecord => ({ ts: born + 4691, ms: 4691, model: 'gemini-3.1-flash-lite-image', usd: 0.04536, ...over });

  it('same bytes as a generation: generated, with the cost of its call', () => {
    const s = filmStatus(D, { fs: fakeFs(files), generationsDir: G, calls: () => [call({})] });
    expect(s.images[0]).toMatchObject({ source: 'generated', generation: `gen-${born}-059c6d2b.png`, usd: 0.04536 });
    expect(piece(s.pieces, 'images').state).toBe('verified');
    expect(s.cost).toMatchObject({ knownUsd: 0.04536, unknown: 0 });
  });

  it('a generation whose call fell out of the journal: generated, cost unknown, never 0', () => {
    const s = filmStatus(D, { fs: fakeFs(files), generationsDir: G, calls: () => [] });
    expect(s.images[0]).toMatchObject({ source: 'generated', usd: null });
    expect(s.cost).toMatchObject({ knownUsd: null, unknown: 1 });
  });

  it('a call too far from the file time, or not an image call, is not its cost', () => {
    const far = filmStatus(D, { fs: fakeFs(files), generationsDir: G, calls: () => [call({ ts: born + 9000, ms: 10 }), call({ model: 'gpt-4o' })] });
    expect(far.images[0]?.usd).toBeNull();
  });

  it('only same-size files are hashed', () => {
    const fs = fakeFs(files);
    matchGenerations([{ path: `${D}/props/carton.png`, exists: true }], { fs, generationsDir: G });
    const inGenerations = fs.hashed.filter((p) => p.startsWith(G));
    expect(inGenerations.length).toBeGreaterThan(0);
    expect(inGenerations.some((p) => p.includes('fcac951d'))).toBe(false);
  });
});

describe('reviews of the film (lot 2)', () => {
  const review = (over: Partial<FilmReview>): FilmReview => ({ id: 'rv_1', title: 'v1', state: 'waiting', version: 1, createdAt: 30, answers: [], published: null, ...over });
  const withRender = () => fakeFs(wholeFilm({ [`${D}/out/gadgets.mp4`]: { bytes: 'mp4', mtime: 20 } }));

  it('the newest review decides: waiting is a draft, changes a fault with its notes, approved approves the render', () => {
    const waiting = filmStatus(D, { fs: withRender(), reviews: [review({})] });
    expect(piece(waiting.pieces, 'reviews').state).toBe('draft');
    const changes = filmStatus(D, { fs: withRender(), reviews: [review({ state: 'changes', answers: [{ at: 2, from: 'desktop', verdict: 'changes', notes: 3 }] })] });
    expect(check(piece(changes.pieces, 'reviews'), 'reviewChanges')).toMatchObject({ ok: false, params: { version: 1, notes: 3 } });
    const ok = filmStatus(D, { fs: withRender(), reviews: [review({ state: 'changes' }), review({ id: 'rv_2', version: 2, createdAt: 35, state: 'approved' })] });
    expect(piece(ok.pieces, 'reviews').state).toBe('approved');
    expect(piece(ok.pieces, 'render').state).toBe('approved');
    expect(ok.stage).toBe('approved');
    expect(ok.reviews.map((r) => r.id)).toEqual(['rv_1', 'rv_2']);
  });

  it('🚨 an approval never covers a render made after the approved review was opened: nobody saw it', () => {
    // film.json 10, the reviewed render sent at 15, a new render at 20.
    const s = filmStatus(D, { fs: withRender(), reviews: [review({ state: 'approved', createdAt: 15 })] });
    expect(piece(s.pieces, 'render').state).not.toBe('approved');
    expect(s.stage).not.toBe('approved');
  });

  it('an approval never covers a render older than film.json', () => {
    const s = filmStatus(D, { fs: fakeFs(wholeFilm({ [`${D}/out/gadgets.mp4`]: { bytes: 'mp4', mtime: 5 } })), reviews: [review({ state: 'approved' })] });
    expect(piece(s.pieces, 'render').state).toBe('fault');
  });

  it('a review queued in Buffer is the published step; hosted only is not', () => {
    expect(filmStatus(D, { fs: withRender(), reviews: [review({ state: 'approved', published: 'queued' })] }).stage).toBe('published');
    expect(filmStatus(D, { fs: withRender(), reviews: [review({ state: 'approved', published: 'hosted' })] }).stage).toBe('approved');
  });
});

describe('pronunciation (lot 4)', () => {
  it('words are compared without accents, case or punctuation, in order', () => {
    expect(wordMatch('Encore une vidéo !', 'encore une video')).toBe(1);
    expect(wordMatch('Long Mem Éval, Bime', 'long mem eval')).toBe(0.75);
    expect(wordMatch('', '')).toBe(1);
  });

  it('unchecked until every take was heard; passes when all match; heard of an older take does not count', () => {
    const fs = fakeFs(wholeFilm());
    const mt = fs.mtime(`${D}/voice/fr/trim/l01.wav`);
    const one = filmStatus(D, { fs, heard: { l01: { mtime: mt, text: 'encore', at: 1 } } });
    expect(check(piece(one.pieces, 'voice'), 'pronunciation')).toMatchObject({ ok: null, params: { checked: 1, total: 2 } });
    expect(one.lines[0]?.heard).toEqual({ text: 'encore', match: 1 });
    const all = filmStatus(D, { fs, heard: { l01: { mtime: mt, text: 'Encore !', at: 1 }, l02: { mtime: mt, text: 'stop', at: 1 } } });
    expect(check(piece(all.pieces, 'voice'), 'pronunciation').ok).toBe(true);
    const old = filmStatus(D, { fs, heard: { l01: { mtime: mt - 1, text: 'encore', at: 1 } } });
    expect(old.lines[0]?.heard).toBeUndefined();
  });

  it('one take heard wrong is a fault that names it', () => {
    const fs = fakeFs(wholeFilm());
    const mt = fs.mtime(`${D}/voice/fr/trim/l02.wav`);
    const s = filmStatus(D, { fs, heard: { l02: { mtime: mt, text: 'top', at: 1 } } });
    expect(check(piece(s.pieces, 'voice'), 'pronunciation')).toMatchObject({ ok: false, params: { ids: 'l02' } });
    expect(piece(s.pieces, 'voice').state).toBe('fault');
  });
});

describe('origins the person stated (project.json)', () => {
  it('own or licensed makes the origin known, with no cost; anything else is ignored', () => {
    const s = filmStatus(D, { fs: fakeFs(wholeFilm({ [`${D}/project.json`]: JSON.stringify({ sources: { 'props/carton.png': { source: 'own', note: 'photo perso' }, 'x.png': { source: 'stolen' } } }) })) });
    expect(s.images[0]).toMatchObject({ source: 'own', note: 'photo perso', usd: null });
    expect(check(piece(s.pieces, 'images'), 'imagesOrigin').ok).toBe(true);
    expect(s.cost.knownUsd).toBeNull();
  });
});

describe('scenario.json (doc 200 §14)', () => {
  const SCENARIO = JSON.stringify({ title: 'Épisode 1', parts: [{ id: 'p1', title: 'Qui', sequences: [{ title: 'Accroche', shots: [{ n: '1', kinds: ['cam'], seconds: 2 }] }] }] });
  it('a film without scenario.json is unchanged: no scenario key at all', () => {
    expect('scenario' in filmStatus(D, { fs: fakeFs(wholeFilm()) })).toBe(false);
  });
  it('a scenario alone is read, names the film, and leaves the pieces as they are', () => {
    const s = filmStatus(D, { fs: fakeFs({ [`${D}/scenario.json`]: SCENARIO }) });
    expect(s.scenario).toMatchObject({ ok: true, scenario: { title: 'Épisode 1', shots: 1, min: 2 } });
    expect(s.title).toBe('Épisode 1');
    expect(s.stage).toBe('script');
  });
  it('the script title still wins over the scenario title', () => {
    expect(filmStatus(D, { fs: fakeFs(wholeFilm({ [`${D}/scenario.json`]: SCENARIO })) }).title).toBe('Stop aux gadgets');
  });
  it('a film.json title also wins over the scenario title', () => {
    const fs = fakeFs({ [`${D}/film.json`]: JSON.stringify({ title: 'Titre du montage' }), [`${D}/scenario.json`]: SCENARIO });
    expect(filmStatus(D, { fs }).title).toBe('Titre du montage');
  });
  it('a broken scenario.json is said, never a crash', () => {
    const s = filmStatus(D, { fs: fakeFs({ [`${D}/scenario.json`]: '{ nope' }) });
    expect(s.scenario?.ok).toBe(false);
  });
});

describe('stageOf', () => {
  const all = (state: Piece['state']): Piece[] => (['script', 'voice', 'montage', 'soundtrack', 'render'] as const).map((kind) => ({ kind, state, checks: [] }));
  it('the first piece that does not exist', () => {
    const p = all('verified');
    p[1]!.state = 'missing';
    expect(stageOf(p)).toBe('voice');
    expect(stageOf(all('verified'))).toBe('review');
    const ok = all('verified');
    ok[4]!.state = 'approved';
    expect(stageOf(ok)).toBe('approved');
  });
});
