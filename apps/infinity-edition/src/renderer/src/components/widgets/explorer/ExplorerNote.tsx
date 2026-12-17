// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExplorerNote — a Markdown note of a place, opened INSIDE Mnemosyne and
 * edited in place with the Notes editor (doc 174 §15).
 *
 * What it promises:
 *  - the note is saved by itself a moment after the last keystroke, by Ctrl+S
 *    at once, and before the panel closes;
 *  - 🚨 a note that changed on disk since it was opened (Obsidian, a sync) is
 *    NEVER overwritten silently: saving stops, and the person chooses between
 *    reloading the disk's version and keeping theirs;
 *  - the YAML header of the file is kept byte for byte (noteText), and its
 *    fields are shown read-only above the text (NoteProperties);
 *  - three states (rule 11): reading, the note, or the refusal with its reason.
 *
 * The editor is lazy (it brings KaTeX): the explorer's chunk stays small.
 *
 * `plain` (§17): a `.txt`, `.csv` or `.log` opens in a plain text area that
 * writes back exactly what is typed, with no header to keep and no Markdown
 * pass over it.
 *
 * @module components/widgets/explorer/ExplorerNote
 */
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, ExternalLink, FileText, Loader2, X } from 'lucide-react';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { joinNote, linkedNotePath, splitNote } from './noteText';
import { sayError } from './explorerView';
import { glass, glassButton, iconButton, NEVER, primaryButton } from './explorerStyles';
import ExplorerAppButtons from './ExplorerAppButtons';
import NoteProperties from './NoteProperties';

const NoteWysiwygEditor = lazyWithRetry(() => import('../notes/NoteWysiwygEditor'), { name: 'NoteWysiwygEditor' });

/** A burst of typing is one save, not one per character. */
const AUTOSAVE_MS = 1500;

interface Props {
  path: string;
  name: string;
  t: (key: string, params?: Record<string, string | number>) => string;
  onClose: () => void;
  onOpenWith: () => void;
  /** A wiki link: the note of that name next to this one. */
  onOpenNote: (path: string) => void;
  /** Plain text: a text area instead of the Notes editor. */
  plain?: boolean;
}

type Load =
  | { state: 'loading' }
  | { state: 'error'; error: string }
  | { state: 'ready' };

type Save = 'saved' | 'dirty' | 'saving' | 'conflict' | 'failed';

