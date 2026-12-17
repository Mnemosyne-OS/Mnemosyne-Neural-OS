// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * IngestedDocumentsPanel — what a watched folder actually put into memory.
 *
 * A target could read `enabled`, show a green dot and ingest for weeks with no
 * screen anywhere saying WHICH files it took. The counter answered "how many",
 * which is the question nobody asks: you declare `.claude/…/memory` because
 * you want THOSE notes in the vault, and the only way to know they arrived was
 * to ask the chat a question and see whether it knew the answer.
 *
 * So this lists the rows the SourceRegistry has always held, and opens any one
 * of them. A markdown file is painted with the shell's own note renderer,
 * because a `.md` shown as a wall of hashes is a file you have to decode.
 *
 * Three things it must not do:
 *  - render a read refusal as an empty file (that is how a blocked extension
 *    once read as "the agent wrote nothing", doc 93)
 *  - print a page under a counter that means something else (the list says
 *    "80 of 281", never 80 under 281)
 *  - hide a deleted source: the file is gone from disk and its memory is
 *    intact, which is a fact about the vault, not a gap in it
 *
 * @module components/vault/IngestedDocumentsPanel
 */
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../i18n/useI18n';
import { fmtBytes, fmtCreated } from '../../lib/theiaFormat';
import { RichMarkdownRenderer } from '../widgets/notes/NoteMarkdownRenderer';

/** Rows painted per page. Big enough that scrolling is the normal way to
 *  browse, small enough that opening the panel is not a 4 000-row layout. */
const PAGE = 60;

/** Content painted at once. A 5 MB file opens, it simply does not paint five
 *  million characters into one box. */
const MAX_RENDER_CHARS = 200_000;

/** `.md` and `.markdown`. `.mdx` is JSX with markdown around it. */
const MD_EXT = /\.(md|markdown)$/i;

/** The last segment of a path, whichever separator it arrived with. */
function baseName(p: string): string {
  return p.split(/[\\/]/).filter(Boolean).pop() ?? p;
}

/** What a file's path says once the watched folder itself is taken off it. */
function relativeTo(filePath: string, folder: string): string {
  const norm = (v: string): string => v.replace(/\\/g, '/').replace(/\/+$/, '');
  const f = norm(folder).toLowerCase();
  const p = norm(filePath);
  return p.toLowerCase().startsWith(`${f}/`) ? p.slice(f.length + 1) : p;
}

type Load =
  | { state: 'reading' }
  | { state: 'ok'; text: string }
  | { state: 'refused'; reason: string };

interface Props {
  vaultId: string;
  vaultName: string;
  /** The watched folder this listing is about. */
  targetPath: string;
  onClose: () => void;
}

const overlayStyle: React.CSSProperties = {
  position: 'fixed', inset: 0, zIndex: 350,
  background: 'rgba(0, 0, 0, 0.75)', backdropFilter: 'blur(5px)',
  display: 'flex', alignItems: 'center', justifyContent: 'center',
};

// Overlays sit on the OPAQUE panel background (doc 59 §1.5) — --bg-surface is a
// 4%-alpha wash and lets the page bleed through.
const modalStyle: React.CSSProperties = {
  background: 'var(--bg-panel, #1e1e1e)',
  border: '1px solid var(--border-subtle, rgba(255,255,255,0.08))',
  borderRadius: '14px', padding: '20px',
  width: '760px', maxWidth: '94vw', maxHeight: '86vh',
  boxShadow: '0 8px 32px rgba(0, 0, 0, 0.4)',
  display: 'flex', flexDirection: 'column', gap: '12px',
};

const chipStyle = (on: boolean): React.CSSProperties => ({
  padding: '3px 10px', borderRadius: '8px', cursor: 'pointer', fontSize: '9.5px',
  background: on ? 'var(--bg-surface-hover, rgba(255,255,255,0.08))' : 'var(--bg-void)',
  border: `1px solid ${on ? 'var(--accent, #6f8cff)' : 'var(--border-subtle)'}`,
  color: on ? 'var(--text-primary)' : 'var(--text-secondary)',
});

