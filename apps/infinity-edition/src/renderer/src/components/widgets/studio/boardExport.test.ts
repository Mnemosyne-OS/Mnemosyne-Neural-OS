// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * boardExport.test.ts — the geometry of turning a board into a file.
 *
 * The drawing itself is the browser's job. What has to hold is what surrounds
 * it: the box a rotated plane actually sweeps, a ceiling that keeps a huge
 * board from failing to allocate, and an HTML page whose plane positions match
 * what the board showed.
 */
import { describe, it, expect } from 'vitest';
import {
  boardBounds, boardHtml, drawBoard, nativeScale, pdfPage, textPlaneHeight,
  EXPORT_PADDING, type PlacedPlane,
} from './boardExport';
import { makeText, textHeight } from './planeText';
import { makeBoard, type Artboard } from './studioBoardStore';

const plane = (over: Partial<Artboard>, w = 100, h = 100): PlacedPlane => ({
  board: { ...makeBoard({ prompt: 'p', route: 'gemini', at: 1 }), ...over },
  url: 'data:image/png;base64,AAA',
  w,
  h,
});

describe('the box the board occupies', () => {
  it('is empty for an empty board rather than infinite', () => {
    // Infinity - Infinity is NaN, and a canvas sized NaN throws.
    expect(boardBounds([])).toEqual({ x: 0, y: 0, w: 0, h: 0 });
  });

  it('wraps every plane, with a margin so nothing touches the edge', () => {
    const bounds = boardBounds([plane({ x: 0, y: 0 }), plane({ x: 300, y: 200 })]);
    expect(bounds.x).toBe(-EXPORT_PADDING);
    expect(bounds.w).toBe(400 + EXPORT_PADDING * 2);
    expect(bounds.h).toBe(300 + EXPORT_PADDING * 2);
  });

  it('counts the box a TURNED plane sweeps, not its own', () => {
    // 🪤 A square turned 45° is √2 wider than itself: measuring its untilted
    // width clips the corners of the one plane a person turned on purpose.
    const straight = boardBounds([plane({ x: 0, y: 0, rot: 0 })], 0);
    const turned = boardBounds([plane({ x: 0, y: 0, rot: 45 })], 0);
    expect(turned.w).toBeGreaterThan(straight.w);
    expect(turned.w).toBeCloseTo(Math.round(100 * Math.SQRT2), 0);
  });
});

describe('the resolution of a free export (doc 92 §26)', () => {
  const box = (w: number, h: number) => ({ x: 0, y: 0, w, h });
  const placed = (w: number, naturalW?: number): PlacedPlane => ({ ...plane({}), w, h: w, ...(naturalW ? { naturalW } : {}) });

  it('keeps every pixel of the finest picture: a 2 048 px picture shown 320 wide comes out 2 048 wide', () => {
    expect(nativeScale([placed(320, 2048)], box(320, 320), 8000)).toBeCloseTo(6.4, 5);
  });

  it('the finest picture decides, the others follow at the same scale', () => {
    expect(nativeScale([placed(320, 1024), placed(200, 2000)], box(600, 400), 8000)).toBeCloseTo(10, 5);
  });

  it('never below 1: a board of words, or of small pictures, stays at its own size', () => {
    expect(nativeScale([placed(400)], box(400, 100), 8000)).toBe(1);
    expect(nativeScale([placed(800, 300)], box(800, 600), 8000)).toBe(1);
  });

  it('never past the ceiling on the longest side, where a canvas fails to allocate', () => {
    expect(nativeScale([placed(320, 4096)], box(2000, 320), 8000)).toBeCloseTo(4, 5);
    expect(nativeScale([placed(100, 100)], box(40000, 100), 8000)).toBe(1);
  });

  it('an empty box does not divide by zero', () => {
    expect(nativeScale([], box(0, 0), 8000)).toBe(1);
  });
});

