// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * reviewPanelModel — the review window's shared pieces, as pure functions
 * (doc 196 §5; the films themselves are `reviewFilms.ts`, doc 244).
 *
 *  - A review's versions: the chain of `parentId` back to v1.
 *  - The language a file name or a title says (doc 196 §22).
 *  - Times as the person reads them on a video (0:08, 1:05), frames, bounds.
 *
 * @module widgets/review/reviewPanelModel
 */

/** The slice of a stored review the panel reads (main's `Review`). */
export interface PanelReview {
  id: string;
  file: string;
  title: string;
  question?: string;
  askedBy: { appId: string; label: string };
  createdAt: number;
  state: 'waiting' | 'approved' | 'changes' | 'rejected';
  version: number;
  parentId?: string;
  /** The video's frame rate, when the agent gave it. */
  fps?: number;
  telegramError?: string;
  /** An agent is waiting on this review right now (live, from main). */
  listening?: boolean;
  /** The harness session that opened it and its tree: the wake button needs both. */
  agent?: { session: string; tree?: string };
  /** When the held packet of frame notes wakes the agent (live, from main). */
  wakeAt?: number;
  /** The person holds the packet (live, from main). */
  wakeHeld?: true;
  /** Marked as a favourite (kept by main on the film's first version). */
  favourite?: true;
  /** Pinned on top of the list since this moment (kept by main on the film's first version). */
  pinnedAt?: number;
  /** The category the film is sorted into (kept by main on its first version, doc 196 §19). */
  category?: string;
  /** The film project the agent named (doc 200 §9): the film's collection until a category is chosen (doc 244 §6). */
  project?: string;
  /** Smaller copies of this version's file made by the encoding queue (doc 196 §20). */
  copies?: PanelCopy[];
  /** The file's size now (live, from main). */
  fileBytes?: number;
  /** The file is gone from the disk (live, from main). */
  missing?: true;
  /**
   * The subfolder between the send folder and the file, when the file is not
   * directly inside it (live, from main): a series of pictures (doc 244 §4).
   */
  folder?: string;
  /** The language: on the root when the person corrected it, on a version when the agent gave it (doc 244 §4). */
  lang?: string;
  /** The film key: on the root when the person joined two films, on a version when the agent gave it. */
  film?: string;
  /** The picture's shape, when the agent gave it. */
  format?: 'landscape' | 'portrait' | 'square';
  /** The review this picture was sent as a thumbnail for (doc 244 §9). */
  thumbnailOf?: string;
  /** The platforms the person picked for this video (on its root, doc 244 §8). */
  platforms?: string[];
  /** Put aside since this moment (on the root of each video, doc 244 §5). */
  asideAt?: number;
  /** The video's thumbnail (on its root, doc 244 §9). */
  thumb?: PanelThumb;
  /** The text of its posts, as the person wrote it (on its root, doc 244 §7). */
  caption?: string;
  /** The public title, on the root (doc 244 §16.4). */
  postTitle?: string;
  /** The thumbnails it replaced, newest first (on its root, doc 244 §9). */
  thumbs?: PanelThumb[];
  answers: {
    at: number; from: 'telegram' | 'desktop'; verdict: 'approve' | 'changes' | 'reject' | null;
    text?: string; audioPath?: string; transcript?: 'NO_MODEL' | 'FAILED'; atSecond?: number;
    notes?: FrameNote[]; fps?: number;
  }[];
  publish?:
    | { step: 'hosted'; url: string; publicId: string; at: number }
    | { step: 'queued'; url: string; publicId: string; posts: { channelId: string; postId: string }[]; at: number }
    | { step: 'failed'; stage: 'host' | 'queue'; error: string; at: number; url?: string };
}

/** A smaller copy of a review's file (main's `EncodedCopy`). */
export interface PanelCopy {
  file: string;
  bytes: number;
  targetMB: number;
  height?: number;
  encoder: string;
  at: number;
  jobId: string;
}

