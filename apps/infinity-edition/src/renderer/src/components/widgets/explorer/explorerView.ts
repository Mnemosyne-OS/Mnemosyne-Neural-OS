// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * explorerView.ts — the pure half of the explorer window (doc 174).
 *
 * Media URLs, the formats a tile and the preview print, the month groups of
 * the timeline, the mosaic's flex rule, selection ranges. No
 * React here: a .tsx that exported these next to a component would make Fast
 * Refresh reload the whole board on every save.
 *
 * 🎭 Every format answers `—` for a value nobody measured: a failed stat is
 * not a 0-byte file, an unread date is not 1970.
 *
 * @module components/widgets/explorer/explorerView
 */

export type ExplorerKind = 'image' | 'video' | 'audio' | 'doc' | 'other';
export type FileMemory = 'mem' | 'excluded' | 'none' | 'unread';
export type FolderMemory = 'mem' | 'excluded' | 'none';
export type ExplorerLayout = 'mosaic' | 'grid' | 'list' | 'timeline';
export type ExplorerSize = 's' | 'm' | 'l';
export type ExplorerSort = 'name' | 'date' | 'size' | 'kind';

export interface ExplorerFileRow {
  name: string;
  path: string;
  kind: ExplorerKind;
  size: number | null;
  mtime: number | null;
  memory: FileMemory;
}

/** What a value nobody measured prints as. */
export const UNKNOWN = '—';

/** base64url of the UTF-8 path, the spelling main's `decodeMediaPath` reads. */
export function toBase64Url(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The file itself, by byte ranges (pictures, films and sounds only: main refuses the rest). */
export const mediaUrl = (path: string, key: string): string => `mnemo-media://f/${toBase64Url(path)}?k=${key}`;

/** `v` changes with the file, so a re-saved photo is not served its old thumbnail. */
export const thumbUrl = (path: string, key: string, side: number, mtime: number | null): string =>
  `mnemo-media://t/${toBase64Url(path)}?k=${key}&s=${side}&v=${mtime === null ? 0 : Math.round(mtime)}`;

/** A size in the locale's own units (« 2,4 Mo »), `—` when it was not read. */
export function formatBytes(n: number | null, locale: string): string {
  if (n === null || !Number.isFinite(n) || n < 0) return UNKNOWN;
  const units: Array<[string, number]> = [['gigabyte', 1024 ** 3], ['megabyte', 1024 ** 2], ['kilobyte', 1024]];
  for (const [unit, v] of units) {
    if (n >= v) {
      const x = n / v;
      return new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'short', maximumFractionDigits: x >= 100 ? 0 : 1 }).format(x);
    }
  }
  return new Intl.NumberFormat(locale, { style: 'unit', unit: 'byte', unitDisplay: 'short' }).format(n);
}

/** A clip's length as m:ss or h:mm:ss, `—` when the element has not measured it. */
export function formatDuration(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec) || sec < 0) return UNKNOWN;
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

/** A modification date in the locale's short form, `—` when it was not read. */
export function formatDate(ms: number | null, locale: string): string {
  if (ms === null || !Number.isFinite(ms)) return UNKNOWN;
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(ms));
}

interface MonthGroup {
  /** `YYYY-MM`, or `unknown` for files whose date was not read. */
  key: string;
  year: number | null;
  /** Localized « octobre 2026 »; empty for `unknown` (the window says « date inconnue »). */
  label: string;
  files: ExplorerFileRow[];
}

/** Files by month of modification, newest first; undated files last, in one group. */
export function groupByMonth(files: readonly ExplorerFileRow[], locale: string): MonthGroup[] {
  const map = new Map<string, ExplorerFileRow[]>();
  const unknown: ExplorerFileRow[] = [];
  for (const f of files) {
    if (f.mtime === null) { unknown.push(f); continue; }
    const d = new Date(f.mtime);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const list = map.get(key) ?? [];
    list.push(f);
    map.set(key, list);
  }
  const fmt = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' });
  const groups: MonthGroup[] = [...map.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0))
    .map(([key, list]) => {
      const [y, m] = key.split('-').map(Number) as [number, number];
      return { key, year: y, label: fmt.format(new Date(y, m - 1, 1)), files: [...list].sort((a, b) => (b.mtime ?? 0) - (a.mtime ?? 0)) };
    });
  if (unknown.length) groups.push({ key: 'unknown', year: null, label: '', files: unknown });
  return groups;
}

/** The DOM id of a month group, for the year rail to scroll to. */
export const groupAnchor = (key: string): string => `explorer-month-${key}`;

