// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The Velvet design's layout math, apart from the canvas so it can be tested
 * without one (doc 245 §10). Every function here is pure: the same input
 * gives the same output, and nothing depends on the clock, so a frame is a
 * function of `t` alone.
 *
 * @module noteFilmRender/velvetLayout
 */
import type { NoteFilmScene, NoteFilmVoice } from './noteFilmFormat';

/** Width in pixels of `text` drawn at `px` pixels, in the font the caller chose. */
export type Measure = (text: string, px: number) => number;

/** Text fitted into a box: the size it is drawn at and its lines. */
export interface Fit {
  size: number;
  lines: string[];
  /** True when the text did not fit even at the smallest size and was cut with an ellipsis. */
  truncated: boolean;
}

/** What `fitText` may use. */
export interface FitOptions {
  maxWidth: number;
  maxHeight: number;
  maxLines: number;
  maxSize: number;
  minSize: number;
  /** Line height as a multiple of the font size. */
  lineHeight: number;
}

const ELLIPSIS = '\u2026';

/** Clamps `v` into `[lo, hi]`. */
export function clamp(v: number, lo = 0, hi = 1): number {
  return Math.max(lo, Math.min(hi, v));
}

/** Smooth 0..1 ramp of `t` between `lo` and `hi`. */
export function smoothstep(lo: number, hi: number, t: number): number {
  const x = clamp((t - lo) / Math.max(1e-5, hi - lo));
  return x * x * (3 - 2 * x);
}

