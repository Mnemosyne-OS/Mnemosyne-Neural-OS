// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * createVelvetRenderer's sceneTimeline, pinned before it is split
 * (CONVENTIONS §4.3).
 *
 * The scene painter is a closure of the renderer, so it is reached the way the
 * page reaches it: a renderer on a recording canvas, `draw(t)` at scripted
 * times. The two canvases the renderer makes for itself (the crossfade layer
 * and the measuring context) are recording contexts too, handed out by a
 * stubbed `document.createElement('canvas')`.
 *
 * Scenarios: a landscape and a portrait frame (the two layouts of the
 * frieze), items with and without a date, blank items dropped, a scene with no
 * item, a crossfade into the timeline (drawn on the layer), subtitles on and
 * off. Frames before the voice, while items appear, and after.
 *
 * Recorded per frame, one line per call or property set: the scene's part of
 * the main journal in full (the backdrop and the top bar around it are a
 * hash of the whole journal), what the layer drew for its last scene (the
 * layer's whole journal as a hash), and the measuring context's journal.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { afterEach, describe, it, vi } from 'vitest';
import { join } from 'node:path';
import { createVelvetRenderer } from './velvet';
import type { NoteFilm, NoteFilmScene } from './noteFilmFormat';
import { checkGolden, playTwice, recordingContext, type RecordingContext } from '../src/testing/goldenKit';

function scene(over: Partial<NoteFilmScene> & { id: string; at: number; until: number }): NoteFilmScene {
  return { index: 0, type: 'timeline', voAt: over.at + 0.5, voEnd: over.until - 0.5, headline: 'How it went', say: 'It went like this, year after year', ...over };
}

const ITEMS = ['2019 : the first note', '2021 — a second, longer step that wraps onto more than one line', '   ', 'no date at all here', '2024: today'];

function film(over: Partial<NoteFilm> & { scenes: NoteFilmScene[] }): NoteFilm {
  return { design: 'velvet', width: 1920, height: 1080, fps: 30, total: 20, title: 'My timeline note', subtitles: false, ...over };
}

interface Scenario { name: string; film: NoteFilm; times: number[]; voice?: boolean }
const SCENARIOS: Scenario[] = [
  {
    name: 'landscape, dated and undated items',
    film: film({ scenes: [scene({ id: 't1', at: 0, until: 10, kicker: 'History', items: ITEMS })] }),
    times: [0.2, 1.4, 4.2, 9.9],
    voice: true,
  },
  {
    name: 'portrait, dated and undated items, subtitles',
    film: film({ width: 1080, height: 1920, subtitles: true, scenes: [scene({ id: 't1', at: 0, until: 10, items: ITEMS })] }),
    times: [0.3, 2.6, 6.1, 9.5],
    voice: true,
  },
  {
    name: 'portrait, no item has a date',
    film: film({ width: 1080, height: 1920, scenes: [scene({ id: 't1', at: 0, until: 6, items: ['just words', 'more words here'] })] }),
    times: [0.6, 3.5],
  },
  {
    name: 'landscape, one item, then no items at all',
    film: film({ scenes: [scene({ id: 't1', at: 0, until: 5, items: ['1999 : alone'] }), scene({ id: 't2', at: 5, until: 10, index: 1 }), scene({ id: 't3', at: 10, until: 15, index: 2, items: ['', '  '] })] }),
    times: [2.5, 7, 12],
  },
  {
    name: 'a crossfade from a title into the timeline',
    film: film({ scenes: [scene({ id: 'a', type: 'title', at: 0, until: 4.4 }), scene({ id: 'b', at: 4, until: 9, index: 1, items: ['2020 : a', '2022 : b', '2023 : c'] })] }),
    times: [4.2, 6],
  },
];

const line = (e: unknown[]): string => JSON.stringify(e);

/** 32-bit FNV-1a over the lines: the whole journal, in a word. */
function fnv(lines: readonly string[]): string {
  let h = 0x811c9dc5;
  for (const s of lines) {
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    h ^= 10; h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}

/**
 * The scene's own part of a main-context journal: after the backdrop (its
 * 110 dust motes end with the 110th `fill` and a `restore`) and before the top
 * bar (its logo squircle: `save`, `globalAlpha`, `save`, `beginPath`, then a
 * `roundRect` at the bar's corner). The rest is the chrome, kept as a hash.
 */
function sceneSlice(lines: readonly string[], film: NoteFilm): string[] {
  let fills = 0;
  let start = 0;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] === '["fill"]' && ++fills === 110) { start = i + 2; break; }
  }
  const s = Math.min(film.width, film.height) / 1080;
  const bar = line(['roundRect', s * (film.height > film.width ? 72 : 96), 30 * s, 44 * s, 44 * s, 11 * s].map((v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v)));
  const barAt = lines.indexOf(bar, start);
  return lines.slice(start, barAt - 4);
}

/** The layer's journal: what it drew for the last scene laid on (after its last clear). */
function lastOnLayer(lines: readonly string[]): string[] {
  return lines.slice(lines.lastIndexOf(line(['clearRect', 0, 0, 1920, 1080])));
}

afterEach(() => { vi.restoreAllMocks(); });

function play(s: Scenario): unknown {
  const { width: W, height: H } = s.film;
  const main = recordingContext({ width: W, height: H });
  const made: RecordingContext[] = [];
  const createElement = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
    if (tag !== 'canvas') return createElement(tag);
    const rec = recordingContext({ width: W, height: H });
    made.push(rec);
    return { width: 0, height: 0, getContext: () => rec.ctx } as unknown as HTMLCanvasElement;
  }) as typeof document.createElement);
  const canvas = { width: W, height: H, getContext: () => main.ctx } as unknown as HTMLCanvasElement;
  const voice = s.voice ? { fps: 10, level: Array.from({ length: 200 }, (_, i) => (i * 0.13) % 1) } : null;
  const renderer = createVelvetRenderer(canvas, s.film, voice, new Map());
  const [layer, measure] = made;
  const frames = s.times.map((t) => {
    main.journal.length = 0;
    if (layer) layer.journal.length = 0;
    if (measure) measure.journal.length = 0;
    renderer.draw(t);
    const mainLines = main.journal.map(line);
    const layerLines = (layer?.journal ?? []).map(line);
    return {
      t,
      mainHash: fnv(mainLines),
      mainLength: mainLines.length,
      scene: sceneSlice(mainLines, s.film),
      layerHash: fnv(layerLines),
      layerLast: layerLines.length ? lastOnLayer(layerLines) : [],
      measure: (measure?.journal ?? []).map(line),
    };
  });
  vi.restoreAllMocks();
  return { canvases: made.length, frames };
}

const GOLDEN = join(__dirname, 'velvet.sceneTimeline.golden.json');

describe('createVelvetRenderer sceneTimeline, pinned (golden)', () => {
  it('every scripted frame paints exactly what it painted before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
