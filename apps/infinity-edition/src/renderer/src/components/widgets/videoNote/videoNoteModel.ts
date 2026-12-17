// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * videoNoteModel — the pure half of the VideoNote window (doc 245 §7.1, §11.1):
 * the script's limits as the person edits it, the error codes said in words,
 * a job's progress, the « skip the review » setting.
 *
 * The limits are the shared format main checks against (`LIMITS`, `SCENE_TYPES`
 * of shared/noteFilm/noteFilmFormat), counted the way main counts them: trimmed, inner whitespace folded
 * to one space. The window refuses to render what main would refuse, so the
 * person sees the reason on the scene instead of after a round trip. Main
 * checks the script again at render time all the same (noteFilmService).
 *
 * @module widgets/videoNote/videoNoteModel
 */
import { LIMITS, SCENE_TYPES, charCount, type NoteFilmScript, type SceneType } from '../../../../../shared/noteFilm/noteFilmFormat';
import type { NoteFilmEnv, NoteFilmJob, SourceView } from '../../../../../shared/types/noteFilm/noteFilmService';
import type { NoteFilmSourceRequest } from '../../../../../shared/types/noteFilm/noteFilmSource';

export { LIMITS, SCENE_TYPES, charCount };
export type { SceneType };

export type Route = 'local' | 'cloud';
export type Design = 'avatar' | 'velvet';
export type Aspect = '16:9' | '9:16';
export type VideoNoteScript = NoteFilmScript;
export type VideoNoteEnv = NoteFilmEnv;
export type VideoNoteJob = NoteFilmJob;
export type VideoNoteSourceView = SourceView;
export type VideoNoteSource = NoteFilmSourceRequest;
export type Scene = VideoNoteScript['scenes'][number];

/** Main's `clean`: trimmed, inner whitespace folded to one space. */
export const cleanText = (v: string | undefined | null): string => (v ?? '').trim().replace(/\s+/g, ' ');

/** The lines of a multi-line field, as main will read them: cleaned, empty ones dropped. */
export const cleanLines = (lines: readonly string[] | undefined): string[] => (lines ?? []).map(cleanText).filter(Boolean);

/** The scene types that carry a list of lines. */
export const hasItems = (type: SceneType): boolean => type === 'points' || type === 'timeline';

// ── Limits ───────────────────────────────────────────────────────────────────

export type ProblemField = 'title' | 'kicker' | 'headline' | 'say' | 'items' | 'item' | 'figureValue' | 'figureLabel' | 'image' | 'links';

export type Problem =
  | { kind: 'scenes'; count: number }
  | { kind: 'total'; count: number; limit: number }
  | { kind: 'long'; scene: number | null; field: ProblemField; count: number; limit: number }
  | { kind: 'items'; scene: number; count: number }
  | { kind: 'missing'; scene: number | null; field: ProblemField }
  | { kind: 'figureNumber'; scene: number };

function longOrMissing(out: Problem[], scene: number | null, field: ProblemField, value: string | undefined, limit: number, required: boolean): void {
  const n = charCount(cleanText(value));
  if (n === 0) {
    if (required) out.push({ kind: 'missing', scene, field });
    return;
  }
  if (n > limit) out.push({ kind: 'long', scene, field, count: n, limit });
}

/**
 * Everything main's `checkNoteFilmScript` would refuse in this script, that the
 * window can see. Not seen here: whether an image or a link name exists in the
 * notes (main knows the vault, the window does not).
 */
