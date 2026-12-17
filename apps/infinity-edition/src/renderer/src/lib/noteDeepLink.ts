// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * noteDeepLink — "open THIS document in the Notes app", raised from outside it.
 *
 * Same shape and same reason as `hubDeepLink`: the sender does not know where
 * the Notes window is parked, or whether it is open at all. It exists as
 * constants rather than strings typed twice because the failure mode of a
 * mistyped event name is a control that silently does nothing.
 *
 * Two events, because the two things that have to happen are answered by two
 * different places:
 *   - `mnemo:open-note` (already listened to by the canvas) reveals and fronts
 *     the window. ⚠️ It carries no detail and is NOT extended here — that
 *     listener lives in a file another session is editing, and the path
 *     travels through this module instead, which is better decoupling anyway.
 *   - `mnemo:open-note-target` tells an ALREADY MOUNTED Notes app to pick the
 *     path up now. A freshly mounted one takes it on mount instead, so both
 *     orderings are covered without either knowing which happened.
 *
 * 🚨 The pending path is taken exactly ONCE. Leaving it set would make the next
 * Notes mount — a second window, a remount after an edit — reopen a document
 * nobody asked for again.
 *
 * @module lib/noteDeepLink
 */

/** Reveals and fronts the Notes window (the canvas listens for this). */
export const OPEN_NOTE_EVENT = 'mnemo:open-note';

/** Tells a mounted Notes app that a path is waiting. */
export const NOTE_TARGET_EVENT = 'mnemo:open-note-target';

/**
 * Asks the canvas to open (or re-front) a window on one note. Declared here,
 * in the boot graph, and re-exported by the lazy `detachedNotes`: this module
 * raises it itself when no Notes app is on the board.
 */
export const DETACH_NOTE_EVENT = 'mnemo:detach-note';

/**
 * Show ONE note, read-only, without opening the Notes application.
 *
 * `OPEN_NOTE_EVENT` above reveals the whole workspace: explorer, panes,
 * editor, toolbar. That is right when you are already in Notes and following
 * a link inside it. It is not right when you click a reference in a chat
 * reply or a captured page — following a reference is not the same act as
 * sitting down to write, and the second should not be the price of the first.
 */
export const PREVIEW_NOTE_EVENT = 'mnemo:preview-note';

/**
 * Open a file of a PLACE (a Markdown note, a text file, a PDF) in a window of
 * its own, editable, with the explorer's editor (`explorernote-*`).
 *
 * Not `DETACH_NOTE_EVENT`: that window is the Notes app's, and it rewrites the
 * file's YAML header from its own fields and has no guard against a file that
 * changed on disk. A note of a research folder is somebody else's file; the
 * explorer's editor keeps its header byte for byte and stops on a conflict.
 * `detail`: `{ path, name }`.
 */
export const OPEN_FILE_NOTE_EVENT = 'mnemo:open-file-note';

/**
 * A picture or a video the board was asked to show (board action showMedia,
 * doc 149 §11): a read-only viewer window. `detail`: `{ path, title }`.
 */
export const VIEW_MEDIA_EVENT = 'mnemo:view-media';

/** Asks the board for the window of {@link OPEN_FILE_NOTE_EVENT}. */
export function requestFileNoteWindow(path: string, name: string): void {
  window.dispatchEvent(new CustomEvent(OPEN_FILE_NOTE_EVENT, { detail: { path, name } }));
}

/**
 * « This file just changed on disk »: a reader showing it reads it again. Sent
 * by a writer that keeps adding to a note while it is shown, the orb's
 * continuous listen (doc 31 §14). `detail.path` is the file.
 */
export const NOTE_WRITTEN_EVENT = 'mnemo:note-written';

/**
 * One note, two spellings: a writer and a reader may write the same Windows
 * path with other slashes or another case. The one comparison the events
 * below are matched with.
 */
export function sameNotePath(a: string, b: string): boolean {
  return a.split('\\').join('/').toLowerCase() === b.split('\\').join('/').toLowerCase();
}

/**
 * « A title for this note »: a writer proposes one, a reader showing the note
 * offers to keep, change or dismiss it (doc 31 §14.8). `detail` is
 * {@link NoteTitleProposal}.
 */
export const NOTE_TITLE_PROPOSAL_EVENT = 'mnemo:note-title-proposal';
export interface NoteTitleProposal { path: string; title: string }

