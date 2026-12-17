// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * noteFilmFormat — the shape of a VideoNote script (doc 245 §5): the closed
 * lists of scene types and designs, the limits, the script itself. The editor
 * of the window counts against these, main checks a model reply against them.
 *
 * Shared because the interface needs the format. How main asks a model for a
 * script and checks it stays in `main/noteFilm/noteFilmScript.ts`.
 *
 * Pure: no Electron, no file system, no DOM.
 * @module shared/noteFilm/noteFilmFormat
 */
/** The closed list of scene types (§5.2); the Velvet page draws exactly these (a test holds both lists equal). */
export const SCENE_TYPES = ['title', 'points', 'quote', 'figure', 'timeline', 'links', 'image'] as const;
export type SceneType = (typeof SCENE_TYPES)[number];
/** A scene type of the closed list, never a near one. */
export const isSceneType = (v: unknown): v is SceneType => typeof v === 'string' && (SCENE_TYPES as readonly string[]).includes(v);

/** The designs of v1 (§10, decided 2026-11-17): a design more is a page more. */
export const NOTE_FILM_DESIGNS = ['avatar', 'velvet'] as const;
export type NoteFilmDesign = (typeof NOTE_FILM_DESIGNS)[number];
/** A design of the closed list. */
export const isNoteFilmDesign = (v: unknown): v is NoteFilmDesign => typeof v === 'string' && (NOTE_FILM_DESIGNS as readonly string[]).includes(v);

/** The contract's limits (§5.1): a text over one is refused with it, never cut. The window counts against the same object. */
export const LIMITS = {
  title: 80,
  kicker: 60,
  headline: 90,
  say: 400,
  item: 70,
  minItems: 2,
  maxItems: 5,
  minScenes: 3,
  maxScenes: 9,
  /** Speech runs near 15 characters a second: 900 holds a film of about 60 s. */
  totalSay: 900,
  figureValue: 24,
  figureLabel: 70,
  maxLinks: 8,
  linkName: 120,
} as const;

export interface NoteFilmScene {
  type: SceneType;
  kicker?: string;
  headline: string;
  /** What the voice says during the scene. */
  say: string;
  items?: string[];
  figure?: { value: string; label: string };
  /** An image embedded in the note, as the note names it (`schema.png`). */
  image?: string;
  /** Names of notes the note links to. */
  links?: string[];
}

export interface NoteFilmScript {
  title: string;
  /** The language the voice speaks (`fr`, `en`, `es`…). */
  lang: string;
  scenes: NoteFilmScene[];
}

/**
 * Characters as a person and a grammar count them: an emoji is one, where
 * `.length` counts two UTF-16 units. Under a grammar's maxLength of 70, LFM3
 * wrote a 70-character item holding 📚 that `.length` refused at 71, twice
 * (doc 245 §7.2, 2026-11-17).
 */
export const charCount = (s: string): number => [...s].length;
