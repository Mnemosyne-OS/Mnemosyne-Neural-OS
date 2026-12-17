// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ImageGalleryFar — the gallery as a contact sheet, once the board pulls away.
 *
 * Up close the gallery is a tool: vault pills, category filters, star ratings,
 * a context menu, a 48-image page that grows as you scroll. At 22% every one of
 * those controls is a grey smudge, and the thumbnails are the only thing still
 * carrying information — so the distant view keeps the pictures and drops the
 * tool.
 *
 * MEMORY IS THE CONSTRAINT HERE, and the answer is not a cap — a sheet you
 * cannot scroll is a sample, and the whole point of a gallery is the pile. It
 * is the gallery's OWN budget: pages of 48 arrive as you scroll, exactly as up
 * close, and the base64 of the oldest cells is evicted past 576 thumbnails by
 * the gallery itself. This component never fetches an image on its own; it
 * renders what the widget holds and asks for the next page when you reach the
 * bottom. A cell whose bytes were evicted shows an empty frame rather than
 * being fetched again.
 *
 * The vault row is here for the same reason the launcher exists in the Hub:
 * from a distance the useful gesture is not filtering by star rating, it is
 * "show me the other vault".
 */
import { useState, useEffect, useRef } from 'react';
import { Loader2, ImageOff } from 'lucide-react';
import { useGalleryDropZone } from './galleryDropZone';
import { MNEMO_IMAGES_MIME } from '../../lib/mnemoImagesDrag';

/** What one cell needs. `url` null = the gallery evicted its base64.
 *  `filePath` null = draggable nothing to give (the row wears no path, e.g.
 *  a chronicle whose file went missing) — the near view's own guard. */
export interface FarThumb {
  id: number;
  url: string | null;
  filePath: string | null;
  fileName: string;
}

/** One vault, as the quick-access row shows it. */
export interface FarVault {
  workspaceId: string;
  name: string;
  count: number;
}

export interface ImageGalleryFarProps {
  /** The vault's image count. null while nothing has answered yet. */
  total: number | null;
  /** Every vault that holds images, for the quick-access row. */
  vaults: FarVault[] | null;
  /** Which one is showing. */
  selectedVaultId: string | null;
  onSelectVault: (workspaceId: string) => void;
  /** Already in memory — never fetched by this component. */
  thumbs: FarThumb[];
  /** Double-click on a cell: opens the in-app viewer on that image. */
  onOpen: (thumbId: number) => void;
  /** Called when the scroll reaches the end and more pages exist. */
  onNeedMore: () => void;
  /** A page is in flight: the sheet says so instead of looking finished. */
  loading: boolean;
  /** Images ingesting right now: the one event worth seeing from far away. */
  pendingNew: number;
  t: (key: string) => string;
  /** Drop-to-import (doc 86 §13 extension, field: « on peut dezoomer et
   *  clic autre part pour le poser »): the near view's own door, opened
   *  here too — so picking a target from the vault row above and dropping
   *  never requires zooming back in first. Handled by this component's OWN
   *  native drop zone (doc 96 §10.1) — the widget only says WHERE the files
   *  go and whether that's possible right now. */
  onDropFiles?: (files: File[]) => void;
  dropEnabled?: boolean;
  /** Right-click on a cell: the near view's context menu, opened from here
   *  too. Client coordinates — the widget portals the menu out of the plane,
   *  so it is drawn at screen size whatever the board's zoom. */
  onCellContextMenu?: (thumbId: number, clientX: number, clientY: number) => void;
}

/** How close to the bottom counts as "reached the end", in px. */
const NEED_MORE_MARGIN = 240;