/**
 * « A title could be asked for this note, if the person agrees »: no local
 * model could title it, so the reader asks the PERSON first (doc 31 §14.13,
 * Tony 2026-10-16: « demande d'autorisation et donner options donner un titre
 * manuellement »). `provider` names where the text would go, null when no
 * cloud is set up (only the manual title is offered); `request` is exactly what
 * would be sent, and nothing is sent without a yes.
 */
export const NOTE_TITLE_OFFER_EVENT = 'mnemo:note-title-offer';
export interface NoteTitleOffer { path: string; provider: string | null; request: { prompt: string; systemPrompt: string } }

/**
 * The person's answer, dispatched by the reader. `detail` is
 * {@link NoteTitleAnswer}. The writer still writing the note applies it and
 * sets `handled` (one writer at a time); when nobody did, the reader applies it
 * itself, the note being nobody's anymore.
 */
export const NOTE_TITLE_ANSWER_EVENT = 'mnemo:note-title-answer';
export interface NoteTitleAnswer { path: string; title: string; handled?: boolean }

/**
 * The extensions the Notes editor can honestly open.
 *
 * 🚨 Anything else and the app hands the file to the OS default application —
 * which is precisely what "read it in Mnemosyne, not in Windows" is asking to
 * avoid. So a request for one is refused BY NAME rather than quietly becoming
 * an Explorer launch. Mirrors the test the app itself applies before reading.
 */
const OPENABLE = /\.(md|mdx|txt|rst|adoc)$/i;

export function isOpenableInNotes(path: string): boolean {
  return OPENABLE.test(path.trim());
}

export interface PendingNote {
  path: string;
  /**
   * What to write on the window's title bar until it has read the file itself.
   * A window that opens saying "Note" for a second and then renames itself is
   * worse than one that opens with the name already on it.
   */
  title?: string;
  /**
   * A window of its OWN rather than a tab in the Notes app — the shape Tony
   * asked for (2026-09-09, « affiche la vue détachée »): the document's name
   * on the title bar, its own place on the board.
   */
  detached: boolean;
}

/**
 * One line in the app journal per request.
 *
 * 🚨 This path had NO instrument at all, and it is a chain of four hops across
 * three files — the card, this module, the Notes app, the canvas. When it does
 * not open a window, nothing anywhere says which hop stopped, and "ça
 * s'affiche pas" is then unanswerable without guessing. `logs.note` is the
 * renderer's way into MAIN's journal, which is the one the log viewer reads
 * (a renderer `console.warn` does not reach it) — the same instrument that
 * found the What's-New bug.
 */
function journal(text: string): void {
  try {
    (globalThis as { window?: { mnemo?: { logs?: { note?: (t: string) => void } } } })
      .window?.mnemo?.logs?.note?.(text);
  } catch (err) {
    // Swallowed ON PURPOSE, and only here: the preload's own contract is that
    // a note must never delay or break the thing it describes. Re-raising
    // would let a broken journal take the document with it.
    void err;
  }
}

let pending: PendingNote | null = null;

/**
 * Ask for a document to be opened in the Notes app.
 *
 * 🚨 It goes through the app rather than straight to `requestDetachNote`, and
 * that is not indirection for its own sake: the invariant "one editor per file"
 * is held by the CALLER of that function, not by its handler. The Notes app's
 * own detach button does `closeTab(...).then(() => requestDetachNote(...))`.
 * Detaching a file that is already open as a TAB would put two autosaving
 * editors over it, and the one that saved last would overwrite the other's
 * paragraph with no merge and no warning. Only the app knows its own tabs, so
 * only the app gets to decide.
 *
 * Returns false when the path is not one Notes can render, so the caller can
 * say why instead of watching nothing happen.
 */