describe('drawing', () => {
  /** A context that records the calls instead of painting. */
  function recorder() {
    const calls: string[] = [];
    const ctx = {
      filter: '',
      fillStyle: '',
      save: () => calls.push('save'),
      restore: () => calls.push('restore'),
      translate: (x: number, y: number) => calls.push(`translate(${Math.round(x)},${Math.round(y)})`),
      rotate: (r: number) => calls.push(`rotate(${r.toFixed(3)})`),
      scale: (x: number, y: number) => calls.push(`scale(${x},${y})`),
      fillRect: (x: number, y: number, w: number) => calls.push(`fillRect:${Math.round(w)}@${Math.round(y)}`),
      fillText: (t: string) => calls.push(`text:${t}`),
      measureText: (t: string) => ({ width: t.length * 10 }),
      drawImage: () => calls.push(`drawImage[filter=${ctx.filter}]`),
    } as unknown as CanvasRenderingContext2D & { filter: string };
    return { ctx, calls };
  }

  const images = new Map<string, CanvasImageSource>([['x', {} as CanvasImageSource]]);

  it('skips a plane whose picture never came back instead of drawing a hole', () => {
    const { ctx, calls } = recorder();
    drawBoard(ctx, [plane({ id: 'missing' })], { x: 0, y: 0, w: 100, h: 100 }, images);
    expect(calls.filter(c => c.startsWith('drawImage'))).toHaveLength(0);
  });

  it('carries the plane own adjustments into the file', () => {
    // One interpretation of the picture, not two: the exporter uses the same
    // filter string the board paints with.
    const { ctx, calls } = recorder();
    drawBoard(ctx, [plane({ id: 'x', adjust: { contrast: 130 } })], { x: 0, y: 0, w: 100, h: 100 }, images);
    expect(calls.some(c => c === 'drawImage[filter=contrast(130%)]')).toBe(true);
  });

  it('mirrors and turns the way the board does', () => {
    const { ctx, calls } = recorder();
    drawBoard(ctx, [plane({ id: 'x', rot: 90, flipX: true })], { x: 0, y: 0, w: 100, h: 100 }, images);
    expect(calls).toContain('rotate(1.571)');
    expect(calls).toContain('scale(-1,1)');
  });

  it("draws the underline and the strike as bars at the line's own width (a canvas has no text-decoration)", () => {
    const text = { ...makeText(), value: 'Hello', size: 20, underline: true, strike: true };
    const { ctx, calls } = recorder();
    drawBoard(ctx, [plane({ id: 't', text, w: 200 })], { x: 0, y: 0, w: 300, h: 300 }, images);
    const bars = calls.filter(c => c.startsWith('fillRect'));
    expect(bars).toHaveLength(2);
    // "Hello" measures 50 in the recorder: both bars are that wide.
    expect(bars.every(b => b.startsWith('fillRect:50@'))).toBe(true);
    const plain = recorder();
    drawBoard(plain.ctx, [plane({ id: 't', text: { ...text, underline: false, strike: false }, w: 200 })], { x: 0, y: 0, w: 300, h: 300 }, images);
    expect(plain.calls.some(c => c.startsWith('fillRect'))).toBe(false);
  });

  it('paints a ground only when asked, since a JPEG has no transparency', () => {
    const a = recorder();
    drawBoard(a.ctx, [], { x: 0, y: 0, w: 10, h: 10 }, images);
    expect(a.calls.some(c => c.startsWith('fillRect'))).toBe(false);
    const b = recorder();
    drawBoard(b.ctx, [], { x: 0, y: 0, w: 10, h: 10 }, images, { background: '#fff' });
    expect(b.calls.some(c => c.startsWith('fillRect'))).toBe(true);
  });
});

describe('the paper', () => {
  it('is the format own centimetres when the board carries one', () => {
    // 🚨 A4 is a promise. Printing the board at a quarter millimetre per point
    // and calling it A4 hands back paper of some other size entirely.
    expect(pdfPage({ x: 0, y: 0, w: 1200, h: 1697 }, { w: 21, h: 29.7 }))
      .toEqual({ wMm: 210, hMm: 297 });
  });

  it('follows the board when nothing was promised', () => {
    expect(pdfPage({ x: 0, y: 0, w: 800, h: 400 })).toEqual({ wMm: 200, hMm: 100 });
  });

  it('will not ask for paper metres long', () => {
    const page = pdfPage({ x: 0, y: 0, w: 40000, h: 20000 });
    expect(Math.max(page.wMm, page.hMm)).toBeLessThanOrEqual(1400);
    // Shrunk, not squashed: the board keeps its shape on the page.
    expect(page.wMm / page.hMm).toBeCloseTo(2, 5);
  });
});