/** What one listing asks, and where its answer goes. */
interface ListingAsk {
  vaultId: string;
  targetPath: string;
  mdOnly: boolean;
  query: string;
  page: number;
  t: ReturnType<typeof useI18n>['t'];
  setError: (v: string | null) => void;
  setRows: (v: IngestedSource[] | null) => void;
  setTotal: (v: number) => void;
}

/** Asks for the rows; returns what drops an answer that lands after a newer ask. */
function listInto(d: ListingAsk): () => void {
  const { vaultId, targetPath, mdOnly, query, page, t, setError, setRows, setTotal } = d;
  let cancelled = false;
  setError(null);
  void (async () => {
    try {
      const res = await window.mnemo.vault.listSources(vaultId, {
        underPath: targetPath,
        extensions: mdOnly ? ['md', 'markdown'] : undefined,
        query: query.trim() || undefined,
        limit: page * PAGE,
      });
      if (cancelled) return;
      if (!res?.success) {
        // Never fall through to an empty list: "could not ask" and "nothing
        // was taken" are opposite answers about someone's own memory.
        setError(res?.error ?? t('ingestedDocs.unknownError'));
        setRows(null);
        return;
      }
      setRows(res.sources ?? []);
      setTotal(res.total ?? 0);
    } catch (err) {
      if (cancelled) return;
      console.error('[IngestedDocs] listSources failed:', err);
      setError(err instanceof Error ? err.message : String(err));
      setRows(null);
    }
  })();
  return () => { cancelled = true; };
}

/** Reads the open file; returns what drops a read that lands after the panel moved on. */
function readInto(open: IngestedSource, t: ReturnType<typeof useI18n>['t'], setLoad: (v: Load) => void): () => void {
  let cancelled = false;
  setLoad({ state: 'reading' });
  void (async () => {
    try {
      const res = await window.mnemo.dialog.readFile(open.currentPath);
      if (cancelled) return;
      if (!res?.success || typeof res.content !== 'string') {
        setLoad({ state: 'refused', reason: res?.error ?? t('ingestedDocs.unknownError') });
        return;
      }
      setLoad({ state: 'ok', text: res.content });
    } catch (err) {
      if (cancelled) return;
      setLoad({ state: 'refused', reason: err instanceof Error ? err.message : String(err) });
    }
  })();
  return () => { cancelled = true; };
}

/** What is painted of the file: all of it, or its first MAX_RENDER_CHARS. */
function clipFor(load: Load): { text: string; clipped: boolean } {
  if (load.state !== 'ok') return { text: '', clipped: false };
  return load.text.length > MAX_RENDER_CHARS
    ? { text: load.text.slice(0, MAX_RENDER_CHARS), clipped: true }
    : { text: load.text, clipped: false };
}

/** What the parts of the panel read. */
interface PanelView {
  t: ReturnType<typeof useI18n>['t'];
  vaultName: string;
  targetPath: string;
  onClose: () => void;
  rows: IngestedSource[] | null;
  total: number;
  error: string | null;
  open: IngestedSource | null;
  setOpen: (v: IngestedSource) => void;
  rawView: boolean;
  setRawView: React.Dispatch<React.SetStateAction<boolean>>;
  remaining: number;
  setPage: React.Dispatch<React.SetStateAction<number>>;
  statusLabel: (s: IngestedSource['status']) => string;
  load: Load;
  shown: { text: string; clipped: boolean };
  openIsMd: boolean;
}

/** The title, the watched folder and ×. */
function panelHead(view: PanelView): JSX.Element {
  const { t, vaultName, targetPath, onClose } = view;
  return (
    <div style={{
      display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start',
      borderBottom: '1px solid var(--border-subtle, rgba(255,255,255,0.08))', paddingBottom: '10px',
    }}>
      <div style={{ minWidth: 0 }}>
        <h3 style={{ fontSize: '14px', fontWeight: 500, color: 'var(--text-primary)', margin: 0 }}>
          {t('ingestedDocs.title')} : {vaultName}
        </h3>
        <div
          style={{
            fontSize: '9.5px', color: 'var(--text-muted)', marginTop: '3px',
            fontFamily: 'monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}
          title={targetPath}
        >
          {targetPath}
        </div>
      </div>
      <button
        onClick={onClose}
        aria-label={t('ingestedDocs.close')}
        style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: '18px' }}
      >×</button>
    </div>
  );
}

