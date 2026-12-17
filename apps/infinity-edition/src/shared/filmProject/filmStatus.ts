// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * filmProject/filmStatus.ts — where a film stands, piece by piece (doc 200).
 *
 * A film folder is the one `tools/avatar-film` reads: `script.<lang>.json`,
 * `film.json`, `voice/<lang>/trim/*.wav`, `props/`, `out/`. This module reads
 * it and says, for each piece, one of five states, with the checks behind it.
 *
 *  - Pure: the disk comes in through `FilmFs`, no Electron import, so the
 *    `avatar-film status` command can bundle this same file (doc 200 §7).
 *  - A check that did not run is `ok: null` (unchecked), never false and never
 *    true: Whisper needs the GPU and is never started from here.
 *  - `approved` only ever comes from a person (a review, lot 2), never from a check.
 *  - A cost that is not known is `null`, never 0.
 *
 * @module filmProject/filmStatus
 */
import type { Review } from '../types/review/reviewStore';
import { parseScenario, type ScenarioRead } from './scenario';

export type PieceState = 'missing' | 'draft' | 'verified' | 'fault' | 'approved';
/** `none`: the film plans no such piece (no inlaid video, say): nothing is missing. */
export type PieceView = PieceState | 'none';
export type PieceKind = 'script' | 'voice' | 'montage' | 'soundtrack' | 'images' | 'inlays' | 'render' | 'reviews';
export type Stage = 'script' | 'voice' | 'montage' | 'render' | 'review' | 'approved' | 'published';

/**
 * One line of the board's list: the registered film, whether its folder is
 * there, its stage and how many pieces are at fault. Lives here, not beside its
 * handler: the renderer and the preload import it, and a type taken from an IPC
 * handler drags the whole main graph into the renderer's typecheck.
 */
export interface FilmProjectRow {
  id: string;
  dir: string;
  title: string;
  addedAt: number;
  /** `YYYY-MM-DD`, the planned publication day (doc 282 §12.2). */
  publishAt?: string;
  present: boolean;
  stage: Stage | null;
  faults: number;
}

/** One check: `ok` null = not run. `code` is an i18n key under `films.check`. */
export interface Check {
  code: string;
  ok: boolean | null;
  params?: Record<string, string | number>;
}

export interface Piece {
  kind: PieceKind;
  state: PieceView;
  checks: Check[];
}

export interface LineRow {
  id: string;
  text: string;
  /** What the voice was asked to say, when it differs from the text. */
  say?: string;
  at: number | null;
  end: number | null;
  take: string | null;
  takeSeconds: number | null;
  /** The take's mtime: what Whisper heard counts only for the take it heard. */
  takeMtime: number | null;
  /** What Whisper heard of the current take, and how much of the expected words it found (0..1). */
  heard?: { text: string; match: number };
}

export interface ImageRow {
  /** Absolute path; `rel` as film.json names it. */
  path: string;
  rel: string;
  label?: string;
  at: number | null;
  end: number | null;
  exists: boolean;
  /** The file's mtime, so a regenerated picture gets a new thumbnail URL; null when absent. */
  mtime: number | null;
  /** `own` / `licensed`: what the person said in `project.json`; `generated`: found in `generations`. */
  source: 'generated' | 'own' | 'licensed' | 'unknown';
  /** The person's note on where it comes from (`project.json`). */
  note?: string;
  /** The file in `generations` it is the same as. */
  generation?: string;
  model?: string;
  usd: number | null;
}

export interface FilmCost {
  /** Sum of what is known, null when nothing is known. */
  knownUsd: number | null;
  /** Kept pieces whose cost is not known. */
  unknown: number;
  /** The voice engine, and whether it runs on this machine (no credits). */
  voiceEngine: string | null;
  voiceLocal: boolean | null;
}

export interface FilmStatus {
  dir: string;
  title: string;
  lang: string | null;
  stage: Stage;
  total: number | null;
  pieces: Piece[];
  lines: LineRow[];
  images: ImageRow[];
  /** Stills already made (`out/probe-*.png`, contact sheets), newest first. */
  stills: { path: string; mtime: number }[];
  soundtrack: { path: string; seconds: number | null } | null;
  renders: { path: string; mtime: number }[];
  /** The reviews opened with this film's `project` (doc 200 §9), oldest first. */
  reviews: FilmReview[];
  cost: FilmCost;
  /** `scenario.json`, when the folder has one (doc 200 §14); absent otherwise. */
  scenario?: ScenarioRead;
}

