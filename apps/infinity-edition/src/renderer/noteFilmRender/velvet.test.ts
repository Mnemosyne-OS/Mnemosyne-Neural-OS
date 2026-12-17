// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The Velvet page's layout math (doc 245 §10): text that wraps and shrinks
 * but never overflows, which scene is on screen at t, when items appear, the
 * figure's count-up, and the page's own check of the feed.
 */
import { describe, expect, it } from 'vitest';
import { checkFeed, SCENE_TYPES, type NoteFilmScene } from './noteFilmFormat';
import {
  activeScenes,
  activeWordIndex,
  chunkWords,
  countUpText,
  countsUp,
  coverRect,
  dominantScene,
  ellipsePoints,
  fitText,
  kenBurnsRect,
  linkPositions,
  rectsOverlap,
  revealTimes,
  sceneCounter,
  splitLongWords,
  splitTimelineItem,
  subtitleAt,
  visibleLinks,
  voiceLevelAt,
  wrapText,
  wrapWords,
} from './velvetLayout';

/** A monospaced fake: every grapheme is half the font size wide. */
const measure = (text: string, px: number): number => Array.from(text).length * px * 0.5;
const at = (px: number) => (s: string): number => measure(s, px);

function scene(over: Partial<NoteFilmScene> & { at: number; until: number }): NoteFilmScene {
  return {
    id: `s${over.at}`,
    index: 0,
    type: 'title',
    voAt: over.at,
    voEnd: over.until,
    headline: 'Headline',
    say: 'Some spoken words here.',
    ...over,
  };
}

describe('wrapText', () => {
  it('wraps on words and keeps every line inside the width', () => {
    const lines = wrapText('the quick brown fox jumps over the lazy dog', 100, at(20));
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(measure(l, 20)).toBeLessThanOrEqual(100);
    expect(lines.join(' ')).toBe('the quick brown fox jumps over the lazy dog');
  });

  it('breaks a word with no space (a URL, a CJK sentence) between graphemes', () => {
    const url = 'https://example.org/a/very/long/path/without/any/space';
    const lines = wrapText(url, 100, at(20));
    for (const l of lines) expect(measure(l, 20)).toBeLessThanOrEqual(100);
    expect(lines.join('')).toBe(url);
    const emoji = '\u{1F600}'.repeat(30);
    const e = wrapText(emoji, 100, at(20));
    expect(e.join('')).toBe(emoji);
    // No surrogate pair split in half.
    for (const l of e) expect(Array.from(l).every((c) => c === '\u{1F600}')).toBe(true);
  });

  it('collapses newlines and runs of spaces', () => {
    expect(wrapText('  a\n\n b  ', 1000, at(20))).toEqual(['a b']);
    expect(wrapText('   ', 1000, at(20))).toEqual([]);
  });
});

describe('fitText', () => {
  const box = { maxWidth: 400, maxHeight: 300, maxLines: 3, maxSize: 80, minSize: 20, lineHeight: 1.2 };

  it('keeps the largest size when the text fits', () => {
    const f = fitText('Short', box, measure);
    expect(f).toEqual({ size: 80, lines: ['Short'], truncated: false });
  });

  it('shrinks long text until it fits the lines and the height', () => {
    const text = 'A ninety character headline that a model wrote for a note about vector search and memory';
    const f = fitText(text, box, measure);
    expect(f.size).toBeLessThan(80);
    expect(f.size).toBeGreaterThanOrEqual(20);
    expect(f.lines.length).toBeLessThanOrEqual(3);
    expect(f.lines.length * f.size * 1.2).toBeLessThanOrEqual(300);
    for (const l of f.lines) expect(measure(l, f.size)).toBeLessThanOrEqual(400);
    expect(f.truncated).toBe(false);
  });

  it('cuts with an ellipsis at the smallest size, never overflows', () => {
    const text = 'word '.repeat(400);
    const f = fitText(text, box, measure);
    expect(f.size).toBe(20);
    expect(f.truncated).toBe(true);
    expect(f.lines.length).toBeLessThanOrEqual(3);
    expect(f.lines[f.lines.length - 1]?.endsWith('\u2026')).toBe(true);
    for (const l of f.lines) expect(measure(l, f.size)).toBeLessThanOrEqual(400);
  });

  it('respects a height that allows fewer lines than maxLines', () => {
    const f = fitText('word '.repeat(400), { ...box, maxHeight: 30 }, measure);
    expect(f.lines).toHaveLength(1);
  });
});

