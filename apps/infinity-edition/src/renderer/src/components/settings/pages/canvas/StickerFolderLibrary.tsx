// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StickerFolderLibrary — "declare a directory, get a library".
 *
 * The user points at a folder; main walks it (subfolders included, bounded)
 * and every compatible image becomes a cell. Clicking one pins it to the
 * canvas through the ornament store — the file is never copied, the sticker
 * lives by its PATH, exactly like a hand-picked one.
 *
 * Four honest states per declared folder: reading, unreadable (moved, or the
 * drive is gone — said out loud, never an empty grid), empty (no compatible
 * image), and the listing. A folder too large for the walk's bounds says so
 * too: a silently cut list would read as "that is all there is".
 *
 * Undeclaring a folder removes the LIBRARY, not the stickers already on the
 * plane — those hold their own path.
 */
import { useState, useEffect, useMemo, useCallback } from 'react';
import { ImageOff, FolderPlus, X, RefreshCw } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';
import {
  useOrnaments, addImageItem, addStickerFolder, removeStickerFolder, STICKER_FOLDER_CAP,
} from '../../../canvas/ornaments/useOrnaments';

/** Renderer-side safety net over the IPC round-trip (rule 9). */
/**
 * This library's own ceiling, 5 s above the shared default.
 *
 * ⚠️ Passed explicitly rather than silently adopting the shared 15 s: a
 * ceiling is a behaviour. The number itself has never been measured against a
 * real catalogue fetch — that belongs in the "numbers chosen, never measured"
 * pile, not in a cleanup pass.
 */
const IPC_TIMEOUT_MS = 20_000;
const PAGE_SIZE = 36;

interface ScannedFile { path: string; name: string; rel: string }
interface Entry extends ScannedFile { root: string }

type FolderScan =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ok'; files: ScannedFile[]; truncated: boolean };

/**
 * This library's awaits, on the ONE renderer ceiling helper.
 *
 * 🚨 It used to be a local `Promise.race` with no `.finally(clearTimeout)`,
 * so a call that answered well inside the ceiling still left its timer armed
 * for the full 20 s — up to 36 of them pending after one grid render, each
 * holding a rejection Error alive. `lib/ipcTimeout` already carries that
 * `.finally` and says in its own header that this pattern had been hand-rolled
 * in four widgets and had already drifted once. These were two more.
 */
const withTimeout = <T,>(p: Promise<T>): Promise<T> =>
  withIpcTimeout(p, 'sticker folders', IPC_TIMEOUT_MS);

function basename(p: string): string {
  return p.split(/[\\/]/).filter(Boolean).pop() || p;
}

/** "folder / sub / sub" — the group header, and what the search matches on. */
function groupLabel(e: Entry): string {
  return e.rel ? `${basename(e.root)} / ${e.rel}` : basename(e.root);
}

// ── One grid cell ────────────────────────────────────────────────────────────

type ThumbView = { kind: 'loading' } | { kind: 'error' } | { kind: 'ok'; url: string };

function FolderStickerCell({ file, disabled, onPick }: {
  file: Entry;
  disabled: boolean;
  onPick: (path: string) => void;
}) {
  const [thumb, setThumb] = useState<ThumbView>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    setThumb({ kind: 'loading' });
    withTimeout(window.mnemo.stickers.fileThumb(file.path))
      .then(res => {
        if (cancelled) return;
        if (res?.success && res.data) setThumb({ kind: 'ok', url: res.data });
        else setThumb({ kind: 'error' });
      })
      .catch(err => {
        if (cancelled) return;
        console.warn('[STICKERS] folder thumb failed:', file.path, err);
        setThumb({ kind: 'error' });
      });
    return () => { cancelled = true; };
  }, [file.path]);

  return (
    <button
      onClick={() => onPick(file.path)}
      disabled={disabled || thumb.kind !== 'ok'}
      title={file.rel ? `${file.rel}/${file.name}` : file.name}
      style={{
        width: 52, height: 52, padding: 4, borderRadius: 8,
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-subtle)',
        cursor: disabled || thumb.kind !== 'ok' ? 'default' : 'pointer',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      {thumb.kind === 'ok' && (
        <img src={thumb.url} alt="" draggable={false} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
      )}
      {thumb.kind === 'loading' && (
        <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>…</span>
      )}
      {thumb.kind === 'error' && (
        <ImageOff size={14} strokeWidth={1.6} style={{ color: 'var(--text-muted)' }} />
      )}
    </button>
  );
}