/** A video's thumbnail as main keeps it (main's `ReviewThumb`, doc 244 §9). */
export interface PanelThumb {
  file: string;
  at: number;
  source: 'frame' | 'generated' | 'agent' | 'template';
  width: number;
  height: number;
  /** The model that drew a generated one. */
  model?: string;
  /** The sentence it was drawn from. */
  prompt?: string;
  /** The brand kit that rode with it, by name. */
  kit?: string;
}

/** A category the person sorts films into (main's `ReviewCategory`). */
export interface PanelCategory {
  id: string;
  name: string;
}

/** The first version of a review's chain (its root), by following `parentId`. */
export function chainRoot(all: readonly PanelReview[], id: string): string {
  const byId = new Map(all.map((r) => [r.id, r]));
  const seen = new Set<string>();
  let cur = byId.get(id);
  let root = id;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    root = cur.id;
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return root;
}

/** One film = one line: every chain of retakes, oldest version first, keyed by its root. */
export function groupVersions<T extends PanelReview>(all: readonly T[]): { root: string; versions: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const r of all) {
    const root = chainRoot(all, r.id);
    const g = groups.get(root);
    if (g) g.push(r); else groups.set(root, [r]);
  }
  return [...groups].map(([root, versions]) => ({
    root,
    versions: versions.sort((a, b) => a.version - b.version || a.createdAt - b.createdAt),
  }));
}

/** Lowercase, accents off: "Café" is found by "cafe". */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Seconds as m:ss. */
export function formatMoment(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** One note on one frame, as the panel drafts it and main stores it. */
export interface FrameNote {
  atSecond: number;
  atFrame: number;
  text: string;
}

/** The rate the panel counts frames at when the agent gave none. */
export const DEFAULT_FPS = 30;

/** A rate the panel accepts in its FPS field (main refuses above 240). */
export function isUsableFps(fps: number): boolean {
  return Number.isFinite(fps) && fps > 0 && fps <= 240;
}

/**
 * The frame shown at `seconds`. Frame n covers [n/fps, (n+1)/fps); the epsilon
 * keeps a time stored as n/fps from rounding down to n-1.
 */
export function frameAt(seconds: number, fps: number): number {
  return Math.max(0, Math.floor(seconds * fps + 1e-6));
}

/**
 * Where to seek to SHOW frame n: its middle. Seeking to its exact start lands
 * on n-1 about half the time (the browser shows the frame at-or-before).
 */
export function seekTimeOfFrame(frame: number, fps: number): number {
  return (Math.max(0, frame) + 0.5) / fps;
}

/** Frame number as the panel reads it: f007, f243, f1204. */
export function formatFrame(frame: number): string {
  return `f${String(Math.max(0, Math.floor(frame))).padStart(3, '0')}`;
}

/** A note on frame `frame`: its start time is the frame's own start. */
export function noteAt(frame: number, fps: number, text: string): FrameNote {
  return { atFrame: frame, atSecond: Math.round((frame / fps) * 1000) / 1000, text };
}

/** Adds a note, keeping the list in frame order (two notes may share a frame). */
export function addNote(list: readonly FrameNote[], note: FrameNote): FrameNote[] {
  return [...list, note].sort((a, b) => a.atFrame - b.atFrame);
}

/** Default bound of a panel call (rule 9). */
export const CALL_MS = 15_000;
/** Hosting uploads a whole film: its bound is the longest. */
export const HOST_MS = 10 * 60_000;

/** `p`, or a rejection named `TIMEOUT` once `ms` pass: a frozen main never freezes the buttons. */
export function withDeadline<T>(p: Promise<T>, ms = CALL_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('TIMEOUT')), ms); });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