describe('the printable page', () => {
  const a4 = { wMm: 210, hMm: 297 };

  it('prints italic, underline and strike the way the board shows them (doc 92 §22)', () => {
    const text = { ...makeText(), value: 'Hi', italic: true, underline: true, strike: true };
    const html = boardHtml([plane({ text })], { x: 0, y: 0, w: 400, h: 566 }, a4);
    expect(html).toContain('font-style:italic;');
    expect(html).toContain('text-decoration:underline line-through;');
    const plain = boardHtml([plane({ text: makeText() })], { x: 0, y: 0, w: 400, h: 566 }, a4);
    expect(plain).toContain('font-style:normal;');
    expect(plain).not.toContain('text-decoration');
  });

  it('places each plane where the board had it, scaled to the paper', () => {
    // 400 board points across 210mm of paper: a plane at x=100 sits a quarter
    // of the way in, and one 200 wide covers half the page.
    const html = boardHtml([plane({ x: 100, y: 40 }, 200)], { x: 0, y: 0, w: 400, h: 300 }, a4);
    expect(html).toContain('left:52.500mm');
    expect(html).toContain('top:21.000mm');
    expect(html).toContain('width:105.000mm');
  });

  it('prints the page at the size it was given, margins included', () => {
    const html = boardHtml([plane({})], { x: 0, y: 0, w: 400, h: 566 }, a4);
    expect(html).toContain('@page { size: 210.000mm 297.000mm; margin: 0; }');
  });

  it('cuts at the edge, the way the canvas is cut at its own', () => {
    const html = boardHtml([plane({})], { x: 0, y: 0, w: 400, h: 566 }, a4);
    expect(html).toContain('overflow: hidden');
  });

  it('escapes a prompt rather than letting it close a tag', () => {
    // The prompt is the alt text, and it is whatever the human typed.
    const html = boardHtml([plane({ prompt: '"><script>alert(1)</script>' })], { x: 0, y: 0, w: 10, h: 10 }, a4);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('prints a TEXT plane as words, not as a hole', () => {
    // 🪤 The page used to emit `<img>` and nothing else, so every title on
    // every board fell out of every PDF without a word about it — the one
    // thing a PDF should keep as text rather than pixels.
    const words: PlacedPlane = {
      board: {
        ...makeBoard({ prompt: 'title', route: 'gemini', at: 1 }),
        text: { ...makeText(), value: 'Hello board', size: 40, color: '#112233', align: 'center' },
      },
      w: 200,
      h: 48,
    };
    const html = boardHtml([words], { x: 0, y: 0, w: 400, h: 300 }, a4);
    expect(html).toContain('Hello board');
    expect(html).toContain('text-align:center');
    expect(html).toContain('color:#112233');
  });

  it('escapes what the words say, since a title is typed by a human', () => {
    const words: PlacedPlane = {
      board: {
        ...makeBoard({ prompt: 'title', route: 'gemini', at: 1 }),
        text: { ...makeText(), value: '</div><script>alert(1)</script>' },
      },
      w: 200,
      h: 48,
    };
    const html = boardHtml([words], { x: 0, y: 0, w: 400, h: 300 }, a4);
    expect(html).not.toContain('<script>');
  });

  it('leaves out a picture plane with no bytes rather than writing src=""', () => {
    const orphan: PlacedPlane = {
      board: makeBoard({ prompt: 'gone', route: 'gemini', at: 1 }),
      w: 100,
      h: 100,
    };
    expect(boardHtml([orphan], { x: 0, y: 0, w: 400, h: 300 }, a4)).not.toContain('<img');
  });
});

describe('how tall a text plane stands', () => {
  const text = { ...makeText(), value: 'one two three four', size: 10 };

  it('counts the lines the words actually wrap onto', () => {
    // Six units per character, on a plane 60 wide: "one two" fits at 42 and
    // "one two three" does not at 78, so the words fall onto two lines. A
    // height taken from the typed breaks alone would call this one line and
    // place the plane half a line too high.
    const h = textPlaneHeight(text, 60, s => s.length * 6);
    expect(h).toBe(textHeight(text, 2));
    expect(h).toBeGreaterThan(textHeight(text, 1));
  });

  it('falls back to the breaks that were typed when nothing can measure', () => {
    const two = { ...text, value: 'first\nsecond' };
    expect(textPlaneHeight(two, 60)).toBe(textHeight(two, 2));
  });

  it('never answers zero for an empty text plane', () => {
    // 🎭 A plane of height 0 is painted nowhere and swept by no bounds.
    expect(textPlaneHeight({ ...text, value: '' }, 60)).toBeGreaterThan(0);
  });
});