/** The first month group of each year, in the order of the groups. */
export function firstGroupOfYear(groups: readonly MonthGroup[]): Map<number, string> {
  const out = new Map<number, string>();
  for (const g of groups) if (g.year !== null && !out.has(g.year)) out.set(g.year, g.key);
  return out;
}

/** A tile's shape before its thumbnail says otherwise. */
export function defaultAspect(kind: ExplorerKind): number {
  if (kind === 'video') return 16 / 9;
  if (kind === 'image') return 4 / 3;
  if (kind === 'audio') return 1.5;
  return 0.8;
}

/** Justified rows in CSS: each tile grows by its aspect ratio; a spacer absorbs the last row. */
export function mosaicTileStyle(aspect: number, rowHeight: number): { flexGrow: number; flexBasis: number; height: number } {
  const ar = Number.isFinite(aspect) && aspect > 0 ? Math.min(4, Math.max(0.25, aspect)) : 1;
  return { flexGrow: ar, flexBasis: Math.round(ar * rowHeight), height: rowHeight };
}

export const ROW_HEIGHT: Record<ExplorerSize, number> = { s: 110, m: 170, l: 260 };
export const CELL: Record<ExplorerSize, number> = { s: 104, m: 160, l: 248 };
/** Thumbnail side asked from main, about twice the tile on a dense screen. */
export const THUMB_SIDE: Record<ExplorerSize, number> = { s: 192, m: 256, l: 512 };

/** The ids between the anchor and the clicked one, inclusive, in screen order. */
export function rangeBetween(order: readonly string[], anchor: string | null, id: string): string[] {
  const b = order.indexOf(id);
  const a = anchor ? order.indexOf(anchor) : -1;
  if (a < 0 || b < 0) return [id];
  return order.slice(Math.min(a, b), Math.max(a, b) + 1);
}

/** The window's remembered display choices. localStorage is a convenience: any failure = the defaults. */
export interface ViewPrefs { layout: ExplorerLayout; size: ExplorerSize; sort: ExplorerSort }
const DEFAULT_PREFS: ViewPrefs = { layout: 'mosaic', size: 'm', sort: 'name' };
const PREFS_KEY = 'mnemo:explorer-view';
const LAST_PATH_KEY = 'mnemo:explorer-last-path';

/** The remembered layout, size and sort; any field that does not read is the default. */
export function readViewPrefs(): ViewPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null') as Partial<ViewPrefs> | null;
    const pick = <T extends string>(allowed: readonly T[], v: unknown, fallback: T): T =>
      (allowed as readonly unknown[]).includes(v) ? v as T : fallback;
    return {
      layout: pick(['mosaic', 'grid', 'list', 'timeline'], raw?.layout, DEFAULT_PREFS.layout),
      size: pick(['s', 'm', 'l'], raw?.size, DEFAULT_PREFS.size),
      sort: pick(['name', 'date', 'size', 'kind'], raw?.sort, DEFAULT_PREFS.sort),
    };
  } catch (err) {
    console.warn('[Explorer] view prefs unreadable, defaults used:', err);
    return DEFAULT_PREFS;
  }
}

/** Remembers the display choices (a convenience: a failed write is logged, never shown). */
export function writeViewPrefs(p: ViewPrefs): void {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch (err) { console.warn('[Explorer] view prefs not saved:', err); }
}

/** The folder the window last showed, or null. */
export function readLastPath(): string | null {
  try { return localStorage.getItem(LAST_PATH_KEY); } catch (err) { console.warn('[Explorer] last path unreadable:', err); return null; }
}

/** Remembers (or forgets, with null) the folder the window shows. */
export function writeLastPath(p: string | null): void {
  try {
    if (p) localStorage.setItem(LAST_PATH_KEY, p); else localStorage.removeItem(LAST_PATH_KEY);
  } catch (err) {
    console.warn('[Explorer] last path not saved:', err);
  }
}

/** The error codes main sends that have their own sentence; anything else is shown raw beside « failed ». */
export const KNOWN_ERRORS = [
  'OUTSIDE_PLACES', 'IS_WATCHED_ROOT', 'DRIVE_ROOT', 'HOME_FOLDER', 'SECRET_FOLDER', 'APP_DATA', 'PLACES_UNREADABLE',
  'TARGET_OVERLAP', 'NOT_OPENABLE', 'NOT_EXCLUDED', 'NOT_A_FOLDER', 'NOT_A_FILE', 'NOT_FOUND', 'NOT_A_PLACE',
  'TARGET_NOT_FOUND', 'NO_WORKSPACE_ROOT', 'NAME_TAKEN', 'EMPTY_SLUG', 'LIST_FAILED', 'TIMEOUT', 'NOT_EDITABLE', 'TOO_LARGE', 'NOT_UTF8', 'CHANGED_ON_DISK', 'APP_NOT_OFFERED', 'NOT_A_PDF', 'BAD_PAGE', 'NOT_DRAWN',
] as const;

