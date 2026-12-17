// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notesAgentHandlers — Notes on the agent door (doc 149 §19), so the orb
 * drives it by voice: a note taken by the words of its title.
 *
 * The notes are the files of the Notes app's folder (`<workspace>/notes`, the
 * folder `useNotesExplorer` reads), walked here with a ceiling. A note is
 * opened through the Notes app's own door (`openNoteInApp`: one editor per
 * file), and written the way the app writes one: its front matter
 * (`buildNoteFrontmatter`) and `dialog.writeFile`.
 *
 * 🚨 Adding to a note is refused while any editor may hold it — a Notes window
 *    on the board (only it knows its tabs) or the note's own window: two
 *    editors on one file and the next autosave drops the paragraph. The
 *    refusal is said to the person (TO_PERSON), never retried by a planner.
 * ⛔ No delete, no rename: never by voice.
 *
 * @module components/canvas/builtinApps/notesAgentHandlers
 */
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { isOpenableInNotes, notesAppsOnBoard, openNoteInApp } from '../../../lib/noteDeepLink';
import { detachedNotePaths } from '../../widgets/notes/detachedNotes';
import { buildNoteFrontmatter, SKIPPED_DIRS } from '../../widgets/notes/NotesAppUtils';
import { pickByWords, spokenList } from './builtinMatch';
import { fail, type BuiltinHandler } from './todoAgentHandlers';
import { words } from '../../../../../shared/orb/orbText';

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const done = (result: Record<string, unknown>) => ({ ok: true as const, result });

/** The walk's ceilings: a voice gesture never reads a whole disk. */
export const NOTES_MAX_DIRS = 80;
export const NOTES_MAX_FILES = 2000;
/** How many notes a search reads the text of. */
export const SEARCH_MAX_READS = 400;
const READ_BATCH = 8;
const SPOKEN_NOTES = 5;
/** How many notes one `list` answer carries, by default and at most. */
export const NOTES_LIST_DEFAULT = 20;
export const NOTES_LIST_MAX = 50;
/** The longest excerpt a `list` item carries, in characters. */
export const EXCERPT_MAX = 120;

/** `mtime` is the last change in ms, when the folder listing gave it. */
export interface NoteRef { path: string; title: string; mtime?: number }

const slash = (p: string) => p.replace(/\\/g, '/');
const titleOf = (name: string) => name.replace(/\.(md|mdx|txt|rst|adoc)$/i, '');

/** The Notes app's folder, or null when the workspace has no root. */
export async function notesRoot(): Promise<string | null> {
  const cfg = await withIpcTimeout(window.mnemo.vault.getConfig(), 'vault.getConfig');
  const root = cfg && typeof cfg.rootPath === 'string' && cfg.rootPath ? cfg.rootPath : null;
  return root ? `${slash(root).replace(/\/+$/, '')}/notes` : null;
}

/** The notes under the folder, breadth first (the shallow ones are the ones looked for). */
export async function listNotes(root: string): Promise<{ notes: NoteRef[]; cut: boolean }> {
  const notes: NoteRef[] = [];
  let frontier = [root];
  let dirs = 0;
  let cut = false;
  while (frontier.length && !cut) {
    const next: string[] = [];
    for (const dir of frontier) {
      if (dirs >= NOTES_MAX_DIRS) { cut = true; break; }
      dirs++;
      const res = await withIpcTimeout(window.mnemo.dialog.readDir(dir), 'dialog.readDir');
      if (!res.success || !res.files) {
        if (dir === root) throw new Error(`the notes folder could not be read: ${res.error ?? 'unknown'}`);
        console.warn(`[NOTES-AGENT] ${dir} unreadable, skipped:`, res.error);
        continue;
      }
      for (const f of res.files) {
        if (f.name.startsWith('.')) continue;
        if (f.isDirectory) { if (!SKIPPED_DIRS.has(f.name)) next.push(f.path); continue; }
        if (!isOpenableInNotes(f.name)) continue;
        if (notes.length >= NOTES_MAX_FILES) { cut = true; break; }
        notes.push({ path: f.path, title: titleOf(f.name), ...(typeof f.mtime === 'number' && Number.isFinite(f.mtime) ? { mtime: f.mtime } : {}) });
      }
    }
    frontier = next;
  }
  return { notes, cut };
}

async function withNotes(): Promise<{ ok: true; root: string; notes: NoteRef[]; cut: boolean } | { ok: false; error: string }> {
  try {
    const root = await notesRoot();
    if (!root) return { ok: false, error: 'NO_NOTES_FOLDER: the workspace has no folder yet; the person opens Notes once' };
    const { notes, cut } = await listNotes(root);
    if (cut) console.warn(`[NOTES-AGENT] the walk stopped at its ceiling (${NOTES_MAX_DIRS} folders, ${NOTES_MAX_FILES} files)`);
    return { ok: true, root, notes, cut };
  } catch (err) {
    return { ok: false, error: `NOTES_UNREADABLE: ${err instanceof Error ? err.message : String(err)}` };
  }
}

