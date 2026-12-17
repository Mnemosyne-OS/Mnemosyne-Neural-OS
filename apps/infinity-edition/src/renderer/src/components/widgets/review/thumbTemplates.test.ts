// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { ACCENTS, drawTemplate, fitWords, layoutWords, parseWords, TEMPLATE_IDS, type TemplateContext } from './thumbTemplates';

/** A 2D context that records the words drawn, their colour, and the filters the pictures were drawn under. */
function fakeCtx(charW = 10) {
  const texts: { text: string; color: string; x: number }[] = [];
  const pictures: { filter: string; dw: number; dh: number }[] = [];
  const ctx: Record<string, unknown> = {
    font: 'bold 100px Georgia', fillStyle: '', textAlign: 'left', textBaseline: 'alphabetic', globalAlpha: 1, filter: 'none',
    shadowColor: '', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
    // Width grows with the font size, as a real one does.
    measureText: (s: string) => ({ width: s.length * charW * (Number(/(\d+)px/.exec(String(ctx['font']))?.[1] ?? 100) / 100) }),
    fillText: vi.fn((s: string, x: number) => texts.push({ text: s, color: String(ctx['fillStyle']), x })),
    drawImage: vi.fn((...a: unknown[]) => pictures.push({ filter: String(ctx['filter']), dw: Number(a[7] ?? a[3]), dh: Number(a[8] ?? a[4]) })),
    fillRect: vi.fn(), save: vi.fn(), restore: vi.fn(), createLinearGradient: () => ({ addColorStop: vi.fn() }),
    beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), arcTo: vi.fn(), closePath: vi.fn(), fill: vi.fn(),
  };
  return { ctx: ctx as unknown as TemplateContext, texts, pictures };
}

const img = {} as CanvasImageSource;

describe('the words of a house template (doc 244 §17)', () => {
  it('in capitals; the part between stars takes the accent, even over several words; without stars, the last word', () => {
    expect(parseWords('Reprenez *vos données* maintenant')).toEqual([
      { text: 'REPRENEZ', accent: false }, { text: 'VOS', accent: true }, { text: 'DONNÉES', accent: true }, { text: 'MAINTENANT', accent: false },
    ]);
    expect(parseWords('un os matériel')).toEqual([{ text: 'UN', accent: false }, { text: 'OS', accent: false }, { text: 'MATÉRIEL', accent: true }]);
    expect(parseWords('   ')).toEqual([]);
  });

  it('lines break between words and never past the box; a word wider than the box refuses the size', () => {
    const { ctx } = fakeCtx();
    const words = parseWords('aa bb cc');
    expect(layoutWords(ctx, words, 50, 3)?.map((l) => l.map((w) => w.text).join(' '))).toEqual(['AA BB', 'CC']);
    expect(layoutWords(ctx, parseWords('aaaaaaaaaa'), 50, 3)).toBeNull();
  });

  it('the size is the biggest that fits the box in the lines allowed, and never below the floor', () => {
    const { ctx } = fakeCtx();
    const fit = fitWords(ctx, parseWords('un deux trois'), { w: 400, h: 400 }, 2, 200, 20);
    expect(fit.lines.length).toBeLessThanOrEqual(2);
    expect(fit.px).toBeLessThanOrEqual(200);
    const tiny = fitWords(ctx, parseWords('a very long sentence that never fits'), { w: 10, h: 10 }, 1, 50, 20);
    expect(tiny.px).toBe(20);
    expect(tiny.lines).toHaveLength(1);
  });
});

describe('drawing a template', () => {
  for (const template of TEMPLATE_IDS) {
    it(`${template}: draws the background to fill the exact size, the words with the accent, and the wordmark`, () => {
      const { ctx, texts, pictures } = fakeCtx();
      drawTemplate(ctx, { background: { el: img, w: 1920, h: 1080 }, logo: null }, { w: 1280, h: 720 },
        { template, words: 'vos données *chez vous*', accent: 'teal', brand: 'Mnemosyne OS' });
      expect(pictures).toHaveLength(1);
      expect(pictures[0]!.dw).toBeGreaterThanOrEqual(1280);
      expect(texts.find((x) => x.text === 'CHEZ')?.color).toBe(ACCENTS.teal);
      expect(texts.find((x) => x.text === 'VOS')?.color).toBe('#d8dee9');
      expect(texts.some((x) => x.text === 'MNEMOSYNE OS')).toBe(true);
    });
  }

  it('words that do not fit at the smallest size are ANSWERED, never dropped in silence (cold review 2026-11-18)', () => {
    const { ctx, texts } = fakeCtx(60);
    const res = drawTemplate(ctx, { background: null, logo: null }, { w: 1080, h: 1080 },
      { template: 'studio', words: 'Mnemosyne OS le système d exploitation pour votre mémoire locale', accent: 'amber', brand: '' });
    expect(res.cut.length).toBeGreaterThan(0);
    for (const w of res.cut) expect(texts.some((x) => x.text === w)).toBe(false);
    const ok = fakeCtx();
    expect(drawTemplate(ok.ctx, { background: null, logo: null }, { w: 1280, h: 720 }, { template: 'center', words: 'deux mots', accent: 'amber', brand: '' }).cut).toEqual([]);
  });

  it('a soft background (a film frame) is blurred and darkened; a generated picture is not', () => {
    const soft = fakeCtx();
    drawTemplate(soft.ctx, { background: { el: img, w: 1920, h: 1080, soft: true }, logo: null }, { w: 1280, h: 720 }, { template: 'studio', words: 'a b', accent: 'amber', brand: '' });
    expect(soft.pictures[0]!.filter).toMatch(/blur\(\d+px\).*brightness\(0\.6\)/);
    const plain = fakeCtx();
    drawTemplate(plain.ctx, { background: { el: img, w: 1920, h: 1080 }, logo: null }, { w: 1280, h: 720 }, { template: 'band', words: 'a b', accent: 'amber', brand: '' });
    expect(plain.pictures[0]!.filter).toBe('none');
  });

  it('the logo of the brand kit is drawn in its corner; no brand draws no wordmark', () => {
    const { ctx, texts, pictures } = fakeCtx();
    drawTemplate(ctx, { background: null, logo: { el: img, w: 200, h: 100 } }, { w: 1280, h: 720 }, { template: 'center', words: 'a', accent: 'red', brand: '' });
    expect(pictures).toHaveLength(1);
    expect(texts.map((x) => x.text)).toEqual(['A']);
  });
});
