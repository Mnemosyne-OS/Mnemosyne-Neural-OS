// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * studioImageOps.test.ts — the arithmetic under a zone.
 *
 * The canvas work itself needs a real canvas, which jsdom does not have, so
 * what is held here is the part that decides WHERE things land: fractions of a
 * displayed picture turned into pixels of the file, and the data-URL parsing
 * that feeds a provider. Both are silent when wrong: a zone off by a rounding
 * error still produces a picture, just not the one that was asked for.
 */
import { describe, it, expect } from 'vitest';
import {
  pixelRect, base64Of, mimeOf, isPngDataUrl, bakedSize, hasLayout, paintLayout, type PlaneLayout,
} from './studioImageOps';

describe('a zone in the file own pixels', () => {
  it('scales fractions to the real resolution', () => {
    expect(pixelRect({ x: 0.25, y: 0.5, w: 0.5, h: 0.25 }, 1024, 512))
      .toEqual({ sx: 256, sy: 256, sw: 512, sh: 128 });
  });

  it('never produces an empty rectangle', () => {
    // A zero-width crop would throw on a canvas rather than fail visibly.
    expect(pixelRect({ x: 0, y: 0, w: 0.0001, h: 0.0001 }, 100, 100))
      .toMatchObject({ sw: 1, sh: 1 });
  });

  it('lands on whole pixels', () => {
    const r = pixelRect({ x: 0.333, y: 0.333, w: 0.333, h: 0.333 }, 999, 999);
    for (const v of Object.values(r)) expect(Number.isInteger(v)).toBe(true);
  });

  it('reads the same zone out of a picture of another size', () => {
    // What makes a recomposition possible: the redraw rarely comes back at the
    // source's resolution, so the zone is read from it in ITS proportions.
    const zone = { x: 0.5, y: 0, w: 0.5, h: 1 };
    expect(pixelRect(zone, 512, 512)).toEqual({ sx: 256, sy: 0, sw: 256, sh: 512 });
    expect(pixelRect(zone, 1024, 1024)).toEqual({ sx: 512, sy: 0, sw: 512, sh: 1024 });
  });
});

describe('reading a data URL', () => {
  it('takes the payload without its header', () => {
    expect(base64Of('data:image/png;base64,AAAB')).toBe('AAAB');
    // A provider that receives the header as payload answers 400 on bytes that
    // were perfectly fine.
    expect(base64Of('AAAB')).toBe('');
  });

  it('reports the type the URL declares', () => {
    expect(mimeOf('data:image/jpeg;base64,AAAB')).toBe('image/jpeg');
    expect(mimeOf('data:image/webp;base64,AAAB')).toBe('image/webp');
    // Nothing declared is PNG, which is what this app writes.
    expect(mimeOf('AAAB')).toBe('image/png');
  });

  it('knows what the host will accept back', () => {
    expect(isPngDataUrl('data:image/png;base64,AAAB')).toBe(true);
    expect(isPngDataUrl('data:image/jpeg;base64,AAAB')).toBe(false);
  });
});

describe('baking the arrangement into a picture', () => {
  const flat: PlaneLayout = { rot: 0, flipX: false, flipY: false, adjust: {} };

  it('says there is nothing to bake on an untouched plane', () => {
    // Baking a neutral plane writes a second copy of a file that already
    // exists, and puts a plane on the board that says nothing new.
    expect(hasLayout(flat)).toBe(false);
    expect(hasLayout({ ...flat, rot: 90 })).toBe(true);
    expect(hasLayout({ ...flat, flipY: true })).toBe(true);
    expect(hasLayout({ ...flat, adjust: { contrast: 130 } })).toBe(true);
    // A slider put back where it started is not an arrangement.
    expect(hasLayout({ ...flat, adjust: { contrast: 100 } })).toBe(false);
  });

  it('keeps a quarter turn exact instead of growing a transparent edge', () => {
    // 🪤 Math.cos(Math.PI / 2) is 6.1e-17, not zero: without the epsilon this
    // ceils to one extra pixel, on every bake, forever.
    expect(bakedSize(800, 600, 90)).toEqual({ w: 600, h: 800 });
    expect(bakedSize(800, 600, 180)).toEqual({ w: 800, h: 600 });
    expect(bakedSize(800, 600, 0)).toEqual({ w: 800, h: 600 });
  });

  it('gives a turned picture the bigger box it sweeps', () => {
    // 🪤 A square turned 45° is √2 wider than itself: the original size clips
    // the corners of the one picture someone turned on purpose.
    const turned = bakedSize(100, 100, 45);
    expect(turned.w).toBe(Math.ceil(100 * Math.SQRT2));
    expect(turned.h).toBe(turned.w);
  });

  it('never asks a canvas for a zero-sized picture', () => {
    expect(bakedSize(0, 0, 0)).toEqual({ w: 1, h: 1 });
  });

  /** A context that records the calls instead of painting. */
  function recorder() {
    const calls: string[] = [];
    const ctx = {
      filter: '',
      save: () => calls.push('save'),
      restore: () => calls.push('restore'),
      translate: (x: number, y: number) => calls.push(`translate(${Math.round(x)},${Math.round(y)})`),
      rotate: (r: number) => calls.push(`rotate(${r.toFixed(3)})`),
      scale: (x: number, y: number) => calls.push(`scale(${x},${y})`),
      drawImage: (_s: unknown, x: number, y: number) => calls.push(`drawImage(${x},${y})[filter=${ctx.filter}]`),
    } as unknown as CanvasRenderingContext2D & { filter: string };
    return { ctx, calls };
  }

  const source = {} as CanvasImageSource;

  it('centres the picture in the box the turn needs', () => {
    const { ctx, calls } = recorder();
    paintLayout(ctx, source, { w: 100, h: 100 }, bakedSize(100, 100, 45), { ...flat, rot: 45 });
    expect(calls).toContain('translate(71,71)');
    expect(calls).toContain('drawImage(-50,-50)[filter=]');
  });

  it('carries the very same adjustments the board painted with', () => {
    // One interpretation of a slider, not two: a baked file that looks unlike
    // the plane it came from is worse than no baking at all.
    const { ctx, calls } = recorder();
    paintLayout(ctx, source, { w: 10, h: 10 }, { w: 10, h: 10 }, { ...flat, adjust: { contrast: 130 } });
    expect(calls.some(c => c.includes('[filter=contrast(130%)]'))).toBe(true);
  });

  it('mirrors the way the board does', () => {
    const { ctx, calls } = recorder();
    paintLayout(ctx, source, { w: 10, h: 10 }, { w: 10, h: 10 }, { ...flat, flipX: true, flipY: true });
    expect(calls).toContain('scale(-1,-1)');
  });
});
