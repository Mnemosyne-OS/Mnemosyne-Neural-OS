// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NoteReader — one note, read-only, and nothing else opened.
 *
 * Clicking a `.md` link in a chat reply, a captured page or an analysis used to
 * dispatch `mnemo:open-note`, which opens the whole Notes application: its
 * explorer, its panes, its editor, its toolbar. Following a reference is not
 * the same act as sitting down to write, and the second one should not be the
 * price of the first.
 *
 * Inside the Notes app a link still navigates the app — that is the one place
 * where opening the workspace is the right answer, because you are already in
 * it. Everywhere else a link now opens this.
 *
 * Read-only is the whole point, so there is no editor here to disable: the file
 * is fetched and rendered. The one way out is the button that hands the note
 * to the Notes app, which is the deliberate act. One exception, on a gesture:
 * a title a writer proposed and the person keeps, written by the bar
 * (NoteTitleProposal) only when no writer holds the file (doc 31 §14.8).
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ExternalLink, FileText } from 'lucide-react';
import MiniMarkdown from '../MiniMarkdown';
import { useI18n } from '../../../i18n/useI18n';
import { NOTE_WRITTEN_EVENT, OPEN_NOTE_EVENT, previewNote, sameNotePath } from '../../../lib/noteDeepLink';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import NoteTitleProposal from './NoteTitleProposal';
import { parseFrontmatter } from './NotesAppUtils';
import NoteProperties from '../explorer/NoteProperties';
import { splitNote } from '../explorer/noteText';

/** Under this distance from the bottom, a reader follows what is added there. */
const FOLLOW_BOTTOM_PX = 48;


interface Props {
  path: string;
  /** Title the caller already knew, if it knew one. */
  initialTitle?: string;
}

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; text: string }
  | { kind: 'failed'; why: string };

/**
 * The text without a leading front matter block: the note's metadata, not
 * words to read (doc 31 §14.7). The Notes app's own parser, one reading.
 */
function withoutFrontMatter(text: string): string {
  return parseFrontmatter(text).markdown;
}

/** The front matter block itself, shown as properties above the text. */
function frontMatterOf(text: string): string {
  return splitNote(text.replace(/\r\n/g, '\n')).head;
}

/**
 * The body without a leading `# H1` that only repeats the window's title.
 * The window already names the note twice (shell bar and header); an agent
 * that writes `# Title` and shows it under the same title made it three.
 * Compared trimmed and case-insensitively; any other first heading stays.
 */
function withoutRepeatedTitle(markdown: string, title: string): string {
  const want = title.trim().toLowerCase();
  if (!want) return markdown;
  const m = /^\s*#[ \t]+(.+?)[ \t]*#*[ \t]*(?:\r?\n|$)/.exec(markdown);
  if (!m || (m[1] ?? '').trim().toLowerCase() !== want) return markdown;
  return markdown.slice(m[0].length);
}

/** The file name without its extension — what a human calls the note. */
function nameOf(path: string): string {
  const base = path.split(/[\\/]/).pop() ?? path;
  return base.replace(/\.mdx?$/i, '');
}

