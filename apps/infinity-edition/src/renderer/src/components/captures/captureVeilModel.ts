// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * captureVeilModel.ts — the pure part of the capture veil (doc 220 §4):
 * geometry between the screen (CSS px) and the picture (image px), the marks,
 * the keys, and the drawing of the marked picture.
 *
 * The veil shows the frozen picture at the size of the window, so one CSS
 * pixel is `scale` picture pixels (2 on a 200 % screen). Marks are stored in
 * pixels of the REGION of the picture, which is what the `.md` an agent reads
 * talks about.
 *
 * @module components/captures/captureVeilModel
 */
import { asOwnedBytes } from '../../../../shared/lib/ownedBuffer';

export type Tool = 'rect' | 'arrow' | 'pin' | 'text';

export interface Box { x: number; y: number; w: number; h: number }

/** A mark while it is being made, in region picture pixels (the main record's shape). */
export interface VeilMark {
  kind: Tool;
  x: number;
  y: number;
  w?: number;
  h?: number;
  x2?: number;
  y2?: number;
  color: string;
  comment: string;
}

/**
 * The colours a mark can take, keys 1 to 5. They are drawn INTO the picture
 * an agent reads, so they are data, not theme: they must stay the same on a
 * light and a dark board.
 */
export const MARK_COLORS = ['#ff3b30', '#ffcc00', '#34c759', '#0a84ff', '#ff2dd1'] as const;

/** Under this many CSS pixels a drag is a click (a pin or a note, never a box). */
export const DRAG_MIN = 6;

/** A rectangle from two corners, whatever the drag direction. */
export function boxFrom(ax: number, ay: number, bx: number, by: number): Box {
  return { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) };
}

/**
 * Picture pixels per CSS pixel, per axis. The picture is stretched over the
 * whole veil, so a veil a few pixels shorter than the screen (a taskbar the
 * OS kept) must not shift every mark vertically by reusing the width's scale.
 */
export interface Scale { x: number; y: number }

/** The same rectangle in picture pixels, rounded and kept inside the picture. */
export function toImageBox(b: Box, s: Scale, width: number, height: number): Box {
  const x = Math.max(0, Math.min(width, Math.round(b.x * s.x)));
  const y = Math.max(0, Math.min(height, Math.round(b.y * s.y)));
  return {
    x,
    y,
    w: Math.max(0, Math.min(width - x, Math.round(b.w * s.x))),
    h: Math.max(0, Math.min(height - y, Math.round(b.h * s.y))),
  };
}

/** A point of the screen (CSS px) as a point of the region (picture px), clamped to the region. */
export function toRegionPoint(cx: number, cy: number, s: Scale, region: Box): { x: number; y: number } {
  return {
    x: Math.max(0, Math.min(region.w, Math.round(cx * s.x - region.x))),
    y: Math.max(0, Math.min(region.h, Math.round(cy * s.y - region.y))),
  };
}

// ─── zoom and pan ───────────────────────────────────────────────────────────

/**
 * How the frozen picture is shown: `zoom` 1 = the whole screen, as captured;
 * `ox, oy` = where its top-left corner sits on the veil, in CSS pixels. Every
 * gesture is turned back into BASE coordinates (the unzoomed screen) before
 * the region and marks see it, so zooming changes nothing they store.
 */
export interface View { zoom: number; ox: number; oy: number }
export const VIEW_1: View = { zoom: 1, ox: 0, oy: 0 };
export const ZOOM_MIN = 0.25;
export const ZOOM_MAX = 8;

/** A point of the veil (client CSS px) in base coordinates. */
export function toBase(v: View, cx: number, cy: number): { x: number; y: number } {
  return { x: (cx - v.ox) / v.zoom, y: (cy - v.oy) / v.zoom };
}

/**
 * One wheel step around the cursor: the point under the cursor stays under
 * it (the reflex of every image viewer). Wheel up zooms in.
 */
