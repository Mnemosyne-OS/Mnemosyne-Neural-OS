// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Characterization of filmStatus: film folders on a fake disk, from an empty
 * folder to a published film, with each piece broken in turn, must read
 * exactly as they did on 2026-12-10 (filmStatus.golden.json): every piece,
 * every check and its params, the stage, the lines, the pictures and the cost.
 * Written before filmStatus was split; a deliberate change regenerates the file
 * with MNEMO_WRITE_GOLDEN=1 and says why in its commit.
 */
import { describe, expect, it } from 'vitest';
import * as nodeFs from 'node:fs';
import * as path from 'node:path';
import { filmStatus, type CallRecord, type FilmFs, type FilmReview, type FilmStatusDeps, type HeardTake } from './filmStatus';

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

type FileValue = string | Uint8Array | { bytes: Uint8Array | string; mtime: number };
type Files = Record<string, FileValue>;

function fakeFs(files: Files): FilmFs {
  const m = new Map<string, { bytes: Uint8Array; mtime: number }>();
  for (const [p, v] of Object.entries(files)) {
    const raw = typeof v === 'string' || v instanceof Uint8Array ? { bytes: v, mtime: 1 } : v;
    m.set(p, { bytes: typeof raw.bytes === 'string' ? new TextEncoder().encode(raw.bytes) : raw.bytes, mtime: raw.mtime });
  }
  const get = (p: string) => {
    const e = m.get(p);
    if (!e) throw new Error(`ENOENT ${p}`);
    return e;
  };
  return {
    exists: (p) => m.has(p),
    readText: (p) => new TextDecoder().decode(get(p).bytes),
    readHead: (p, n) => get(p).bytes.slice(0, n),
    size: (p) => get(p).bytes.length,
    mtime: (p) => get(p).mtime,
    list: (dir) => [...m.keys()].filter((k) => k.startsWith(dir + '/') && !k.slice(dir.length + 1).includes('/')).map((k) => k.slice(dir.length + 1)),
    sha1: (p) => Array.from(get(p).bytes).join(','),
  };
}

const D = 'C:/films/gadgets/film';
const G = 'C:/home/.mnemosyne/generations';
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
const PNG2 = new Uint8Array([137, 80, 78, 71, 9, 9, 9, 9]);

const whole = (extra: Files = {}): Files => ({
  [`${D}/script.fr.json`]: script(),
  [`${D}/film.json`]: { bytes: film(), mtime: 10 },
  [`${D}/voice/fr/trim/l01.wav`]: { bytes: wav(2.7), mtime: 5 },
  [`${D}/voice/fr/trim/l02.wav`]: { bytes: wav(2.3), mtime: 6 },
  [`${D}/out/audio.wav`]: wav(6),
  [`${D}/props/carton.png`]: PNG,
  ...extra,
});
const without = (files: Files, ...names: string[]): Files => {
  const out = { ...files };
  for (const n of names) delete out[`${D}/${n}`];
  return out;
};
const review = (over: Partial<FilmReview>): FilmReview => ({ id: 'rv_1', title: 'v1', state: 'waiting', version: 1, createdAt: 30, answers: [], published: null, ...over });
const rendered = (mtime: number, extra: Files = {}) => whole({ [`${D}/out/gadgets.mp4`]: { bytes: 'mp4', mtime }, ...extra });
const heard = (over: Record<string, HeardTake>) => over;
const born = 1_780_000_000_000;
const call = (over: Partial<CallRecord>): CallRecord => ({ ts: born + 4691, ms: 4691, model: 'gemini-3.1-flash-lite-image', usd: 0.04536, ...over });

