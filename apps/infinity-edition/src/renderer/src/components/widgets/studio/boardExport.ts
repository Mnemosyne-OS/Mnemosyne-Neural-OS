// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * boardExport — the board as a picture, or as a page.
 *
 * A board full of planes is already a layout: a contact sheet, a moodboard, a
 * slide. Exporting it costs NO new dependency, which was the condition it was
 * asked under:
 *
 *   PNG / JPEG / WebP — drawn into a canvas here, in the window that already
 *     holds the decoded pictures. `ctx.filter` takes the very same CSS filter
 *     string the board paints with, so an exported plane carries the light and
 *     contrast it was given rather than a second, drifting interpretation.
 *   PDF — handed to `studio:exportPdf`, which renders this page in a hidden
 *     window, WAITS for every picture to decode, and prints it with Electron's
 *     own printToPDF on the page size the board chose.
 *
 * What is exported is what the board SHOWS: rotation, mirrors and adjustments
 * are layout, and this is the one place where layout legitimately becomes
 * pixels, because a picture of the board is a picture of the arrangement.
 *
 * @module studio/boardExport
 */
import { filterCss } from './planeFilters';
import { fontCss, layoutLines, textDecorationCss, textHeight, TEXT_LINE_HEIGHT, type PlaneText } from './planeText';
import type { Artboard } from './studioBoardStore';

/** One plane, with the size it actually occupies. */
export interface PlacedPlane {
  board: Artboard;
  /** The picture's bytes. Absent on a TEXT plane, which has no file and is
   *  drawn from its own words — see `drawBoard` and `boardHtml`. */
  url?: string;
  /** Display size in board px: the width the plane carries, and the height its
   *  picture's own ratio gives it. */
  w: number;
  h: number;
  /** The picture's own width in pixels, once decoded. Absent on a text plane. */
  naturalW?: number;
}

export interface BoardBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Margin around the content, in board px, so nothing touches the edge. */
export const EXPORT_PADDING = 24;

/**
 * The rectangle every plane fits in, padded.
 *
 * A rotated plane sweeps a bigger box than its own: ignoring that clips the
 * corners of anything turned, which is exactly the plane a person turned on
 * purpose and would notice.
 */
export function boardBounds(planes: PlacedPlane[], padding = EXPORT_PADDING): BoardBounds {
  if (planes.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of planes) {
    const rad = (p.board.rot * Math.PI) / 180;
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const sweptW = p.w * cos + p.h * sin;
    const sweptH = p.w * sin + p.h * cos;
    const cx = p.board.x + p.w / 2;
    const cy = p.board.y + p.h / 2;
    minX = Math.min(minX, cx - sweptW / 2);
    minY = Math.min(minY, cy - sweptH / 2);
    maxX = Math.max(maxX, cx + sweptW / 2);
    maxY = Math.max(maxY, cy + sweptH / 2);
  }
  return {
    x: minX - padding,
    y: minY - padding,
    w: Math.max(1, Math.round(maxX - minX + padding * 2)),
    h: Math.max(1, Math.round(maxY - minY + padding * 2)),
  };
}

/**
 * How tall a text plane stands, so it can be placed like any other.
 *
 * A text plane has no picture to take a ratio from: its height is its lines.
 * With a measurer in hand the wrapped count is used — the same count the
 * export will paint — and without one the hard line breaks are, which is what
 * the board itself falls back to.
 */
export function textPlaneHeight(
  text: PlaneText,
  width: number,
  measure?: (s: string) => number,
): number {
  const lines = measure
    ? layoutLines(text, width, measure).length
    : Math.max(1, text.value.split('\n').length);
  return textHeight(text, lines);
}

/**
 * The scale a FREE export draws at (doc 92 §26): the finest picture keeps
 * every one of its pixels, and the rest of the board follows at the same scale
 * so the layout is the one on screen. Never below 1, never past `maxSide` on
 * the longest side (a canvas that large fails to allocate).
 *
 * 🪤 It used to be a scale that never magnifies: a board is laid out
 * in display points (a plane is 320 wide), so a 2 048 px picture came out
 * 320 px wide — « c'est riquiqui, y a que dalle en résolution » (field
 * 2026-09-30).
 */
export function nativeScale(placed: readonly PlacedPlane[], bounds: BoardBounds, maxSide: number): number {
  let scale = 1;
  for (const p of placed) {
    if (p.naturalW && p.w > 0) scale = Math.max(scale, p.naturalW / p.w);
  }
  const longest = Math.max(bounds.w, bounds.h);
  return longest > 0 ? Math.min(scale, Math.max(1, maxSide / longest)) : scale;
}