const pickNote = (ref: string, notes: readonly NoteRef[]) => pickByWords(ref, notes, (n) => n.title, { one: 'note', many: 'notes', code: 'NO_NOTE' });

/**
 * A note's place inside the Notes folder (« projets/idées vidéo.md »): the
 * `note` value `list` gives and `open` takes. Unlike a title it names ONE
 * file, so two notes with the same title in two folders are told apart.
 */
export function noteKey(root: string, path: string): string {
  const base = `${slash(root).replace(/\/+$/, '')}/`;
  const p = slash(path);
  return p.toLowerCase().startsWith(base.toLowerCase()) ? p.slice(base.length) : p;
}

/** The note `ref` names exactly, by its `noteKey` or its full path (case and slashes ignored), or null. */
function noteByKey(ref: string, root: string, notes: readonly NoteRef[]): NoteRef | null {
  const want = slash(ref).toLowerCase();
  if (!want) return null;
  return notes.find((n) => noteKey(root, n.path).toLowerCase() === want || slash(n.path).toLowerCase() === want) ?? null;
}

/**
 * One line that tells a note from the others: the first line of text after the
 * front matter, its Markdown marks dropped, a heading that only repeats the
 * title skipped, cut at EXCERPT_MAX. Empty when the note holds nothing else.
 */
export function noteExcerpt(content: string, title: string): string {
  const body = content.replace(/^\uFEFF/, '').replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, '');
  const titleWords = words(title).join(' ');
  for (const raw of body.split(/\r?\n/)) {
    const heading = /^\s*#{1,6}\s/.test(raw);
    const line = raw.replace(/^\s*(?:#{1,6}|[-*+>]|\d+[.)])\s+/, '').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
    if (!line) continue;
    if (heading && words(line).join(' ') === titleWords) continue;
    return line.length > EXCERPT_MAX ? `${line.slice(0, EXCERPT_MAX - 1)}…` : line;
  }
  return '';
}

/** A whole number from an argument, inside [min, max], else the default. */
function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.floor(v))) : fallback;
}

/** A title as a file name: the characters no file system takes are dropped. */
export function noteFileName(title: string): string {
  return title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
}

/** Whether an editor may hold this file: a Notes window on the board, or the note's own window. */
function heldByAnEditor(path: string): boolean {
  if (notesAppsOnBoard() > 0) return true;
  const want = slash(path).toLowerCase();
  return [...detachedNotePaths()].some((p) => slash(p).toLowerCase() === want);
}

