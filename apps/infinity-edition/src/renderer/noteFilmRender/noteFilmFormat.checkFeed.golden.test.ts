// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * checkFeed, pinned before it is split (CONVENTIONS §4.3).
 *
 * One feed per refusal, and feeds that carry TWO faults: the first refusal
 * wins, so the reference also fixes the order the fences are read in.
 * Recorded: the verdict, and the feed after the call (the check must never
 * touch it).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { checkFeed } from './noteFilmFormat';
import { checkGolden, playTwice, plain } from '../src/testing/goldenKit';

const IMG = 'data:image/png;base64,iVBORw0KGgo=';

type Obj = Record<string, unknown>;
const scene = (over: Obj = {}): Obj => ({
  id: 's1', index: 0, type: 'title', at: 0, until: 4, voAt: 0.2, voEnd: 3.5, headline: 'Hello', say: 'Hello there', ...over,
});
const film = (over: Obj = {}): Obj => ({
  design: 'velvet', width: 1920, height: 1080, fps: 30, total: 12, title: 'A note', subtitles: true,
  scenes: [scene()], ...over,
});
const feed = (filmOver: Obj = {}, voice: unknown = { fps: 30, level: [0, 0.5] }): Obj => ({ film: film(filmOver), voice });
const withScenes = (...scenes: unknown[]): Obj => feed({ scenes });