export default function ExplorerNote({ path, name, t, onClose, onOpenWith, onOpenNote, plain = false }: Props) {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [body, setBody] = useState('');
  const [save, setSaveState] = useState<Save>('saved');
  // Read by timers and the leave-effect, which outlive the render that made them.
  const saveRef = useRef<Save>('saved');
  const setSave = (s: Save) => { saveRef.current = s; setSaveState(s); };
  const [saveError, setSaveError] = useState<string | null>(null);
  const [appError, setAppError] = useState<string | null>(null);
  const head = useRef('');
  const mtime = useRef(0);
  const bodyRef = useRef('');
  const dirty = useRef(false);
  const inFlight = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const read = useCallback(async function readImpl() {
    setLoad({ state: 'loading' });
    try {
      const res = await withIpcTimeout(window.mnemo.explorer.readText({ path }), 'explorer.readText');
      if (!aliveRef.current) return;
      if (!res?.success || !res.data) { setLoad({ state: 'error', error: res?.error ?? 'LIST_FAILED' }); return; }
      const parts = plain ? { head: '', body: res.data.content } : splitNote(res.data.content);
      head.current = parts.head;
      mtime.current = res.data.mtimeMs;
      bodyRef.current = parts.body;
      dirty.current = false;
      setBody(parts.body);
      setSave('saved');
      setSaveError(null);
      setLoad({ state: 'ready' });
    } catch (err) {
      console.error('[Explorer] note read failed:', err);
      if (aliveRef.current) setLoad({ state: 'error', error: err instanceof Error ? err.message : String(err) });
    }
  }, [path, plain]);

  useEffect(() => { void read(); }, [read]);

  /** Writes what the editor holds. Resolves true when the disk has it. */
  const flush = useCallback(async function flushImpl(force = false): Promise<boolean> {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (inFlight.current) await inFlight.current;
    if (!dirty.current && !force) return true;
    const sentBody = bodyRef.current;
    const content = joinNote({ head: head.current, body: sentBody });
    const job = (async () => {
      if (aliveRef.current) setSave('saving');
      try {
        const res = await withIpcTimeout(
          window.mnemo.explorer.writeText({ path, content, mtimeMs: mtime.current, force }),
          'explorer.writeText',
        );
        if (res?.success && res.data) {
          mtime.current = res.data.mtimeMs;
          // Typing while the write flew keeps the note dirty: the next save takes it.
          if (bodyRef.current === sentBody) dirty.current = false;
          if (aliveRef.current) { setSave(dirty.current ? 'dirty' : 'saved'); setSaveError(null); }
          return true;
        }
        if (res?.error === 'CHANGED_ON_DISK') {
          if (aliveRef.current) setSave('conflict');
          return false;
        }
        if (aliveRef.current) { setSave('failed'); setSaveError(sayError(t, res?.error)); }
        return false;
      } catch (err) {
        console.error('[Explorer] note save failed:', err);
        if (aliveRef.current) { setSave('failed'); setSaveError(sayError(t, err instanceof Error ? err.message : String(err))); }
        return false;
      } finally {
        inFlight.current = null;
      }
    })();
    inFlight.current = job;
    return job;
  }, [path, t]);

  const onChange = (md: string) => {
    if (md === bodyRef.current) return;
    bodyRef.current = md;
    dirty.current = true;
    setBody(md);
    // A conflict waits for the person: no save goes out behind their back.
    if (saveRef.current === 'conflict') return;
    setSave('dirty');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void flush(); }, AUTOSAVE_MS);
  };

  // Leaving the note (another note, the window closing): what was typed is written.
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    if (dirty.current && saveRef.current !== 'conflict') {
      void window.mnemo.explorer.writeText({ path, content: joinNote({ head: head.current, body: bodyRef.current }), mtimeMs: mtime.current })
        .then(res => { if (!res?.success) console.warn(`[Explorer] note not saved on leave (${res?.error}):`, path); })
        .catch((err: unknown) => console.error('[Explorer] note save on leave failed:', err));
    }
  }, [path]); // runs when the note changes or the panel unmounts

  const close = async () => {
    if (saveRef.current === 'conflict') return;
    if (await flush()) onClose();
  };

  const statusLine = {
    saved: t('explorer.note.saved'),
    dirty: t('explorer.note.dirty'),
    saving: t('explorer.note.saving'),
    conflict: t('explorer.note.conflict'),
    failed: saveError ?? t('explorer.note.failed'),
  }[save];

  return (
    <section
      aria-label={name}
      style={{ ...glass, borderRadius: 14, display: 'flex', flexDirection: 'column', minHeight: 0, height: '100%', overflow: 'hidden', background: 'var(--bg-menu)' }}
    >
      <header style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderBottom: '1px solid var(--border-subtle)' }}>
        <FileText size={15} style={{ color: 'var(--text-secondary)', flex: '0 0 auto' }} />
        <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column' }}>
          <span title={path} style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
          {load.state === 'ready' && (
            <span role="status" style={{ fontSize: 10.5, color: save === 'conflict' || save === 'failed' ? NEVER : 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
              {save === 'saving' && <Loader2 size={10} className="mnemo-spin" />}
              {save === 'saved' && <Check size={10} />}
              {statusLine}
            </span>
          )}
        </div>
        <ExplorerAppButtons path={path} t={t} onError={setAppError} />
        <button type="button" style={iconButton} title={t('explorer.openWith')} aria-label={t('explorer.openWith')} onClick={onOpenWith}>
          <ExternalLink size={14} />
        </button>
        <button type="button" style={iconButton} title={t('explorer.note.close')} aria-label={t('explorer.note.close')} onClick={() => { void close(); }}>
          <X size={14} />
        </button>
      </header>

      {appError && <div role="alert" style={{ padding: '6px 10px', fontSize: 11.5, color: 'var(--accent-danger-text)' }}>{appError}</div>}
      {save === 'conflict' && (
        <div role="alert" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '8px 10px', fontSize: 12, color: NEVER, borderBottom: '1px solid var(--border-subtle)' }}>
          <AlertTriangle size={14} />
          <span style={{ flex: '1 1 200px' }}>{t('explorer.note.conflictLine')}</span>
          <button type="button" style={glassButton} onClick={() => { void read(); }}>{t('explorer.note.reload')}</button>
          <button type="button" style={primaryButton} onClick={() => { void flush(true); }}>{t('explorer.note.keepMine')}</button>
        </div>
      )}

      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '6px 14px 14px' }}>
        {load.state === 'loading' && <div style={{ padding: 16, color: 'var(--text-muted)' }}><Loader2 size={16} className="mnemo-spin" /></div>}
        {load.state === 'error' && (
          <div role="alert" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12.5, color: 'var(--accent-danger-text)' }}>
            {sayError(t, load.error)}
            <button type="button" style={{ ...glassButton, alignSelf: 'flex-start' }} onClick={onOpenWith}>
              <ExternalLink size={13} />{t('explorer.openWith')}
            </button>
          </div>
        )}
        {load.state === 'ready' && plain && (
          <textarea
            aria-label={name}
            value={body}
            spellCheck={false}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void flush(); }
            }}
            style={{
              width: '100%', height: '100%', minHeight: 240, boxSizing: 'border-box', resize: 'none', border: 'none', outline: 'none',
              background: 'transparent', color: 'var(--text-primary)', fontFamily: 'var(--font-mono, monospace)', fontSize: 12.5,
              lineHeight: 1.55, whiteSpace: 'pre', overflowWrap: 'normal', overflow: 'auto',
            }}
          />
        )}
        {load.state === 'ready' && !plain && <NoteProperties head={head.current} body={body} label={t('explorer.note.properties')} />}
        {load.state === 'ready' && !plain && (
          <ErrorBoundary fallbackLabel="NoteWysiwygEditor" surface="explorer:note">
            <Suspense fallback={<div style={{ padding: 16, color: 'var(--text-muted)' }}><Loader2 size={16} className="mnemo-spin" /></div>}>
              <NoteWysiwygEditor
                key={path}
                markdown={body}
                setMarkdown={onChange}
                onSave={(content) => {
                  if (typeof content === 'string') onChange(content);
                  void flush();
                }}
                onLinkClick={(target) => onOpenNote(linkedNotePath(path, target))}
                title={name}
                embedded
              />
            </Suspense>
          </ErrorBoundary>
        )}
      </div>
    </section>
  );
}
