// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { coverRect, drawThumb, thumbSize, wrapLines, type ThumbContext } from './thumbDraw';

/** A 2D context that records what is drawn; every character is 10 px wide. */
function fakeContext() {
  const calls: { op: string; args: unknown[]; fill?: unknown; font?: string }[] = [];
  const ctx = {
    font: '', fillStyle: '' as unknown, strokeStyle: '' as unknown, lineWidth: 1, lineJoin: 'miter', textAlign: 'start', textBaseline: 'alphabetic',
    drawImage: vi.fn((...args: unknown[]) => { calls.push({ op: 'image', args }); }),
    fillRect: vi.fn((...args: unknown[]) => { calls.push({ op: 'rect', args, fill: ctx.fillStyle }); }),
    fillText: vi.fn((...args: unknown[]) => { calls.push({ op: 'fill', args, fill: ctx.fillStyle, font: ctx.font }); }),
    strokeText: vi.fn((...args: unknown[]) => { calls.push({ op: 'stroke', args }); }),
    measureText: (s: string) => ({ width: s.length * 10 }),
    save: vi.fn(), restore: vi.fn(),
  };
  return { ctx: ctx as unknown as ThumbContext, calls };
}

describe('the size and the crop of a thumbnail (doc 244 §9)', () => {
  it('follows the video’s shape; an unknown shape follows the frame', () => {
    expect(thumbSize('landscape', 0, 0)).toEqual({ w: 1280, h: 720 });
    expect(thumbSize('portrait', 0, 0)).toEqual({ w: 1080, h: 1920 });
    expect(thumbSize('square', 0, 0)).toEqual({ w: 1080, h: 1080 });
    expect(thumbSize(null, 1080, 1920)).toEqual({ w: 1080, h: 1920 });
    expect(thumbSize(null, 1000, 1040)).toEqual({ w: 1080, h: 1080 });
    expect(thumbSize(null, 0, 0)).toEqual({ w: 1280, h: 720 });
  });

  it('crops the frame in the middle to fill the picture', () => {
    // A 9:16 Short into a 16:9 picture keeps a band in the middle of its height.
    const r = coverRect(1080, 1920, 1280, 720);
    expect(r.sw).toBeCloseTo(1080, 5);
    expect(r.sh).toBeCloseTo(607.5, 5);
    expect(r.sx).toBe(0);
    expect(r.sy).toBeCloseTo((1920 - 607.5) / 2, 5);
    expect(coverRect(1920, 1080, 1280, 720)).toEqual({ sx: 0, sy: 0, sw: 1920, sh: 1080 });
  });
});

describe('the title on the picture', () => {
  it('wraps word by word, keeps a long word whole, and cuts past three lines with an ellipsis', () => {
    const m = (s: string) => s.length * 10;
    expect(wrapLines('un deux trois', 70, m)).toEqual(['un deux', 'trois']);
    expect(wrapLines('anticonstitutionnellement ok', 100, m)).toEqual(['anticonstitutionnellement', 'ok']);
    const cut = wrapLines('a b c d e f g h', 30, m);
    expect(cut).toHaveLength(3);
    expect(cut[2]?.endsWith('…')).toBe(true);
    expect(m(cut[2] ?? '')).toBeLessThanOrEqual(30);
    expect(wrapLines('   ', 100, m)).toEqual([]);
  });

  it('draws the frame, then the title centred, stroked in black under white or yellow', () => {
    const { ctx, calls } = fakeContext();
    drawThumb(ctx, {} as CanvasImageSource, 1920, 1080, { w: 1280, h: 720 }, { value: 'Mon film', position: 'bottom', size: 'medium', style: 'yellow' });
    expect(calls[0]?.op).toBe('image');
    expect(calls[0]?.args.slice(5)).toEqual([0, 0, 1280, 720]);
    const stroke = calls.find((c) => c.op === 'stroke');
    const fill = calls.find((c) => c.op === 'fill');
    expect(stroke?.args.slice(0, 2)).toEqual(['Mon film', 640]);
    expect(fill?.fill).toBe('#FFD400');
    // Medium: 11 % of the short side.
    expect(fill?.font).toContain(`${Math.round(720 * 0.11)}px`);
    // At the bottom: below the middle of the picture.
    expect(fill?.args[2] as number).toBeGreaterThan(360);
  });

  it('the band style paints a band and writes dark text without a stroke; an empty title draws the frame alone', () => {
    const { ctx, calls } = fakeContext();
    drawThumb(ctx, {} as CanvasImageSource, 1280, 720, { w: 1280, h: 720 }, { value: 'Titre', position: 'top', size: 'small', style: 'band' });
    expect(calls.some((c) => c.op === 'rect')).toBe(true);
    expect(calls.some((c) => c.op === 'stroke')).toBe(false);
    const fill = calls.find((c) => c.op === 'fill');
    expect(fill?.fill).toBe('#111111');
    expect(fill?.args[2] as number).toBeLessThan(360);
    const empty = fakeContext();
    drawThumb(empty.ctx, {} as CanvasImageSource, 1280, 720, { w: 1280, h: 720 }, { value: '  ', position: 'top', size: 'large', style: 'white' });
    expect(empty.calls.map((c) => c.op)).toEqual(['image']);
  });
});