/** A review of the review door (doc 196), reduced to what the board shows. */
export interface FilmReview {
  id: string;
  title: string;
  state: 'waiting' | 'approved' | 'changes' | 'rejected';
  version: number;
  createdAt: number;
  answers: { at: number; from: string; verdict: string | null; text?: string; notes: number }[];
  /** How far publishing went (doc 196 §7): `queued` = in Buffer, `hosted` = on Cloudinary only. */
  published: 'hosted' | 'queued' | null;
}

/** A review as the board shows it. */
export function toFilmReview(r: Review): FilmReview {
  const step = r.publish?.step;
  return {
    id: r.id,
    title: r.title,
    state: r.state,
    version: r.version,
    createdAt: r.createdAt,
    answers: r.answers.map((a) => ({ at: a.at, from: a.from, verdict: a.verdict, ...(a.text ? { text: a.text } : {}), notes: a.notes?.length ?? 0 })),
    published: step === 'queued' ? 'queued' : step === 'hosted' ? 'hosted' : null,
  };
}

/** The reviews of one film, by their `project` field: never guessed from a path. */
export function reviewsOf(id: string, all: Review[]): FilmReview[] {
  return all.filter((r) => r.project === id).map(toFilmReview);
}

/** What Whisper heard of one take (lot 4), kept with the take's mtime. */
export interface HeardTake {
  mtime: number;
  text: string;
  at: number;
}

/** Origins the person stated for pictures, in the film's own `project.json`. */
export interface StatedSource {
  source: 'own' | 'licensed';
  note?: string;
}

/** The disk, as this module needs it. Every method may throw; the caller's deps do the I/O. */
export interface FilmFs {
  exists(p: string): boolean;
  readText(p: string): string;
  /** The first `n` bytes of a file. */
  readHead(p: string, n: number): Uint8Array;
  size(p: string): number;
  mtime(p: string): number;
  /** File names in `dir`, [] when it does not exist. */
  list(dir: string): string[];
  sha1(p: string): string;
}

/** One journal entry, reduced to what matching an image needs. */
export interface CallRecord {
  ts: number;
  ms: number;
  model: string;
  /** What it cost: the gate's debit when there is one, else the local estimate, else null. */
  usd: number | null;
}

export interface FilmStatusDeps {
  fs: FilmFs;
  /** Where `os_image_generate` writes (`~/.mnemosyne/generations`). */
  generationsDir?: string;
  calls?: () => CallRecord[];
  /** The reviews opened for this film (the caller filters them by project). */
  reviews?: FilmReview[];
  /** What Whisper heard, by line id, when the person ran the check. */
  heard?: Record<string, HeardTake>;
}

/** A take is said right when Whisper finds this share of the expected words, in order. */
export const MATCH_THRESHOLD = 0.85;

/** Lowercase words without accents or punctuation: what is compared of a line. */
export function wordsOf(s: string): string[] {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
}

/** The share of the expected words found in the heard ones, in order (longest common subsequence). */
export function wordMatch(expected: string, heard: string): number {
  const a = wordsOf(expected);
  const b = wordsOf(heard);
  if (!a.length) return b.length ? 0 : 1;
  let prev = new Array<number>(b.length + 1).fill(0);
  for (const w of a) {
    const cur = new Array<number>(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j++) cur[j] = w === b[j - 1] ? prev[j - 1]! + 1 : Math.max(prev[j]!, cur[j - 1]!);
    prev = cur;
  }
  return prev[b.length]! / a.length;
}

/** `project.json` → the origins the person stated, by the picture's path as film.json names it. */
export function readStatedSources(fs: FilmFs, root: string): Record<string, StatedSource> {
  const read = readJson(fs, join(root, 'project.json'));
  if (!read?.ok) return {};
  const raw = read.value.sources;
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, StatedSource> = {};
  for (const [rel, v] of Object.entries(raw as Record<string, unknown>)) {
    const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
    if (o.source !== 'own' && o.source !== 'licensed') continue;
    const note = str(o.note);
    out[rel] = { source: o.source, ...(note ? { note } : {}) };
  }
  return out;
}