export function zoomAt(v: View, cx: number, cy: number, deltaY: number): View {
  const zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, v.zoom * Math.exp(-deltaY * 0.0015)));
  if (zoom === v.zoom) return v;
  const b = toBase(v, cx, cy);
  return { zoom, ox: cx - b.x * zoom, oy: cy - b.y * zoom };
}

// ─── the rewind's frames ────────────────────────────────────────────────────

/**
 * A frame of the rewind may not have the size of the photo of « now » (the
 * stream can be scaled). Going from one to the other keeps the region and the
 * marks on the same part of the screen: everything is scaled by the ratio of
 * the two sizes, each axis on its own.
 */
export function rescaleBox(b: Box, from: { width: number; height: number }, to: { width: number; height: number }): Box {
  const sx = to.width / Math.max(1, from.width);
  const sy = to.height / Math.max(1, from.height);
  return { x: Math.round(b.x * sx), y: Math.round(b.y * sy), w: Math.round(b.w * sx), h: Math.round(b.h * sy) };
}

export function rescaleMarks<M extends { x: number; y: number; w?: number; h?: number; x2?: number; y2?: number }>(
  marks: readonly M[],
  from: { width: number; height: number },
  to: { width: number; height: number },
): M[] {
  const sx = to.width / Math.max(1, from.width);
  const sy = to.height / Math.max(1, from.height);
  if (sx === 1 && sy === 1) return [...marks];
  return marks.map((m) => ({
    ...m,
    x: Math.round(m.x * sx),
    y: Math.round(m.y * sy),
    ...(m.w !== undefined ? { w: Math.round(m.w * sx) } : {}),
    ...(m.h !== undefined ? { h: Math.round(m.h * sy) } : {}),
    ...(m.x2 !== undefined ? { x2: Math.round(m.x2 * sx) } : {}),
    ...(m.y2 !== undefined ? { y2: Math.round(m.y2 * sy) } : {}),
  }));
}

/** « −3.2 s » before « now »; the frame of the hotkey says « now » itself. */
export function frameAge(at: number, nowAt: number): number {
  return Math.round(Math.max(0, nowAt - at) / 100) / 10;
}

// ─── recropping ─────────────────────────────────────────────────────────────

