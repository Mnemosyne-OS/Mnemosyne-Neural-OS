// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * filmActions — what the panel does with a film's file (doc 196 §19), shared
 * by the library and a film's page: open its folder, copy it to the
 * clipboard, drag it out to another app, and mark its videos (doc 244 §11).
 *
 *  - The panel names a review (and a copy main recorded), never a path: main
 *    resolves the file itself.
 *  - Every call is bounded (rule 9); a refusal comes back as its code.
 *
 * @module widgets/review/filmActions
 */
import type { DragEvent } from 'react';
import { withDeadline, type PanelReview } from './reviewPanelModel';

/** A review's own file, one of its recorded copies, or its video's thumbnail (doc 244 §9). */
export interface FilmTarget {
  id: string;
  copy?: string;
  thumb?: true;
}

type Outcome<T> = { ok: true; data: T } | { ok: false; error: string };

function errorOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Opens the folder of the file, the file selected. */
export async function openFilmFolder(target: FilmTarget): Promise<Outcome<null>> {
  try {
    const res = await withDeadline(window.mnemo.review.showFile(target));
    return res.success ? { ok: true, data: null } : { ok: false, error: res.error ?? 'FAILED' };
  } catch (err) {
    return { ok: false, error: errorOf(err) };
  }
}

/** Puts the file on the clipboard: `'file'` (Ctrl+V pastes the video) or only `'path'`. */
export async function copyFilm(target: FilmTarget): Promise<Outcome<'file' | 'path'>> {
  try {
    const res = await withDeadline(window.mnemo.review.copyFile(target));
    return res.success && res.data ? { ok: true, data: res.data } : { ok: false, error: res.error ?? 'FAILED' };
  } catch (err) {
    return { ok: false, error: errorOf(err) };
  }
}

/**
 * On `dragstart` of a "drag out" handle: the page's own drag is cancelled and
 * main starts the system drag of the file, so it can be dropped in a chat
 * app, the Explorer or a browser's upload field.
 */
export function dragFilmOut(e: DragEvent, target: FilmTarget, onError: (error: string) => void): void {
  e.preventDefault();
  e.stopPropagation();
  withDeadline(window.mnemo.review.dragOut(target))
    .then((res) => { if (!res.success) onError(res.error ?? 'FAILED'); })
    .catch((err: unknown) => onError(errorOf(err)));
}

/** The refusals of the category list that have their own sentence (doc 196 §19). */
const CATEGORY_ERRORS = new Set(['BAD_NAME', 'DUPLICATE', 'TOO_MANY', 'UNKNOWN_CATEGORY', 'UNREADABLE']);

/** A category refusal in words: its own sentence when it has one, else its code. */
export function categoryError(code: string, t: (key: string, params?: Record<string, string | number>) => string): string {
  return t('review.cat.failed', { error: CATEGORY_ERRORS.has(code) ? t(`review.cat.error.${code}`) : code });
}

let projectsPromise: Promise<Map<string, string>> | null = null;
/**
 * The titles of the film projects (doc 200 §6), by id, read once per session
 * (rule 15): a collection that comes from a project shows its title. A failed
 * read is logged and asked again next time; the window then shows the id.
 */
export function projectTitles(): Promise<Map<string, string>> {
  projectsPromise ??= withDeadline(window.mnemo.filmProject.list())
    .then((res) => new Map((res.success && res.data ? res.data : []).map((p) => [p.id, p.title] as [string, string])))
    .catch((err: unknown) => {
      console.warn('[review] film projects not read:', err);
      projectsPromise = null;
      return new Map<string, string>();
    });
  return projectsPromise;
}

/** The marks `review:flags` takes (doc 196 §18-§19, doc 244 §11). */
export interface VideoMarks {
  favourite?: boolean;
  pinned?: boolean;
  category?: string | null;
  lang?: string | null;
  film?: string | null;
  platforms?: string[];
  aside?: boolean;
  /** The post text (doc 244 §7); null removes it. */
  caption?: string | null;
  /** The public title (doc 244 §16.4); null removes it. */
  postTitle?: string | null;
}

/**
 * Marks one video or every video of a film (their first versions: main walks
 * back from any version). Main checks every id before the first write.
 * Answers the first root as main wrote it; every window hears each one.
 */
export async function markVideos(ids: readonly string[], marks: VideoMarks): Promise<Outcome<PanelReview>> {
  try {
    const res = await withDeadline(window.mnemo.review.flags({ ids: [...ids], ...marks }));
    return res.success && res.data ? { ok: true, data: res.data as PanelReview } : { ok: false, error: res.error ?? 'FAILED' };
  } catch (err) {
    return { ok: false, error: errorOf(err) };
  }
}