/**
 * The sentence key for a code main or a timeout sent. A deadline's message
 * (« explorer.list timed out ») is technical English: it becomes TIMEOUT.
 */
export function errorKey(code: string | undefined | null): { key: string; raw: string | null } {
  if (code && /timed out/i.test(code)) return { key: 'explorer.error.TIMEOUT', raw: null };
  if (code && (KNOWN_ERRORS as readonly string[]).includes(code)) return { key: `explorer.error.${code}`, raw: null };
  return { key: 'explorer.error.generic', raw: code ?? '?' };
}

/** The sentence for a code, in one call: the four surfaces of the explorer say errors the same way. */
export function sayError(t: (key: string, params?: Record<string, string | number>) => string, code: string | undefined | null): string {
  const { key, raw } = errorKey(code);
  return raw ? t(key, { error: raw }) : t(key);
}

const slashes = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '');

/**
 * Is `p` the folder or inside it? Windows paths compare without case (the
 * file system does), every other path compares exactly.
 */
export function withinFolder(p: string, folder: string): boolean {
  let a = slashes(p);
  let b = slashes(folder);
  if (/^[a-z]:/i.test(b)) { a = a.toLowerCase(); b = b.toLowerCase(); }
  return a === b || a.startsWith(`${b}/`);
}

/** Where the window opens: the last folder if one was kept, else the first watched folder, else the first declared place that exists. */
export function initialPath(
  places: { watched: Array<{ path: string }>; declared: Array<{ path: string; exists: boolean }> },
  last: string | null,
): string | null {
  return last ?? places.watched[0]?.path ?? places.declared.find(d => d.exists)?.path ?? null;
}

/** The files the lightbox steps through, in screen order: what can be looked at. A sound goes to the music bar (§14). */
export const isViewable = (f: ExplorerFileRow): boolean => f.kind === 'image' || f.kind === 'video';

/** The screen order of the files: the timeline regroups by month, every other layout keeps main's order. */
export function screenOrder(files: readonly ExplorerFileRow[], layout: ExplorerLayout, locale: string): ExplorerFileRow[] {
  return layout === 'timeline' ? groupByMonth(files, locale).flatMap(g => g.files) : [...files];
}

/** The year rail's stop rule: the year is on screen, or it cannot come any more (dates arrive newest first). */
export function yearSeek(files: readonly ExplorerFileRow[], year: number, total: number): 'found' | 'gone' | 'more' {
  let older = false;
  for (const f of files) {
    if (f.mtime === null) continue;
    const y = new Date(f.mtime).getFullYear();
    if (y === year) return 'found';
    if (y < year) older = true;
  }
  if (older || files.length >= total) return 'gone';
  return 'more';
}

/**
 * What the « Montre-moi » strip shows (ExplorerSeen). `name-only` is a folder
 * outside memory, where only the name can be searched; `error` keeps main's
 * code so the strip says which refusal it met.
 */
export type SeenState =
  | { state: 'idle' }
  | { state: 'name-only' }
  | { state: 'loading' }
  | { state: 'error'; code: string }
  | { state: 'transient'; reason: 'warming' | 'indexing' }
  | { state: 'absent'; reason: 'disabled' | 'not-installed' | 'no-vault' | 'unavailable' }
  | { state: 'searched'; items: Array<{ path: string; name: string; thumb: string | null }>; elsewhere: number };

type SearchData = NonNullable<Awaited<ReturnType<Window['mnemo']['theia']['explorerSearch']>>['data']>;

/**
 * main's answer as the strip draws it. `keep` narrows the results to a folder;
 * what it drops is COUNTED (`elsewhere`), never silently gone. Results keep
 * main's rank order, which is not a score (doc 174 §8.2).
 */
export function seenFromSearch(
  d: SearchData,
  keep: (path: string) => boolean,
  thumbFor: (path: string) => string | null,
): { seen: SeenState; paths: string[] } {
  if (d.state === 'transient') return { seen: { state: 'transient', reason: d.reason }, paths: [] };
  if (d.state === 'absent') return { seen: { state: 'absent', reason: d.reason }, paths: [] };
  const withPath = d.results.filter((r): r is typeof r & { filePath: string } => !!r.filePath);
  const here = withPath.filter(r => keep(r.filePath));
  const items = here.map(r => ({ path: r.filePath, name: r.fileName, thumb: r.thumbDataUrl ?? thumbFor(r.filePath) }));
  return { seen: { state: 'searched', items, elsewhere: d.results.length - here.length }, paths: items.map(i => i.path) };
}
