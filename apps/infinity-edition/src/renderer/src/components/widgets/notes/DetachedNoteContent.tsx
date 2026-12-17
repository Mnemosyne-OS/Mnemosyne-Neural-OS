// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DetachedNoteContent — one note, one window, nothing else.
 *
 * A note pulled out of the Notes app (« extraire une note du widget sur un autre
 * widget à part ») so it can be written next to whatever it is about — a chat, a
 * board, the image studio — instead of behind a tree and a tab strip.
 *
 * ## What it owns, and what it refuses to own
 *
 * It owns the note's text between two disk writes: it reads the file on mount,
 * holds title / spine / tags / markdown, and writes the whole file back on the
 * editor's own debounce. It owns nothing else — no tree, no tabs, no split.
 *
 * 🚨 **It is the only writer while it lives.** Two editors over one file both
 * autosaving a second apart would silently overwrite each other's paragraph,
 * and a note is a file: there is no merge and the loser's text is gone. So the
 * window claims the path in `detachedNotes` for as long as it is mounted, and
 * the Notes app answers a request to open a claimed note by flying to this
 * window instead of building a tab for it.
 *
 * ## The three states, and the one that is easy to get wrong
 *
 * Loading, failed, and ready. A read that FAILS must not land in the editor as
 * an empty note: the first debounce would then write that emptiness to disk and
 * the file would be gone for real. A failed read shows the error and mounts no
 * editor at all.
 *
 * Backlinks are declared UNSCANNED rather than reported as none: the scan reads
 * every note in the tree and this window has no tree. The resonance panel does
 * get its real answer — the topology is one call, and its own three states
 * (loading / empty map / no neighbour) are already honest.
 *
 * @module widgets/notes/DetachedNoteContent
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import NoteEditor from './NoteEditor';
import NotesNoticeBar from './NotesNoticeBar';
import { NotesNoticeProvider, useNotesNotices } from './useNotesNotices';
import { useNotesGraphData } from './useNotesGraphData';
import { buildNoteFrontmatter, parseFrontmatter } from './NotesAppUtils';
import { resonanceFor, type ResonanceTopology } from './notesResonance';
import { layoutForWidth, RIBBON_W } from './notesLayout';
import {
  NOTE_RENAMED_EVENT, registerDetachedNote, releaseDetachedNote, renameDetachedNote,
  takeNoteHandover,
} from './detachedNotes';
import { useI18n } from '../../../i18n/useI18n';
import { SAVED_STATUS_MS, type SaveStatus } from './useNoteTabLifecycle';

export interface DetachedNoteContentProps {
  /** Absolute path of the note this window holds. */
  path: string;
  /** The window's canvas id — what it claims the path with. */
  widgetId: string;
  /** Told the note's declared title, so the title bar can wear it. */
  onTitle?: (title: string) => void;
}

export default function DetachedNoteContent(props: DetachedNoteContentProps) {
  // The notice bar is the window's own: a detached editor that logged its save
  // failures to the console would be exactly the silence the notes app spent a
  // release removing.
  const { notices, notify, dismiss } = useNotesNotices();
  const { t } = useI18n();
  return (
    <NotesNoticeProvider value={notify}>
      <Body {...props} notify={notify} />
      <NotesNoticeBar notices={notices} onDismiss={dismiss} t={t} />
    </NotesNoticeProvider>
  );
}