/** Collapses every run of whitespace (newlines included) to one space. */
export function normalizeSpaces(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Splits one word that is wider than `maxWidth` into pieces that fit, cutting
 * between graphemes (code points), never inside a surrogate pair. A URL or a
 * note in a language without spaces arrives here.
 */
function breakWord(word: string, maxWidth: number, measure: (s: string) => number): string[] {
  const pieces: string[] = [];
  let cur = '';
  for (const ch of Array.from(word)) {
    const next = cur + ch;
    if (cur && measure(next) > maxWidth) {
      pieces.push(cur);
      cur = ch;
    } else {
      cur = next;
    }
  }
  if (cur) pieces.push(cur);
  return pieces;
}

/**
 * Splits every word wider than `maxWidth` into pieces that fit, between
 * graphemes. Spoken text in a language written without spaces is one "word"
 * otherwise, and the subtitle dock could neither show it nor move through it.
 * Pure: tested.
 */
export function splitLongWords(words: readonly string[], maxWidth: number, measure: (s: string) => number): string[] {
  return words.flatMap((w) => (w && measure(w) > maxWidth ? breakWord(w, maxWidth, measure) : [w])).filter(Boolean);
}

/**
 * Greedy word wrap of `text` into lines no wider than `maxWidth`. A word too
 * wide for a line on its own is broken between graphemes. Pure: tested.
 */
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const clean = normalizeSpaces(text);
  if (!clean) return [];
  const lines: string[] = [];
  let line = '';
  for (const word of clean.split(' ')) {
    const parts = measure(word) > maxWidth ? breakWord(word, maxWidth, measure) : [word];
    for (const part of parts) {
      const next = line ? `${line} ${part}` : part;
      if (line && measure(next) > maxWidth) {
        lines.push(line);
        line = part;
      } else {
        line = next;
      }
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Cuts `line` and ends it with an ellipsis so that it fits in `maxWidth`. */
export function ellipsize(line: string, maxWidth: number, measure: (s: string) => number): string {
  if (measure(line) <= maxWidth) return line;
  const chars = Array.from(line);
  while (chars.length > 0 && measure(chars.join('').trimEnd() + ELLIPSIS) > maxWidth) chars.pop();
  return chars.join('').trimEnd() + ELLIPSIS;
}

/**
 * Finds the largest font size, from `maxSize` down to `minSize`, at which
 * `text` wraps into at most `maxLines` lines that fit the box. At the
 * smallest size, text that still does not fit is cut on its last line with an
 * ellipsis, so it never overflows the frame. Pure: tested.
 */
export function fitText(text: string, opts: FitOptions, measure: Measure): Fit {
  const maxSize = Math.max(1, opts.maxSize);
  const minSize = Math.max(1, Math.min(opts.minSize, maxSize));
  for (let size = maxSize; size >= minSize; size = size > minSize ? Math.max(minSize, Math.floor(size * 0.94)) : minSize - 1) {
    const lines = wrapText(text, opts.maxWidth, (s) => measure(s, size));
    if (lines.length <= opts.maxLines && lines.length * size * opts.lineHeight <= opts.maxHeight) {
      return { size, lines, truncated: false };
    }
  }
  const size = minSize;
  const m = (s: string): number => measure(s, size);
  const lines = wrapText(text, opts.maxWidth, m);
  const room = Math.max(1, Math.min(opts.maxLines, Math.floor(opts.maxHeight / (size * opts.lineHeight))));
  if (lines.length <= room) return { size, lines, truncated: false };
  const kept = lines.slice(0, room);
  kept[room - 1] = ellipsize(`${kept[room - 1]}${ELLIPSIS}`, opts.maxWidth, m);
  return { size, lines: kept, truncated: true };
}

/** One scene on screen at a time `t`, with the opacity it is drawn at. */
export interface ActiveScene {
  scene: NoteFilmScene;
  alpha: number;
}

/**
 * The scenes on screen at `t` and their opacity. Neighbours that overlap
 * crossfade across the overlap. In a gap between two scenes, or past the
 * end, the last scene that started holds the frame (never an empty frame);
 * before the first scene, the first one does. Pure: tested.
 */
export function activeScenes(scenes: readonly NoteFilmScene[], t: number): ActiveScene[] {
  const sorted = [...scenes].sort((a, b) => a.at - b.at || a.index - b.index);
  const first = sorted[0];
  if (!first) return [];
  const covering = sorted.filter((s) => t >= s.at && t < s.until);
  if (covering.length <= 1) {
    let hold = covering[0] ?? first;
    if (covering.length === 0) for (const s of sorted) if (s.at <= t) hold = s;
    return [{ scene: hold, alpha: 1 }];
  }
  // Overlap: each newer scene fades in across its overlap with the one before it.
  const out: ActiveScene[] = [];
  let remaining = 1;
  for (let i = covering.length - 1; i >= 0; i--) {
    const s = covering[i];
    if (!s) continue;
    const prev = covering[i - 1];
    const fadeIn = prev ? smoothstep(s.at, Math.max(s.at + 1e-3, Math.min(prev.until, s.until)), t) : 1;
    const alpha = remaining * fadeIn;
    out.unshift({ scene: s, alpha });
    remaining -= alpha;
  }
  return out.filter((a) => a.alpha > 0.001);
}

/** The scene that leads the frame: the most visible one, the newer on a tie. */
export function dominantScene(active: readonly ActiveScene[]): NoteFilmScene | null {
  let best: ActiveScene | null = null;
  for (const a of active) if (!best || a.alpha >= best.alpha) best = a;
  return best ? best.scene : null;
}

/**
 * When each of `n` items appears: spread evenly across the voice take, the
 * first as the voice starts, the last before it ends. A take with no length
 * shows every item at once. Pure: tested.
 */
export function revealTimes(n: number, voAt: number, voEnd: number): number[] {
  if (n <= 0) return [];
  const span = Math.max(0, voEnd - voAt);
  return Array.from({ length: n }, (_, i) => voAt + (span * i) / n);
}

/** The voice level 0..1 at `t`, 0 when there is no voice or no level for that frame. */
export function voiceLevelAt(voice: NoteFilmVoice | null | undefined, t: number): number {
  if (!voice || !Array.isArray(voice.level) || voice.level.length === 0 || !(voice.fps > 0)) return 0;
  const i = Math.min(voice.level.length - 1, Math.max(0, Math.floor(t * voice.fps)));
  const v = voice.level[i];
  return typeof v === 'number' && Number.isFinite(v) ? clamp(v) : 0;
}

/** A number found at the start of a figure, and how to write it back. */
interface ParsedNumber {
  sign: string;
  value: number;
  decimals: number;
  decimalSep: string;
  thousandsSep: string;
  rest: string;
}

/**
 * Reads the number a figure starts with ("1 234,5 notes", "42%", "0.768").
 * One separator followed by exactly three digits is read as thousands, except
 * after a lone 0 ("0.768" is a decimal). Returns null when the value does not
 * start with a digit.
 */
function parseLeadingNumber(text: string): ParsedNumber | null {
  const m = /^([+\u2212-]?)(\d[\d\u00a0\u202f ,.']*\d|\d)(.*)$/su.exec(text.trim());
  if (!m) return null;
  let body = m[2] ?? '';
  let rest = m[3] ?? '';
  // A trailing separator belongs to the text ("12, then"), not to the number.
  const tail = /[\u00a0\u202f ,.']+$/u.exec(body);
  if (tail) {
    rest = tail[0] + rest;
    body = body.slice(0, -tail[0].length);
  }
  const seps = body.match(/[^\d]+/gu) ?? [];
  let decimalSep = '';
  let thousandsSep = '';
  let intPart = body;
  let fracPart = '';
  const firstSep = seps[0];
  const lastSep = seps[seps.length - 1];
  if (firstSep !== undefined && lastSep !== undefined) {
    const lastIdx = body.lastIndexOf(lastSep);
    const after = body.slice(lastIdx + lastSep.length);
    const before = body.slice(0, lastIdx);
    const lastIsDecimal = (lastSep === ',' || lastSep === '.')
      && (after.length !== 3 || (seps.length > 1 && firstSep !== lastSep) || /^0$/.test(before));
    if (lastIsDecimal) {
      decimalSep = lastSep;
      fracPart = after;
      intPart = before;
      thousandsSep = seps.length > 1 ? firstSep : '';
    } else {
      thousandsSep = firstSep;
    }
  }
  const digits = intPart.replace(/[^\d]/gu, '');
  const value = Number(`${digits}${fracPart ? `.${fracPart}` : ''}`);
  if (!Number.isFinite(value)) return null;
  return { sign: m[1] ?? '', value, decimals: fracPart.length, decimalSep, thousandsSep, rest };
}

function formatNumber(n: number, p: ParsedNumber): string {
  const fixed = n.toFixed(p.decimals);
  const [int = '', frac] = fixed.split('.');
  const grouped = p.thousandsSep ? int.replace(/\B(?=(\d{3})+(?!\d))/g, p.thousandsSep) : int;
  return `${p.sign}${grouped}${frac !== undefined ? `${p.decimalSep}${frac}` : ''}${p.rest}`;
}

/**
 * The figure's text while it counts up: the number at `progress` (0..1) of its
 * value, written with the same separators and decimals. At 1 it is exactly
 * the value given; a value that does not start with a digit never changes.
 * Pure: tested.
 */
export function countUpText(value: string, progress: number): string {
  if (progress >= 1) return value;
  const p = parseLeadingNumber(value);
  if (!p) return value;
  return formatNumber(p.value * clamp(progress), p);
}

/** True when the figure starts with a number and so counts up. */
export function countsUp(value: string): boolean {
  return parseLeadingNumber(value) !== null;
}

/**
 * Splits a timeline entry "2024 : something" into its date and its text.
 * The date is the part before the first colon or spaced dash, when short
 * enough to be one; otherwise the whole entry is text. Pure: tested.
 */
export function splitTimelineItem(item: string): { date: string; text: string } {
  const clean = normalizeSpaces(item);
  const m = /^(.{1,24}?)\s*[:\uff1a]\s+(.+)$/su.exec(clean) ?? /^(.{1,24}?)\s+[\u2014\u2013-]\s+(.+)$/su.exec(clean);
  if (m) return { date: (m[1] ?? '').trim(), text: (m[2] ?? '').trim() };
  return { date: '', text: clean };
}

/** One word of the subtitle and its position in the whole take. */
export interface SubtitleWord {
  word: string;
  idx: number;
}

/**
 * Greedy split of subtitle words into lines no wider than `maxWidth`, measured
 * as the joined text. A word wider than a line sits alone on its line.
 * Pure: tested.
 */
export function wrapWords(words: readonly SubtitleWord[], measure: (s: string) => number, maxWidth: number): SubtitleWord[][] {
  const lines: SubtitleWord[][] = [];
  let line: SubtitleWord[] = [];
  for (const w of words) {
    if (line.length > 0 && measure([...line.map((x) => x.word), w.word].join(' ')) > maxWidth) {
      lines.push(line);
      line = [];
    }
    line.push(w);
  }
  if (line.length) lines.push(line);
  return lines;
}

/**
 * Groups the spoken words into chunks for the subtitle dock, each one fitting
 * on `maxLines` lines: a chunk ends when the next word would not fit, after
 * `maxWords`, or at the end of a sentence. A single word wider than the dock
 * gets a chunk of its own (the dock shrinks it). Pure: tested.
 */
export function chunkWords(words: readonly string[], measure: (s: string) => number, maxWidth: number, maxWords = 12, maxLines = 1): SubtitleWord[][] {
  const chunks: SubtitleWord[][] = [];
  let cur: SubtitleWord[] = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i] ?? '';
    const tooWide = cur.length > 0 && wrapWords([...cur, { word, idx: i }], measure, maxWidth).length > maxLines;
    if (cur.length > 0 && (tooWide || cur.length >= maxWords)) {
      chunks.push(cur);
      cur = [];
    }
    cur.push({ word, idx: i });
    if (/[.!?\u2026\u3002\uff01\uff1f]["'\u00bb\u201d)]?$/u.test(word)) {
      chunks.push(cur);
      cur = [];
    }
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

/**
 * The word being spoken at `progress` (0..1) of the take. Words are weighted
 * by their length, since a long word takes longer to say. Pure: tested.
 */
export function activeWordIndex(words: readonly string[], progress: number): number {
  if (words.length === 0) return -1;
  const weights = words.map((w) => Array.from(w).length + 1);
  const total = weights.reduce((a, b) => a + b, 0);
  const target = clamp(progress) * total;
  let acc = 0;
  for (let i = 0; i < words.length; i++) {
    acc += weights[i] ?? 0;
    if (target < acc) return i;
  }
  return words.length - 1;
}

/**
 * The scene whose voice is heard at `t`, for the subtitle dock, with how far
 * through its take the voice is. The dock shows a little before the voice and
 * holds a little after. Null when no voice is heard. Pure: tested.
 */
export function subtitleAt(scenes: readonly NoteFilmScene[], t: number): { scene: NoteFilmScene; progress: number } | null {
  let found: NoteFilmScene | null = null;
  for (const s of scenes) {
    if (!normalizeSpaces(s.say)) continue;
    if (t >= s.voAt - 0.1 && t <= s.voEnd + 0.4 && (!found || s.voAt >= found.voAt)) found = s;
  }
  if (!found) return null;
  const span = Math.max(0.1, found.voEnd - found.voAt);
  return { scene: found, progress: clamp((t - found.voAt) / span) };
}

/** A rectangle. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The rectangle that covers a `W`x`H` frame with an `iw`x`ih` image, centred, aspect kept. Pure: tested. */
export function coverRect(iw: number, ih: number, W: number, H: number): Rect {
  if (!(iw > 0) || !(ih > 0)) return { x: 0, y: 0, w: W, h: H };
  const k = Math.max(W / iw, H / ih);
  const w = iw * k;
  const h = ih * k;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

/**
 * The image rectangle at progress `k` (0..1) of a slow Ken Burns move: a zoom
 * from 1.04 to 1.14 and a pan that never uncovers an edge. `dir` alternates
 * the pan from one image scene to the next. Pure: tested.
 */
export function kenBurnsRect(iw: number, ih: number, W: number, H: number, k: number, dir: 1 | -1): Rect {
  const base = coverRect(iw, ih, W, H);
  const p = clamp(k);
  const zoom = 1.04 + 0.1 * p;
  const w = base.w * zoom;
  const h = base.h * zoom;
  const spareX = (w - W) / 2;
  const spareY = (h - H) / 2;
  const pan = (p * 2 - 1) * 0.7;
  return { x: (W - w) / 2 + dir * spareX * pan, y: (H - h) / 2 - spareY * pan * 0.5, w, h };
}

/** The linked notes drawn (at most `max`, the last slot showing "+N" when there are more). Pure: tested. */
export function visibleLinks(links: readonly string[], max = 8): { shown: string[]; more: number } {
  const clean = links.map(normalizeSpaces).filter(Boolean);
  if (clean.length <= max) return { shown: clean, more: 0 };
  return { shown: clean.slice(0, max - 1), more: clean.length - (max - 1) };
}

/**
 * Points evenly spread on an ellipse, going clockwise, the first at the top
 * (or `offset` steps further, a fraction of the step between two points).
 * Pure: tested.
 */
export function ellipsePoints(n: number, cx: number, cy: number, rx: number, ry: number, offset = 0): Array<{ x: number; y: number }> {
  const step = (Math.PI * 2) / Math.max(1, n);
  return Array.from({ length: n }, (_, i) => {
    const a = -Math.PI / 2 + (i + offset) * step;
    return { x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry };
  });
}

/** True when two rectangles share more than an edge. */
export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * Where the linked notes go around the centre card: on an ellipse when one
 * of a few turns keeps every card clear of the centre card and of each other
 * (by `gap`); otherwise in rows of cards above and below the centre card,
 * spread over the room there (a tall portrait frame with many notes lands
 * here). Each point is the centre of a `nodeW`x`nodeH` card. Pure: tested.
 */
export function linkPositions(n: number, area: Rect, nodeW: number, nodeH: number, center: Rect, gap: number): Array<{ x: number; y: number }> {
  const cx = area.x + area.w / 2;
  const cy = area.y + area.h / 2;
  const rx = Math.max(0, area.w / 2 - nodeW / 2);
  const ry = Math.max(0, area.h / 2 - nodeH / 2);
  const box = (p: { x: number; y: number }, pad = 0): Rect => ({ x: p.x - nodeW / 2 - pad, y: p.y - nodeH / 2 - pad, w: nodeW + pad * 2, h: nodeH + pad * 2 });
  const clear = (pts: Array<{ x: number; y: number }>): boolean => pts.every((p, i) =>
    !rectsOverlap(box(p, gap / 2), center) && pts.every((q, j) => j <= i || !rectsOverlap(box(p, gap / 2), box(q, gap / 2))));
  for (const offset of [0, 0.5, 0.25]) {
    const pts = ellipsePoints(n, cx, cy, rx, ry, offset);
    if (clear(pts)) return pts;
  }
  // Rows: the first half above the centre card, the rest below, rows spread over each side's room.
  const cols = Math.max(1, Math.floor((area.w + gap) / (nodeW + gap)));
  const above = Math.ceil(n / 2);
  const place = (count: number, from: number, to: number): Array<{ x: number; y: number }> => {
    const rows = Math.ceil(count / cols);
    const out: Array<{ x: number; y: number }> = [];
    for (let k = 0; k < count; k++) {
      const row = Math.floor(k / cols);
      const inRow = Math.min(cols, count - row * cols);
      const col = k % cols;
      const x = cx + (col - (inRow - 1) / 2) * (nodeW + gap);
      const y = rows === 1 ? (from + to) / 2 : from + ((to - from) * row) / (rows - 1);
      out.push({ x, y });
    }
    return out;
  };
  const topFrom = area.y + nodeH / 2;
  const topTo = center.y - gap - nodeH / 2;
  const botFrom = center.y + center.h + gap + nodeH / 2;
  const botTo = area.y + area.h - nodeH / 2;
  const top = place(above, Math.min(topFrom, topTo), topTo);
  const bottom = place(n - above, botFrom, Math.max(botFrom, botTo));
  return [...top, ...bottom];
}

/** "03 / 07": the scene's place in the film, numerals only (the feed carries no language). */
export function sceneCounter(position: number, count: number): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${pad(position)} / ${pad(count)}`;
}
