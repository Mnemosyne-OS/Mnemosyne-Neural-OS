// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The film main hands to a VideoNote design page (doc 245 §5, §9.1).
 *
 * Main has already checked the script (doc 245 §5.3), timed every scene on
 * its voice take and inlined each image as a `data:` URL. The page only
 * draws: it never fetches, never reads a path, never interprets text as HTML.
 *
 * @module noteFilmRender/noteFilmFormat
 */

/** The closed list of scene types (doc 245 §5.2). A type outside it is refused by name. */
export const SCENE_TYPES = ['title', 'points', 'quote', 'figure', 'timeline', 'links', 'image'] as const;

/** One of the closed scene types. */
export type SceneType = (typeof SCENE_TYPES)[number];

/** One scene, timed by main on its voice take. */
export interface NoteFilmScene {
  id: string;
  index: number;
  type: SceneType;
  /** Scene on screen, in seconds. Neighbours may overlap by ~0.2 s for a crossfade. */
  at: number;
  until: number;
  /** When the voice speaks this scene, in seconds. */
  voAt: number;
  voEnd: number;
  kicker?: string;
  headline: string;
  say: string;
  /** points: 2-5 bullets; timeline: 2-5 entries shaped "2024 : something". */
  items?: string[];
  figure?: { value: string; label: string };
  /** links: names of linked notes, drawn around `center`. */
  links?: string[];
  /** links: the note's own title. */
  center?: string;
  /** image: a `data:image/(png|jpeg|webp);base64,...` URL, inlined by main. */
  image?: string;
}

/** The film itself. */
export interface NoteFilm {
  design: 'velvet';
  width: number;
  height: number;
  fps: number;
  /** Length in seconds. */
  total: number;
  /** The note's title. */
  title: string;
  /** Show the spoken text in the kinetic subtitle dock. */
  subtitles: boolean;
  scenes: NoteFilmScene[];
}

/** The voice level per frame, 0..1, for the pulse. */
export interface NoteFilmVoice {
  fps: number;
  level: number[];
}

/** What `window.__filmFeed(data)` receives. */
export interface NoteFilmFeed {
  film: NoteFilm;
  voice: NoteFilmVoice;
}

/** An image the page accepts: inlined by main, one of the three formats doc 245 §5.3 allows. */
const IMAGE_DATA_URL = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=\s]+$/;

/**
 * Checks the feed before anything is drawn. Main checked the script already;
 * this is the page's own fence, so a malformed hand-over fails by name
 * instead of drawing a broken film. Pure: tested.
 *
 * @returns `null` when the feed can be drawn, else the reason in clear.
 */
export function checkFeed(data: unknown): string | null {
  if (!data || typeof data !== 'object') return 'FEED_EMPTY: no film handed over';
  const { film, voice } = data as Partial<NoteFilmFeed>;
  if (!film || typeof film !== 'object') return 'FEED_EMPTY: no film handed over';
  const header = checkFilmHeader(film);
  if (header) return header;
  // The page keys its caches (fitted text, subtitles, images) by scene id: two scenes on one id would draw the first one's text.
  const ids = new Set<string>();
  for (const s of film.scenes) {
    const refusal = checkScene(s, ids);
    if (refusal) return refusal;
  }
  return checkVoice(voice);
}

/** The film's own fields: design, sizes and rates, title, and a scene list that is not empty. */
function checkFilmHeader(film: NoteFilm): string | null {
  if (film.design !== 'velvet') return `WRONG_DESIGN: ${String(film.design)}`;
  for (const key of ['width', 'height', 'fps', 'total'] as const) {
    const v = film[key];
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return `BAD_FILM_${key.toUpperCase()}: ${String(v)}`;
  }
  if (film.width > 8192 || film.height > 8192) return `BAD_FILM_SIZE: ${film.width}x${film.height}`;
  if (typeof film.title !== 'string') return 'BAD_FILM_TITLE';
  if (!Array.isArray(film.scenes) || film.scenes.length === 0) return 'NO_SCENES';
  return null;
}

/** One scene: an object with a fresh id and a known type, then its times, then its content. */
function checkScene(s: NoteFilmScene, ids: Set<string>): string | null {
  if (!s || typeof s !== 'object') return 'BAD_SCENE';
  if (typeof s.id !== 'string' || !s.id) return `BAD_SCENE_ID: ${String(s.index)}`;
  if (ids.has(s.id)) return `DUPLICATE_SCENE_ID: ${s.id}`;
  ids.add(s.id);
  const name = s.id;
  if (!(SCENE_TYPES as readonly string[]).includes(s.type)) return `UNKNOWN_SCENE_TYPE: ${String(s.type)}`;
  return checkSceneTimes(s, name) ?? checkSceneContent(s, name);
}

/** A scene's four times are finite numbers, and it ends after it starts. */
function checkSceneTimes(s: NoteFilmScene, name: string): string | null {
  for (const key of ['at', 'until', 'voAt', 'voEnd'] as const) {
    if (typeof s[key] !== 'number' || !Number.isFinite(s[key])) return `BAD_SCENE_TIME: ${name}.${key}`;
  }
  if (s.until <= s.at) return `BAD_SCENE_TIME: ${name} ends before it starts`;
  return null;
}

/** A scene's texts, lists, figure and image, each checked only where its type reads it. */
function checkSceneContent(s: NoteFilmScene, name: string): string | null {
  if (typeof s.headline !== 'string' || typeof s.say !== 'string') return `BAD_SCENE_TEXT: ${name}`;
  if (s.items !== undefined && (!Array.isArray(s.items) || s.items.some((i) => typeof i !== 'string'))) return `BAD_SCENE_ITEMS: ${name}`;
  if (s.links !== undefined && (!Array.isArray(s.links) || s.links.some((i) => typeof i !== 'string'))) return `BAD_SCENE_LINKS: ${name}`;
  if (s.type === 'figure' && (!s.figure || typeof s.figure.value !== 'string' || typeof s.figure.label !== 'string')) return `FIGURE_MISSING: ${name}`;
  if (s.type === 'image' && (typeof s.image !== 'string' || !IMAGE_DATA_URL.test(s.image))) return `IMAGE_MISSING: ${name}`;
  return null;
}

/** The voice is optional; when present it carries a level array. */
function checkVoice(voice: NoteFilmVoice | null | undefined): string | null {
  if (voice !== undefined && voice !== null) {
    if (typeof voice !== 'object' || !Array.isArray(voice.level)) return 'BAD_VOICE';
  }
  return null;
}