/** The rows, how many of how many, and the next page. */
function listColumn(view: PanelView): JSX.Element {
  const { t, targetPath, rows, total, error, open, setOpen, setRawView, remaining, setPage, statusLabel } = view;
  return (
    <div style={{ width: open ? '40%' : '100%', minWidth: 0, overflow: 'auto' }}>
      {error && (
        <p style={{ fontSize: '10px', color: 'var(--accent-error-text, #e06c6c)' }}>
          {t('ingestedDocs.listFailed').replace('{reason}', error)}
        </p>
      )}
      {!error && rows === null && (
        <p style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{t('ingestedDocs.loading')}</p>
      )}
      {!error && rows?.length === 0 && (
        <p style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{t('ingestedDocs.empty')}</p>
      )}
      {rows?.map(r => (
        <div
          key={r.currentPath}
          onClick={() => { setOpen(r); setRawView(false); }}
          style={{
            padding: '6px 8px', borderRadius: '6px', cursor: 'pointer', marginBottom: '3px',
            background: open?.currentPath === r.currentPath
              ? 'var(--bg-surface-hover, rgba(255,255,255,0.08))'
              : 'var(--bg-void)',
          }}
        >
          <div style={{
            display: 'flex', alignItems: 'center', gap: '6px',
            fontSize: '10.5px', color: 'var(--text-primary)',
          }}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {baseName(r.currentPath)}
            </span>
            {r.status !== 'active' && (
              <span style={{
                fontSize: '8px', padding: '1px 5px', borderRadius: '7px', flexShrink: 0,
                border: '1px solid var(--border-subtle)', color: 'var(--text-muted)',
              }}>{statusLabel(r.status)}</span>
            )}
          </div>
          <div
            style={{
              fontSize: '9px', color: 'var(--text-muted)', marginTop: '2px',
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}
            title={r.currentPath}
          >
            {relativeTo(r.currentPath, targetPath)} · {fmtBytes(r.sizeBytes)} · {fmtCreated(r.updatedAt)}
          </div>
        </div>
      ))}

      {rows && rows.length > 0 && (
        <p style={{ fontSize: '9px', color: 'var(--text-muted)', marginTop: '6px' }}>
          {t('ingestedDocs.shownOf')
            .replace('{shown}', String(rows.length))
            .replace('{total}', String(total))}
        </p>
      )}
      {remaining > 0 && (
        <button
          onClick={() => setPage(p => p + 1)}
          style={{ ...chipStyle(false), width: '100%', marginTop: '4px' }}
        >
          {t('ingestedDocs.showMore').replace('{n}', String(remaining))}
        </button>
      )}
    </div>
  );
}

/** The open file: its name, its actions, and its content or why there is none. */
function fileColumn(view: PanelView, open: IngestedSource): JSX.Element {
  const { t, rawView, setRawView, load, shown, openIsMd } = view;
  return (
    <div style={{
      flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '8px',
      borderLeft: '1px solid var(--border-subtle)', paddingLeft: '12px', overflow: 'auto',
    }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px' }}>
        <strong style={{
          flex: 1, minWidth: 0, fontSize: '11px', color: 'var(--text-primary)',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {baseName(open.currentPath)}
        </strong>
        {openIsMd && load.state === 'ok' && (
          <button
            onClick={() => setRawView(v => !v)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: '9.5px' }}
          >
            {rawView ? t('ingestedDocs.rendered') : t('ingestedDocs.source')}
          </button>
        )}
        <button
          onClick={() => void window.mnemo.dialog.openInOS(open.currentPath)}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: '9.5px' }}
        >
          {t('ingestedDocs.openInOS')}
        </button>
      </div>

      {/* A vanished file still has memory in the vault. Saying so is the
          difference between "your note is gone" and "your note is here
          and the file it came from is not". */}
      {open.status === 'deleted' && (
        <p style={{ fontSize: '9px', color: 'var(--text-muted)' }}>{t('ingestedDocs.deletedCaveat')}</p>
      )}

      {load.state === 'reading' && (
        <p style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{t('ingestedDocs.loading')}</p>
      )}
      {load.state === 'refused' && (
        <p style={{ fontSize: '10px', color: 'var(--accent-error-text, #e06c6c)' }}>
          {t('ingestedDocs.readRefused').replace('{reason}', load.reason)}
        </p>
      )}
      {load.state === 'ok' && (
        shown.text.trim() === ''
          ? <p style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{t('ingestedDocs.fileEmpty')}</p>
          : (
            <>
              {openIsMd && !rawView ? (
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                  <RichMarkdownRenderer text={shown.text} onLinkClick={() => { /* no note graph here */ }} />
                </div>
              ) : (
                <pre style={{
                  margin: 0, padding: '10px', borderRadius: '6px',
                  background: 'var(--bg-void)', border: '1px solid var(--border-subtle)',
                  fontFamily: 'monospace', fontSize: '10px', lineHeight: 1.5,
                  whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                  color: 'var(--text-secondary)',
                }}>{shown.text}</pre>
              )}
              {shown.clipped && (
                <p style={{ fontSize: '9px', color: 'var(--text-muted)' }}>
                  {t('ingestedDocs.clipped')
                    .replace('{shown}', String(MAX_RENDER_CHARS))
                    .replace('{total}', String(load.text.length))}
                </p>
              )}
            </>
          )
      )}
    </div>
  );
}

export default function IngestedDocumentsPanel({ vaultId, vaultName, targetPath, onClose }: Props) {
  const { t } = useI18n();
  const [rows, setRows] = useState<IngestedSource[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [mdOnly, setMdOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<IngestedSource | null>(null);
  const [load, setLoad] = useState<Load>({ state: 'reading' });
  const [rawView, setRawView] = useState(false);

  // Read on every filter/page change, and DROP a reply that lands after a newer
  // one was already asked for — same rule as the file-read effect below: typing
  // in the search box fires a request per keystroke, and an out-of-order reply
  // must not overwrite what a later keystroke already asked for.
  useEffect(
    () => listInto({ vaultId, targetPath, mdOnly, query, page, t, setError, setRows, setTotal }),
    [vaultId, targetPath, mdOnly, query, page, t],
  );

  // Changing what is asked for starts the paging over: keeping page 5 after a
  // search shows an empty middle of a short list.
  const ask = (fn: () => void) => { fn(); setPage(1); };

  // Read on every selection, and DROP a reply that lands after the panel moved
  // on: clicking three files quickly would otherwise paint whichever read
  // finished last, under the third file's name.
  useEffect(() => {
    if (!open) return;
    return readInto(open, t, setLoad);
  }, [open, t]);

  const shown = useMemo(() => clipFor(load), [load]);

  const openIsMd = open ? MD_EXT.test(open.currentPath) : false;
  const remaining = Math.max(0, total - (rows?.length ?? 0));

  const statusLabel = (s: IngestedSource['status']): string => t(`ingestedDocs.status.${s}`);

  const view: PanelView = {
    t, vaultName, targetPath, onClose, rows, total, error, open, setOpen, rawView, setRawView, remaining, setPage,
    statusLabel, load, shown, openIsMd,
  };

  return createPortal(
    <div style={overlayStyle} onClick={onClose}>
      <div style={modalStyle} onClick={e => e.stopPropagation()}>
        {panelHead(view)}

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <input
            value={query}
            onChange={e => ask(() => setQuery(e.target.value))}
            placeholder={t('ingestedDocs.search')}
            style={{
              flex: 1, minWidth: 0, padding: '5px 9px', borderRadius: '8px', fontSize: '10px',
              background: 'var(--bg-void)', border: '1px solid var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />
          <button style={chipStyle(mdOnly)} onClick={() => ask(() => setMdOnly(v => !v))}>
            {t('ingestedDocs.markdownOnly')}
          </button>
        </div>

        <div style={{ display: 'flex', gap: '12px', minHeight: 0, flex: 1 }}>
          {/* The list */}
          {listColumn(view)}

          {/* The file */}
          {open && (
            fileColumn(view, open)
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
