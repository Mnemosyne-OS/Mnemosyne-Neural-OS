// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TheiaImagesPanel — thumbnails the image memory recalled for one answer
 * (doc 86 lot 2). Sibling of RagSourcesPanel: TYPED data from main, never
 * markdown — the model's text cannot conjure images here.
 *
 * A reloaded conversation keeps metadata only (thumbDataUrl is transient) —
 * the panel RE-FETCHES the stored WebP thumbs from the vault by chronicleId
 * (field 2026-08-24: chips instead of previews read as pointless). A thumb the
 * vault no longer holds (dead chronicle, unmounted vault) keeps the honest
 * name chip: a missing thumbnail must not erase a real recall (ABSENT ≠ a
 * feature that never fired).
 */
import { useEffect, useState } from 'react';
import { Images } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import type { ChatImageResult } from './chat/chatTypes';

export function TheiaImagesPanel({ images, allPaths }: { images: ChatImageResult[]; allPaths?: string[] }) {
  const { t } = useI18n();
  // Rehydrated thumbs, keyed "workspaceId:chronicleId" — filled after reload.
  const [hydrated, setHydrated] = useState<Record<string, string>>({});
  useEffect(() => {
    const missing = images
      .filter(i => !i.thumbDataUrl)
      .map(i => ({ workspaceId: i.workspaceId, chronicleId: i.chronicleId }));
    if (missing.length === 0) return;
    let alive = true;
    void (async () => {
      try {
        const res = await withIpcTimeout(window.mnemo.theia.thumbs({ items: missing }), 'theia.thumbs');
        const data = res?.success ? res.data : undefined;
        if (alive && data) setHydrated(prev => ({ ...prev, ...data.thumbs }));
      } catch (err) {
        console.warn('[TheiaImagesPanel] thumb rehydration failed (chips stay):', err);
      }
    })();
    return () => { alive = false; };
  }, [images]);
  const thumbOf = (img: ChatImageResult): string | null =>
    img.thumbDataUrl ?? hydrated[`${img.workspaceId}:${img.chronicleId}`] ?? null;
  // [DOC-86 lot 2.7] Click keeps the user HOME: the in-app viewer widget opens
  // on the plane with the FULL above-floor set as its filmstrip when the turn
  // carried one ("view all", field ask 2026-08-24 — 8 thumbs of 40 matches
  // read as "it forgot most of my cups"), else the recalled thumbs alone.
  const filmstrip = (): string[] => {
    const shown = images.map(i => i.filePath).filter((p): p is string => !!p);
    return allPaths && allPaths.length > shown.length ? allPaths : shown;
  };
  const open = (clicked: ChatImageResult) => {
    const paths = filmstrip();
    if (paths.length === 0) return;
    const startIndex = clicked.filePath ? Math.max(0, paths.indexOf(clicked.filePath)) : 0;
    window.dispatchEvent(new CustomEvent('mnemo:open-images', { detail: { paths, startIndex } }));
  };
  const openAll = () => {
    const paths = filmstrip();
    if (paths.length === 0) return;
    window.dispatchEvent(new CustomEvent('mnemo:open-images', { detail: { paths, startIndex: 0 } }));
  };
  const totalBeyondShown = allPaths && allPaths.length > images.length ? allPaths.length : 0;
  return (
    <div style={{ marginTop: 10 }}>
      <div style={{
        display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5,
        color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 6,
      }}>
        <Images size={12} /> {t('theia.chatImages')}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {images.map(img => {
          const thumb = thumbOf(img);
          return (
          <button
            key={`${img.workspaceId}:${img.chronicleId}`}
            onClick={() => open(img)}
            title={`${img.fileName} · ${img.vault} · ${Math.round(img.score * 100)}%`}
            style={{
              display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4,
              padding: 4, borderRadius: 10, cursor: img.filePath ? 'pointer' : 'default',
              background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
              maxWidth: 120,
            }}
          >
            {thumb ? (
              <img
                src={thumb}
                alt={img.fileName}
                style={{ maxWidth: 110, maxHeight: 84, borderRadius: 7, display: 'block' }}
              />
            ) : (
              <span style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                width: 110, height: 60, borderRadius: 7,
                background: 'var(--bg-void, rgba(0,0,0,0.25))', color: 'var(--text-muted)',
              }}>
                <Images size={18} />
              </span>
            )}
            <span style={{
              fontSize: 10, color: 'var(--text-secondary)', maxWidth: 110,
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>
              {img.fileName}
            </span>
          </button>
          );
        })}
        {totalBeyondShown > 0 && (
          <button
            onClick={openAll}
            style={{
              display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
              gap: 4, padding: 4, borderRadius: 10, cursor: 'pointer', minWidth: 84,
              background: 'var(--bg-surface)', border: '1px dashed var(--border-subtle)',
              color: 'var(--text-muted)',
            }}
          >
            <Images size={18} />
            <span style={{ fontSize: 10 }}>
              {t('theia.chatImagesAll', { n: totalBeyondShown })}
            </span>
          </button>
        )}
      </div>
    </div>
  );
}