let keyPromise: Promise<string | null> | null = null;
/** The `mnemo-media://` key, asked once per session (it does not change within a run). Shared by the review and Films windows. */
export function mediaKey(): Promise<string | null> {
  keyPromise ??= withDeadline(window.mnemo.explorer.mediaKey() as Promise<{ success: boolean; data?: { key: string } }>)
    .then((r: { success: boolean; data?: { key: string } }) => (r.success && r.data ? r.data.key : null))
    .catch((err: unknown) => {
      console.warn('[review] media key not read:', err);
      keyPromise = null;
      return null;
    });
  return keyPromise;
}

/** Whether a review's file is a video (else an image). */
export function isVideo(file: string): boolean {
  return /\.(mp4|mov|webm)$/i.test(file);
}

/** Whether a picture of `width` × `height` is taller than wide (a 9:16 Short). Unknown sizes (0) are not. */
export function isPortrait(width: number, height: number): boolean {
  return width > 0 && height > width;
}

/** The list without the reviews the person removed. */
export function dropReviews<T extends PanelReview>(list: readonly T[], ids: readonly string[]): T[] {
  const gone = new Set(ids);
  return list.filter((r) => !gone.has(r.id));
}

/** The distinct video files of a film's versions and their smaller copies (what "delete the videos too" moves). */
export function filmFiles(chain: readonly PanelReview[]): string[] {
  return [...new Set(chain.flatMap((r) => [r.file, ...(r.copies ?? []).map((c) => c.file)]))];
}

// ── Languages of the films (doc 196 §22) ──────────────────────────────────

/** The languages a film can be told in, in the order the library shows them. */
export const FILM_LANGS = ['fr', 'en', 'es', 'de', 'pt', 'it', 'ru', 'zh'] as const;
export type FilmLang = (typeof FILM_LANGS)[number];
const LANG_SET: ReadonlySet<string> = new Set(FILM_LANGS);

/** Language names a title may carry instead of a code ("Español · 2m39s"). */
const LANG_WORDS: Record<string, FilmLang> = {
  francais: 'fr', french: 'fr', english: 'en', anglais: 'en', espanol: 'es', spanish: 'es', espagnol: 'es',
  deutsch: 'de', german: 'de', allemand: 'de', portugues: 'pt', portuguese: 'pt', italiano: 'it', italian: 'it',
};

/** The file's name, without its folder and extension, lowercased, accents off. */
function baseOf(file: string): string {
  const name = file.split(/[\\/]/).pop() ?? file;
  return fold(name.replace(/\.[^.]+$/, ''));
}

/** The parts of a file name that say a version, a cut or a delivery, never the film itself. */
const NOT_THE_FILM = /^(v\d+[a-z]?|\d{3,4}p?|\d+mb|share|whatsapp|youtube|shorts?|master|web|final)$/;

/**
 * Codes that are also everyday words in a file name ("histoire-de-cafe",
 * "voyage-en-italie", "make-it-work"): they say a language only in the
 * language's own place, the last word before the version and the delivery.
 */
const WORD_CODES: ReadonlySet<string> = new Set(['de', 'en', 'es', 'it']);

/**
 * The language a film is told in, read where Tony's films say it: the file
 * name's language place (`masterclass-fr-v2-share.mp4`, `hmm-15s-en.mp4`),
 * then a code that is no word anywhere in the name (`irina-fr-teaser`), then a
 * code in the title ("(EN, 2m33s)", "Café productores ES"; "IT" only between
 * brackets, an "IT team" is no Italian), then a language's name in the title
 * ("Español"). Null when nothing says it: never guessed from the words.
 */