/** Voice engines that run on this machine: a take costs no credit. */
const LOCAL_VOICE_ENGINES = new Set(['qwen3', 'qwentts', 'kokoro', 'piper']);
/** The placeholder `timeline` leaves until a clone is chosen. */
const VOICE_PLACEHOLDER = /^TO_CHOOSE/i;
/** A take may run this much past its window (seconds). */
const TAKE_SLACK = 0.1;
/** The soundtrack may differ from `total` by this much (seconds). */
const SOUND_SLACK = 0.05;
/** A journal entry starts within this of a generation's file name time (ms). */
const CALL_MATCH_MS = 2000;
const IMAGE_EXT = /\.(png|jpe?g|webp)$/i;

const join = (...parts: string[]) => parts.join('/').replace(/[\\/]+/g, '/');
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);

function readJson(fs: FilmFs, p: string): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } | null {
  if (!fs.exists(p)) return null;
  try {
    const v = JSON.parse(fs.readText(p));
    return v && typeof v === 'object' && !Array.isArray(v) ? { ok: true, value: v as Record<string, unknown> } : { ok: false, error: 'NOT_AN_OBJECT' };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Seconds of audio in a WAV file, read from its header: the `fmt ` byte rate
 * and the size of the `data` chunk. Null for anything else (no ffprobe here).
 */
export function wavSeconds(head: Uint8Array, fileSize: number): number | null {
  if (head.length < 12) return null;
  const dv = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const tag = (o: number) => String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let byteRate = 0;
  let o = 12;
  while (o + 8 <= head.length) {
    const id = tag(o);
    const size = dv.getUint32(o + 4, true);
    if (id === 'fmt ' && o + 16 <= head.length) byteRate = dv.getUint32(o + 8 + 8, true);
    if (id === 'data') {
      if (!byteRate) return null;
      // A streamed WAV may leave its size at 0 or past the end: trust the file.
      const bytes = size > 0 && o + 8 + size <= fileSize ? size : fileSize - (o + 8);
      return bytes > 0 ? bytes / byteRate : null;
    }
    o += 8 + size + (size % 2);
  }
  return null;
}

function wavOf(fs: FilmFs, p: string): number | null {
  try {
    return wavSeconds(fs.readHead(p, 4096), fs.size(p));
  } catch (err) {
    console.warn(`[filmStatus] unreadable WAV ${p}: ${err instanceof Error ? err.message : err}`);
    return null;
  }
}

/** The state a list of checks gives, once the piece exists. */
function stateOf(checks: Check[]): PieceState {
  if (checks.some((c) => c.ok === false)) return 'fault';
  const ran = checks.filter((c) => c.ok !== null);
  return ran.length > 0 && ran.length === checks.length ? 'verified' : 'draft';
}

/**
 * Which file in `generations` an image is, by size first and then sha1 (only
 * same-size files are ever hashed), and what its call cost in the journal.
 */
export function matchGenerations(
  images: { path: string; exists: boolean }[],
  deps: FilmStatusDeps,
): Map<string, { generation: string; model?: string; usd: number | null }> {
  const out = new Map<string, { generation: string; model?: string; usd: number | null }>();
  const dir = deps.generationsDir;
  if (!dir || images.every((i) => !i.exists)) return out;
  const { fs } = deps;
  const bySize = new Map<number, string[]>();
  for (const name of fs.list(dir)) {
    if (!IMAGE_EXT.test(name)) continue;
    try {
      const s = fs.size(join(dir, name));
      bySize.set(s, [...(bySize.get(s) ?? []), name]);
    } catch (err) {
      console.warn(`[filmStatus] skipped ${name}: ${err instanceof Error ? err.message : err}`);
    }
  }
  const calls = deps.calls?.() ?? [];
  for (const img of images) {
    if (!img.exists) continue;
    try {
      const candidates = bySize.get(fs.size(img.path));
      if (!candidates) continue;
      const hash = fs.sha1(img.path);
      const name = candidates.find((n) => fs.sha1(join(dir, n)) === hash);
      if (!name) continue;
      const born = Number(/^gen-(\d+)-/.exec(name)?.[1]);
      let best: CallRecord | undefined;
      if (Number.isFinite(born)) {
        for (const c of calls) {
          const d = Math.abs(c.ts - c.ms - born);
          if (d <= CALL_MATCH_MS && /image/i.test(c.model) && (!best || d < Math.abs(best.ts - best.ms - born))) best = c;
        }
      }
      out.set(img.path, { generation: name, model: best?.model, usd: best ? best.usd : null });
    } catch (err) {
      console.warn(`[filmStatus] could not match ${img.path}: ${err instanceof Error ? err.message : err}`);
    }
  }
  return out;
}

/** The first `script.<lang>.json` in the folder, the film's own language first. */
function findScript(fs: FilmFs, dir: string, lang: string | null): { file: string; lang: string } | null {
  if (lang && fs.exists(join(dir, `script.${lang}.json`))) return { file: join(dir, `script.${lang}.json`), lang };
  const name = fs.list(dir).filter((n) => /^script\.[a-z]{2}(-[a-z]+)?\.json$/i.test(n)).sort()[0];
  return name ? { file: join(dir, name), lang: name.split('.')[1] ?? '' } : null;
}

/** Everything the board shows about one film folder. */
export function filmStatus(dir: string, deps: FilmStatusDeps): FilmStatus {
  const { fs } = deps;
  const root = join(dir);
  const filmRead = readJson(fs, join(root, 'film.json'));
  const film = filmRead?.ok ? filmRead.value : null;
  const scriptAt = findScript(fs, root, str(film?.lang) ?? null);
  const scriptRead = scriptAt ? readJson(fs, scriptAt.file) : null;
  const script = scriptRead?.ok ? scriptRead.value : null;
  const lang = scriptAt?.lang ?? str(film?.lang) ?? null;
  const scenario = scenarioOf(fs, root);

  const scriptLines = records(script?.lines);
  const voiceSpec = (script?.voice && typeof script.voice === 'object' ? script.voice : {}) as Record<string, unknown>;
  const filmLines = records(film?.lines);
  const filmById = new Map(filmLines.map((l) => [str(l.id) ?? '', l]));
  const lines = lineRows(fs, root, lang, scriptLines.length ? scriptLines : filmLines, filmById, deps.heard);
  const total = num(film?.total);
  const soundPath = join(root, 'out', 'audio.wav');
  const soundtrack = fs.exists(soundPath) ? { path: soundPath, seconds: wavOf(fs, soundPath) } : null;
  const overlays = records(film?.overlays);
  const images = imageRows(fs, root, overlays, deps);
  const outDir = join(root, 'out');
  const outNames = fs.list(outDir);
  const renders = outNames.filter((n) => /\.mp4$/i.test(n)).map((n) => ({ path: join(outDir, n), mtime: fs.mtime(join(outDir, n)) })).sort((a, b) => b.mtime - a.mtime);
  // Reviews are linked by their `project` field (doc 200 §9).
  const reviews = [...(deps.reviews ?? [])].sort((a, b) => a.createdAt - b.createdAt);

  // One piece per step of the film, in the board's order.
  const pieces: Piece[] = [
    scriptPiece(scriptRead, scriptLines, voiceSpec, lang),
    voicePiece(lines),
    montagePiece(filmRead, scriptLines, filmById),
    soundtrackPiece(soundtrack, lines, total),
    imagesPiece(images),
    inlaysPiece(fs, root, overlays),
    renderPiece(renders, () => (filmRead ? fs.mtime(join(root, 'film.json')) : null), deps.reviews ?? []),
    reviewsPiece(reviews),
  ];

  const stills = outNames
    .filter((n) => /^(probe-.*|.*sheet.*)\.(png|jpe?g)$/i.test(n))
    .map((n) => ({ path: join(outDir, n), mtime: fs.mtime(join(outDir, n)) }))
    .sort((a, b) => b.mtime - a.mtime);

  return {
    dir: root,
    title: str(script?.title) ?? str(film?.title) ?? (scenario?.ok ? scenario.scenario.title : undefined) ?? root.split(/[\\/]/).filter(Boolean).slice(-2, -1)[0] ?? root,
    lang,
    stage: stageOf(pieces, reviews.some((r) => r.published === 'queued')),
    total,
    pieces,
    lines,
    images,
    stills,
    soundtrack,
    renders,
    reviews,
    cost: costOf(images, str(voiceSpec.engine) ?? null),
    ...(scenario ? { scenario } : {}),
  };
}

/** A list of objects from a JSON field, or none. */
const records = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);

/** `scenario.json` read (doc 200 §14), or null when the folder has none. */
function scenarioOf(fs: FilmFs, root: string): ScenarioRead | null {
  const read = readJson(fs, join(root, 'scenario.json'));
  if (!read) return null;
  return read.ok ? parseScenario(read.value) : { ok: false, error: read.error };
}

/** The script piece: its lines, their ids, and a voice actually chosen. */
function scriptPiece(
  scriptRead: ReturnType<typeof readJson>, scriptLines: Record<string, unknown>[], voiceSpec: Record<string, unknown>, lang: string | null,
): Piece {
  if (!scriptRead) return { kind: 'script', state: 'missing', checks: [] };
  if (!scriptRead.ok) return { kind: 'script', state: 'fault', checks: [{ code: 'unreadable', ok: false, params: { file: `script.${lang}.json`, error: scriptRead.error } }] };
  const ids = scriptLines.map((l) => str(l.id) ?? '');
  const empty = scriptLines.filter((l) => !str(l.text)).length;
  const dup = ids.length - new Set(ids).size;
  const clone = str(voiceSpec.clone);
  const checks: Check[] = [
    { code: 'scriptLines', ok: scriptLines.length > 0 && empty === 0, params: { count: scriptLines.length, empty } },
    { code: 'scriptIds', ok: dup === 0 && !ids.includes(''), params: { dup } },
    { code: 'voiceNamed', ok: !!clone && !VOICE_PLACEHOLDER.test(clone), params: { clone: clone ?? '' } },
  ];
  if (str(scriptRead.value.loop)) checks.push({ code: 'loop', ok: null });
  return { kind: 'script', state: stateOf(checks), checks };
}

/** Each line, where film.json places it, and its take in `voice/<lang>/trim` with what Whisper heard of it. */
function lineRows(
  fs: FilmFs, root: string, lang: string | null, source: Record<string, unknown>[], filmById: Map<string, Record<string, unknown>>,
  heardById: FilmStatusDeps['heard'],
): LineRow[] {
  const takeDir = lang ? join(root, 'voice', lang, 'trim') : null;
  return source.map((l) => {
    const id = str(l.id) ?? '';
    const placed = filmById.get(id);
    const take = takeDir && fs.exists(join(takeDir, `${id}.wav`)) ? join(takeDir, `${id}.wav`) : null;
    const say = str(l.say);
    const text = str(l.text) ?? '';
    const takeMtime = take ? fs.mtime(take) : null;
    const h = heardById?.[id];
    // What was heard of an older take says nothing about this one.
    const heard = h && takeMtime !== null && h.mtime === takeMtime ? { text: h.text, match: wordMatch(say ?? text, h.text) } : undefined;
    return {
      id,
      text,
      ...(say && say !== l.text ? { say } : {}),
      at: num(placed?.at),
      end: num(placed?.end),
      take,
      takeSeconds: take ? wavOf(fs, take) : null,
      takeMtime,
      ...(heard ? { heard } : {}),
    };
  });
}

/** The voice piece: every line has a take, each fits its window, and how it was heard. */
function voicePiece(lines: LineRow[]): Piece {
  if (!lines.length || lines.every((l) => !l.take)) return { kind: 'voice', state: 'missing', checks: [] };
  const missing = lines.filter((l) => !l.take).map((l) => l.id);
  const overflow = lines.filter((l) => l.takeSeconds !== null && l.at !== null && l.end !== null && l.takeSeconds > l.end - l.at + TAKE_SLACK).map((l) => l.id);
  const checks: Check[] = [
    { code: 'takesAll', ok: missing.length === 0, params: { count: lines.length - missing.length, total: lines.length, missing: missing.join(', ') } },
    { code: 'takesFit', ok: lines.some((l) => l.takeSeconds !== null && l.at !== null) ? overflow.length === 0 : null, params: { ids: overflow.join(', ') } },
    // Whisper runs on the GPU: only when the person asks (doc 200 §4, lot 4).
    pronunciationCheck(lines),
  ];
  return { kind: 'voice', state: stateOf(checks), checks };
}

/** The montage piece (film.json): every script line placed with the same text, and shots. */
function montagePiece(filmRead: ReturnType<typeof readJson>, scriptLines: Record<string, unknown>[], filmById: Map<string, Record<string, unknown>>): Piece {
  if (!filmRead) return { kind: 'montage', state: 'missing', checks: [] };
  if (!filmRead.ok) return { kind: 'montage', state: 'fault', checks: [{ code: 'unreadable', ok: false, params: { file: 'film.json', error: filmRead.error } }] };
  const checks: Check[] = [];
  if (scriptLines.length) {
    const absent = scriptLines.map((l) => str(l.id) ?? '').filter((id) => !filmById.has(id));
    const differ = scriptLines.filter((l) => filmById.has(str(l.id) ?? '') && str(filmById.get(str(l.id) ?? '')!.text) !== str(l.text)).map((l) => str(l.id));
    checks.push({ code: 'linesPlaced', ok: absent.length === 0, params: { ids: absent.join(', ') } });
    checks.push({ code: 'linesSameText', ok: differ.length === 0, params: { ids: differ.join(', ') } });
  }
  const shots = filmRead.value.shots;
  checks.push({ code: 'shots', ok: Array.isArray(shots) && (shots as unknown[]).length > 0 });
  return { kind: 'montage', state: stateOf(checks), checks };
}

/** The soundtrack piece (`out/audio.wav`): as long as the film, and past its last line. */
function soundtrackPiece(soundtrack: { path: string; seconds: number | null } | null, lines: LineRow[], total: number | null): Piece {
  if (!soundtrack) return { kind: 'soundtrack', state: 'missing', checks: [] };
  const lastEnd = lines.reduce<number | null>((m, l) => (l.end !== null && (m === null || l.end > m) ? l.end : m), null);
  const s = soundtrack.seconds;
  const checks: Check[] = [
    { code: 'soundLength', ok: s === null || total === null ? null : Math.abs(s - total) <= SOUND_SLACK, params: { seconds: s ?? '', total: total ?? '' } },
    { code: 'soundCovers', ok: s === null || lastEnd === null ? null : s + SOUND_SLACK >= lastEnd, params: { end: lastEnd ?? '' } },
  ];
  return { kind: 'soundtrack', state: stateOf(checks), checks };
}

/** The pictures the overlays name, with where each comes from: generated (and its cost), stated by the person, or unknown. */
function imageRows(fs: FilmFs, root: string, overlays: Record<string, unknown>[], deps: FilmStatusDeps): ImageRow[] {
  const rows = overlays.filter((o) => str(o.image)).map((o) => {
    const rel = str(o.image)!;
    const path = join(root, rel);
    const exists = fs.exists(path);
    return { rel, path, label: str(o.label), at: num(o.at), end: num(o.end), exists, mtime: exists ? fs.mtime(path) : null };
  });
  const origins = matchGenerations(rows, deps);
  const stated = readStatedSources(fs, root);
  return rows.map((r) => {
    const g = origins.get(r.path);
    if (g) return { ...r, source: 'generated', generation: g.generation, ...(g.model ? { model: g.model } : {}), usd: g.usd };
    const said = stated[r.rel];
    // A picture of the person's own, or under licence, has no cost known here: null, never 0.
    return { ...r, source: said?.source ?? 'unknown', ...(said?.note ? { note: said.note } : {}), usd: null };
  });
}

/** The images piece: `none` when no overlay names a picture, `missing` when none of them exists. */
function imagesPiece(images: ImageRow[]): Piece {
  if (!images.length) return { kind: 'images', state: 'none', checks: [] };
  const absent = images.filter((i) => !i.exists).map((i) => i.rel);
  const unknown = images.filter((i) => i.exists && i.source === 'unknown').map((i) => i.rel);
  const checks: Check[] = [
    { code: 'imagesExist', ok: absent.length === 0, params: { count: images.length - absent.length, total: images.length, missing: absent.join(', ') } },
    { code: 'imagesOrigin', ok: unknown.length === 0, params: { files: unknown.join(', ') } },
  ];
  return { kind: 'images', state: absent.length === images.length ? 'missing' : stateOf(checks), checks };
}

/** The inlaid videos piece: `none` when no overlay names a video. */
function inlaysPiece(fs: FilmFs, root: string, overlays: Record<string, unknown>[]): Piece {
  const inlays = overlays.filter((o) => str(o.video)).map((o) => str(o.video)!);
  if (!inlays.length) return { kind: 'inlays', state: 'none', checks: [] };
  const absent = inlays.filter((v) => !fs.exists(join(root, v)));
  const checks: Check[] = [{ code: 'inlaysExist', ok: absent.length === 0, params: { count: inlays.length - absent.length, total: inlays.length, missing: absent.join(', ') } }];
  return { kind: 'inlays', state: absent.length === inlays.length ? 'missing' : stateOf(checks), checks };
}

/**
 * The render piece: the newest render is newer than film.json. Approved only by
 * a person, never over a render the edit has moved past, and never over a render
 * made after the approved review was opened: nobody saw it.
 */
function renderPiece(renders: { path: string; mtime: number }[], filmTimeOf: () => number | null, reviews: FilmReview[]): Piece {
  if (!renders.length) return { kind: 'render', state: 'missing', checks: [] };
  const filmTime = filmTimeOf();
  const newest = renders[0]!.mtime;
  const checks: Check[] = [{ code: 'renderFresh', ok: filmTime === null ? null : newest >= filmTime }];
  const state = stateOf(checks);
  const approved = reviews.some((r) => r.state === 'approved' && r.createdAt >= newest);
  return { kind: 'render', state: approved && state !== 'fault' ? 'approved' : state, checks };
}

/** What the kept pictures cost as far as it is known, and whether the voice runs on this machine. */
function costOf(images: ImageRow[], voiceEngine: string | null): FilmCost {
  const kept = images.filter((i) => i.exists);
  const known = kept.filter((i) => i.usd !== null);
  return {
    knownUsd: known.length ? known.reduce((s, i) => s + (i.usd ?? 0), 0) : null,
    unknown: kept.length - known.length,
    voiceEngine,
    voiceLocal: voiceEngine ? LOCAL_VOICE_ENGINES.has(voiceEngine.toLowerCase()) : null,
  };
}

/** The pronunciation check: unchecked until every take was heard, at fault as soon as one is heard wrong. */
function pronunciationCheck(lines: LineRow[]): Check {
  const takes = lines.filter((l) => l.take);
  const heard = takes.filter((l) => l.heard);
  const low = heard.filter((l) => l.heard!.match < MATCH_THRESHOLD).map((l) => l.id);
  const params = { checked: heard.length, total: takes.length, ids: low.join(', ') };
  if (low.length) return { code: 'pronunciation', ok: false, params };
  if (heard.length && heard.length === takes.length) return { code: 'pronunciation', ok: true, params };
  return { code: 'pronunciation', ok: null, params };
}

/** The reviews piece: its state is the newest review's, read from the person's answers. */
function reviewsPiece(reviews: FilmReview[]): Piece {
  const last = reviews[reviews.length - 1];
  if (!last) return { kind: 'reviews', state: 'missing', checks: [] };
  const notes = last.answers.reduce((n, a) => n + a.notes, 0);
  const check: Check = last.state === 'waiting'
    ? { code: 'reviewWaiting', ok: null, params: { version: last.version, answers: last.answers.length } }
    : last.state === 'approved'
      ? { code: 'reviewApproved', ok: true, params: { version: last.version } }
      : { code: last.state === 'changes' ? 'reviewChanges' : 'reviewRejected', ok: false, params: { version: last.version, notes } };
  const state: PieceState = last.state === 'approved' ? 'approved' : last.state === 'waiting' ? 'draft' : 'fault';
  return { kind: 'reviews', state, checks: [check, { code: 'reviewCount', ok: true, params: { count: reviews.length } }] };
}

/** The step the film is at: the first piece that does not exist yet. Faults are shown apart. */
export function stageOf(pieces: Piece[], published = false): Stage {
  const st = (k: PieceKind) => pieces.find((p) => p.kind === k)?.state ?? 'missing';
  if (st('script') === 'missing') return 'script';
  if (st('voice') === 'missing') return 'voice';
  if (st('montage') === 'missing' || st('soundtrack') === 'missing') return 'montage';
  if (st('render') === 'missing') return 'render';
  if (published) return 'published';
  if (st('render') === 'approved') return 'approved';
  return 'review';
}