export function openNoteInApp(path: string, opts: { title?: string; detached?: boolean } = {}): boolean {
  const target = path.trim();
  if (!target || !isOpenableInNotes(target)) {
    journal(`[note-open] refused, Notes cannot render it: ${path}`);
    return false;
  }
  pending = {
    path: target,
    title: typeof opts.title === 'string' && opts.title.trim() ? opts.title.trim() : undefined,
    // Detached by default: every caller today wants the document in a window
    // of its own, and a default that has to be passed everywhere is a default
    // one caller will forget.
    detached: opts.detached !== false,
  };
  journal(`[note-open] asked detached=${pending.detached} path=${target} notesApps=${notesApps}`);
  if (typeof window === 'undefined') return true;
  if (pending.detached && notesApps === 0) {
    // No Notes app on the board means no tab over this file, so the window
    // of its own opens straight away and the workspace stays closed (Tony,
    // 2026-10-10: « que le widget de la note »). Nothing is left pending: a
    // later Notes mount must not reopen it.
    const plan = planNoteOpen(pending, []);
    pending = null;
    if (plan.kind === 'detach') window.dispatchEvent(new CustomEvent(DETACH_NOTE_EVENT, { detail: { path: target, title: plan.title } }));
    return true;
  }
  // A Notes app is mounted: it holds the tabs, so it decides. For a detached
  // request it is only told to look, and stays where it is behind; it fronts
  // itself only when the file turns out to be one of its tabs.
  if (!pending.detached) window.dispatchEvent(new CustomEvent(OPEN_NOTE_EVENT));
  window.dispatchEvent(new CustomEvent(NOTE_TARGET_EVENT));
  return true;
}

/** Mounted Notes apps. Only they know their tabs, so only they can rule out a second editor. */
let notesApps = 0;

/**
 * A Notes app says it is on the board; the returned function says it left.
 * Called from the app's own mount effect.
 */
export function registerNotesApp(): () => void {
  notesApps += 1;
  let gone = false;
  return () => {
    if (gone) return;
    gone = true;
    notesApps -= 1;
  };
}

/**
 * How many Notes apps are on the board. A writer from outside (the orb's
 * « ajoute à ma note… ») refuses while one is: only the app knows its tabs,
 * and a tab over the file would overwrite the paragraph at its next autosave.
 */
export function notesAppsOnBoard(): number {
  return notesApps;
}

/**
 * Show ONE note, read-only, in a window of its own — the other half of
 * `openNoteInApp` above, and the one most callers actually want.
 *
 * 🚨 Same boolean contract as its sibling, and that is the whole point of it
 * existing rather than each caller dispatching the event itself: it returns
 * false when Notes cannot render the path, so a caller can fall back to the OS
 * instead of opening a reader onto something it will draw as gibberish. The
 * cockpit card depends on exactly that — a press that opens nothing is worse
 * than a press that opens Notepad.
 *
 * No pending stash, unlike `openNoteInApp`: the reader window is created BY
 * this event and is handed the path in the event itself, so there is no
 * mounted-too-late race to work around.
 */
export function previewNote(path: string, opts: { title?: string } = {}): boolean {
  const target = path.trim();
  if (!target || !isOpenableInNotes(target)) {
    journal(`[note-open] preview refused, Notes cannot render it: ${path}`);
    return false;
  }
  const title = typeof opts.title === 'string' && opts.title.trim() ? opts.title.trim() : undefined;
  journal(`[note-open] preview asked path=${target}`);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PREVIEW_NOTE_EVENT, { detail: { path: target, title } }));
  }
  return true;
}

/** The document waiting to be opened, if any. Clears it. */
export function takePendingNote(): PendingNote | null {
  const p = pending;
  pending = null;
  return p;
}

/** Tests only. */
export function resetPendingNoteForTests(): void {
  pending = null;
  notesApps = 0;
}

export type NoteOpenPlan =
  /** Open (or reveal) it as a tab in the Notes app. */
  | { kind: 'tab' }
  /** Pull it out into a window of its own, under this title. */
  | { kind: 'detach'; title: string };

/**
 * What to do with a pending request, given the tabs the Notes app holds.
 *
 * Pure and separate from the component because it carries the one guard in
 * this whole path that cannot be seen by reading the call site:
 *
 * 🚨 A file ALREADY OPEN AS A TAB is revealed, never detached. The Notes app's
 * own detach button does `closeTab(...).then(detach)` for a reason — two
 * editors over one file both autosave, and the one that saves last overwrites
 * the other's paragraph with no merge and no warning. Reproducing that dance
 * from here would also reproduce its unsaved-changes prompt, so "it is already
 * open in this window" is the honest answer instead.
 *
 * The title falls back to the file's own name: a window that opens saying
 * "Note" and renames itself a beat later is worse than one that opens with the
 * name already on it.
 */
export function planNoteOpen(target: PendingNote, openTabPaths: readonly string[]): NoteOpenPlan {
  if (!target.detached) return { kind: 'tab' };
  if (openTabPaths.includes(target.path)) return { kind: 'tab' };
  const named = target.title
    ?? target.path.split(/[\\/]/).filter(Boolean).pop()
    ?? 'Note';
  return { kind: 'detach', title: named };
}