export interface DrawOptions {
  /** Painted under everything. Transparent when absent — PNG only, since a
   *  JPEG has no transparency and would fall back to black. */
  background?: string;
  scale?: number;
}

/**
 * Paints the planes onto a context, in board coordinates.
 *
 * Exported apart from the canvas that holds it so the geometry can be tested
 * without a DOM: the caller passes any 2D context, real or recording.
 */
export function drawBoard(
  ctx: CanvasRenderingContext2D,
  planes: PlacedPlane[],
  bounds: BoardBounds,
  images: Map<string, CanvasImageSource>,
  options: DrawOptions = {},
): void {
  const scale = options.scale ?? 1;
  if (options.background) {
    ctx.save();
    ctx.fillStyle = options.background;
    ctx.fillRect(0, 0, bounds.w * scale, bounds.h * scale);
    ctx.restore();
  }
  for (const p of planes) {
    const source = images.get(p.board.id);
    // A text plane has no picture and is drawn from its own words. Skipping it
    // for want of an image would export a board missing its titles.
    if (!source && !p.board.text) continue;
    ctx.save();
    // Board space → export space, then the plane's own centre.
    ctx.translate((p.board.x - bounds.x + p.w / 2) * scale, (p.board.y - bounds.y + p.h / 2) * scale);
    ctx.rotate((p.board.rot * Math.PI) / 180);
    ctx.scale((p.board.flipX ? -1 : 1) * scale, (p.board.flipY ? -1 : 1) * scale);
    // The SAME filter string the board paints with: one interpretation, not two.
    const filter = filterCss(p.board.adjust);
    if (filter) ctx.filter = filter;
    if (p.board.text) {
      const text = p.board.text;
      ctx.font = fontCss(text, scale);
      ctx.fillStyle = text.color;
      ctx.textBaseline = 'top';
      ctx.textAlign = text.align === 'center' ? 'center' : (text.align === 'right' ? 'right' : 'left');
      // The SAME wrapper the board lays out with, measured by this very
      // context: one interpretation of where a line breaks, not two.
      const lines = layoutLines(text, p.w * scale, str => ctx.measureText(str).width);
      const step = text.size * TEXT_LINE_HEIGHT * scale;
      const left = -p.w * scale / 2;
      const x = text.align === 'center' ? 0 : (text.align === 'right' ? -left : left);
      // A canvas has no text-decoration: the underline and the strike are
      // drawn as bars, at the line's own measured width (doc 92 §22).
      const bar = Math.max(1, (text.size * scale) / 15);
      lines.forEach((line, i) => {
        const top = -p.h * scale / 2 + i * step;
        ctx.fillText(line, x, top);
        if (!text.underline && !text.strike) return;
        const w = ctx.measureText(line).width;
        const from = text.align === 'center' ? x - w / 2 : (text.align === 'right' ? x - w : x);
        if (text.underline) ctx.fillRect(from, top + text.size * scale * 0.95, w, bar);
        if (text.strike) ctx.fillRect(from, top + text.size * scale * 0.55, w, bar);
      });
    } else if (source) {
      ctx.drawImage(source, -p.w / 2, -p.h / 2, p.w, p.h);
    }
    ctx.restore();
  }
}

/** One board pixel per quarter millimetre: a 1200px board lands on A4-ish
 *  paper when nothing else has been promised. */
export const MM_PER_PX = 0.25;

/** A page no bigger than this on its longest side, in mm. A free board can
 *  span ten thousand points, and a page metres long is not a page. */
const MAX_PAGE_MM = 1400;

/** The paper a board prints on: how wide, how tall, in millimetres. */
export interface PdfPage {
  wMm: number;
  hMm: number;
}

/**
 * The page the board is printed on.
 *
 * 🚨 A PRINT FORMAT IS A PROMISE. When the board carries one (A4, A3…), the
 * page IS those centimetres — the layout is scaled to fill it, rather than the
 * paper being whatever a quarter-millimetre-per-point happens to give. The
 * frame keeps the format's own ratio (`frameRect`), so filling it distorts
 * nothing.
 *
 * Without a format the page follows the board at the default scale, clamped so
 * an unbounded plane cannot ask for paper metres long.
 *
 * @param cm - The format's real size, when it has one.
 */
