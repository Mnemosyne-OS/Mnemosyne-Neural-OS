// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * boardFormats — the size a plan is FOR, when it is for a size.
 *
 * The board is an infinite plane and stays one. A format adds a FRAME on it:
 * a visible rectangle you compose inside, and the one thing an export renders.
 * Everything you leave around it stays visible while you work, exactly like the
 * pasteboard of any layout app, and is cut at the edge on the way out.
 *
 * 🚨 A PRINT FORMAT IS CENTIMETRES **AND** A RESOLUTION. "A4" alone is not a
 * pixel size: 21 × 29,7 cm is 2480 × 3508 px at 300 dpi and 595 × 842 at 72.
 * Every entry here therefore carries its dpi and its real pixel size, and the
 * label shows all three, so nobody discovers at print time that their A4 was
 * 595 px wide.
 *
 * 🪤 THE FRAME'S BOARD SIZE IS NOT ITS PIXEL SIZE. An A2 frame drawn at 4961
 * board points would dwarf every plane on the board, and composing inside it
 * would mean scaling each picture up by ten. So the frame is laid out at a
 * workable size and the EXPORT scales that layout to the declared pixels. The
 * two numbers are different on purpose and only one of them is a promise.
 *
 * @module studio/boardFormats
 */

/** How long the frame is on screen, in board points, whatever it prints at. */
export const FRAME_LONG_SIDE = 1200;

export interface BoardFormat {
  id: string;
  /** Shown as-is. Not localized: "A4" and "1080 × 1080" are the same in every
   *  language, and the only localized entry is the free one. */
  name: string;
  /** What an export of this frame actually produces. */
  px: { w: number; h: number };
  /** Print formats only. Purely informative; the pixels are what is produced. */
  cm?: { w: number; h: number };
  dpi?: number;
  group: 'free' | 'screen' | 'social' | 'print';
}

/** The infinite plane: no frame, export takes whatever the planes span. */
export const FREE_FORMAT_ID = 'free';

/** Print sizes at 300 dpi, the resolution a printer asks for. */
const PRINT_DPI = 300;
const CM_PER_INCH = 2.54;

/** Pixels for a paper size, rounded the way every layout app rounds it. */
function printPx(wCm: number, hCm: number, dpi = PRINT_DPI): { w: number; h: number } {
  return {
    w: Math.round((wCm / CM_PER_INCH) * dpi),
    h: Math.round((hCm / CM_PER_INCH) * dpi),
  };
}

function paper(id: string, name: string, wCm: number, hCm: number): BoardFormat[] {
  return [
    { id, name, px: printPx(wCm, hCm), cm: { w: wCm, h: hCm }, dpi: PRINT_DPI, group: 'print' },
    {
      id: `${id}l`, name: `${name} ↔`, px: printPx(hCm, wCm),
      cm: { w: hCm, h: wCm }, dpi: PRINT_DPI, group: 'print',
    },
  ];
}

/**
 * What every layout app offers, and nothing invented.
 *
 * The social sizes are the ones the platforms publish; the screen ones are
 * powers of two because that is what a generator answers with.
 */
/** The default, and the answer to any id this version does not know. */
export const FREE_FORMAT: BoardFormat = { id: FREE_FORMAT_ID, name: '∞', px: { w: 0, h: 0 }, group: 'free' };

export const BOARD_FORMATS: BoardFormat[] = [
  FREE_FORMAT,

  { id: 'sq1080', name: '1080 × 1080', px: { w: 1080, h: 1080 }, group: 'screen' },
  { id: 'sq2048', name: '2048 × 2048', px: { w: 2048, h: 2048 }, group: 'screen' },
  { id: 'sq4096', name: '4096 × 4096', px: { w: 4096, h: 4096 }, group: 'screen' },
  { id: 'hd', name: '1920 × 1080', px: { w: 1920, h: 1080 }, group: 'screen' },
  { id: 'uhd', name: '3840 × 2160', px: { w: 3840, h: 2160 }, group: 'screen' },

  { id: 'story', name: '1080 × 1920', px: { w: 1080, h: 1920 }, group: 'social' },
  { id: 'portrait45', name: '1080 × 1350', px: { w: 1080, h: 1350 }, group: 'social' },
  { id: 'link', name: '1200 × 630', px: { w: 1200, h: 630 }, group: 'social' },

  ...paper('a5', 'A5', 14.8, 21),
  ...paper('a4', 'A4', 21, 29.7),
  ...paper('a3', 'A3', 29.7, 42),
  ...paper('a2', 'A2', 42, 59.4),
];

export function formatById(id: string): BoardFormat {
  // Stored user data: an id written by a future version must not break a load.
  return BOARD_FORMATS.find(f => f.id === id) ?? FREE_FORMAT;
}

/** True for the infinite plane, which has no frame and no promised pixels. */
export function isFree(format: BoardFormat): boolean {
  return format.group === 'free' || format.px.w <= 0 || format.px.h <= 0;
}

/**
 * The frame in BOARD points, centred on the origin.
 *
 * Centred rather than starting at 0,0 so a fresh document's frame sits where
 * the first plane lands (the studio drops the first picture at the middle of
 * the view, which is the origin on an untouched board).
 */
export function frameRect(format: BoardFormat): { x: number; y: number; w: number; h: number } | null {
  if (isFree(format)) return null;
  const longest = Math.max(format.px.w, format.px.h);
  const scale = FRAME_LONG_SIDE / longest;
  const w = Math.max(1, Math.round(format.px.w * scale));
  const h = Math.max(1, Math.round(format.px.h * scale));
  return { x: -Math.round(w / 2), y: -Math.round(h / 2), w, h };
}

/**
 * How much an export must scale the layout to reach the promised pixels.
 *
 * 1 for the free plane, where nothing was promised.
 */
export function exportScale(format: BoardFormat): number {
  const rect = frameRect(format);
  if (!rect) return 1;
  return format.px.w / rect.w;
}

/**
 * The canvas size an export renders.
 *
 * 🚨 Framed, it IS the format's promised pixels, not the frame scaled by one
 * factor: the frame on screen is a rounded rectangle, and one scale taken from
 * its width left A2 at 4961 × 7012 under a label saying 7016. Free, it is the
 * bounds at the scale given.
 */
export function exportPixels(
  format: BoardFormat,
  bounds: { w: number; h: number },
  scale: number,
  framed: boolean,
): { w: number; h: number } {
  if (framed && !isFree(format)) return { w: format.px.w, h: format.px.h };
  return { w: Math.max(1, Math.round(bounds.w * scale)), h: Math.max(1, Math.round(bounds.h * scale)) };
}

/**
 * The whole truth about a format, on one line: what it is called, how big it
 * prints, and what it actually produces.
 *
 * @param freeLabel - What to call the infinite plane, in the reader's language.
 */
export function formatLabel(format: BoardFormat, freeLabel: string): string {
  if (isFree(format)) return freeLabel;
  const dims = `${format.px.w} × ${format.px.h}`;
  const px = `${dims} px`;
  // A screen size is ALREADY named by its pixels: repeating them would print
  // "1080 × 1080 · 1080 × 1080 px".
  if (!format.cm) return format.name === dims ? px : `${format.name} · ${px}`;
  // The centimetres are the reason someone picked A4; the pixels are what they
  // will actually get. Both, always, in that order.
  const cm = `${format.cm.w} × ${format.cm.h} cm`;
  return `${format.name} · ${cm} · ${px}`;
}