const CASES: Array<[string, Files, Omit<FilmStatusDeps, 'fs'>?]> = [
  ['empty folder', {}],
  ['whole film', whole()],
  // Script.
  ['script missing', without(whole(), 'script.fr.json')],
  ['script unreadable', whole({ [`${D}/script.fr.json`]: '{ not json' })],
  ['script not an object', whole({ [`${D}/script.fr.json`]: '[1,2]' })],
  ['script without lines', whole({ [`${D}/script.fr.json`]: script({ lines: [] }) })],
  ['script empty text and duplicate id', whole({ [`${D}/script.fr.json`]: script({ lines: [{ id: 'l01', text: '' }, { id: 'l01', text: 'B' }, { text: 'C' }] }) })],
  ['script voice to choose', whole({ [`${D}/script.fr.json`]: script({ voice: { engine: 'qwen3', clone: 'TO_CHOOSE' } }) })],
  ['script without voice', whole({ [`${D}/script.fr.json`]: script({ voice: undefined }) })],
  ['script with a loop', whole({ [`${D}/script.fr.json`]: script({ loop: 'yes' }) })],
  ['script in another language', without(whole({ [`${D}/script.en.json`]: script({ title: 'Stop gadgets' }) }), 'script.fr.json')],
  ['two scripts, film language first', whole({ [`${D}/script.de.json`]: script({ title: 'Schluss' }) })],
  ['no film language, first script by name', { [`${D}/script.pt.json`]: script(), [`${D}/script.de.json`]: script({ title: 'Schluss' }) }],
  // Lines and takes.
  ['one take missing', without(whole(), 'voice/fr/trim/l02.wav')],
  ['no takes', without(whole(), 'voice/fr/trim/l01.wav', 'voice/fr/trim/l02.wav')],
  ['a take too long', whole({ [`${D}/voice/fr/trim/l01.wav`]: wav(4) })],
  ['a take that is not a WAV', whole({ [`${D}/voice/fr/trim/l01.wav`]: 'not a wav' })],
  ['lines from film.json when no script', without(whole(), 'script.fr.json')],
  ['heard right', whole(), { heard: heard({ l01: { mtime: 5, text: 'Encore !', at: 1 }, l02: { mtime: 6, text: 'stop', at: 1 } }) }],
  ['heard wrong', whole(), { heard: heard({ l01: { mtime: 5, text: 'Autre chose', at: 1 }, l02: { mtime: 6, text: 'stop', at: 1 } }) }],
  ['heard half', whole(), { heard: heard({ l01: { mtime: 5, text: 'Encore', at: 1 } }) }],
  ['heard an older take', whole(), { heard: heard({ l01: { mtime: 4, text: 'Autre chose', at: 1 } }) }],
  // Montage.
  ['film missing', without(whole(), 'film.json')],
  ['film unreadable', whole({ [`${D}/film.json`]: { bytes: '{ broken', mtime: 10 } })],
  ['film without shots', whole({ [`${D}/film.json`]: { bytes: film({ shots: [] }), mtime: 10 } })],
  ['film missing a line and with a drifted text', whole({ [`${D}/film.json`]: { bytes: film({ lines: [{ id: 'l01', at: 0.3, end: 3, text: 'Encore et encore.' }] }), mtime: 10 } })],
  ['film without total', whole({ [`${D}/film.json`]: { bytes: film({ total: undefined }), mtime: 10 } })],
  ['film title only', whole({ [`${D}/script.fr.json`]: script({ title: undefined }), [`${D}/film.json`]: { bytes: film({ title: 'Le film' }), mtime: 10 } })],
  ['no title anywhere', whole({ [`${D}/script.fr.json`]: script({ title: undefined }) })],
  // Soundtrack.
  ['soundtrack missing', without(whole(), 'out/audio.wav')],
  ['soundtrack short', whole({ [`${D}/out/audio.wav`]: wav(4) })],
  ['soundtrack unreadable', whole({ [`${D}/out/audio.wav`]: 'nope' })],
  // Images.
  ['image missing', without(whole(), 'props/carton.png')],
  ['no overlays', whole({ [`${D}/film.json`]: { bytes: film({ overlays: [] }), mtime: 10 } })],
  ['image stated own', whole({ [`${D}/project.json`]: JSON.stringify({ sources: { 'props/carton.png': { source: 'own', note: 'photo' } } }) })],
  ['image stated licensed, one other missing', whole({
    [`${D}/film.json`]: { bytes: film({ overlays: [{ image: 'props/carton.png' }, { image: 'props/absent.png', label: 'A' }] }), mtime: 10 },
    [`${D}/project.json`]: JSON.stringify({ sources: { 'props/carton.png': { source: 'licensed' }, 'props/x.png': { source: 'stolen' } } }),
  })],
  ['image generated with its call', whole({ [`${G}/gen-${born}-a.png`]: PNG, [`${G}/gen-${born}-b.png`]: PNG2 }), { generationsDir: G, calls: () => [call({}), call({ model: 'gpt-4o', ts: born })] }],
  ['image generated, call lost', whole({ [`${G}/gen-${born}-a.png`]: PNG }), { generationsDir: G, calls: () => [] }],
  // Inlaid videos.
  ['inlays all present', whole({
    [`${D}/film.json`]: { bytes: film({ overlays: [{ video: 'clips/a.mp4' }, { video: 'clips/b.mp4' }] }), mtime: 10 },
    [`${D}/clips/a.mp4`]: 'a', [`${D}/clips/b.mp4`]: 'b',
  })],
  ['inlays one missing', whole({ [`${D}/film.json`]: { bytes: film({ overlays: [{ video: 'clips/a.mp4' }, { video: 'clips/b.mp4' }] }), mtime: 10 }, [`${D}/clips/a.mp4`]: 'a' })],
  ['inlays all missing', whole({ [`${D}/film.json`]: { bytes: film({ overlays: [{ video: 'clips/a.mp4' }] }), mtime: 10 } })],
  // Render, stills, reviews.
  ['render fresh', rendered(20)],
  ['render older than film.json', rendered(5)],
  ['render without film.json', without(rendered(20), 'film.json')],
  ['two renders and stills', rendered(20, { [`${D}/out/old.mp4`]: { bytes: 'mp4', mtime: 12 }, [`${D}/out/probe-1.png`]: { bytes: 'p', mtime: 3 }, [`${D}/out/contact-sheet.jpg`]: { bytes: 's', mtime: 4 }, [`${D}/out/notes.txt`]: 'x' })],
  ['review waiting', rendered(20), { reviews: [review({ answers: [{ at: 31, from: 'tony', verdict: null, notes: 0 }] })] }],
  ['review changes', rendered(20), { reviews: [review({ state: 'changes', answers: [{ at: 31, from: 'tony', verdict: 'changes', text: 'plus court', notes: 3 }] })] }],
  ['review rejected', rendered(20), { reviews: [review({ state: 'rejected' })] }],
  ['review approved after the render', rendered(20), { reviews: [review({ state: 'approved', createdAt: 30 })] }],
  ['review approved before the render', rendered(20), { reviews: [review({ state: 'approved', createdAt: 15 })] }],
  ['approved over a stale render', rendered(5), { reviews: [review({ state: 'approved', createdAt: 30 })] }],
  ['newest review decides', rendered(20), { reviews: [review({ id: 'rv_2', state: 'changes', createdAt: 40, version: 2 }), review({ state: 'approved', createdAt: 30 })] }],
  ['published in Buffer', rendered(20), { reviews: [review({ state: 'approved', published: 'queued' })] }],
  ['hosted only', rendered(20), { reviews: [review({ state: 'approved', published: 'hosted' })] }],
  // Cost and voice.
  ['voice engine kokoro', whole({ [`${D}/script.fr.json`]: script({ voice: { engine: 'Kokoro', clone: 'Lea' } }) })],
  ['voice engine in the cloud', whole({ [`${D}/script.fr.json`]: script({ voice: { engine: 'elevenlabs', clone: 'Lea' } }) })],
  // Scenario.
  ['scenario unreadable', whole({ [`${D}/scenario.json`]: '{ half' })],
  ['scenario not an object', whole({ [`${D}/scenario.json`]: '"text"' })],
  ['scenario empty', whole({ [`${D}/scenario.json`]: '{}' })],
];

const GOLDEN = path.join(__dirname, 'filmStatus.golden.json');

describe('filmStatus characterization', () => {
  it('reads every folder exactly as it did when the golden file was written', () => {
    const actual: Record<string, unknown> = {};
    for (const [name, files, deps] of CASES) actual[name] = filmStatus(D, { fs: fakeFs(files), ...deps });
    if (process.env.MNEMO_WRITE_GOLDEN === '1') nodeFs.writeFileSync(GOLDEN, `${JSON.stringify(actual, null, 1)}\n`);
    const expected = JSON.parse(nodeFs.readFileSync(GOLDEN, 'utf8')) as Record<string, unknown>;
    expect(Object.keys(actual).length).toBe(Object.keys(expected).length);
    // Through JSON, like the file: a key set to undefined reads as absent on both sides.
    expect(JSON.parse(JSON.stringify(actual))).toEqual(expected);
  });
});
