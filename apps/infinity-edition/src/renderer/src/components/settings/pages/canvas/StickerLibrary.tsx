// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StickerLibrary — the built-in animated-sticker picker (Noto Animated Emoji,
 * CC BY 4.0), embedded in Settings → Appearance → Canvas → Stickers.
 *
 * Catalog, previews and downloads all go through main (the renderer CSP never
 * touches the CDN). Three honest catalog states: loading, unreachable
 * (offline is an explicit message, never an empty grid), and the grid.
 * Clicking a sticker downloads its GIF to disk and pins it to the canvas via
 * the ornament store — the new item appears in the list AND on the plane.
 */
import { useState, useEffect, useMemo, useCallback } from 'react';
import { ImageOff, ChevronDown } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';
import { addImageItem } from '../../../canvas/ornaments/useOrnaments';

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
const PAGE_SIZE = 24;

interface Icon { cp: string; tags: string[]; categories: string[]; popularity: number }

type CatalogView = { kind: 'loading' } | { kind: 'error' } | { kind: 'ok'; icons: Icon[] };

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
  withIpcTimeout(p, 'stickers', IPC_TIMEOUT_MS);

// ── One grid cell ────────────────────────────────────────────────────────────

type ThumbView = { kind: 'loading' } | { kind: 'error' } | { kind: 'ok'; url: string };

function StickerCell({ cp, disabled, busy, onPick }: {
  cp: string;
  disabled: boolean;
  busy: boolean;
  onPick: (cp: string) => void;
}) {
  const [thumb, setThumb] = useState<ThumbView>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    withTimeout(window.mnemo.stickers.thumb(cp))
      .then(res => {
        if (cancelled) return;
        if (res?.success && res.data) setThumb({ kind: 'ok', url: res.data });
        else setThumb({ kind: 'error' });
      })
      .catch(err => {
        if (cancelled) return;
        console.warn('[STICKERS] thumb failed:', cp, err);
        setThumb({ kind: 'error' });
      });
    return () => { cancelled = true; };
  }, [cp]);

  return (
    <button
      onClick={() => onPick(cp)}
      disabled={disabled || busy || thumb.kind !== 'ok'}
      style={{
        width: 52, height: 52, padding: 4, borderRadius: 8,
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-subtle)',
        cursor: disabled || thumb.kind !== 'ok' ? 'default' : 'pointer',
        opacity: busy ? 0.4 : 1,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      {thumb.kind === 'ok' && (
        <img src={thumb.url} alt="" draggable={false} style={{ width: '100%', height: '100%' }} />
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

// ── The library panel ────────────────────────────────────────────────────────

export default function StickerLibrary({ atCap }: { atCap: boolean }) {
  const { t } = useI18n();
  const [view, setView] = useState<CatalogView>({ kind: 'loading' });
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE_SIZE);
  const [busyCp, setBusyCp] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    withTimeout(window.mnemo.stickers.catalog())
      .then(res => {
        if (cancelled) return;
        if (res?.success && res.data && res.data.icons.length > 0) {
          setView({ kind: 'ok', icons: res.data.icons });
        } else {
          setView({ kind: 'error' });
        }
      })
      .catch(err => {
        if (cancelled) return;
        console.warn('[STICKERS] catalog failed:', err);
        setView({ kind: 'error' });
      });
    return () => { cancelled = true; };
  }, []);

  const filtered = useMemo(() => {
    if (view.kind !== 'ok') return [];
    const q = query.trim().toLowerCase().replace(/:/g, '');
    if (!q) return view.icons;
    return view.icons.filter(ic =>
      ic.tags.some(tag => tag.toLowerCase().includes(q)) ||
      ic.categories.some(cat => cat.toLowerCase().includes(q)));
  }, [view, query]);

  const pick = useCallback(async (cp: string) => {
    setBusyCp(cp);
    setDownloadError(false);
    try {
      const res = await withTimeout(window.mnemo.stickers.download(cp));
      if (res?.success && res.data?.path) {
        addImageItem('stickers', res.data.path);
      } else {
        setDownloadError(true);
      }
    } catch (err) {
      console.warn('[STICKERS] download failed:', cp, err);
      setDownloadError(true);
    } finally {
      setBusyCp(null);
    }
  }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {view.kind === 'loading' && (
        <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0 }}>…</p>
      )}

      {view.kind === 'error' && (
        <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0 }}>
          {t('appearance.stickerLibraryError')}
        </p>
      )}

      {view.kind === 'ok' && (
        <>
          <input
            type="text"
            value={query}
            placeholder={t('appearance.stickerSearchPlaceholder')}
            onChange={e => { setQuery(e.target.value); setShown(PAGE_SIZE); }}
            style={{
              width: '100%', boxSizing: 'border-box', padding: '7px 10px',
              borderRadius: '8px', fontSize: '13px', color: 'var(--text-primary)',
              background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
              outline: 'none',
            }}
          />

          {filtered.length === 0 ? (
            <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0 }}>
              {t('appearance.stickerLibraryEmpty')}
            </p>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {filtered.slice(0, shown).map(ic => (
                <StickerCell
                  key={ic.cp}
                  cp={ic.cp}
                  disabled={atCap}
                  busy={busyCp === ic.cp}
                  onPick={cp => { void pick(cp); }}
                />
              ))}
            </div>
          )}

          {filtered.length > shown && (
            <button
              onClick={() => setShown(s => s + PAGE_SIZE)}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: '6px', alignSelf: 'flex-start',
                padding: '6px 10px', borderRadius: '8px', fontSize: '12px',
                color: 'var(--text-secondary)', background: 'var(--bg-surface)',
                border: '1px solid var(--border-subtle)', cursor: 'pointer',
              }}
            >
              <ChevronDown size={13} strokeWidth={1.8} />
              {t('appearance.stickerLibraryMore')}
            </button>
          )}

          {downloadError && (
            <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: 0 }}>
              {t('appearance.stickerDownloadError')}
            </p>
          )}

          <p style={{ fontSize: '10px', color: 'var(--text-muted)', margin: 0 }}>
            {t('appearance.stickerLibraryCredit')}
          </p>
        </>
      )}
    </div>
  );
}