export function pdfPage(bounds: BoardBounds, cm?: { w: number; h: number }): PdfPage {
  if (cm && cm.w > 0 && cm.h > 0) return { wMm: cm.w * 10, hMm: cm.h * 10 };
  const w = Math.max(1, bounds.w) * MM_PER_PX;
  const h = Math.max(1, bounds.h) * MM_PER_PX;
  const shrink = Math.min(1, MAX_PAGE_MM / Math.max(w, h));
  // Rounded to the micron the printer speaks: floating point otherwise lands
  // a clamped page at 1400.0000000000002mm, which is over its own ceiling.
  const round = (mm: number): number => Math.round(mm * 1000) / 1000;
  return { wMm: round(w * shrink), hMm: round(h * shrink) };
}

const escHtml = (s: string): string => s.replace(/[&<>"]/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] ?? c
));

/**
 * The board as a standalone HTML page, for the PDF printer.
 *
 * Absolute positions in millimetres so the page is a real layout rather than a
 * screenshot: text stays vector, and a plane keeps its place at any paper size.
 *
 * 🚨 THIS IS A WHOLE PAGE AND IT IS PRINTED AS ONE. It used to be handed to
 * `dialog:exportPdf`, the NOTES exporter, which wrapped it in a second document
 * with a title heading, a rule, A4 paper and 20mm margins — so a board printed
 * under a heading it never asked for, at a size it never chose. It now goes to
 * `studio:exportPdf`, which prints exactly this, on exactly `page`.
 *
 * 🪤 A text plane has no file. Emitting only `<img>` dropped every title from
 * every PDF in silence — the one thing on a board that a PDF is supposed to
 * keep as text rather than pixels.
 */
export function boardHtml(planes: PlacedPlane[], bounds: BoardBounds, page: PdfPage): string {
  // The layout is scaled to the paper, so a promised format fills it exactly.
  const mmPerPx = page.wMm / Math.max(1, bounds.w);
  const mm = (px: number): string => (px * mmPerPx).toFixed(3);
  const items = planes.map(p => {
    const filter = filterCss(p.board.adjust);
    const transform = [
      p.board.rot ? `rotate(${p.board.rot}deg)` : '',
      p.board.flipX || p.board.flipY ? `scale(${p.board.flipX ? -1 : 1}, ${p.board.flipY ? -1 : 1})` : '',
    ].filter(Boolean).join(' ');
    // Same box for both kinds, so a turn happens about the same centre the
    // canvas turns about.
    const box = `position:absolute;`
      + `left:${mm(p.board.x - bounds.x)}mm;`
      + `top:${mm(p.board.y - bounds.y)}mm;`
      + `width:${mm(p.w)}mm;`
      + (transform ? `transform:${transform};` : '')
      + (filter ? `filter:${filter};` : '');
    const text = p.board.text;
    if (text) {
      return `<div style="${box}`
        + `height:${mm(p.h)}mm;`
        + `font-weight:${text.weight};`
        + `font-style:${text.italic ? 'italic' : 'normal'};`
        + (textDecorationCss(text) ? `text-decoration:${textDecorationCss(text)};` : '')
        + `font-size:${mm(text.size)}mm;`
        + `line-height:${TEXT_LINE_HEIGHT};`
        + `font-family:${escHtml(text.font)};`
        + `color:${escHtml(text.color)};`
        + `text-align:${text.align};`
        // The words wrap on the plane's width, the way the board wraps them.
        + `white-space:pre-wrap;overflow-wrap:break-word;`
        + `">${escHtml(text.value)}</div>`;
    }
    if (!p.url) return '';
    return `<img src="${p.url}" alt="${escHtml(p.board.prompt)}" style="${box}">`;
  }).filter(Boolean).join('\n');

  return `<!doctype html>
<html><head><meta charset="utf-8"><title>board</title>
<style>
  @page { size: ${page.wMm.toFixed(3)}mm ${page.hMm.toFixed(3)}mm; margin: 0; }
  html, body { margin: 0; padding: 0; background: #fff; }
  /* Cut at the edge, exactly like the canvas is cut at its own: a framed
     export promises the frame and nothing that hangs outside it. */
  .board { position: relative; overflow: hidden;
    width: ${page.wMm.toFixed(3)}mm; height: ${page.hMm.toFixed(3)}mm; }
  img { display: block; height: auto; }
</style></head>
<body><div class="board">
${items}
</div></body></html>`;
}