export const NOTES_HANDLERS: Record<string, BuiltinHandler> = {
  open: async (a, ctx) => {
    const listed = await withNotes();
    if (!listed.ok) return fail(listed.error);
    // The `note` value of a list answer names one file: taken before the words of the titles.
    const exact = noteByKey(str(a.note), listed.root, listed.notes);
    const found = exact ? { ok: true as const, item: exact } : pickNote(str(a.note), listed.notes);
    if (!found.ok) return fail(found.error);
    if (!openNoteInApp(found.item.path, { title: found.item.title })) return fail(`NOT_A_NOTE: ${found.item.path} does not open in Notes`);
    return done({ title: found.item.title, path: found.item.path, say: ctx.t('voiceAgent.builtin.noteOpened', { title: found.item.title }) });
  },

  /**
   * The most recent notes, for a remote that shows them to pick one (doc 258).
   * Only the notes of the answer are read, for their one-line excerpt; nothing
   * else of a note's text leaves. An unreadable note keeps its place with no
   * excerpt (null), never fails the list.
   */
  list: async (a) => {
    const limit = clampInt(a.limit, 1, NOTES_LIST_MAX, NOTES_LIST_DEFAULT);
    const listed = await withNotes();
    if (!listed.ok) return fail(listed.error);
    const want = words(str(a.query));
    const matching = want.length
      ? listed.notes.filter((n) => { const have = words(n.title).join(' '); return want.every((w) => have.includes(w)); })
      : listed.notes;
    // Newest first; a note whose date was not read goes last, never as the oldest.
    const sorted = [...matching].sort((x, y) => (y.mtime ?? -Infinity) - (x.mtime ?? -Infinity) || x.title.localeCompare(y.title));
    const page = sorted.slice(0, limit);
    const excerpts: Array<string | null> = [];
    for (let i = 0; i < page.length; i += READ_BATCH) {
      const slice = page.slice(i, i + READ_BATCH);
      excerpts.push(...await Promise.all(slice.map((n) => withIpcTimeout(window.mnemo.dialog.readFile(n.path), 'dialog.readFile').then(
        (r) => (r.success && typeof r.content === 'string' ? noteExcerpt(r.content, n.title) : null),
        (err: unknown) => { console.warn(`[NOTES-AGENT] ${n.path} unreadable, listed without excerpt:`, err); return null; },
      ))));
    }
    return done({
      total: matching.length,
      // The walk stopped at its ceiling: older or deeper notes may be missing.
      ...(listed.cut ? { cut: true } : {}),
      notes: page.map((n, i) => ({
        note: noteKey(listed.root, n.path),
        title: n.title,
        path: n.path,
        modified: n.mtime !== undefined ? new Date(n.mtime).toISOString() : null,
        excerpt: excerpts[i] ?? null,
      })),
    });
  },

  create: async (a, ctx) => {
    const title = str(a.title);
    const name = noteFileName(title);
    if (!name) return fail('BAD_ARG: say the note\'s title');
    const listed = await withNotes();
    if (!listed.ok) return fail(listed.error);
    const same = listed.notes.find((n) => words(n.title).join(' ') === words(name).join(' '));
    if (same) return fail(`EXISTS: a note "${same.title}" already exists; open it or append to it`);
    const path = `${listed.root}/${name}.md`;
    const text = str(a.text);
    // The Notes app's own shape: its front matter, the title as a heading, then the text.
    const content = `${buildNoteFrontmatter(title, '', [])}\n# ${title}\n\n${text ? `${text}\n` : ''}`;
    const res = await withIpcTimeout(window.mnemo.dialog.writeFile(path, content), 'dialog.writeFile').catch((err: unknown) => ({ success: false, error: err instanceof Error ? err.message : String(err) }));
    if (!res.success) return fail(`WRITE_FAILED: the note "${title}" could not be written (${res.error ?? 'unknown'})`);
    openNoteInApp(path, { title });
    return done({ title, path, say: ctx.t('voiceAgent.builtin.noteCreated', { title }) });
  },

  append: async (a, ctx) => {
    const text = str(a.text);
    if (!text) return fail('BAD_ARG: say what to add');
    const listed = await withNotes();
    if (!listed.ok) return fail(listed.error);
    const found = pickNote(str(a.note), listed.notes);
    if (!found.ok) return fail(found.error);
    const note = found.item;
    if (heldByAnEditor(note.path)) return fail(`TO_PERSON: ${ctx.t('voiceAgent.builtin.noteHeld', { title: note.title })}`);
    const read = await withIpcTimeout(window.mnemo.dialog.readFile(note.path), 'dialog.readFile').catch((err: unknown) => ({ success: false, content: undefined, error: err instanceof Error ? err.message : String(err) }));
    if (!read.success || typeof read.content !== 'string') return fail(`NOTES_UNREADABLE: "${note.title}" could not be read (${read.error ?? 'unknown'})`);
    const content = `${read.content.replace(/\s+$/, '')}\n\n${text}\n`;
    const res = await withIpcTimeout(window.mnemo.dialog.writeFile(note.path, content), 'dialog.writeFile').catch((err: unknown) => ({ success: false, error: err instanceof Error ? err.message : String(err) }));
    if (!res.success) return fail(`WRITE_FAILED: "${note.title}" could not be written (${res.error ?? 'unknown'})`);
    return done({ title: note.title, path: note.path, say: ctx.t('voiceAgent.builtin.noteAppended', { title: note.title }) });
  },

  search: async (a, ctx) => {
    const query = str(a.query);
    const want = words(query);
    if (!want.length) return fail('BAD_ARG: say the words to find');
    const listed = await withNotes();
    if (!listed.ok) return fail(listed.error);
    const holds = (text: string) => { const have = words(text).join(' '); return want.every((w) => have.includes(w)); };
    const hits = new Map<string, NoteRef>();
    for (const n of listed.notes) if (holds(n.title)) hits.set(n.path, n);
    // The text of the notes, a few at a time and bounded: a title hit is never read again.
    const toRead = listed.notes.filter((n) => !hits.has(n.path)).slice(0, SEARCH_MAX_READS);
    for (let i = 0; i < toRead.length; i += READ_BATCH) {
      const slice = toRead.slice(i, i + READ_BATCH);
      const read = await Promise.all(slice.map((n) => withIpcTimeout(window.mnemo.dialog.readFile(n.path), 'dialog.readFile').then(
        (r) => (r.success && typeof r.content === 'string' && holds(r.content) ? n : null),
        (err: unknown) => { console.warn(`[NOTES-AGENT] ${n.path} unreadable, skipped:`, err); return null; },
      )));
      for (const n of read) if (n) hits.set(n.path, n);
    }
    const found = [...hits.values()];
    if (!found.length) return done({ query, notes: [], say: ctx.t('voiceAgent.builtin.noteNotFound', { query }) });
    const only = found.length === 1 ? found[0] : undefined;
    if (only) {
      openNoteInApp(only.path, { title: only.title });
      return done({ query, notes: [only.title], opened: only.title, say: ctx.t('voiceAgent.builtin.noteOpened', { title: only.title }) });
    }
    const more = (n: number) => ctx.t('voiceAgent.builtin.more', { count: n });
    return done({ query, notes: found.map((n) => n.title), say: ctx.t('voiceAgent.builtin.noteFound', { count: found.length, titles: spokenList(found.map((n) => n.title), SPOKEN_NOTES, more) }) });
  },
};