export function filmLang(file: string, title: string): FilmLang | null {
  const toks = baseOf(file).split(/[-_.\s]+/).filter(Boolean);
  let end = toks.length;
  while (end > 0 && NOT_THE_FILM.test(toks[end - 1] ?? '')) end -= 1;
  const slot = toks[end - 1];
  if (slot && LANG_SET.has(slot)) return slot as FilmLang;
  for (const tok of toks) if (LANG_SET.has(tok) && !WORD_CODES.has(tok)) return tok as FilmLang;
  const code = (/(?:^|[\s(·,])(FR|EN|ES|DE|PT|RU|ZH)(?=$|[\s),·])/.exec(title) ?? /\((IT)(?=[\s),])/.exec(title))?.[1];
  if (code) return code.toLowerCase() as FilmLang;
  for (const word of fold(title).split(/[^a-z]+/)) {
    const named = LANG_WORDS[word];
    if (named) return named;
  }
  return null;
}

/**
 * What the translations of one film share: its file name without the
 * language, the version and the delivery (`core-engine-masterclass-fr-v2-share`
 * and `…-es-share` are both `core-engine-masterclass`).
 */
export function familyKey(file: string): string {
  return baseOf(file).split(/[-_.\s]+/).filter((tok) => tok && !LANG_SET.has(tok) && !NOT_THE_FILM.test(tok)).join('-');
}

/** A language's name in the app's own language ("anglais", "English"), its code when the engine has none. */
export function langName(code: FilmLang, uiLang: string): string {
  try {
    return new Intl.DisplayNames([uiLang], { type: 'language' }).of(code) ?? code.toUpperCase();
  } catch (err) {
    console.warn('[review] language name not read:', err);
    return code.toUpperCase();
  }
}

// ── The encoding queue (doc 196 §20) ──────────────────────────────────────

/** One job of the queue as the panel shows it (main's `EncodeJob`). */
export interface PanelJob {
  id: string;
  reviewId: string;
  title: string;
  source: string;
  targetMB: number;
  maxHeight: number | null;
  createdAt: number;
  state: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  attempt: number;
  plan?: { videoKbps: number; audioKbps: number; height: number | null };
  encoder?: string;
  sourceHeight?: number;
  progress?: number;
  etaSeconds?: number;
  speed?: number;
  out?: string;
  bytes?: number;
  over?: true;
  error?: string;
  minMB?: number;
  finishedAt?: number;
}

/** Whether this machine can encode (main's answer). */
export type FfmpegState = 'ready' | 'missing' | 'unsupported';

/** The sizes offered in one click, in MB. */
export const SIZE_PRESETS = [8, 10, 16, 25, 50, 100] as const;
/** The heights the person may cap a copy at (main refuses any other). */
export const HEIGHT_OPTIONS = [2160, 1440, 1080, 720, 540, 360] as const;
/** The tries main makes before a copy too big is given back as it is. */
export const MAX_TRIES = 3;

/** A length as a person reads it: 0:42, 3:05, 1:02:03. */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** The queue in three parts: the running job, the waiting ones (oldest first), the finished ones (newest first). */
export function queueParts<T extends PanelJob>(jobs: readonly T[]): { running: T | null; waiting: T[]; finished: T[] } {
  return {
    running: jobs.find((j) => j.state === 'running') ?? null,
    waiting: jobs.filter((j) => j.state === 'queued').sort((a, b) => a.createdAt - b.createdAt),
    finished: jobs.filter((j) => j.state === 'done' || j.state === 'failed' || j.state === 'cancelled')
      .sort((a, b) => (b.finishedAt ?? b.createdAt) - (a.finishedAt ?? a.createdAt)),
  };
}

/** A size asked in the field: a number of MB main takes (1 to 4000), else null. */
export function parseTargetMB(text: string): number | null {
  const n = Number(text.replace(',', '.').trim());
  return Number.isFinite(n) && n >= 1 && n <= 4000 ? Math.round(n * 10) / 10 : null;
}

/** Replaces or adds one review in the list (an event from main). */
export function upsertReview<T extends PanelReview>(list: readonly T[], next: T): T[] {
  const i = list.findIndex((r) => r.id === next.id);
  if (i === -1) return [next, ...list];
  const copy = [...list];
  copy[i] = next;
  return copy;
}