describe('activeScenes', () => {
  const a = scene({ id: 'a', index: 0, at: 0, until: 5.2 });
  const b = scene({ id: 'b', index: 1, at: 5, until: 10 });
  const c = scene({ id: 'c', index: 2, at: 11, until: 14 });

  it('shows one scene at full opacity outside an overlap', () => {
    expect(activeScenes([a, b, c], 2)).toEqual([{ scene: a, alpha: 1 }]);
    expect(activeScenes([a, b, c], 7)).toEqual([{ scene: b, alpha: 1 }]);
  });

  it('crossfades across the overlap, the sum of opacities staying 1', () => {
    const mid = activeScenes([a, b, c], 5.1);
    expect(mid.map((m) => m.scene.id)).toEqual(['a', 'b']);
    expect(mid[0]!.alpha + mid[1]!.alpha).toBeCloseTo(1, 6);
    expect(mid[1]!.alpha).toBeGreaterThan(0.3);
    expect(mid[1]!.alpha).toBeLessThan(0.7);
    const early = activeScenes([a, b, c], 5.01);
    expect(early[0]!.alpha).toBeGreaterThan(early[1]!.alpha);
    expect(dominantScene(early)?.id).toBe('a');
    const late = activeScenes([a, b, c], 5.19);
    expect(dominantScene(late)?.id).toBe('b');
  });

  it('holds the last started scene in a gap and past the end, the first one before it', () => {
    expect(activeScenes([a, b, c], 10.5)).toEqual([{ scene: b, alpha: 1 }]);
    expect(activeScenes([a, b, c], 99)).toEqual([{ scene: c, alpha: 1 }]);
    expect(activeScenes([b, c], 1)).toEqual([{ scene: b, alpha: 1 }]);
    expect(activeScenes([], 1)).toEqual([]);
  });

  it('does not depend on the order the scenes come in', () => {
    expect(activeScenes([c, b, a], 5.1)).toEqual(activeScenes([a, b, c], 5.1));
  });
});

describe('revealTimes', () => {
  it('spreads items across the voice, first at its start, last before its end', () => {
    const r = revealTimes(4, 2, 10);
    expect(r).toEqual([2, 4, 6, 8]);
  });
  it('shows every item at once when the take has no length', () => {
    expect(revealTimes(3, 5, 5)).toEqual([5, 5, 5]);
    expect(revealTimes(3, 5, 4)).toEqual([5, 5, 5]);
    expect(revealTimes(0, 1, 2)).toEqual([]);
  });
});

describe('countUpText', () => {
  it('counts up with the same separators and decimals, exact at the end', () => {
    expect(countUpText('1 234 notes', 0.5)).toBe('617 notes');
    expect(countUpText('1 234 notes', 1)).toBe('1 234 notes');
    expect(countUpText('2,5 Go', 0.5)).toBe('1,3 Go');
    expect(countUpText('0.768', 0.5)).toBe('0.384');
    expect(countUpText('1,000,000 users', 0.5)).toBe('500,000 users');
    expect(countUpText('42%', 0)).toBe('0%');
    expect(countUpText('-12', 0.5)).toBe('-6');
  });
  it('leaves a value that does not start with a number alone', () => {
    expect(countsUp('x10')).toBe(false);
    expect(countUpText('x10', 0.3)).toBe('x10');
    expect(countsUp('768D')).toBe(true);
    expect(countUpText('768D', 0.5)).toBe('384D');
  });
  it('keeps a trailing separator in the text', () => {
    expect(countUpText('12, then more', 0.5)).toBe('6, then more');
  });
});

describe('splitTimelineItem', () => {
  it('splits a date from its text on a colon or a spaced dash', () => {
    expect(splitTimelineItem('2024 : first version')).toEqual({ date: '2024', text: 'first version' });
    expect(splitTimelineItem('March 2025: the launch')).toEqual({ date: 'March 2025', text: 'the launch' });
    expect(splitTimelineItem('Step 1 \u2014 read the note')).toEqual({ date: 'Step 1', text: 'read the note' });
  });
  it('keeps the whole entry as text when there is no date', () => {
    expect(splitTimelineItem('no date here')).toEqual({ date: '', text: 'no date here' });
    expect(splitTimelineItem('at 10:30 the meeting')).toEqual({ date: '', text: 'at 10:30 the meeting' });
  });
});