export function scriptProblems(script: VideoNoteScript): Problem[] {
  const out: Problem[] = [];
  longOrMissing(out, null, 'title', script.title, LIMITS.title, true);
  const n = script.scenes.length;
  if (n < LIMITS.minScenes || n > LIMITS.maxScenes) out.push({ kind: 'scenes', count: n });
  let total = 0;
  script.scenes.forEach((s, i) => {
    longOrMissing(out, i, 'headline', s.headline, LIMITS.headline, true);
    longOrMissing(out, i, 'say', s.say, LIMITS.say, true);
    longOrMissing(out, i, 'kicker', s.kicker, LIMITS.kicker, false);
    total += charCount(cleanText(s.say));
    if (hasItems(s.type)) {
      const items = cleanLines(s.items);
      if (items.length < LIMITS.minItems || items.length > LIMITS.maxItems) out.push({ kind: 'items', scene: i, count: items.length });
      for (const it of items) if (charCount(it) > LIMITS.item) out.push({ kind: 'long', scene: i, field: 'item', count: charCount(it), limit: LIMITS.item });
    }
    if (s.type === 'figure') {
      longOrMissing(out, i, 'figureValue', s.figure?.value, LIMITS.figureValue, true);
      longOrMissing(out, i, 'figureLabel', s.figure?.label, LIMITS.figureLabel, true);
      // Main refuses it (FIGURE_NOT_A_NUMBER): said here, before any voice is spent.
      const value = cleanText(s.figure?.value);
      if (value && !/\p{Nd}/u.test(value)) out.push({ kind: 'figureNumber', scene: i });
    }
    if (s.type === 'image') longOrMissing(out, i, 'image', s.image, Number.MAX_SAFE_INTEGER, true);
    if (s.type === 'links' && cleanLines(s.links).length === 0) out.push({ kind: 'missing', scene: i, field: 'links' });
  });
  if (total > LIMITS.totalSay) out.push({ kind: 'total', count: total, limit: LIMITS.totalSay });
  return out;
}

/** The characters of the voice, all scenes together. */
export const totalSay = (script: VideoNoteScript): number => script.scenes.reduce((n, s) => n + charCount(cleanText(s.say)), 0);

/**
 * The script as it is sent: the multi-line fields without their empty lines,
 * and an emptied kicker left out. Main refuses an optional field that holds
 * only spaces (`BAD_FIELD`), where the window counts it as empty.
 */
export function scriptToSend(script: VideoNoteScript): VideoNoteScript {
  return {
    ...script,
    scenes: script.scenes.map((s) => {
      const out: Scene = { ...s };
      if (s.items) out.items = cleanLines(s.items);
      if (s.links) out.links = cleanLines(s.links);
      if (!cleanText(s.kicker)) delete out.kicker;
      return out;
    }),
  };
}

// ── Errors ───────────────────────────────────────────────────────────────────

/** The stable code an error starts with (`NO_VOICE: …`, `UNKNOWN_JOB:id`, `BUSY`), or null. */
export function errorCode(raw: string): string | null {
  const m = /^([A-Z][A-Z0-9_]{2,})(?::|$)/.exec(raw.trim());
  return m?.[1] ?? null;
}

/** The codes the window says in its own words; any other error is shown as main wrote it. */
export const KNOWN_ERRORS = [
  'NO_LOCAL_MODEL', 'NO_CLOUD_MODEL', 'SOURCE_TOO_BIG', 'UNSUPPORTED_PLATFORM', 'FFMPEG_MISSING',
  'NO_VOICE', 'BUSY', 'LICENSE_REQUIRED', 'TOO_MANY_NOTES', 'NO_NOTES', 'TIMEOUT',
  // Added after the verification pass (2026-11-17): the likeliest ones came in raw English.
  'NOT_READABLE', 'NOT_FOUND', 'NOT_A_NOTE', 'SCRIPT_REFUSED', 'IMAGE_MISSING', 'PROTECTED_VAULT', 'VAULT_TOO_BIG',
  'SCRIPT_LICENSE_REQUIRED',
  // The cloud script refused for want of Mnemosyne credit (noteFilmWriter scriptCallError).
  'CREDITS_NO_ACCOUNT', 'CREDITS_EXHAUSTED',
] as const;
export type KnownError = (typeof KNOWN_ERRORS)[number];

/** The known code an error starts with, or null: the window then shows main's sentence as it is. */
export function knownError(raw: string): KnownError | null {
  const code = errorCode(raw);
  return code && (KNOWN_ERRORS as readonly string[]).includes(code) ? (code as KnownError) : null;
}

/** Where the person fixes a known error, if the window can take them there. */
export function errorAction(code: KnownError | null): 'video' | 'api' | 'voice' | 'credits' | null {
  if (code === 'CREDITS_NO_ACCOUNT' || code === 'CREDITS_EXHAUSTED') return 'credits';
  if (code === 'FFMPEG_MISSING' || code === 'UNSUPPORTED_PLATFORM') return 'video';
  if (code === 'NO_LOCAL_MODEL' || code === 'NO_CLOUD_MODEL') return 'api';
  if (code === 'NO_VOICE') return 'voice';
  return null;
}

