// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * thumbTemplates — thumbnails drawn from house templates (doc 244 §17):
 * a background, a few big words, the brand, always in the same places, so a
 * channel's videos read as one series.
 *
 *  - Layers: the background (a frame of the film, or a generated picture made
 *    WITHOUT text), the words, the brand mark (the logo of the brand kit when
 *    there is one, and the wordmark). Nothing is drawn by a model.
 *  - The words: 2 to 5 is the aim. A word between asterisks (`*vos données*`)
 *    takes the accent; without any, the last word does.
 *  - The size is exact: 1280 × 720, 1080 × 1920 or 1080 × 1080 (thumbSize),
 *    the background cropped to fill (coverRect).
 *  - 🎨 Colours are written here on purpose: they are the picture's content,
 *    read on a platform, not the window's theme (same reason as thumbDraw.ts).
 *    They are the ATELIER palette of the Mnemosyne design system, each pair
 *    measured on its ground (amber 8.93:1, teal 6.95:1, red 5.27:1,
 *    purple 6.61:1, green 8.36:1 on #1b1d23; #d8dee9 12.47:1).
 *  - The face is the brand's human voice, Georgia bold in capitals; a system
 *    without Georgia (most Linux) draws its own serif.
 *
 * @module widgets/review/thumbTemplates
 */
import { coverRect } from './thumbDraw';

/** The three house templates (doc 244 §17.2). */
export type TemplateId = 'studio' | 'band' | 'center';
export const TEMPLATE_IDS: readonly TemplateId[] = ['studio', 'band', 'center'];

export type AccentId = 'amber' | 'teal' | 'red' | 'purple' | 'green';
export const ACCENT_IDS: readonly AccentId[] = ['amber', 'teal', 'red', 'purple', 'green'];
export const ACCENTS: Readonly<Record<AccentId, string>> = {
  amber: '#e5b567', teal: '#56b6a9', red: '#e06c75', purple: '#b58ff7', green: '#7bc96f',
};

const BG = '#1b1d23';
const PANEL = '#242731';
const TXT = '#d8dee9';
export const TEMPLATE_FONT = 'Georgia, "Times New Roman", "DejaVu Serif", serif';
const MONO = 'ui-monospace, "Cascadia Mono", Consolas, "DejaVu Sans Mono", monospace';

/** One word of the words, and whether it takes the accent. */
export interface Word { text: string; accent: boolean }

/**
 * The words to draw. `*…*` marks the accented part (it may span words); with
 * no mark, the last word takes the accent. Capitals, as a thumbnail reads them.
 */
export function parseWords(raw: string): Word[] {
  const s = raw.replace(/\s+/g, ' ').trim();
  if (!s) return [];
  const marked = s.includes('*');
  const out: Word[] = [];
  let inside = false;
  for (const chunk of s.split(/(\*)/)) {
    if (chunk === '*') { inside = !inside; continue; }
    for (const w of chunk.split(' ').filter(Boolean)) out.push({ text: w.toLocaleUpperCase(), accent: marked && inside });
  }
  const last = out[out.length - 1];
  if (!marked && last) out[out.length - 1] = { ...last, accent: true };
  return out;
}

/** The 2D context calls the templates use (a canvas's, or a test's). */
export type TemplateContext = Pick<CanvasRenderingContext2D,
  'drawImage' | 'fillRect' | 'fillText' | 'measureText' | 'save' | 'restore' | 'createLinearGradient'
  | 'beginPath' | 'moveTo' | 'lineTo' | 'arcTo' | 'closePath' | 'fill'>
  & {
    font: string; fillStyle: string | CanvasGradient | CanvasPattern; textAlign: CanvasTextAlign; textBaseline: CanvasTextBaseline;
    globalAlpha: number; filter: string; shadowColor: string; shadowBlur: number; shadowOffsetX: number; shadowOffsetY: number;
    letterSpacing?: string;
  };

export interface TemplateLayers {
  /**
   * The background; null draws the brand's dark ground alone. `soft` blurs and
   * darkens it under every template: a frame of a slide film carries its own
   * text and logo, which fought the words on the first contact sheet.
   */
  background: { el: CanvasImageSource; w: number; h: number; soft?: boolean } | null;
  /** The brand kit's logo, drawn small in its corner. */
  logo: { el: CanvasImageSource; w: number; h: number } | null;
}

export interface TemplateChoice {
  template: TemplateId;
  words: string;
  accent: AccentId;
  /** The wordmark under the logo; '' draws none. */
  brand: string;
}

/** Lines of words that fit `maxWidth`, never more than `maxLines`; the font must already be set. */
export function layoutWords(ctx: Pick<CanvasRenderingContext2D, 'measureText'>, words: Word[], maxWidth: number, maxLines: number): Word[][] | null {
  const lines: Word[][] = [];
  let line: Word[] = [];
  const width = (ws: Word[]) => ctx.measureText(ws.map((w) => w.text).join(' ')).width;
  for (const w of words) {
    if (line.length && width([...line, w]) > maxWidth) { lines.push(line); line = [w]; } else line.push(w);
    if (width(line) > maxWidth) return null;
  }
  if (line.length) lines.push(line);
  return lines.length <= maxLines ? lines : null;
}

/**
 * The biggest type size (px) at which the words fit the box in at most
 * `maxLines` lines, between `min` and `max`. The words never shrink below
 * `min`: past it, the last line is what does not fit, and it is cut.
 */
export function fitWords(ctx: TemplateContext, words: Word[], box: { w: number; h: number }, maxLines: number, max: number, min: number): { px: number; lines: Word[][]; cut: Word[] } {
  for (let px = max; px >= min; px -= 2) {
    ctx.font = `bold ${px}px ${TEMPLATE_FONT}`;
    const lines = layoutWords(ctx, words, box.w, maxLines);
    if (lines && lines.length * px * 1.05 <= box.h) return { px, lines, cut: [] };
  }
  ctx.font = `bold ${min}px ${TEMPLATE_FONT}`;
  const lines: Word[][] = [];
  let line: Word[] = [];
  for (const w of words) {
    if (line.length && ctx.measureText([...line, w].map((x) => x.text).join(' ')).width > box.w) { lines.push(line); line = [w]; } else line.push(w);
  }
  if (line.length) lines.push(line);
  // Lines past the box, and their words, are what does not fit: the caller says so.
  const fit = Math.max(1, Math.min(maxLines, Math.floor(box.h / (min * 1.05))));
  return { px: min, lines: lines.slice(0, fit), cut: lines.slice(fit).flat() };
}

/** Draws one line of words from `x` (left, or centre when `center`), the accented ones in `accent`. */
function drawLine(ctx: TemplateContext, line: Word[], x: number, y: number, accent: string, center: boolean): void {
  const space = ctx.measureText(' ').width;
  const total = ctx.measureText(line.map((w) => w.text).join(' ')).width;
  let at = center ? x - total / 2 : x;
  ctx.textAlign = 'left';
  for (const w of line) {
    ctx.fillStyle = w.accent ? accent : TXT;
    ctx.fillText(w.text, at, y);
    at += ctx.measureText(w.text).width + space;
  }
}

function roundRect(ctx: TemplateContext, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** The background cropped to fill, darkened or blurred by the template; the dark ground without one. */
function drawBackground(ctx: TemplateContext, bg: TemplateLayers['background'], out: { w: number; h: number }, filter: string): void {
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, out.w, out.h);
  if (!bg) return;
  const r = coverRect(bg.w, bg.h, out.w, out.h);
  ctx.save();
  const soft = bg.soft ? `blur(${Math.round(Math.min(out.w, out.h) / 100 * 0.8)}px) brightness(0.6)` : '';
  ctx.filter = [filter === 'none' ? '' : filter, soft].filter(Boolean).join(' ') || 'none';
  // A blur leaves a soft edge: drawn a little larger so the edge stays outside.
  const bleed = ctx.filter.includes('blur') ? Math.round(out.w * 0.03) : 0;
  ctx.drawImage(bg.el, r.sx, r.sy, r.sw, r.sh, -bleed, -bleed, out.w + bleed * 2, out.h + bleed * 2);
  ctx.restore();
}

/** The brand mark: the kit's logo and the wordmark, in the top-left corner. */
function drawBrand(ctx: TemplateContext, layers: TemplateLayers, brand: string, out: { w: number; h: number }, unit: number): void {
  const pad = unit * 3;
  const size = unit * 4;
  let x = pad;
  if (layers.logo && layers.logo.w > 0 && layers.logo.h > 0) {
    const h = size;
    const w = Math.min(size * 3, (layers.logo.w / layers.logo.h) * h);
    ctx.drawImage(layers.logo.el, x, pad, w, h);
    x += w + unit * 1.5;
  }
  if (!brand.trim()) return;
  ctx.save();
  ctx.font = `700 ${Math.round(unit * 2.6)}px ${MONO}`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${Math.round(unit * 0.4)}px`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = TXT;
  ctx.globalAlpha = 0.95;
  ctx.fillText(brand.toLocaleUpperCase(), x, pad + size / 2);
  ctx.restore();
}

/**
 * Draws a thumbnail from a template. `out` is the exact size (thumbSize).
 * Empty words draw the background and the brand alone. Answers the words
 * that did not fit, never drawn: the screen must say them.
 */
export function drawTemplate(ctx: TemplateContext, layers: TemplateLayers, out: { w: number; h: number }, choice: TemplateChoice): { cut: string[] } {
  let cut: Word[] = [];
  const accent = ACCENTS[choice.accent];
  const words = parseWords(choice.words);
  const portrait = out.h > out.w * 1.1;
  // One unit = 1 % of the short side: every margin is a multiple of it.
  const unit = Math.min(out.w, out.h) / 100;
  const pad = unit * 6;

  ctx.save();
  ctx.textBaseline = 'alphabetic';
  if (choice.template === 'studio') {
    drawBackground(ctx, layers.background, out, 'saturate(1.1)');
    // The ground darkens toward the words, so they read on any picture.
    const g = portrait ? ctx.createLinearGradient(0, out.h, 0, out.h * 0.3) : ctx.createLinearGradient(0, 0, out.w * 0.75, 0);
    g.addColorStop(0, 'rgba(27, 29, 35, 0.96)');
    g.addColorStop(0.55, 'rgba(27, 29, 35, 0.72)');
    g.addColorStop(1, 'rgba(27, 29, 35, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, out.w, out.h);
    const box = portrait ? { w: out.w - pad * 2, h: out.h * 0.34 } : { w: out.w * 0.58, h: out.h - pad * 2 - unit * 10 };
    const fit = fitWords(ctx, words, box, portrait ? 4 : 3, Math.round(unit * (portrait ? 13 : 19)), Math.round(unit * 7));
    cut = fit.cut;
    const lineH = fit.px * 1.05;
    const blockH = fit.lines.length * lineH;
    const top = portrait ? out.h - pad - blockH - unit * 3 : (out.h - blockH) / 2 + unit * 3;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = unit * 2;
    fit.lines.forEach((line, i) => drawLine(ctx, line, pad, top + (i + 0.82) * lineH, accent, false));
    ctx.shadowBlur = 0;
    ctx.fillStyle = accent;
    if (fit.lines.length) ctx.fillRect(pad, top + blockH + unit * 1.5, unit * 12, Math.max(4, unit * 0.9));
  } else if (choice.template === 'band') {
    drawBackground(ctx, layers.background, out, 'none');
    const bandH = portrait ? out.h * 0.3 : out.h * 0.36;
    const y = out.h - bandH - pad * 0.6;
    ctx.globalAlpha = 0.94;
    ctx.fillStyle = PANEL;
    roundRect(ctx, pad * 0.6, y, out.w - pad * 1.2, bandH, unit * 1.5);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = accent;
    ctx.fillRect(pad * 0.6, y, Math.max(6, unit * 1.2), bandH);
    const box = { w: out.w - pad * 2.6, h: bandH - unit * 6 };
    const fit = fitWords(ctx, words, box, portrait ? 3 : 2, Math.round(unit * (portrait ? 11 : 15)), Math.round(unit * 6));
    cut = fit.cut;
    const lineH = fit.px * 1.05;
    const top = y + (bandH - fit.lines.length * lineH) / 2;
    fit.lines.forEach((line, i) => drawLine(ctx, line, pad * 1.6, top + (i + 0.82) * lineH, accent, false));
  } else {
    drawBackground(ctx, layers.background, out, `blur(${Math.round(unit * 1.4)}px) brightness(0.45) saturate(1.2)`);
    const box = { w: out.w - pad * 2, h: out.h * (portrait ? 0.5 : 0.62) };
    const fit = fitWords(ctx, words, box, portrait ? 5 : 3, Math.round(unit * (portrait ? 14 : 18)), Math.round(unit * 7));
    cut = fit.cut;
    const lineH = fit.px * 1.05;
    const blockH = fit.lines.length * lineH;
    const top = (out.h - blockH) / 2 + unit * 2;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
    ctx.shadowBlur = unit * 2.5;
    fit.lines.forEach((line, i) => drawLine(ctx, line, out.w / 2, top + (i + 0.82) * lineH, accent, true));
    ctx.shadowBlur = 0;
    ctx.fillStyle = accent;
    if (fit.lines.length) ctx.fillRect(out.w / 2 - unit * 6, top + blockH + unit * 1.5, unit * 12, Math.max(4, unit * 0.9));
  }
  drawBrand(ctx, layers, choice.brand, out, unit);
  ctx.restore();
  return { cut: cut.map((w) => w.text) };
}