describe('subtitles', () => {
  it('chunks words into lines that fit, ending on sentences', () => {
    const words = 'One two three. Four five six seven eight nine ten eleven twelve'.split(' ');
    const chunks = chunkWords(words, at(20), 200);
    expect(chunks[0]?.map((w) => w.word)).toEqual(['One', 'two', 'three.']);
    for (const ch of chunks) {
      if (ch.length > 1) expect(measure(ch.map((w) => w.word).join(' '), 20)).toBeLessThanOrEqual(200);
    }
    expect(chunks.flat().map((w) => w.idx)).toEqual(words.map((_, i) => i));
  });
  it('fills two lines per chunk when the dock has two', () => {
    const words = 'aa bb cc dd ee ff gg hh ii jj'.split(' ');
    // Each word is 20 px at 20 px, a space 10 px: three words make one 80 px line.
    const one = chunkWords(words, at(20), 80, 12, 1);
    const two = chunkWords(words, at(20), 80, 12, 2);
    expect(one.map((c) => c.length)).toEqual([3, 3, 3, 1]);
    expect(two.map((c) => c.length)).toEqual([6, 4]);
    for (const ch of two) expect(wrapWords(ch, at(20), 80).length).toBeLessThanOrEqual(2);
  });
  it('wraps subtitle words on the measured line width, a too-wide word alone', () => {
    const ws = ['aa', 'bb', 'x'.repeat(30), 'cc'].map((word, idx) => ({ word, idx }));
    expect(wrapWords(ws, at(20), 140).map((l) => l.map((w) => w.word))).toEqual([['aa', 'bb'], ['x'.repeat(30)], ['cc']]);
  });
  it('cuts spoken text without spaces into pieces the dock can show and move through', () => {
    const say = '\u6587'.repeat(120);
    const pieces = splitLongWords([say], 200, at(20));
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.join('')).toBe(say);
    for (const p of pieces) expect(measure(p, 20)).toBeLessThanOrEqual(200);
    expect(splitLongWords(['a', '', 'b'], 200, at(20))).toEqual(['a', 'b']);
  });
  it('gives a word wider than the dock a chunk of its own', () => {
    const chunks = chunkWords(['a', 'x'.repeat(80), 'b'], at(20), 200);
    expect(chunks.map((c) => c.length)).toEqual([1, 1, 1]);
  });
  it('moves through the words by their length', () => {
    const words = ['a', 'bbbbbbbbbb', 'c'];
    expect(activeWordIndex(words, 0)).toBe(0);
    expect(activeWordIndex(words, 0.5)).toBe(1);
    expect(activeWordIndex(words, 1)).toBe(2);
    expect(activeWordIndex([], 0.5)).toBe(-1);
  });
  it('shows the scene whose voice is heard, and nothing in silence', () => {
    const a = scene({ id: 'a', at: 0, until: 5, voAt: 1, voEnd: 4 });
    const b = scene({ id: 'b', at: 5, until: 10, voAt: 5.5, voEnd: 9 });
    expect(subtitleAt([a, b], 2.5)).toEqual({ scene: a, progress: 0.5 });
    expect(subtitleAt([a, b], 0.5)).toBeNull();
    expect(subtitleAt([a, b], 4.3)?.scene.id).toBe('a');
    expect(subtitleAt([a, b], 5.45)?.scene.id).toBe('b');
    expect(subtitleAt([{ ...a, say: '  ' }], 2)).toBeNull();
  });
});

describe('frame geometry', () => {
  it('covers the frame with the image, keeping its aspect', () => {
    expect(coverRect(1000, 1000, 1920, 1080)).toEqual({ x: 0, y: -420, w: 1920, h: 1920 });
    const r = coverRect(4000, 1000, 1080, 1920);
    expect(r.h).toBe(1920);
    expect(r.w).toBe(7680);
  });
  it('never uncovers an edge during the Ken Burns move', () => {
    for (const [iw, ih, W, H] of [[1600, 900, 1920, 1080], [800, 1200, 1080, 1920], [3000, 500, 1080, 1920]] as const) {
      for (const k of [0, 0.25, 0.5, 0.75, 1]) {
        for (const dir of [1, -1] as const) {
          const r = kenBurnsRect(iw, ih, W, H, k, dir);
          expect(r.x).toBeLessThanOrEqual(0.001);
          expect(r.y).toBeLessThanOrEqual(0.001);
          expect(r.x + r.w).toBeGreaterThanOrEqual(W - 0.001);
          expect(r.y + r.h).toBeGreaterThanOrEqual(H - 0.001);
        }
      }
    }
  });
  it('caps the links drawn and counts the rest', () => {
    expect(visibleLinks(['a', 'b'])).toEqual({ shown: ['a', 'b'], more: 0 });
    const many = Array.from({ length: 12 }, (_, i) => `n${i}`);
    expect(visibleLinks(many, 8)).toEqual({ shown: many.slice(0, 7), more: 5 });
    expect(visibleLinks([' ', 'x'])).toEqual({ shown: ['x'], more: 0 });
  });
  it('places the first link at the top', () => {
    const p = ellipsePoints(4, 0, 0, 10, 5);
    expect(p[0]!.x).toBeCloseTo(0);
    expect(p[0]!.y).toBeCloseTo(-5);
    expect(p[1]!.x).toBeCloseTo(10);
  });
  it('keeps every linked note off the centre card and off each other, in both aspects', () => {
    const cases = [
      { area: { x: 72, y: 300, w: 936, h: 1240 }, nodeW: 300, nodeH: 92, cw: 440, ch: 150 },
      { area: { x: 96, y: 330, w: 1728, h: 580 }, nodeW: 330, nodeH: 92, cw: 460, ch: 150 },
    ];
    for (const c of cases) {
      const cx = c.area.x + c.area.w / 2;
      const cy = c.area.y + c.area.h / 2;
      const center = { x: cx - c.cw / 2, y: cy - c.ch / 2, w: c.cw, h: c.ch };
      for (let n = 1; n <= 8; n++) {
        const pts = linkPositions(n, c.area, c.nodeW, c.nodeH, center, 24);
        expect(pts).toHaveLength(n);
        const boxes = pts.map((p) => ({ x: p.x - c.nodeW / 2, y: p.y - c.nodeH / 2, w: c.nodeW, h: c.nodeH }));
        boxes.forEach((b, i) => {
          expect(rectsOverlap(b, center)).toBe(false);
          boxes.forEach((o, j) => { if (j > i) expect(rectsOverlap(b, o)).toBe(false); });
          // Inside the area.
          expect(b.x).toBeGreaterThanOrEqual(c.area.x - 0.001);
          expect(b.y).toBeGreaterThanOrEqual(c.area.y - 0.001);
          expect(b.x + b.w).toBeLessThanOrEqual(c.area.x + c.area.w + 0.001);
          expect(b.y + b.h).toBeLessThanOrEqual(c.area.y + c.area.h + 0.001);
        });
      }
    }
  });
  it('reads the voice level per frame, 0 without a voice', () => {
    expect(voiceLevelAt({ fps: 10, level: [0, 0.5, 2] }, 0.15)).toBe(0.5);
    expect(voiceLevelAt({ fps: 10, level: [0, 0.5, 2] }, 9)).toBe(1);
    expect(voiceLevelAt(null, 1)).toBe(0);
  });
  it('numbers scenes with numerals only', () => {
    expect(sceneCounter(3, 7)).toBe('03 / 07');
  });
});

