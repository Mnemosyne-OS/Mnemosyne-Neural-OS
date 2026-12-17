// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * pdfAnnotations — what a person draws and writes on a PDF in the reader (doc 248).
 *
 * Pure. Every coordinate is a fraction of its page (x of the width, y of the height, from the
 * top-left), never a pixel: the zoom and the window's width move nothing (doc 248 §3 rule 3).
 * A width or a font size is a fraction of the page's WIDTH. Main turns them into PDF points with
 * the page's own size when it writes the annotated copy (main/explorer/pdfAnnotate.ts).
 *
 * The inks are paper colours, written into the PDF: they do not follow the app's theme, as the
 * budget report's colours do not (doc 177 §21).
 *
 * @module components/widgets/explorer/pdfAnnotations
 */

export type PdfTool = 'pen' | 'highlight' | 'text' | 'eraser';

export type InkColor = 'black' | 'red' | 'blue' | 'green' | 'yellow' | 'pink';

/** A stroke of the pen or the highlighter. `points` is flat: x0, y0, x1, y1, … */
export interface PdfInk {
  id: string;
  kind: 'ink';
  page: number;
  color: InkColor;
  highlight: boolean;
  width: number;
  points: number[];
}

/** A typed note placed on a page; (x, y) is its top-left corner. */
export interface PdfNote {
  id: string;
  kind: 'text';
  page: number;
  color: InkColor;
  x: number;
  y: number;
  size: number;
  text: string;
}

export type PdfAnnotation = PdfInk | PdfNote;

/** The inks, as RGB 0-255 (what pdf.js writes) and as CSS for the layer. */
export const INK_RGB: Record<InkColor, readonly [number, number, number]> = {
  black: [33, 33, 33],
  red: [214, 40, 40],
  blue: [25, 90, 200],
  green: [30, 140, 70],
  yellow: [255, 214, 0],
  pink: [255, 105, 180],
};

export const inkCss = (c: InkColor): string => `rgb(${INK_RGB[c].join(' ')})`;

/** What each tool offers, the first one chosen by default. */
export const PEN_COLORS: readonly InkColor[] = ['red', 'blue', 'black', 'green'];
export const HIGHLIGHT_COLORS: readonly InkColor[] = ['yellow', 'green', 'pink'];

/** ~2 pt, ~13 pt and ~13 pt on an A4 page (595 pt wide). */
export const PEN_WIDTH = 0.0035;
export const HIGHLIGHT_WIDTH = 0.022;
export const NOTE_SIZE = 0.022;
export const HIGHLIGHT_OPACITY = 0.4;

/** A point closer than this to the last one (a fraction of the page width) adds nothing. */
const MIN_STEP = 0.002;
/** How near the eraser must come to a stroke, beyond half its width. */
const ERASE_REACH = 0.012;
/** A note's text, at most. */
export const NOTE_MAX = 2000;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
/** The coordinate at `i`. Every caller indexes inside the list; 0 is for the type, never drawn. */
const at = (p: readonly number[], i: number): number => p[i] ?? 0;

/** Adds (x, y) to a stroke's points when it moved far enough; `ratio` is the page's height / width. */
export function addPoint(points: number[], x: number, y: number, ratio: number): number[] {
  const px = clamp01(x);
  const py = clamp01(y);
  const n = points.length;
  if (n >= 2 && Math.hypot(px - at(points, n - 2), (py - at(points, n - 1)) * ratio) < MIN_STEP) return points;
  return [...points, px, py];
}

/** Distance from (x, y) to the segment a-b, in fractions of the page width. */
function toSegment(x: number, y: number, ax: number, ay: number, bx: number, by: number, ratio: number): number {
  const [px, py, qx, qy, rx, ry] = [x, y * ratio, ax, ay * ratio, bx, by * ratio];
  const dx = rx - qx;
  const dy = ry - qy;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - qx) * dx + (py - qy) * dy) / len2));
  return Math.hypot(px - (qx + t * dx), py - (qy + t * dy));
}

/** The box a note takes on its page, in fractions (its width from its longest line). */
export function noteBox(note: PdfNote, ratio: number): { x: number; y: number; w: number; h: number } {
  const lines = note.text.split('\n');
  const longest = Math.max(1, ...lines.map((l) => l.length));
  const w = Math.min(1 - note.x, longest * note.size * 0.55 + note.size * 0.4);
  const h = (lines.length * note.size * 1.25 + note.size * 0.3) / ratio;
  return { x: note.x, y: note.y, w, h: Math.min(1 - note.y, h) };
}

/** Whether the eraser at (x, y) of `page` touches this annotation. */
export function touches(a: PdfAnnotation, page: number, x: number, y: number, ratio: number): boolean {
  if (a.page !== page) return false;
  if (a.kind === 'text') {
    const b = noteBox(a, ratio);
    return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
  }
  const reach = ERASE_REACH + a.width / 2;
  const p = a.points;
  if (p.length === 2) return toSegment(x, y, at(p, 0), at(p, 1), at(p, 0), at(p, 1), ratio) <= reach;
  for (let i = 2; i < p.length; i += 2) {
    if (toSegment(x, y, at(p, i - 2), at(p, i - 1), at(p, i), at(p, i + 1), ratio) <= reach) return true;
  }
  return false;
}

/** The annotations the eraser leaves; the same array when it touched none. */
export function eraseAt(list: readonly PdfAnnotation[], page: number, x: number, y: number, ratio: number): readonly PdfAnnotation[] {
  const kept = list.filter((a) => !touches(a, page, x, y, ratio));
  return kept.length === list.length ? list : kept;
}

/** A note with no text left is no note: it is dropped, never saved empty. */
export function withNoteText(list: readonly PdfAnnotation[], id: string, text: string): readonly PdfAnnotation[] {
  const clean = text.slice(0, NOTE_MAX).replace(/\s+$/, '');
  if (!clean.trim()) return list.filter((a) => a.id !== id);
  // Unchanged: the same list, so nothing reads as « not saved ».
  if (list.some((a) => a.id === id && a.kind === 'text' && a.text === clean)) return list;
  return list.map((a) => (a.id === id && a.kind === 'text' ? { ...a, text: clean } : a));
}

/** An SVG path for a stroke drawn over a page `w` × `h` pixels. A lone point is a dot. */
export function inkPath(ink: PdfInk, w: number, h: number): string {
  const p = ink.points;
  if (p.length < 2) return '';
  const pt = (i: number) => `${(at(p, i) * w).toFixed(1)} ${(at(p, i + 1) * h).toFixed(1)}`;
  let d = `M ${pt(0)}`;
  if (p.length === 2) return `${d} L ${pt(0)}`;
  for (let i = 2; i < p.length; i += 2) d += ` L ${pt(i)}`;
  return d;
}

let seq = 0;
/** A short id, unique in the session. */
export function newAnnotationId(): string {
  seq += 1;
  return `a${Date.now().toString(36)}${seq.toString(36)}`;
}