/** A handle of the region: its edges and corners. */
export type Edge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
export const EDGES: readonly Edge[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
/** Smallest region a recrop leaves, in picture pixels. */
export const MIN_REGION = 16;

/**
 * The region after a handle moved by (dx, dy) picture pixels from where the
 * drag started: only the dragged sides move, the box stays inside the picture
 * and never shrinks under {@link MIN_REGION}.
 */
export function resizeRegion(start: Box, edge: Edge, dx: number, dy: number, width: number, height: number): Box {
  let left = start.x;
  let top = start.y;
  let right = start.x + start.w;
  let bottom = start.y + start.h;
  if (edge.includes('w')) left = Math.max(0, Math.min(right - MIN_REGION, left + dx));
  if (edge.includes('e')) right = Math.min(width, Math.max(left + MIN_REGION, right + dx));
  if (edge.includes('n')) top = Math.max(0, Math.min(bottom - MIN_REGION, top + dy));
  if (edge.includes('s')) bottom = Math.min(height, Math.max(top + MIN_REGION, bottom + dy));
  const x = Math.round(left);
  const y = Math.round(top);
  return { x, y, w: Math.round(right) - x, h: Math.round(bottom) - y };
}

/**
 * The marks of a region moved to another region of the same picture: they
 * stay where they were ON THE PICTURE (a mark is in region pixels, so a new
 * origin shifts it back). A mark now outside the region is kept: it is the
 * person's, and the agent reads its comment either way.
 */
export function shiftMarks<M extends { x: number; y: number; x2?: number; y2?: number }>(marks: readonly M[], from: Box, to: Box): M[] {
  const dx = from.x - to.x;
  const dy = from.y - to.y;
  if (!dx && !dy) return [...marks];
  return marks.map((m) => ({
    ...m,
    x: m.x + dx,
    y: m.y + dy,
    ...(m.x2 !== undefined ? { x2: m.x2 + dx } : {}),
    ...(m.y2 !== undefined ? { y2: m.y2 + dy } : {}),
  }));
}

/** The CSS cursor of a handle. */
export function edgeCursor(edge: Edge): string {
  return edge === 'n' || edge === 's' ? 'ns-resize' : edge === 'e' || edge === 'w' ? 'ew-resize' : edge === 'ne' || edge === 'sw' ? 'nesw-resize' : 'nwse-resize';
}

/** The two barbs of an arrow head at (x2, y2): one geometry for the preview and the saved picture. */
export function arrowHead(x: number, y: number, x2: number, y2: number, size: number): [{ x: number; y: number }, { x: number; y: number }] {
  const ang = Math.atan2(y2 - y, x2 - x);
  return [
    { x: x2 - size * Math.cos(ang - Math.PI / 7), y: y2 - size * Math.sin(ang - Math.PI / 7) },
    { x: x2 - size * Math.cos(ang + Math.PI / 7), y: y2 - size * Math.sin(ang + Math.PI / 7) },
  ];
}

/**
 * The inks of the drawing besides the mark colours: the badge's number and
 * ring, and the plate under a note. Drawn INTO the picture an agent reads, so
 * data like {@link MARK_COLORS}, the same on a light and a dark board.
 */
export const BADGE_INK = '#ffffff';
export const NOTE_PLATE = 'rgba(0,0,0,0.72)';
export const NOTE_INK = '#ffffff';

/** The mark a gesture makes with this tool; null when a box/arrow drag was too short. */
export function markFromGesture(tool: Tool, a: { x: number; y: number }, b: { x: number; y: number }, scale: number, color: string): VeilMark | null {
  const long = Math.hypot(b.x - a.x, b.y - a.y) >= DRAG_MIN * scale;
  if (tool === 'rect') {
    if (!long) return null;
    const box = boxFrom(a.x, a.y, b.x, b.y);
    return { kind: 'rect', ...box, color, comment: '' };
  }
  if (tool === 'arrow') {
    if (!long) return null;
    return { kind: 'arrow', x: a.x, y: a.y, x2: b.x, y2: b.y, color, comment: '' };
  }
  return { kind: tool, x: b.x, y: b.y, color, comment: '' };
}

// ─── keys ───────────────────────────────────────────────────────────────────

export type VeilKeyAction =
  | { type: 'tool'; tool: Tool }
  | { type: 'color'; index: number }
  | { type: 'save'; again: boolean }
  | { type: 'copy' }
  | { type: 'resetView' }
  | { type: 'frame'; step: number }
  | { type: 'escape' }
  | { type: 'undo' }
  | { type: 'deleteSelected' }
  | { type: 'reselect' }
  | { type: 'wholeScreen' }
  | { type: 'help' };

/** The part of a KeyboardEvent the veil reads; `code` is the physical key. */
export interface KeyLike { key: string; code?: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }

/**
 * What a key does on the veil. `typing` = the focus is in a text field: there
 * only Escape, Ctrl+Enter and Ctrl+Shift+Enter act, the rest is the text.
 */
export function keyAction(e: KeyLike, typing: boolean, hasRegion: boolean): VeilKeyAction | null {
  const mod = e.ctrlKey || e.metaKey;
  if (e.key === 'Escape') return { type: 'escape' };
  if (e.key === 'Enter' && mod) return hasRegion ? { type: 'save', again: e.shiftKey } : { type: 'wholeScreen' };
  if (typing) return null;
  if (e.key === 'Enter') return hasRegion ? { type: 'save', again: e.shiftKey } : { type: 'wholeScreen' };
  if (mod && e.key.toLowerCase() === 'z') return { type: 'undo' };
  // Ctrl+C outside a field: the picture with its marks to the clipboard.
  if (mod && !e.shiftKey && (e.key.toLowerCase() === 'c' || e.code === 'KeyC')) return hasRegion ? { type: 'copy' } : null;
  if (mod || e.altKey) return null;
  return plainKeyAction(e, hasRegion);
}

/** A key with no modifier outside a text field: help, the view, the rewind, then the region's keys. */
function plainKeyAction(e: KeyLike, hasRegion: boolean): VeilKeyAction | null {
  if (e.key === '?') return { type: 'help' };
  // 0 (the physical key: AZERTY types « à ») puts the picture back to the whole screen.
  if (e.code === 'Digit0' || e.code === 'Numpad0' || e.key === '0') return { type: 'resetView' };
  // ← → walk the rewind one frame (Shift: five frames, one second).
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') return { type: 'frame', step: (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 5 : 1) };
  if (!hasRegion) return null;
  return regionKeyAction(e);
}

/** A key that acts on the region: a tool, reselect, delete, or a colour. */
function regionKeyAction(e: KeyLike): VeilKeyAction | null {
  const k = e.key.toLowerCase();
  if (k === 'r') return { type: 'tool', tool: 'rect' };
  if (k === 'a') return { type: 'tool', tool: 'arrow' };
  if (k === 'n' || k === 'p') return { type: 'tool', tool: 'pin' };
  if (k === 't') return { type: 'tool', tool: 'text' };
  if (k === 's') return { type: 'reselect' };
  if (e.key === 'Delete' || e.key === 'Backspace') return { type: 'deleteSelected' };
  // The physical key first: on AZERTY the top row without Shift types
  // « & é " ' ( », never a digit.
  const fromCode = /^(?:Digit|Numpad)([1-9])$/.exec(e.code ?? '')?.[1];
  const digit = Number(fromCode ?? e.key);
  if (Number.isInteger(digit) && digit >= 1 && digit <= MARK_COLORS.length) return { type: 'color', index: digit - 1 };
  return null;
}

/**
 * The cheat sheet: the keys, and the i18n key of what it does. A key token
 * written `@name` is a key NAME, translated (`captures.keyNames.<name>`):
 * « Entrée », « Maj », « Échap » are words of the person's language.
 */
export const SHORTCUTS: ReadonlyArray<{ keys: readonly string[]; label: string }> = [
  { keys: ['R'], label: 'captures.keys.rect' },
  { keys: ['A'], label: 'captures.keys.arrow' },
  { keys: ['N'], label: 'captures.keys.pin' },
  { keys: ['T'], label: 'captures.keys.text' },
  { keys: ['1 – 5'], label: 'captures.keys.color' },
  { keys: ['@ctrl', 'Z'], label: 'captures.keys.undo' },
  { keys: ['@delete'], label: 'captures.keys.delete' },
  { keys: ['S'], label: 'captures.keys.reselect' },
  { keys: ['@enter'], label: 'captures.keys.save' },
  { keys: ['@shift', '@enter'], label: 'captures.keys.saveNext' },
  { keys: ['@ctrl', 'C'], label: 'captures.keys.copy' },
  { keys: ['@wheel'], label: 'captures.keys.zoom' },
  { keys: ['@space', '@drag'], label: 'captures.keys.pan' },
  { keys: ['0'], label: 'captures.keys.resetView' },
  { keys: ['←', '→'], label: 'captures.keys.frame' },
  { keys: ['@ctrl', '@enter'], label: 'captures.keys.saveFromField' },
  { keys: ['@escape'], label: 'captures.keys.escape' },
  { keys: ['?'], label: 'captures.keys.help' },
];

// ─── drawing the marked picture ─────────────────────────────────────────────

/** The part of CanvasRenderingContext2D the drawing uses (a test passes a recorder). */
export interface Pen {
  strokeStyle: string | CanvasGradient | CanvasPattern;
  fillStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
  stroke(): void;
  fill(): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  arc(x: number, y: number, r: number, a0: number, a1: number): void;
  fillText(text: string, x: number, y: number, maxWidth?: number): void;
  measureText(text: string): { width: number };
}

/** Sizes of the drawing, from the screen's scale so a mark reads the same on 1× and 2×. */
export function penSizes(scale: number): { line: number; badge: number; font: number; head: number } {
  const s = Math.max(1, scale);
  return { line: 3 * s, badge: 13 * s, font: 14 * s, head: 14 * s };
}

function badge(pen: Pen, x: number, y: number, n: number, color: string, r: number, font: number): void {
  pen.beginPath();
  pen.arc(x, y, r, 0, Math.PI * 2);
  pen.fillStyle = color;
  pen.fill();
  pen.lineWidth = Math.max(1, r / 6);
  pen.strokeStyle = BADGE_INK;
  pen.stroke();
  pen.fillStyle = BADGE_INK;
  pen.font = `700 ${font}px system-ui, sans-serif`;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillText(String(n), x, y + font * 0.04);
}

/** Draws every mark, numbered 1..n in order, onto a pen already holding the region picture. */
export function drawMarks(pen: Pen, marks: readonly VeilMark[], scale: number): void {
  const z = penSizes(scale);
  pen.lineCap = 'round';
  pen.lineJoin = 'round';
  marks.forEach((m, i) => {
    const n = i + 1;
    pen.strokeStyle = m.color;
    pen.lineWidth = z.line;
    if (m.kind === 'rect') {
      pen.strokeRect(m.x, m.y, m.w ?? 0, m.h ?? 0);
      badge(pen, m.x, m.y, n, m.color, z.badge, z.font);
      return;
    }
    if (m.kind === 'arrow') {
      const x2 = m.x2 ?? m.x;
      const y2 = m.y2 ?? m.y;
      const [b1, b2] = arrowHead(m.x, m.y, x2, y2, z.head);
      pen.beginPath();
      pen.moveTo(m.x, m.y);
      pen.lineTo(x2, y2);
      pen.stroke();
      pen.beginPath();
      pen.moveTo(x2, y2);
      pen.lineTo(b1.x, b1.y);
      pen.lineTo(b2.x, b2.y);
      pen.closePath();
      pen.fillStyle = m.color;
      pen.fill();
      badge(pen, m.x, m.y, n, m.color, z.badge, z.font);
      return;
    }
    if (m.kind === 'text' && m.comment.trim()) {
      // The note is written ON the picture, next to its number.
      const text = noteLine(m.comment);
      pen.font = `600 ${z.font}px system-ui, sans-serif`;
      const w = pen.measureText(text).width + z.font;
      pen.fillStyle = NOTE_PLATE;
      pen.fillRect(m.x + z.badge, m.y - z.font * 0.8, w, z.font * 1.6);
      pen.fillStyle = NOTE_INK;
      pen.textAlign = 'left';
      pen.textBaseline = 'middle';
      pen.fillText(text, m.x + z.badge + z.font / 2, m.y);
    }
    badge(pen, m.x, m.y, n, m.color, z.badge, z.font);
  });
}

/** The marks as the main process expects them (it renumbers and checks them again). */
export function marksForSave(marks: readonly VeilMark[]): VeilMark[] {
  return marks.map((m) => ({ ...m, comment: m.comment.trim() }));
}

/** The first line of a note, as written on the picture (the saved one and the preview). */
export function noteLine(comment: string): string {
  return comment.trim().split('\n')[0]?.slice(0, 80) ?? '';
}

// ─── outside the components (Fast Refresh keeps a .tsx to its components) ───

/** Reads the veil's token from the page URL ('' when absent). */
export function veilTokenOf(search: string = window.location.search): string {
  try {
    return new URLSearchParams(search).get('captureVeil') ?? '';
  } catch (err) {
    console.warn('[captures] veil URL unreadable:', err);
    return '';
  }
}

/** Picture bytes (PNG, or JPEG for a rewind frame) as a `data:` URL (FileReader: no string built byte by byte). */
export function pngDataUrl(bytes: Uint8Array, type = 'image/png'): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('READ_FAILED'));
    reader.readAsDataURL(new Blob([asOwnedBytes(bytes)], { type }));
  });
}

/** `CommandOrControl+Shift+Alt+S` → the tokens a person reads (`@name` = a translated key name). */
export function acceleratorTokens(acc: string): string[] {
  return acc.split('+').map((p) => (p === 'CommandOrControl' || p === 'Control' || p === 'Ctrl' ? '@ctrl' : p === 'Shift' ? '@shift' : p === 'Alt' ? '@alt' : p));
}
