// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoAttachments — the files and folders a task is about (doc 170 §5).
 *
 * A file opens with its application; a folder unfolds HERE, its content read
 * live through `dialog.readDir` — the same fenced bridge every other disk read
 * of the app goes through (home folder or a watched folder, nothing else).
 *
 * 🚨 Only the PATH is ever written into the task. What a folder holds is read
 * when someone opens it and lives in this component's state until it closes;
 * it is never written to the file and never handed to an agent.
 *
 * ⛔ The pickers have NO deadline: a system dialog stays open as long as the
 * person is choosing, and a timer would cancel someone reading their folders
 * (doc 119 §15). A latch stops a second press from opening a second dialog.
 * Every other call is bounded (rule 9).
 */
import { useEffect, useRef, useState } from 'react';
import {
  Paperclip, FileText, Folder, FolderOpen, ExternalLink, X, RefreshCw, ArrowUp, Bot, FilePlus, FolderPlus,
} from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { formatBytes } from '../../shell/updateDownloadFormat';
import { useGalleryDropZone } from '../galleryDropZone';
import { addAttachment, removeAttachment, type AttachResult } from './todoActions';
import { guessKind, pathName, type Task, type TaskAttachment } from './todoShared';
import {
  dirView, dirRefusal, openRefusal, parentDir, isInside, type DirEntry, type DirRefusal,
} from './todoAttachmentModel';

const button: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 4,
  background: 'transparent', border: '1px solid var(--border-subtle)', borderRadius: 5,
  color: 'var(--text-secondary)', cursor: 'pointer', padding: '3px 7px',
  fontSize: 9, fontFamily: 'var(--font-mono)',
};

const iconOnly: React.CSSProperties = {
  background: 'transparent', border: 'none', cursor: 'pointer', display: 'flex', padding: 2, color: 'var(--text-muted)',
};