interface Scenario { name: string; data: () => unknown }
const SCENARIOS: Scenario[] = [
  { name: 'a good feed', data: () => feed() },
  { name: 'a good feed with every scene type', data: () => withScenes(
    scene({ id: 'a', type: 'title' }),
    scene({ id: 'b', type: 'points', items: ['one', 'two'] }),
    scene({ id: 'c', type: 'quote' }),
    scene({ id: 'd', type: 'figure', figure: { value: '42 %', label: 'of it' } }),
    scene({ id: 'e', type: 'timeline', items: ['2024 : this'] }),
    scene({ id: 'f', type: 'links', links: ['x', 'y'], center: 'me' }),
    scene({ id: 'g', type: 'image', image: IMG }),
    scene({ id: 'h', type: 'image', image: 'data:image/webp;base64,AAAA\nBBBB' }),
  ) },
  { name: 'no voice', data: () => ({ film: film() }) },
  { name: 'a null voice', data: () => feed({}, null) },
  { name: 'null', data: () => null },
  { name: 'a string', data: () => 'film' },
  { name: 'no film', data: () => ({ voice: { fps: 30, level: [] } }) },
  { name: 'a film that is a number', data: () => ({ film: 3 }) },
  { name: 'another design', data: () => feed({ design: 'neon' }) },
  { name: 'no design', data: () => feed({ design: undefined }) },
  { name: 'width a string', data: () => feed({ width: '1920' }) },
  { name: 'height zero', data: () => feed({ height: 0 }) },
  { name: 'fps NaN', data: () => feed({ fps: Number.NaN }) },
  { name: 'total infinite', data: () => feed({ total: Number.POSITIVE_INFINITY }) },
  { name: 'total negative', data: () => feed({ total: -1 }) },
  { name: 'too wide', data: () => feed({ width: 9000 }) },
  { name: 'too tall', data: () => feed({ height: 8193 }) },
  { name: 'no title', data: () => feed({ title: 7 }) },
  { name: 'scenes not an array', data: () => feed({ scenes: {} }) },
  { name: 'no scenes', data: () => feed({ scenes: [] }) },
  { name: 'a null scene', data: () => withScenes(scene(), null) },
  { name: 'a scene that is a string', data: () => withScenes('scene') },
  { name: 'a scene with no id', data: () => withScenes(scene({ id: undefined, index: 4 })) },
  { name: 'a scene with an empty id', data: () => withScenes(scene({ id: '', index: 2 })) },
  { name: 'two scenes on one id', data: () => withScenes(scene({ id: 'x' }), scene({ id: 'x', at: 5, until: 6 })) },
  { name: 'an unknown type', data: () => withScenes(scene({ type: 'video' })) },
  { name: 'at a string', data: () => withScenes(scene({ at: '0' })) },
  { name: 'until infinite', data: () => withScenes(scene({ until: Number.POSITIVE_INFINITY })) },
  { name: 'voAt missing', data: () => withScenes(scene({ voAt: undefined })) },
  { name: 'voEnd NaN', data: () => withScenes(scene({ voEnd: Number.NaN })) },
  { name: 'ends before it starts', data: () => withScenes(scene({ at: 4, until: 4 })) },
  { name: 'no headline', data: () => withScenes(scene({ headline: null })) },
  { name: 'no say', data: () => withScenes(scene({ say: 3 })) },
  { name: 'items not an array', data: () => withScenes(scene({ items: 'a, b' })) },
  { name: 'an item not a string', data: () => withScenes(scene({ items: ['a', 2] })) },
  { name: 'links not an array', data: () => withScenes(scene({ links: {} })) },
  { name: 'a link not a string', data: () => withScenes(scene({ links: [null] })) },
  { name: 'figure missing', data: () => withScenes(scene({ type: 'figure' })) },
  { name: 'figure value not a string', data: () => withScenes(scene({ type: 'figure', figure: { value: 42, label: 'x' } })) },
  { name: 'figure label missing', data: () => withScenes(scene({ type: 'figure', figure: { value: '42' } })) },
  { name: 'a figure on a title is not read', data: () => withScenes(scene({ figure: 'nope' })) },
  { name: 'image missing', data: () => withScenes(scene({ type: 'image' })) },
  { name: 'image a path', data: () => withScenes(scene({ type: 'image', image: 'C:/x.png' })) },
  { name: 'image a gif', data: () => withScenes(scene({ type: 'image', image: 'data:image/gif;base64,AAAA' })) },
  { name: 'image on a title is not read', data: () => withScenes(scene({ image: 'C:/x.png' })) },
  { name: 'voice a string', data: () => feed({}, 'loud') },
  { name: 'voice without level', data: () => feed({}, { fps: 30 }) },
  { name: 'voice level not an array', data: () => feed({}, { fps: 30, level: 'x' }) },
  // Two faults: whichever fence is read first names the refusal.
  { name: 'two faults: design and width', data: () => feed({ design: 'neon', width: -1 }) },
  { name: 'two faults: width and height', data: () => feed({ width: 0, height: 0 }) },
  { name: 'two faults: fps and size', data: () => feed({ fps: 0, width: 9999 }) },
  { name: 'two faults: size and title', data: () => feed({ width: 9999, title: null }) },
  { name: 'two faults: title and scenes', data: () => feed({ title: null, scenes: [] }) },
  { name: 'two faults: scene id and type', data: () => withScenes(scene({ id: '', type: 'video' })) },
  { name: 'two faults: duplicate id and type', data: () => withScenes(scene({ id: 'x' }), scene({ id: 'x', type: 'video' })) },
  { name: 'two faults: type and times', data: () => withScenes(scene({ type: 'video', at: 'x' })) },
  { name: 'two faults: at and voEnd', data: () => withScenes(scene({ at: 'x', voEnd: 'y' })) },
  { name: 'two faults: times and order', data: () => withScenes(scene({ voAt: 'x', until: -1 })) },
  { name: 'two faults: order and text', data: () => withScenes(scene({ until: -1, headline: 3 })) },
  { name: 'two faults: text and items', data: () => withScenes(scene({ say: 3, items: 'x' })) },
  { name: 'two faults: items and links', data: () => withScenes(scene({ items: 'x', links: 'y' })) },
  { name: 'two faults: links and figure', data: () => withScenes(scene({ type: 'figure', links: 'y' })) },
  { name: 'two faults: items and image', data: () => withScenes(scene({ type: 'image', items: [1] })) },
  { name: 'two faults: first scene ok, second bad, then voice', data: () => ({ ...withScenes(scene({ id: 'a' }), scene({ id: 'b', type: 'video' })), voice: 'x' }) },
  { name: 'two faults: a bad scene and a bad voice', data: () => ({ ...withScenes(scene({ headline: 1 })), voice: 7 }) },
];

function play(s: Scenario): unknown {
  const data = s.data();
  const before = plain(data);
  const verdict = checkFeed(data);
  return { verdict, untouched: JSON.stringify(plain(data)) === JSON.stringify(before) };
}

const GOLDEN = join(__dirname, 'noteFilmFormat.checkFeed.golden.json');

describe('checkFeed, pinned (golden)', () => {
  it('every feed gets exactly the verdict it got before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
