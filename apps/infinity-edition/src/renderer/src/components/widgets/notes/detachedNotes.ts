// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * detachedNotes — which notes are currently being written in a window of their
 * own, and the one rule that makes that safe.
 *
 * ## 🚨 One writer per note, always
 *
 * A note pulled out of the Notes app onto the board is a SECOND editor over the
 * same file. Both hold their own copy of the markdown and both autosave on a
 * one-second debounce, so with the note open in the app's tab strip AND in a
 * detached window, whichever one saved last would silently write over the
 * other's paragraph. There is no merge to fall back on: a note is a file, and
 * the loser's text is simply gone.
 *
 * So detaching is a MOVE, never a copy: the tab is saved and closed as the
 * window opens, and while a path is in this registry the Notes app answers a
 * request to open it by bringing the camera to that window instead of building
 * a tab for it.
 *
 * ## Why a module and not a context
 *
 * The two ends live in different trees — the detached window is a canvas widget,
 * the Notes app is another one — and on different desktops they are not even
 * mounted together. A module-level registry plus an event is the same idiom as
 * `canvasZOrder`, and for the same reason.
 *
 * The registration is OWNED: `release` only clears an entry the caller still
 * holds. Without that, a window unmounting after another one has claimed the
 * same path (a desktop switch, React's double-invoked effects in dev) would
 * clear a live claim and put the two-writer case straight back.
 *
 * @module widgets/notes/detachedNotes
 */

/** path → the id of the canvas window currently editing it. */
const owners = new Map<string, string>();

/** Raised whenever the set of detached notes changes, so open UIs can re-read. */
import { DETACH_NOTE_EVENT } from '../../../lib/noteDeepLink';

export const DETACHED_NOTES_EVENT = 'mnemo:detached-notes';

/** Asks the canvas to open (or re-front) a window on this note (declared in lib/noteDeepLink). */
export { DETACH_NOTE_EVENT };

/** A detached window telling the tree its note moved under it. */
export const NOTE_RENAMED_EVENT = 'mnemo:note-renamed';

function announce(): void {
  window.dispatchEvent(new Event(DETACHED_NOTES_EVENT));
}

/**
 * Claims a note for a window.
 *
 * @param path - Absolute path of the note, as the tree knows it
 * @param widgetId - The claiming window's canvas id
 */
export function registerDetachedNote(path: string, widgetId: string): void {
  if (!path || !widgetId) return;
  if (owners.get(path) === widgetId) return;
  owners.set(path, widgetId);
  announce();
}

/**
 * Gives a note back, if this window is still the one holding it.
 *
 * @returns True when the claim was actually released.
 */
export function releaseDetachedNote(path: string, widgetId: string): boolean {
  if (owners.get(path) !== widgetId) return false;
  owners.delete(path);
  announce();
  return true;
}

/** Moves a claim to a new path — the file was renamed under the window. */
export function renameDetachedNote(oldPath: string, newPath: string, widgetId: string): void {
  if (owners.get(oldPath) === widgetId) owners.delete(oldPath);
  if (newPath) owners.set(newPath, widgetId);
  announce();
}

/** The window editing this note, or null when nobody has it. */
export function detachedWidgetFor(path: string): string | null {
  return owners.get(path) ?? null;
}

/** Every note currently held by a window of its own. */
export function detachedNotePaths(): Set<string> {
  return new Set(owners.keys());
}

// ── Handing a note over LIVE ────────────────────────────────────────────────
/**
 * The note's text at the instant it was detached, waiting for the window that
 * is about to open on it.
 *
 * 🚨 Without this the handover is a RACE. Detaching closes the tab, which
 * writes the note to disk; the new window then reads that file. Both are IPC
 * round-trips with no ordering between them, so the window could read the file
 * as it was a moment before the write — and then autosave that older text back
 * over the newer one. The seconds lost would be exactly the ones typed just
 * before pressing the button.
 *
 * So the editor hands over what IT holds — its live buffer, not the tab's copy,
 * which is up to one debounce behind — and the window starts from that instead
 * of from the disk. The disk read stays the fallback for a window that opens
 * with nobody handing anything over: a restored layout, a note detached from
 * somewhere that has no editor.
 *
 * Content lives HERE and never in the widget row: the layout file persists that
 * row, and a note's text belongs on disk, where it already is.
 */
export interface NoteHandover {
  title: string;
  spine: string;
  tags: string[];
  markdown: string;
}

const handovers = new Map<string, { note: NoteHandover; claimedBy?: string }>();

export function stashNoteHandover(path: string, note: NoteHandover): void {
  if (!path) return;
  pruneHandovers();
  handovers.set(path, { note });
}

/**
 * Drops the handovers of windows that are gone.
 *
 * 🪤 NOT done when a window closes, which is where it obviously belongs and
 * where it would be wrong: StrictMode unmounts and remounts every component
 * once in development, so clearing on release would delete the note between a
 * window's two mounts and the second one would read the disk — the very race
 * the handover exists to remove. A claimed entry is unreachable by anyone else
 * anyway (widget ids are unique), so the only cost of keeping it is the memory,
 * and that is collected here, on the next detach.
 */
function pruneHandovers(): void {
  const live = new Set(owners.values());
  for (const [key, held] of handovers) {
    if (held.claimedBy && !live.has(held.claimedBy)) handovers.delete(key);
  }
}

/**
 * The text waiting for THIS window, or null.
 *
 * 🪤 Claimed rather than consumed. React's StrictMode runs every effect twice
 * in development — mount, unmount, mount — so a take that deleted on the first
 * call would hand the note over once and then, on the second, fall through to
 * the disk read this exists to avoid. A window may take its own handover as
 * many times as React makes it ask; nobody else ever gets it.
 *
 * It is dropped for good when the window gives the path back
 * ({@link releaseDetachedNote}).
 *
 * @param path - The note being opened
 * @param widgetId - The window asking
 */
export function takeNoteHandover(path: string, widgetId: string): NoteHandover | null {
  const held = handovers.get(path);
  if (!held) return null;
  if (held.claimedBy && held.claimedBy !== widgetId) return null;
  held.claimedBy = widgetId;
  return held.note;
}

/** Test seam — the registry is module state and outlives a `cleanup()`. */
export function resetDetachedNotes(): void {
  owners.clear();
  handovers.clear();
}

/**
 * "Pull this note out into its own window."
 *
 * An event rather than a callback, like every other open request on the canvas
 * (useCanvasOpenEvents): the sender is a button inside the note editor's toolbar
 * and has no business knowing the board exists.
 *
 * @param path - The note to detach
 * @param title - What to write on the window's title bar until it has read the
 *   file itself. A window that opens saying "Note" for a second and then
 *   renames itself is worse than one that opens with the name already on it.
 */
export function requestDetachNote(path: string, title: string): void {
  window.dispatchEvent(new CustomEvent(DETACH_NOTE_EVENT, { detail: { path, title } }));
}

/** Tells any detached window that the file it holds has moved. */
export function announceNoteRenamed(oldPath: string, newPath: string): void {
  window.dispatchEvent(new CustomEvent(NOTE_RENAMED_EVENT, { detail: { oldPath, newPath } }));
}