export default function TodoAttachments({ task }: { task: Task }) {
  const { t } = useI18n();
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  const picking = useRef(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [openDir, setOpenDir] = useState<string | null>(null);
  const [zone, setZone] = useState<HTMLDivElement | null>(null);
  const attachments = task.attachments ?? [];

  const say = (result: AttachResult) => {
    if (!alive.current) return;
    setNotice(result === 'ok' ? null : t(`todo.board.att.result.${result}`));
  };

  /** File or folder? The disk answers: a path readDir can list is a folder. */
  const kindOf = async (path: string): Promise<'file' | 'dir'> => {
    try {
      const res = await withIpcTimeout(window.mnemo.dialog.readDir(path), 'dialog.readDir');
      if (res.success) return 'dir';
      // The disk said « not a folder »: a file. Any OTHER refusal (outside the
      // fence, gone) says nothing about what it is, so its shape decides.
      return dirRefusal(res.error) === 'notDir' ? 'file' : guessKind(path);
    } catch {
      // Unknown: the shape decides, and opening it says what the disk thinks.
      // Logged, never silent (rule 7).
      console.warn('[TodoAttachments] could not tell file from folder:', path);
      return guessKind(path);
    }
  };

  const pick = async (kind: 'file' | 'dir') => {
    if (picking.current) return;
    picking.current = true;
    try {
      const path = kind === 'dir'
        ? await window.mnemo.dialog.selectFolder({ title: t('todo.board.att.pickFolder') })
        : await window.mnemo.dialog.selectFile();
      if (!path) return; // The person closed the dialog: nothing to say.
      say(await addAttachment(task.id, { path, kind }));
    } catch (err) {
      console.error('[TodoAttachments] picker failed:', err);
      if (alive.current) setNotice(t('todo.board.att.result.failed'));
    } finally {
      picking.current = false;
    }
  };

  const dragOver = useGalleryDropZone(zone, {
    enabled: true,
    onFiles: (files) => {
      void (async () => {
        let last: AttachResult = 'ok';
        let none = true;
        for (const file of files) {
          // Absent on a preload older than Electron 32's webUtils: no path, said below.
          const path = window.mnemo.dialog.pathForFile?.(file) ?? '';
          if (!path) continue;
          none = false;
          last = await addAttachment(task.id, { path, kind: await kindOf(path) });
        }
        if (!alive.current) return;
        setNotice(none ? t('todo.board.att.noPath') : last === 'ok' ? null : t(`todo.board.att.result.${last}`));
      })();
    },
  });

  const openFile = async (path: string) => {
    try {
      const res = await withIpcTimeout(window.mnemo.dialog.openFileExternal(path), 'dialog.openFileExternal');
      if (!alive.current) return;
      setNotice(res.success ? null : t(`todo.board.att.open.${openRefusal(res.error)}`));
    } catch (err) {
      console.error('[TodoAttachments] open failed:', err);
      if (alive.current) setNotice(t('todo.board.att.open.timeout'));
    }
  };

  const reveal = async (path: string) => {
    try {
      const res = await withIpcTimeout(window.mnemo.dialog.openInOS(path), 'dialog.openInOS');
      if (!alive.current) return;
      setNotice(res.success ? null : t(`todo.board.att.open.${openRefusal(res.error)}`));
    } catch (err) {
      console.error('[TodoAttachments] reveal failed:', err);
      if (alive.current) setNotice(t('todo.board.att.open.timeout'));
    }
  };

  return (
    <div data-testid="todo-attachments" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{
        display: 'flex', alignItems: 'center', gap: 5,
        fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.08em', color: 'var(--text-muted)', textTransform: 'uppercase',
      }}>
        <Paperclip size={10} />{t('todo.board.att.title', { count: attachments.length })}
      </div>

      {attachments.map((a) => (
        <AttachmentRow
          key={a.id}
          att={a}
          open={openDir === a.id}
          onToggle={() => (a.kind === 'dir' ? setOpenDir(v => (v === a.id ? null : a.id)) : void openFile(a.path))}
          onReveal={() => void reveal(a.path)}
          onOpenFile={(p) => void openFile(p)}
          onRemove={() => { void removeAttachment(task.id, a.id); if (openDir === a.id) setOpenDir(null); }}
        />
      ))}

      <div
        ref={setZone}
        data-testid="todo-attach-drop"
        style={{
          display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, padding: 6,
          border: `1px dashed ${dragOver ? 'var(--accent)' : 'var(--border-subtle)'}`, borderRadius: 6,
          background: dragOver ? 'color-mix(in srgb, var(--accent) 8%, transparent)' : 'transparent',
        }}
      >
        <button type="button" style={button} onClick={() => void pick('file')} data-testid="todo-attach-file">
          <FilePlus size={11} />{t('todo.board.att.addFile')}
        </button>
        <button type="button" style={button} onClick={() => void pick('dir')} data-testid="todo-attach-dir">
          <FolderPlus size={11} />{t('todo.board.att.addFolder')}
        </button>
        <span style={{ fontSize: 9, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{t('todo.board.att.dropHint')}</span>
      </div>

      {notice && (
        <div role="status" data-testid="todo-attach-notice" style={{ fontSize: 9, color: 'var(--accent-warning-text, var(--text-secondary))', fontFamily: 'var(--font-mono)' }}>
          {notice}
        </div>
      )}
    </div>
  );
}

function AttachmentRow({ att, open, onToggle, onReveal, onOpenFile, onRemove }: {
  att: TaskAttachment;
  open: boolean;
  onToggle: () => void;
  onReveal: () => void;
  onOpenFile: (path: string) => void;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  const name = att.label ?? pathName(att.path);
  const Icon = att.kind === 'dir' ? (open ? FolderOpen : Folder) : FileText;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div
        data-testid="todo-attachment"
        style={{
          display: 'flex', alignItems: 'center', gap: 6, padding: '4px 6px',
          background: 'var(--hint-bg)', border: '1px solid var(--bg-surface)', borderRadius: 6,
        }}
      >
        <button
          type="button"
          onClick={onToggle}
          title={att.kind === 'dir' ? t(open ? 'todo.board.att.closeFolder' : 'todo.board.att.showFolder') : t('todo.board.att.openFile')}
          style={{ ...iconOnly, color: att.kind === 'dir' ? 'var(--accent)' : 'var(--text-secondary)', gap: 6, flex: 1, minWidth: 0, alignItems: 'center' }}
        >
          <Icon size={12} />
          <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, textAlign: 'left' }}>
            <span style={{ fontSize: 10, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
            <span title={att.path} style={{ fontSize: 8, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{att.path}</span>
          </span>
        </button>
        {att.addedBy === 'agent' && (
          <span title={t('todo.board.att.byAgent')} style={{ display: 'flex', color: 'var(--text-muted)' }}><Bot size={10} /></span>
        )}
        <button type="button" onClick={onReveal} title={t('todo.board.att.reveal')} aria-label={t('todo.board.att.reveal')} style={iconOnly}>
          <ExternalLink size={11} />
        </button>
        <button type="button" onClick={onRemove} title={t('todo.board.att.remove')} aria-label={t('todo.board.att.remove')} style={iconOnly}>
          <X size={11} />
        </button>
      </div>
      {open && att.kind === 'dir' && <DirListing root={att.path} onOpenFile={onOpenFile} />}
    </div>
  );
}

type Listing =
  | { state: 'loading' }
  | { state: 'error'; reason: DirRefusal }
  | { state: 'ready'; entries: DirEntry[] };

/** A folder, read live. Browsing stays inside the attached folder. */
function DirListing({ root, onOpenFile }: { root: string; onOpenFile: (path: string) => void }) {
  const { t, lang } = useI18n();
  const [at, setAt] = useState(root);
  const [listing, setListing] = useState<Listing>({ state: 'loading' });
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let current = true;
    setListing({ state: 'loading' });
    withIpcTimeout(window.mnemo.dialog.readDir(at), 'dialog.readDir')
      .then((res) => {
        if (!current) return;
        if (res.success) setListing({ state: 'ready', entries: (res.files ?? []) as DirEntry[] });
        else setListing({ state: 'error', reason: dirRefusal(res.error) });
      })
      .catch((err: unknown) => {
        console.error('[TodoAttachments] readDir failed:', err);
        if (current) setListing({ state: 'error', reason: 'timeout' });
      });
    return () => { current = false; };
  }, [at, nonce]);

  const day = (ms?: number) => (ms ? new Date(ms).toLocaleDateString(lang, { day: '2-digit', month: 'short', year: '2-digit' }) : '—');
  const up = at !== root ? parentDir(at) : null;

  return (
    <div data-testid="todo-dir-listing" style={{
      marginLeft: 14, padding: 6, borderLeft: '1px solid var(--border-subtle)',
      display: 'flex', flexDirection: 'column', gap: 2, fontSize: 9, fontFamily: 'var(--font-mono)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-muted)' }}>
        {up && isInside(root, up) && (
          <button type="button" style={iconOnly} onClick={() => setAt(up)} title={t('todo.board.att.up')} aria-label={t('todo.board.att.up')} data-testid="todo-dir-up">
            <ArrowUp size={10} />
          </button>
        )}
        <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={at}>{pathName(at)}</span>
        <button type="button" style={iconOnly} onClick={() => setNonce(n => n + 1)} title={t('todo.reload')} aria-label={t('todo.reload')}>
          <RefreshCw size={10} />
        </button>
      </div>

      {listing.state === 'loading' && <span style={{ color: 'var(--text-muted)' }}>{t('todo.loading')}</span>}
      {listing.state === 'error' && (
        <span role="alert" style={{ color: 'var(--accent-danger)' }}>{t(`todo.board.att.dir.${listing.reason}`)}</span>
      )}
      {listing.state === 'ready' && (() => {
        const view = dirView(listing.entries);
        if (view.shown.length === 0) return <span style={{ color: 'var(--text-muted)' }}>{t('todo.board.att.dir.empty')}</span>;
        return (
          <>
            {view.shown.map((e) => (
              <button
                key={e.path}
                type="button"
                data-testid="todo-dir-entry"
                onClick={() => (e.isDirectory ? setAt(e.path) : onOpenFile(e.path))}
                title={e.path}
                style={{
                  display: 'flex', alignItems: 'center', gap: 6, width: '100%',
                  background: 'transparent', border: 'none', cursor: 'pointer', padding: '2px 0',
                  color: e.isDirectory ? 'var(--accent)' : 'var(--text-secondary)', font: 'inherit', textAlign: 'left',
                }}
              >
                {e.isDirectory ? <Folder size={10} /> : <FileText size={10} />}
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.name}</span>
                {!e.isDirectory && <span style={{ color: 'var(--text-muted)' }}>{e.statFailed ? '—' : formatBytes(e.sizeBytes)}</span>}
                <span style={{ color: 'var(--text-muted)', width: 62, textAlign: 'right' }}>{e.statFailed ? '—' : day(e.mtime)}</span>
              </button>
            ))}
            {(view.more > 0 || view.hidden > 0) && (
              <span style={{ color: 'var(--text-muted)' }}>
                {[
                  view.more > 0 ? t('todo.board.att.dir.more', { count: view.more }) : null,
                  view.hidden > 0 ? t('todo.board.att.dir.hidden', { count: view.hidden }) : null,
                ].filter(Boolean).join(' · ')}
              </span>
            )}
          </>
        );
      })()}
    </div>
  );
}