// ── The panel ────────────────────────────────────────────────────────────────

export default function StickerFolderLibrary({ atCap }: { atCap: boolean }) {
  const { t } = useI18n();
  const { prefs } = useOrnaments();
  const folders = prefs.stickerFolders;
  const foldersKey = folders.join('|');

  const [scans, setScans] = useState<Record<string, FolderScan>>({});
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE_SIZE);
  const [reloadKey, setReloadKey] = useState(0);
  const [addError, setAddError] = useState<'cap' | 'duplicate' | null>(null);

  useEffect(() => {
    if (folders.length === 0) {
      setScans({});
      return;
    }
    let cancelled = false;
    setScans(Object.fromEntries(folders.map(f => [f, { kind: 'loading' } as FolderScan])));
    for (const folder of folders) {
      withTimeout(window.mnemo.stickers.scanFolder(folder))
        .then(res => {
          if (cancelled) return;
          setScans(prev => ({
            ...prev,
            [folder]: res?.success && res.data
              ? { kind: 'ok', files: res.data.files, truncated: res.data.truncated }
              : { kind: 'error' },
          }));
        })
        .catch(err => {
          if (cancelled) return;
          console.warn('[STICKERS] folder scan failed:', folder, err);
          setScans(prev => ({ ...prev, [folder]: { kind: 'error' } }));
        });
    }
    return () => { cancelled = true; };
    // foldersKey stands for the folder LIST (a new array each render otherwise).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foldersKey, reloadKey]);

  const pickFolder = useCallback(async () => {
    try {
      const path = await window.mnemo.dialog.selectFolder();
      if (!path) return;
      setAddError(null);
      if (!addStickerFolder(path)) {
        // The two refusals differ for the user: one is a limit, the other says
        // "you already have it" — never one silent no-op for both.
        setAddError(folders.includes(path) ? 'duplicate' : 'cap');
      }
    } catch (err) {
      console.warn('[STICKERS] folder pick failed:', err);
    }
  }, [folders]);

  const entries = useMemo<Entry[]>(() => folders.flatMap(root => {
    const scan = scans[root];
    return scan?.kind === 'ok' ? scan.files.map(f => ({ ...f, root })) : [];
  }), [folders, scans]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(e =>
      e.name.toLowerCase().includes(q) || groupLabel(e).toLowerCase().includes(q));
  }, [entries, query]);

  const visible = filtered.slice(0, shown);
  const scanning = folders.some(f => scans[f]?.kind === 'loading');
  const truncated = folders.some(f => {
    const scan = scans[f];
    return scan?.kind === 'ok' && scan.truncated;
  });
  const atFolderCap = folders.length >= STICKER_FOLDER_CAP;

  const pickSticker = useCallback((path: string) => { addImageItem('stickers', path); }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {folders.length === 0 && (
        <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0 }}>
          {t('appearance.stickerFolderNone')}
        </p>
      )}

      {folders.map(folder => {
        const scan = scans[folder];
        return (
          <div key={folder} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: 'var(--text-secondary)' }}>
            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={folder}>
              {basename(folder)}
              <span style={{ color: 'var(--text-muted)', marginLeft: 6, fontSize: '11px' }}>
                {scan?.kind === 'ok' && t('appearance.stickerFolderCount', { n: scan.files.length })}
                {scan?.kind === 'loading' && t('appearance.stickerFolderScanning')}
                {scan?.kind === 'error' && t('appearance.stickerFolderError')}
              </span>
            </span>
            <button
              onClick={() => removeStickerFolder(folder)}
              title={t('appearance.stickerFolderRemove')}
              aria-label={t('appearance.stickerFolderRemove')}
              style={{
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                width: '22px', height: '22px', borderRadius: '6px', flexShrink: 0,
                color: 'var(--text-muted)', background: 'transparent',
                border: '1px solid var(--border-subtle)', cursor: 'pointer',
              }}
            >
              <X size={12} strokeWidth={1.8} />
            </button>
          </div>
        );
      })}

      {truncated && (
        <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: 0 }}>
          {t('appearance.stickerFolderTruncated', { n: entries.length })}
        </p>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <button
          onClick={() => { void pickFolder(); }}
          disabled={atFolderCap}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: '6px',
            padding: '7px 10px', borderRadius: '8px', fontSize: '12px',
            color: 'var(--text-secondary)', background: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)',
            opacity: atFolderCap ? 0.5 : 1, cursor: atFolderCap ? 'default' : 'pointer',
          }}
        >
          <FolderPlus size={13} strokeWidth={1.8} />
          {t('appearance.stickerFolderAdd')}
        </button>

        {folders.length > 0 && (
          <button
            onClick={() => { setReloadKey(k => k + 1); setShown(PAGE_SIZE); }}
            disabled={scanning}
            title={t('appearance.stickerFolderRescan')}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '6px',
              padding: '7px 10px', borderRadius: '8px', fontSize: '12px',
              color: 'var(--text-secondary)', background: 'var(--bg-surface)',
              border: '1px solid var(--border-subtle)',
              opacity: scanning ? 0.5 : 1, cursor: scanning ? 'default' : 'pointer',
            }}
          >
            <RefreshCw size={13} strokeWidth={1.8} />
            {t('appearance.stickerFolderRescan')}
          </button>
        )}

        {atFolderCap && (
          <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('appearance.ornamentLimit')}</span>
        )}
      </div>

      {addError && (
        <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: 0 }}>
          {addError === 'duplicate'
            ? t('appearance.stickerFolderDuplicate')
            : t('appearance.ornamentLimit')}
        </p>
      )}

      {entries.length > 0 && (
        <input
          type="text"
          value={query}
          placeholder={t('appearance.stickerFolderSearchPlaceholder')}
          onChange={e => { setQuery(e.target.value); setShown(PAGE_SIZE); }}
          style={{
            width: '100%', boxSizing: 'border-box', padding: '7px 10px',
            borderRadius: '8px', fontSize: '13px', color: 'var(--text-primary)',
            background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
            outline: 'none',
          }}
        />
      )}

      {!scanning && folders.length > 0 && entries.length === 0
        && folders.every(f => scans[f]?.kind === 'ok') && (
        <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0 }}>
          {t('appearance.stickerFolderEmpty')}
        </p>
      )}

      {entries.length > 0 && filtered.length === 0 && (
        <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0 }}>
          {t('appearance.stickerLibraryEmpty')}
        </p>
      )}

      {/* One flow: a full-width sub-folder header, then its cells wrapping
          normally underneath — the folder tree stays readable in a flat grid. */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'flex-start' }}>
        {visible.flatMap((e, i) => {
          const label = groupLabel(e);
          const nodes = [
            <FolderStickerCell key={e.path} file={e} disabled={atCap} onPick={pickSticker} />,
          ];
          const prev = i > 0 ? visible[i - 1] : undefined;
          if (!prev || groupLabel(prev) !== label) {
            nodes.unshift(
              <p
                key={`h:${e.root}|${e.rel}`}
                style={{
                  flexBasis: '100%', fontSize: '11px', color: 'var(--text-muted)',
                  margin: i === 0 ? '0' : '6px 0 0',
                }}
              >
                {label}
              </p>,
            );
          }
          return nodes;
        })}
      </div>

      {filtered.length > shown && (
        <button
          onClick={() => setShown(s => s + PAGE_SIZE)}
          style={{
            alignSelf: 'flex-start',
            padding: '6px 10px', borderRadius: '8px', fontSize: '12px',
            color: 'var(--text-secondary)', background: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)', cursor: 'pointer',
          }}
        >
          {t('appearance.stickerLibraryMore')}
        </button>
      )}

      {atCap && entries.length > 0 && (
        <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: 0 }}>
          {t('appearance.ornamentLimit')}
        </p>
      )}
    </div>
  );
}