function Body({
  path, widgetId, onTitle, notify,
}: DetachedNoteContentProps & { notify: (kind: 'error' | 'info', message: string) => void }) {
  const { t } = useI18n();

  /** The file this window currently holds — a rename in the tree moves it. */
  const [livePath, setLivePath] = useState(path);
  const [state, setState] = useState<'loading' | 'error' | 'ready'>('loading');
  const [readError, setReadError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [spine, setSpine] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [markdown, setMarkdown] = useState('');
  // Header lines this window does not edit (another tool's properties): kept
  // to be written back as read, never shown here, so a ref and not state.
  const frontmatterExtra = useRef('');
  const [tagInput, setTagInput] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus | null>(null);
  // Same rule as the app's lifecycle: the timer that clears "saved" is held so
  // a LATER error is never wiped by an earlier success's clear.
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showStatus = useCallback(function showStatusImpl(status: SaveStatus | null) {
    if (savedTimerRef.current) {
      clearTimeout(savedTimerRef.current);
      savedTimerRef.current = null;
    }
    setSaveStatus(status);
    if (status === 'saved') {
      savedTimerRef.current = setTimeout(() => {
        savedTimerRef.current = null;
        setSaveStatus(null);
      }, SAVED_STATUS_MS);
    }
  }, []);
  useEffect(() => () => {
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
  }, []);

  /*
   * How much room this window has, so the inspector leaves before the writing
   * column does. No sidebar and no ribbon here, so the whole box is the editor:
   * the ribbon's width is added back for the shared model to subtract.
   */
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [boxWidth, setBoxWidth] = useState(0);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    // A zero means "cannot be measured right now", never "narrowest possible".
    const read = () => setBoxWidth(prev => (el.clientWidth > 0 ? el.clientWidth : prev));
    const ro = new ResizeObserver(read);
    ro.observe(el);
    read();
    return () => ro.disconnect();
  }, [state]);
  const layout = useMemo(
    () => layoutForWidth({
      width: boxWidth > 0 ? boxWidth + RIBBON_W : 0,
      preferredSidebar: 0,
      wantsSidebar: false,
    }),
    [boxWidth],
  );

  // Claimed for as long as this window is mounted, and given back when it is
  // not — an unmount is a desktop switch as much as a close.
  useEffect(() => {
    registerDetachedNote(livePath, widgetId);
    return () => { releaseDetachedNote(livePath, widgetId); };
  }, [livePath, widgetId]);

  /** The notes root, for the inspector's export/translate panels. */
  const [notesDir, setNotesDir] = useState<string | null>(null);
  useEffect(function readNotesDir() {
    let cancelled = false;
    (async () => {
      try {
        const cfg = await window.mnemo.vault.getConfig();
        const root = typeof cfg?.rootPath === 'string' ? cfg.rootPath : null;
        if (!cancelled) setNotesDir(root ? `${root.replace(/\\/g, '/')}/notes` : null);
      } catch (err) {
        // Not fatal: the editor works, only the panels that need a root are
        // reduced. Said out loud rather than swallowed.
        console.warn('[DetachedNote] Could not read the workspace path:', err);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // ── Read ──────────────────────────────────────────────────────────────────
  useEffect(function readNote() {
    let cancelled = false;
    /*
     * The editor that just let this note go hands over what it held. Taking it
     * removes the race with the tab's own save (see stashNoteHandover): the
     * window starts from the newest text rather than from a file that may not
     * have been written yet.
     */
    const handed = takeNoteHandover(livePath, widgetId);
    if (handed) {
      setTitle(handed.title || livePath.split('/').pop()?.replace(/\.md$/i, '') || t('notes.untitledNote'));
      setSpine(handed.spine);
      setTags(handed.tags);
      setMarkdown(handed.markdown);
      setReadError(null);
      setState('ready');
      return;
    }
    setState('loading');
    (async () => {
      try {
        const res = await window.mnemo.dialog.readFile(livePath);
        if (cancelled) return;
        if (!res.success || res.content === undefined) {
          // 🚨 No editor on a failed read. Mounting one would show an empty
          // note, and the first debounce would write that emptiness over the
          // file this window was opened to protect.
          console.error(`[DetachedNote] Could not read ${livePath}:`, res.error);
          setReadError(res.error ?? '');
          setState('error');
          return;
        }
        const parsed = parseFrontmatter(res.content);
        const name = parsed.title || livePath.split('/').pop()?.replace(/\.md$/i, '') || t('notes.untitledNote');
        setTitle(name);
        setSpine(parsed.spine);
        setTags(parsed.tags);
        frontmatterExtra.current = parsed.extra;
        setMarkdown(parsed.markdown);
        setReadError(null);
        setState('ready');
      } catch (err) {
        if (cancelled) return;
        console.error(`[DetachedNote] Error reading ${livePath}:`, err);
        setReadError(String(err));
        setState('error');
      }
    })();
    return () => { cancelled = true; };
  }, [livePath, widgetId, t]);

  useEffect(() => { if (state === 'ready') onTitle?.(title); }, [state, title, onTitle]);

  /**
   * The tree renamed the file under this window.
   *
   * Without this the editor would keep writing to the old path and RECREATE the
   * note the user just renamed — two files, one of them a ghost.
   */
  useEffect(() => {
    const onRenamed = (e: Event) => {
      const d = (e as CustomEvent).detail as { oldPath?: string; newPath?: string } | undefined;
      if (!d?.oldPath || !d?.newPath) return;
      // The note itself, or a FOLDER above it that moved: either way the file
      // this window writes to is somewhere else now.
      const under = livePath === d.oldPath || livePath.startsWith(d.oldPath + '/');
      if (!under) return;
      const next = d.newPath + livePath.slice(d.oldPath.length);
      renameDetachedNote(livePath, next, widgetId);
      setLivePath(next);
      notify('info', t('notes.detached.followedRename'));
    };
    window.addEventListener(NOTE_RENAMED_EVENT, onRenamed);
    return () => window.removeEventListener(NOTE_RENAMED_EVENT, onRenamed);
  }, [livePath, widgetId, notify, t]);

  // ── Write ─────────────────────────────────────────────────────────────────
  /*
   * Read at save time rather than listed as dependencies: the editor calls
   * `onSave` from a debounce whose closure was made a second ago, and a save
   * that captured the tags as they were then would write the old ones back.
   */
  const metaRef = useRef({ title, spine, tags, markdown });
  metaRef.current = { title, spine, tags, markdown };

  const save = useCallback(async function saveImpl(content?: string) {
    if (state !== 'ready') return;
    const meta = metaRef.current;
    const body = content ?? meta.markdown;
    try {
      showStatus('saving');
      const full = buildNoteFrontmatter(meta.title || t('notes.untitledNote'), meta.spine, meta.tags, frontmatterExtra.current) + body;
      const res = await window.mnemo.dialog.writeFile(livePath, full);
      if (!res?.success) {
        // A write that fails without throwing used to be indistinguishable from
        // one that worked: the note stayed on screen as if it were saved.
        console.error('[DetachedNote] Save failed:', livePath, res?.error);
        showStatus('error');
        notify('error', t('notes.detached.saveFailed', { error: res?.error ?? '' }));
        return;
      }
      setMarkdown(body);
      showStatus('saved');
      // The tree, the tabs and the semantic map live in the other window: tell
      // them the file moved on disk rather than leaving them showing stale text.
      window.dispatchEvent(new CustomEvent('mnemo:note-updated', { detail: { path: livePath } }));
    } catch (err) {
      console.error('[DetachedNote] Save error:', livePath, err);
      showStatus('error');
      notify('error', t('notes.detached.saveFailed', { error: String(err) }));
    } finally {
    }
  }, [livePath, state, t, notify, showStatus]);

  // ── The one panel that CAN be answered honestly here ──────────────────────
  const { semanticTopology, semanticMapState, loadSemanticTopology } = useNotesGraphData(notesDir);
  useEffect(() => { loadSemanticTopology(); }, [loadSemanticTopology]);
  const resonance = useMemo(
    () => resonanceFor(semanticTopology as ResonanceTopology, livePath),
    [semanticTopology, livePath],
  );

  const openElsewhere = useCallback((p: string) => {
    // A neighbour belongs in the Notes app, not in a window that holds ONE
    // note: opening it here would silently replace what is being written.
    try {
      sessionStorage.setItem('mnemo:pending-open-note', p);
    } catch (err) {
      // The event below still opens the note in a mounted Notes app; only the
      // recovery for a not-yet-mounted one is lost.
      console.warn('[DetachedNote] Could not stash the note to open:', err);
    }
    window.dispatchEvent(new CustomEvent('mnemo:open-note', { detail: { path: p } }));
  }, []);

  if (state === 'loading') {
    return <Centered text={t('notes.detached.loading')} />;
  }
  if (state === 'error') {
    return (
      <Centered
        text={t('notes.detached.readFailed', { error: readError ?? '' })}
        detail={livePath}
        tone="error"
      />
    );
  }

  return (
    <div ref={boxRef} style={{ flex: 1, display: 'flex', minHeight: 0, background: 'var(--bg-void)', overflow: 'hidden' }}>
      <NoteEditor
        // Same X-axis rules as the app's own editor (notesLayout), measured on
        // THIS window: a note pulled onto the board is usually a narrow one.
        inspectorAllowed={layout.inspectorAllowed}
        contentPad={layout.editorPad}
        title={title}
        spine={spine || 'IDEATIONAL'}
        tags={tags}
        markdown={markdown}
        isEditing={isEditing}
        saveStatus={saveStatus}
        tagInput={tagInput}
        setTitle={setTitle}
        setSpine={setSpine}
        setTags={setTags}
        setMarkdown={setMarkdown}
        setTagInput={setTagInput}
        addTag={() => {
          const clean = tagInput.trim().toLowerCase();
          if (clean && !tags.includes(clean)) { setTags([...tags, clean]); setTagInput(''); }
        }}
        removeTag={tag => setTags(prev => prev.filter(x => x !== tag))}
        setIsEditing={setIsEditing}
        onSave={content => { void save(content); }}
        saveNote={async content => { await save(content); }}
        onCheckboxToggle={(index, _line, isChecked) => {
          const lines = markdown.split('\n');
          let seen = 0;
          const next = lines.map(line => {
            const m = line.match(/^(\s*[-•*]\s+\[)([ xX])(\]\s+.+)$/);
            if (!m) return line;
            const hit = seen === index;
            seen++;
            return hit ? `${m[1]}${isChecked ? ' ' : 'x'}${m[3]}` : line;
          }).join('\n');
          setMarkdown(next);
          void save(next);
        }}
        onLinkClick={() => {
          // Following a wiki-link would turn this window into a second Notes
          // app. It says where the link goes instead of going there.
          notify('info', t('notes.detached.linkElsewhere'));
        }}
        showPrompt={async () => null}
        backlinks={[]}
        // Nobody walked the tree from here — see NoteLinksTab.backlinksKnown.
        backlinksKnown={false}
        semanticResonance={resonance}
        semanticMapEmpty={semanticMapState === 'empty'}
        semanticMapLoading={semanticMapState === 'loading'}
        openNote={openElsewhere}
        path={livePath}
        notesDir={notesDir}
      />
    </div>
  );
}

/** What the window shows while it has no note to show, and why. */
function Centered({ text, detail, tone }: { text: string; detail?: string; tone?: 'error' }) {
  return (
    <div style={{
      flex: 1, display: 'flex', flexDirection: 'column', gap: 8,
      alignItems: 'center', justifyContent: 'center',
      padding: 24, textAlign: 'center',
      background: 'var(--bg-void)',
      color: tone === 'error' ? 'var(--text-primary)' : 'var(--text-muted)',
      fontSize: 12, lineHeight: 1.5,
    }}>
      <span>{text}</span>
      {detail && (
        <span style={{
          fontFamily: 'var(--font-mono, ui-monospace, monospace)',
          fontSize: 10, color: 'var(--text-muted)', wordBreak: 'break-all',
        }}>
          {detail}
        </span>
      )}
    </div>
  );
}