describe('checkFeed', () => {
  const good = {
    film: {
      design: 'velvet', width: 1920, height: 1080, fps: 30, total: 10, title: 'T', subtitles: true,
      scenes: [scene({ at: 0, until: 10 })],
    },
    voice: { fps: 30, level: [] },
  };
  it('accepts a well-formed feed', () => {
    expect(checkFeed(good)).toBeNull();
    expect(SCENE_TYPES).toContain('links');
  });
  it('refuses an unknown scene type by name', () => {
    const bad = { ...good, film: { ...good.film, scenes: [{ ...good.film.scenes[0], type: 'diagram' }] } };
    expect(checkFeed(bad)).toBe('UNKNOWN_SCENE_TYPE: diagram');
  });
  it('refuses an image scene whose image is not an inlined PNG, JPEG or WebP', () => {
    const img = (image: string | undefined) => ({ ...good, film: { ...good.film, scenes: [{ ...good.film.scenes[0], type: 'image', image }] } });
    expect(checkFeed(img(undefined))).toMatch(/^IMAGE_MISSING/);
    expect(checkFeed(img('https://example.org/a.png'))).toMatch(/^IMAGE_MISSING/);
    expect(checkFeed(img('data:image/svg+xml;base64,PHN2Zz4='))).toMatch(/^IMAGE_MISSING/);
    expect(checkFeed(img('data:image/png;base64,iVBORw0KGgo='))).toBeNull();
  });
  it('refuses a scene without an id or two scenes on one id', () => {
    const s0 = good.film.scenes[0]!;
    expect(checkFeed({ ...good, film: { ...good.film, scenes: [{ ...s0, id: '' }] } })).toMatch(/^BAD_SCENE_ID/);
    expect(checkFeed({ ...good, film: { ...good.film, scenes: [s0, { ...s0, index: 1 }] } })).toBe(`DUPLICATE_SCENE_ID: ${s0.id}`);
  });
  it('refuses a missing film, a bad size or a scene that ends before it starts', () => {
    expect(checkFeed(null)).toMatch(/^FEED_EMPTY/);
    expect(checkFeed({ ...good, film: { ...good.film, width: 0 } })).toMatch(/^BAD_FILM_WIDTH/);
    expect(checkFeed({ ...good, film: { ...good.film, design: 'papier' } })).toMatch(/^WRONG_DESIGN/);
    expect(checkFeed({ ...good, film: { ...good.film, scenes: [scene({ at: 3, until: 2 })] } })).toMatch(/^BAD_SCENE_TIME/);
    expect(checkFeed({ ...good, film: { ...good.film, scenes: [{ ...good.film.scenes[0], type: 'figure' }] } })).toMatch(/^FIGURE_MISSING/);
  });
});
