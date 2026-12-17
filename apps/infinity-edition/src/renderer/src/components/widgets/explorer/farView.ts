// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * farView — what the explorer shows once the board pulls away (doc 174 §21).
 *
 * One answer per window, in this order:
 *  - a film was started from afar: the film, with the folder's other films;
 *  - music plays: the player, big, with its playlist. The queue belongs to
 *    the folder it was started in, which may not be the folder on screen;
 *  - the folder holds sounds: its playlist, a click plays it;
 *  - pictures or films: the contact sheet;
 *  - notes or documents, and no sound, picture or film: a card per file;
 *  - nothing of that: the name and the count alone.
 *
 * Pure, so the order is tested without a window.
 *
 * @module components/widgets/explorer/farView
 */
import type { ExplorerFileRow } from './explorerView';
import { isNote } from './noteText';

export type FarMode = 'video' | 'player' | 'sounds' | 'sheet' | 'notes' | 'empty';

/** Cards drawn for a folder of notes: each one costs a read of the file. */
export const NOTES_MAX = 12;
/** Lines of a note shown on its card. */
export const NOTE_LINES = 6;

export function farMode(files: ExplorerFileRow[], hasQueue: boolean, video: string | null): FarMode {
  if (video !== null && files.some(f => f.path === video && f.kind === 'video')) return 'video';
  if (hasQueue) return 'player';
  if (files.some(f => f.kind === 'audio')) return 'sounds';
  if (files.some(f => f.kind === 'image' || f.kind === 'video')) return 'sheet';
  if (files.some(f => isNote(f.name) || farDocFormat(f.name))) return 'notes';
  return 'empty';
}

export const farSounds = (files: ExplorerFileRow[]): ExplorerFileRow[] => files.filter(f => f.kind === 'audio');
export const farVideos = (files: ExplorerFileRow[]): ExplorerFileRow[] => files.filter(f => f.kind === 'video');
/**
 * The format of a document drawn as a card from afar, `null` for anything else.
 * A PDF opens in a window of its own; Word and PowerPoint, which have no
 * editor here, open in the application of the system.
 */
export function farDocFormat(name: string): 'PDF' | 'WORD' | 'PPT' | null {
  if (/\.pdf$/i.test(name)) return 'PDF';
  if (/\.(docx?|odt|rtf)$/i.test(name)) return 'WORD';
  if (/\.(pptx?|odp)$/i.test(name)) return 'PPT';
  return null;
}

export const farNotes = (files: ExplorerFileRow[]): ExplorerFileRow[] => files.filter(f => isNote(f.name) || farDocFormat(f.name)).slice(0, NOTES_MAX);

/** The film after `path` in the folder, `null` after the last one. */
export function nextVideo(videos: ExplorerFileRow[], path: string): string | null {
  const i = videos.findIndex(v => v.path === path);
  return i >= 0 ? videos[i + 1]?.path ?? null : null;
}

/** A note's name without its extension. */
export const noteTitle = (name: string): string => name.replace(/\.(md|markdown)$/i, '');

/**
 * The first lines of a note body (header already removed), with the Markdown
 * marks that mean nothing on a card taken off: `#` of titles, `>` of quotes,
 * list bullets, emphasis, `[[links]]` and `[text](url)` kept as their text.
 */
export function noteExcerpt(body: string, lines = NOTE_LINES): string[] {
  const out: string[] = [];
  let fence = false;
  for (const raw of body.split('\n')) {
    if (/^\s*(```|~~~)/.test(raw)) { fence = !fence; continue; }
    if (fence) continue;
    const line = raw
      .replace(/^\s{0,3}#{1,6}\s+/, '')
      .replace(/^\s*>\s?/, '')
      .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '')
      .replace(/!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, a: string, b?: string) => b ?? a)
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      // A single `_` stays: it is in file names and snake_case far more often than emphasis.
      .replace(/(\*\*|__|\*|`)/g, '')
      .trim();
    if (!line) continue;
    out.push(line);
    if (out.length >= lines) break;
  }
  return out;
}