export default function NoteReader({ path, initialTitle }: Props) {
  const { t } = useI18n();
  const [state, setState] = useState<State>({ kind: 'loading' });
  // [DOC-31 §14] Bumped when a writer says this file changed: read it again.
  const [revision, setRevision] = useState(0);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  /** The reader was at the bottom before the new text came: it stays there. */
  const followRef = useRef(false);

  useEffect(() => {
    const onWritten = (e: Event) => {
      const changed = (e as CustomEvent<{ path?: unknown }>).detail?.path;
      if (typeof changed !== 'string' || !sameNotePath(changed, path)) return;
      const el = bodyRef.current;
      followRef.current = !!el && el.scrollHeight - el.scrollTop - el.clientHeight < FOLLOW_BOTTOM_PX;
      setRevision(r => r + 1);
    };
    window.addEventListener(NOTE_WRITTEN_EVENT, onWritten);
    return () => window.removeEventListener(NOTE_WRITTEN_EVENT, onWritten);
  }, [path]);

  // A new path starts from « loading »; a re-read of the same one keeps the
  // text on screen until the new one arrives (no flash on every sentence).
  useEffect(() => { setState({ kind: 'loading' }); setRevision(0); }, [path]);

  useLayoutEffect(() => {
    if (!followRef.current || state.kind !== 'ready') return;
    followRef.current = false;
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [state]);

  useEffect(() => {
    let cancelled = false;
    // Bounded (rule 9). The three states below have no fourth: a read that
    // never settles leaves "loading" on screen for the life of the window, and
    // "still opening it" is not something a reader can ever stop believing.
    withIpcTimeout(window.mnemo.dialog.readFile(path), 'dialog.readFile')
      .then((res) => {
        if (cancelled) return;
        if (res.success && typeof res.content === 'string') {
          setState({ kind: 'ready', text: res.content });
          return;
        }
        // Named, never blank: a reader that shows nothing is indistinguishable
        // from a note that is empty, and one of those is the user's fault.
        setState({ kind: 'failed', why: res.error || t('notes.reader.unreadable') });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const why = err instanceof Error ? err.message : String(err);
        console.warn('[note-reader] could not read', path, why);
        setState({ kind: 'failed', why });
      });
    return () => { cancelled = true; };
  }, [path, t, revision]);

  const title = initialTitle || nameOf(path);
  const body = state.kind === 'ready' ? withoutRepeatedTitle(withoutFrontMatter(state.text), title) : '';

  return (
    <div className="note-reader">
      <header className="note-reader-head">
        <FileText size={13} />
        <span className="note-reader-title" title={path}>{title}</span>
        <button
          type="button"
          className="note-reader-open"
          title={t('notes.reader.openInNotesTitle')}
          onClick={() => {
            // The same stash the markdown link used to set: a Notes app opened
            // BY this event has not mounted yet when the event fires, and would
            // otherwise lose the note it was opened for.
            try {
              sessionStorage.setItem('mnemo:pending-open-note', path);
            } catch (err) {
              // A private window or a full store. The event below still fires,
              // so Notes opens — it just may open on nothing, which is worth a
              // line rather than a shrug.
              console.warn('[note-reader] could not stash the pending note:', err);
            }
            window.dispatchEvent(new CustomEvent(OPEN_NOTE_EVENT, { detail: { path } }));
          }}
        >
          {t('notes.reader.openInNotes')} <ExternalLink size={12} />
        </button>
      </header>
      {/* [DOC-31 §14.8] A title a writer proposes for this note: keep, change or dismiss. */}
      <NoteTitleProposal path={path} />

      <div className="note-reader-body" ref={bodyRef}>
        {state.kind === 'loading' && <p className="note-reader-note">{t('notes.reader.loading')}</p>}
        {state.kind === 'failed' && <p className="note-reader-note note-reader-error" role="alert">{state.why}</p>}
        {state.kind === 'ready' && <NoteProperties head={frontMatterOf(state.text)} body={state.text} label={t('explorer.note.properties')} />}
        {state.kind === 'ready' && (
          body.trim()
            // 🚨 A link inside a note opens ANOTHER reader, not the Notes
            // application. Without this the file this component exists to
            // avoid opening was one click away inside itself — the header's
            // button is the deliberate act, and it is the only one.
            ? <MiniMarkdown text={body} onNoteLink={(p) => { void previewNote(p); }} />
            // An empty file is a fact about the note, not a failure of the reader.
            // A note made only of properties shows them above, and is not "empty".
            : frontMatterOf(state.text) ? null : <p className="note-reader-note">{t('notes.reader.empty')}</p>
        )}
      </div>
    </div>
  );
}