// ── Source and route ─────────────────────────────────────────────────────────

/** The route offered first: the local model when it is ready, else the cloud when one is set up. */
export function defaultRoute(env: VideoNoteEnv): Route {
  if (env.local.ready) return 'local';
  return env.cloud.provider ? 'cloud' : 'local';
}

/** A route has a model behind it: a ready local model, or a cloud provider set up. */
export const routeUsable =(env: VideoNoteEnv, route: Route): boolean =>
  route === 'local' ? env.local.ready : !!env.cloud.provider;

/** The characters the route reads at most, when the source is over it; null when it fits. */
export function overBudget(view: VideoNoteSourceView, route: Route): number | null {
  const budget = view.budget[route];
  return view.chars > budget ? budget : null;
}

/** Films are not made on this machine yet (§12), or the film tools are missing. */
export function filmBlock(env: VideoNoteEnv): 'mac' | 'ffmpeg' | null {
  if (env.platform === 'darwin') return 'mac';
  if (!env.ffmpeg) return 'ffmpeg';
  return null;
}

/** A short name for a source, from its path, before main read it. */
export function sourceName(source: VideoNoteSource): string {
  if (source.kind === 'tag') return `#${source.tag.replace(/^#/, '')}`;
  const parts = source.path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? source.path;
}

// ── Jobs ─────────────────────────────────────────────────────────────────────

export interface JobProgress {
  state: string;
  done: number | null;
  total: number | null;
  path: string | null;
  error: string | null;
}

/** What a job says about itself, whichever design made it (the job is a union). */
export function jobProgress(job: VideoNoteJob): JobProgress {
  const path = 'path' in job ? job.path : null;
  const error = job.error ?? null;
  if (job.state === 'voice') {
    if ('scenesSpoken' in job) return { state: job.state, done: job.scenesSpoken, total: job.scenes, path, error };
    if ('linesSpoken' in job) return { state: job.state, done: job.linesSpoken, total: job.lines, path, error };
  }
  if (job.state === 'frames' && 'framesDone' in job) return { state: job.state, done: job.framesDone, total: job.frames, path, error };
  return { state: job.state, done: null, total: null, path, error };
}

/** Whether a job's state is final: the film is done, or it failed. */
export const jobEnded = (state: string): boolean => state === 'done' || state === 'failed';

/** `m:ss` for a wait the person watches. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ── The « skip the review » setting (per viewer, a comfort) ───────────────────

/** localStorage key of the "skip the review" setting. */
export const SKIP_REVIEW_KEY = 'mnemo:videonote-skip-review';

export function readSkipReview(): boolean {
  try {
    return localStorage.getItem(SKIP_REVIEW_KEY) === '1';
  } catch (err) {
    console.warn('[VideoNote] skip-review setting unreadable:', err);
    return false;
  }
}

export function writeSkipReview(on: boolean): void {
  try {
    if (on) localStorage.setItem(SKIP_REVIEW_KEY, '1');
    else localStorage.removeItem(SKIP_REVIEW_KEY);
  } catch (err) {
    console.warn('[VideoNote] skip-review setting not saved:', err);
  }
}

/** A blank scene of a type, for a type change that needs fields the scene lacks. */
export function withType(scene: Scene, type: SceneType): Scene {
  const next: Scene = { ...scene, type };
  if (hasItems(type) && !next.items) next.items = [];
  if (type === 'figure' && !next.figure) next.figure = { value: '', label: '' };
  if (type === 'links' && !next.links) next.links = [];
  return next;
}

/**
 * The last film started from the VideoNote window, kept for the app's
 * session. Closing the window mid-film used to lose it: no progress, no path,
 * and `BUSY` on the next try. Main keeps the job; the reopened window follows
 * it again. Kept here, not in the component's file, so that file exports only
 * its component (Fast Refresh).
 */
let keptJob: VideoNoteJob | null = null;
/** The film kept for the session, or null. A reopened window follows it again. */
export const keptVideoNoteJob = (): VideoNoteJob | null => keptJob;
/** Keeps the job the window follows: set when a film starts and on each status answer. Null forgets it. */
export const keepVideoNoteJob = (job: VideoNoteJob | null): void => { keptJob = job; };
