// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The image gallery's grid (doc 86 §13): its three honest states, the ghost
 * cells of pictures still on their way, the day sections and the cells with
 * their rating and pin icons. Drawn by ImageGalleryWidget, which owns every
 * state and every handler.
 */
import type { DragEvent, MouseEvent, RefObject } from 'react';
import { Images, Loader2, Pin, RefreshCw, Star } from 'lucide-react';
import type { DayGroup, GalleryImage, GalleryVault } from './galleryTypes';

type T = (key: string) => string;

/** What a cell can do; each one is the widget's own handler. */
export interface CellHandlers {
  onClick: (e: MouseEvent, img: GalleryImage, idx: number) => void;
  onOpen: (img: GalleryImage) => void;
  onContextMenu: (e: MouseEvent, img: GalleryImage, idx: number) => void;
  onDragStart: (e: DragEvent, img: GalleryImage) => void;
  onRate: (ids: number[], patch: { rating?: number | null; pinned?: boolean }) => Promise<void>;
  onPin: (img: GalleryImage) => Promise<void>;
}

/** Rating/pin — hover icons, always visible once active. FIVE stars right on
 *  the cell (field 2026-08-25): click the nth = that exact rating, re-click clears. */
function CellActions({ img, h, t }: { img: GalleryImage; h: CellHandlers; t: T }) {
  const hasMark = img.pinned || img.rating != null;
  return (
    <span
      className="mnemo-cell-actions"
      data-active={hasMark ? 'true' : 'false'}
      style={{
        position: 'absolute', top: 4, right: 4, display: 'flex', gap: 0, alignItems: 'center',
        padding: '2px 3px', borderRadius: 7,
        background: 'color-mix(in srgb, var(--bg-void, #000) 55%, transparent)',
      }}
    >
      {[1, 2, 3, 4, 5].map(n => {
        const starOn = img.rating != null && n <= img.rating;
        return (
          <button
            key={n}
            onClick={(e) => {
              e.stopPropagation();
              void h.onRate([img.chronicleId], { rating: img.rating === n ? null : n });
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            title={`${n}`}
            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '1px 0.5px', display: 'flex', color: starOn ? 'var(--accent-warning-text, #e5c07b)' : 'var(--text-secondary)' }}
          ><Star size={10} fill={starOn ? 'currentColor' : 'none'} /></button>
        );
      })}
      <button
        onClick={(e) => { e.stopPropagation(); void h.onPin(img); }}
        onDoubleClick={(e) => e.stopPropagation()}
        title={img.pinned ? t('theia.gallery.dPinned') : t('theia.gallery.dPin')}
        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 1, marginLeft: 2, display: 'flex', color: img.pinned ? 'var(--accent-violet, #7c4dff)' : 'var(--text-secondary)' }}
      ><Pin size={11} fill={img.pinned ? 'currentColor' : 'none'} /></button>
    </span>
  );
}

/** One picture of the grid. A div, not a button: the fav/pin ICONS inside are
 *  buttons, and nested buttons are invalid HTML. */
function GalleryCell({ img, idx, isPicked, cellSize, h, t }: {
  img: GalleryImage; idx: number; isPicked: boolean; cellSize: number; h: CellHandlers; t: T;
}) {
  return (
    <div
      className="mnemo-gallery-cell"
      role="button"
      tabIndex={-1}
      draggable={!!img.filePath}
      onClick={(e) => h.onClick(e, img, idx)}
      onDoubleClick={() => h.onOpen(img)}
      onContextMenu={(e) => h.onContextMenu(e, img, idx)}
      onDragStart={(e) => h.onDragStart(e, img)}
      title={img.fileName}
      style={{
        position: 'relative',
        padding: 0, borderRadius: 9, overflow: 'hidden', cursor: img.filePath ? 'pointer' : 'default',
        background: 'var(--bg-void, rgba(0,0,0,0.25))',
        border: `2px solid ${isPicked ? 'var(--accent-violet, #7c4dff)' : 'var(--border-subtle)'}`,
        boxShadow: isPicked ? '0 0 0 2px color-mix(in srgb, var(--accent-violet, #7c4dff) 35%, transparent)' : 'none',
        aspectRatio: '1', display: 'flex', alignItems: 'center', justifyContent: 'center',
        // Off-screen cells skip paint/layout — the grid can hold
        // thousands of rows without re-rendering them all.
        contentVisibility: 'auto', containIntrinsicSize: `${cellSize}px`,
      }}
    >
      {img.thumbDataUrl ? (
        <img
          src={img.thumbDataUrl}
          alt={img.fileName}
          loading="lazy"
          draggable={false}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', pointerEvents: 'none' }}
        />
      ) : (
        <Images size={16} style={{ color: 'var(--text-muted)' }} />
      )}
      <CellActions img={img} h={h} t={t} />
    </div>
  );
}