export default function ImageGalleryFar({
  total, vaults, selectedVaultId, onSelectVault, thumbs, onOpen, onNeedMore, loading, pendingNew, t,
  onDropFiles, dropEnabled, onCellContextMenu,
}: ImageGalleryFarProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // Own native drop zone (doc 96 §10.1): a React onDrop prop would silently
  // never fire here, since the canvas's own native listener settles the
  // event first. State-tracked element, not the ResizeObserver's plain ref —
  // this subtree mounts/unmounts with every near/far swap.
  const [dropZoneEl, setDropZoneEl] = useState<HTMLDivElement | null>(null);
  const dragOver = useGalleryDropZone(dropZoneEl, {
    enabled: !!dropEnabled && !!onDropFiles,
    onFiles: (files) => onDropFiles?.(files),
  });

  const unit = Math.max(20, Math.min(72, Math.min(box.h * 0.18, box.w * 0.14) || 44));
  const cell = Math.max(48, Math.min(180, (box.w || 520) / 4.2));
  const vaultName = vaults?.find(v => v.workspaceId === selectedVaultId)?.name ?? null;

  /**
   * Paging on scroll, with a handler rather than an IntersectionObserver.
   *
   * The near view uses a sentinel + IO, which is the better tool INSIDE a page
   * that already has one. Here it would add a global this component is the only
   * one to need (and that jsdom does not provide), for a single question a
   * scroll position already answers.
   */
  const onScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (loading) return;
    const el = e.currentTarget;
    if (el.scrollHeight - el.scrollTop - el.clientHeight <= NEED_MORE_MARGIN) onNeedMore();
  };

  return (
    <div
      ref={(node) => { rootRef.current = node; setDropZoneEl(node); }}
      style={rootStyle}
      data-testid="gallery-far"
    >
      {dragOver && selectedVaultId && (
        <div style={{
          position: 'absolute', inset: 8, zIndex: 5, borderRadius: 12,
          border: '2px dashed var(--accent-violet, #7c4dff)',
          background: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 10%, transparent)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          pointerEvents: 'none', fontSize: Math.max(11, unit * 0.26), fontWeight: 600,
          textAlign: 'center', padding: 16, color: 'var(--text-primary)',
        }}>
          {t('theia.gallery.dropHint').replace('{vault}', vaultName ?? '')}
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'baseline', gap: unit * 0.24, flexShrink: 0 }}>
        <span style={{
          fontSize: unit * 1.2, lineHeight: 1, fontWeight: 700,
          fontVariantNumeric: 'tabular-nums',
          color: total ? 'var(--text-primary)' : 'var(--text-muted)',
        }}>
          {total === null ? '—' : total}
        </span>
        {/* The vault's own name rather than the word "images": the number is
            already saying what it counts, and WHICH vault is the thing you
            cannot tell from a grid of pictures. */}
        <span style={{ ...labelStyle, fontSize: Math.max(9, unit * 0.24) }}>
          {vaultName ?? ''}
        </span>
      </div>

      {/* Quick access. From here the useful gesture is not a star filter, it is
          "show me the other vault" — so the vaults are the only control kept,
          sized with everything else so they stay pressable at a distance. */}
      {vaults && vaults.length > 1 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: unit * 0.12, flexShrink: 0 }}>
          {vaults.map(v => {
            const on = v.workspaceId === selectedVaultId;
            return (
              <button
                key={v.workspaceId}
                onClick={() => onSelectVault(v.workspaceId)}
                aria-pressed={on}
                title={`${v.name} · ${v.count}`}
                style={{
                  display: 'flex', alignItems: 'center', gap: unit * 0.1,
                  padding: `${unit * 0.08}px ${unit * 0.22}px`,
                  borderRadius: 999, cursor: 'pointer',
                  fontSize: Math.max(9, unit * 0.2),
                  maxWidth: '100%',
                  background: on
                    ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 18%, transparent)'
                    : 'var(--bg-surface)',
                  border: `1px solid ${on ? 'var(--accent-violet, #7c4dff)' : 'var(--border-subtle)'}`,
                  color: 'var(--text-primary)',
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}
              >
                {v.name}
                <span style={{ color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>{v.count}</span>
              </button>
            );
          })}
        </div>
      )}

      {total === null ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: unit * 0.2, flex: 1 }}>
          <Loader2 size={unit * 0.5} className="mnemo-spin" style={{ color: 'var(--text-muted)' }} />
        </div>
      ) : total === 0 ? (
        <div style={{ ...labelStyle, fontSize: Math.max(10, unit * 0.24), flex: 1 }}>
          {t('theia.gallery.empty')}
        </div>
      ) : (
        <div
          onScroll={onScroll}
          data-testid="gallery-far-sheet"
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(auto-fill, minmax(${cell}px, 1fr))`,
            // The row height is PINNED, not derived from an aspect-ratio.
            //
            // A grid item stretches to its row by default, and in this grid the
            // row was auto — so the cell took the height of the <img> inside
            // it, whose own `height: 100%` resolved against that same auto
            // height and fell back to the picture's intrinsic size. Every cell
            // ended up as tall as its photo, and `object-fit: cover` then blew
            // up a narrow vertical strip of it: the smeared sheet (field
            // 2026-08-27). A definite row breaks the circle.
            gridAutoRows: `${Math.round(cell)}px`,
            gap: Math.max(3, cell * 0.05),
            alignContent: 'start',
            overflowY: 'auto',
            flex: 1, minHeight: 0,
          }}
        >
          {thumbs.map(th => (
            <div
              key={th.id}
              // The same gesture as the near view, deliberately: double-click
              // opens the in-app viewer on this image with the vault as its
              // filmstrip. A single click would fight the drag that moves the
              // window, which at this distance is the more common intent.
              onDoubleClick={() => onOpen(th.id)}
              onContextMenu={(e) => {
                if (!onCellContextMenu) return;
                e.preventDefault();
                e.stopPropagation();
                onCellContextMenu(th.id, e.clientX, e.clientY);
              }}
              // Drag OUT onto the canvas pins it as a sticker at the drop
              // point (CanvasCapture's own door reads this exact payload) —
              // the near view's own gesture, so it never requires zooming
              // back in first (field: « dezoomer et clic autre part »).
              draggable={!!th.filePath}
              onDragStart={(e) => {
                if (!th.filePath) { e.preventDefault(); return; }
                e.dataTransfer.setData(MNEMO_IMAGES_MIME, JSON.stringify([
                  { filePath: th.filePath, fileName: th.fileName, thumbDataUrl: th.url },
                ]));
                e.dataTransfer.setData('text/plain', th.filePath);
                e.dataTransfer.effectAllowed = 'copy';
              }}
              style={{
                cursor: 'pointer',
                height: '100%', minHeight: 0,
                borderRadius: Math.max(3, cell * 0.06),
                overflow: 'hidden',
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-subtle)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}
            >
              {th.url ? (
                <img
                  src={th.url}
                  alt=""
                  draggable={false}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', pointerEvents: 'none' }}
                />
              ) : (
                // Evicted by the gallery's own thumbnail budget. An empty frame
                // is the honest rendering: the image exists, its pixels are not
                // in memory, and re-fetching it from here would spend exactly
                // what this view is careful not to spend.
                <ImageOff size={Math.max(10, cell * 0.28)} style={{ color: 'var(--text-muted)' }} />
              )}
            </div>
          ))}
          {loading && (
            <div style={{
              gridColumn: '1 / -1',
              height: '100%',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <Loader2 size={unit * 0.4} className="mnemo-spin" style={{ color: 'var(--text-muted)' }} />
            </div>
          )}
        </div>
      )}

      {pendingNew > 0 && (
        <span style={{
          ...labelStyle,
          fontSize: Math.max(9, unit * 0.2),
          color: 'var(--accent-info-text)',
          flexShrink: 0,
        }}>
          {t('theia.gallery.incoming')}
        </span>
      )}
    </div>
  );
}

const rootStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, position: 'relative',
  padding: '14px', gap: '10px', overflow: 'hidden', background: 'transparent',
  fontFamily: 'system-ui, -apple-system, sans-serif',
};

const labelStyle: React.CSSProperties = {
  color: 'var(--text-secondary)', fontWeight: 600,
  textTransform: 'uppercase', letterSpacing: '0.06em',
  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
};