/** One day's section: its label (today, yesterday, a date) and its cells. */
function DaySection({ group, label, picked, cellSize, h, t }: {
  group: DayGroup; label: string | null; picked: Set<number>; cellSize: number; h: CellHandlers; t: T;
}) {
  return (
    <div>
      {label && (
        <div style={{
          fontSize: 10.5, letterSpacing: 0.6, textTransform: 'uppercase',
          color: 'var(--text-muted)', padding: '10px 2px 6px',
        }}>{label}</div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${cellSize}px, 1fr))`, gap: 8 }}>
        {group.items.map(({ img, idx }) => (
          <GalleryCell key={img.chronicleId} img={img} idx={idx} isPicked={picked.has(img.chronicleId)} cellSize={cellSize} h={h} t={t} />
        ))}
      </div>
    </div>
  );
}

/** Ghost cells — captures on their way through ingestion (∞ breathes). */
function GhostCells({ count, pendingHere, cellSize, t }: { count: number; pendingHere: number; cellSize: number; t: T }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${cellSize}px, 1fr))`, gap: 8, marginBottom: 8 }}>
      {Array.from({ length: Math.min(count, 24) }, (_, i) => (
        <div
          key={`ghost-${i}`}
          title={pendingHere > 0 ? t('theia.gallery.pendingGrid').replace('{n}', String(pendingHere)) : t('theia.gallery.incoming')}
          style={{
            aspectRatio: '1', borderRadius: 9,
            border: '2px dashed var(--border-subtle)',
            background: 'var(--bg-void, rgba(0,0,0,0.15))',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: 'var(--text-muted)',
          }}
        >
          <span className="mnemo-pulse" style={{ fontSize: 24, lineHeight: 1 }}>∞</span>
        </div>
      ))}
    </div>
  );
}

/** The census error, the « no image vault » state and a page error with its retry. */
function GridNotices({ vaults, vaultsError, pageError, onRetryPage, t }: {
  vaults: GalleryVault[] | null; vaultsError: string | null; pageError: string | null; onRetryPage: () => void; t: T;
}) {
  return (
    <>
      {vaultsError && (
        <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>{vaultsError}</div>
      )}
      {vaults !== null && vaults.length === 0 && !vaultsError && (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: 40, color: 'var(--text-muted)', fontSize: 12 }}>
          <Images size={22} /> {t('theia.gallery.empty')}
        </div>
      )}
      {pageError && (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: 24 }}>
          <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>{pageError}</span>
          <button
            onClick={onRetryPage}
            style={{
              display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 7,
              cursor: 'pointer', fontSize: 11, background: 'var(--bg-surface)',
              border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
            }}
          ><RefreshCw size={11} /> {t('theia.gallery.refresh')}</button>
        </div>
      )}
    </>
  );
}

/** Grid — three honest states, then the ghosts, the days, the spinner and the sentinel. */
export function GalleryGrid({ scrollRef, sentinelRef, vaults, vaultsError, pageError, onRetryPage, ghostCells, pendingHere, cellSize, dayGroups, dayLabelOf, picked, loading, h, t }: {
  scrollRef: RefObject<HTMLDivElement>;
  sentinelRef: RefObject<HTMLDivElement>;
  vaults: GalleryVault[] | null;
  vaultsError: string | null;
  pageError: string | null;
  onRetryPage: () => void;
  ghostCells: number;
  pendingHere: number;
  cellSize: number;
  dayGroups: DayGroup[];
  dayLabelOf: (createdAt: string | null) => string | null;
  picked: Set<number>;
  loading: boolean;
  h: CellHandlers;
  t: T;
}) {
  return (
    <div ref={scrollRef} style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '0 12px 12px' }}>
      <GridNotices vaults={vaults} vaultsError={vaultsError} pageError={pageError} onRetryPage={onRetryPage} t={t} />
      {ghostCells > 0 && <GhostCells count={ghostCells} pendingHere={pendingHere} cellSize={cellSize} t={t} />}
      {dayGroups.map(group => (
        <DaySection
          key={`${group.key}:${group.items[0]?.idx ?? 0}`}
          group={group} label={dayLabelOf(group.createdAt)} picked={picked} cellSize={cellSize} h={h} t={t}
        />
      ))}
      {loading && (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 14 }}>
          <Loader2 size={16} className="mnemo-spin" style={{ color: 'var(--text-muted)' }} />
        </div>
      )}
      <div ref={sentinelRef} style={{ height: 1 }} />
    </div>
  );
}
