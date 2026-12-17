// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StudioPlane — one work plane, and the reason it is its own component.
 *
 * The board re-renders whenever anything on it moves, and a board holds up to
 * eighty planes. Dragging one used to re-render all of them at sixty frames a
 * second: eighty filter strings rebuilt, eighty PNG headers re-read, eighty
 * pictures re-laid-out, for the one plane that had actually moved.
 *
 * So this is memoised, and its props are chosen to make that memo REAL. It
 * receives its own error and its own zone rather than the maps they live in —
 * a plane must not re-render because a different plane failed to load, or
 * because a rectangle is being dragged somewhere else on the board.
 *
 * @module studio/StudioPlane
 */
import { memo, useState } from 'react';
import { ImageOff, RotateCw } from 'lucide-react';
import InfinityLoader from './InfinityLoader';
import CropOverlay from './CropOverlay';
import type { CropRect } from './cropGeometry';
import { useI18n } from '../../../i18n/useI18n';
import { TEXT_LINE_HEIGHT, textHeight, textDecorationCss } from './planeText';
import { filterCss } from './planeFilters';
import { canCarryAlpha } from './planeAlpha';
import type { Artboard } from './studioBoardStore';
import { showsPixels, type BoardView } from './boardView';

export interface StudioPlaneProps {
  board: Artboard;
  /** This plane's picture, or undefined while it is not in hand. */
  url: string | undefined;
  selected: boolean;
  view: BoardView;
  /** Why THIS plane's picture could not be read. Not the whole map. */
  readError: string | undefined;
  /** Typing on a text plane. The words are edited where they are READ: a title
   *  written in a side panel is a title you cannot see while you write it. */
  onText: (id: string, value: string) => void;
  /** The rectangle being drawn on THIS plane, or null. Not the board's. */
  zone: CropRect | null;
  zoning: boolean;
  /** The crop frame's locked shape (image fractions), or null for free. */
  zoneLock?: number | null;
  /** The rule-of-thirds grid inside the frame: a crop, not a zone to redraw. */
  zoneGrid?: boolean;
  /** How far a pending generation is, when the route can say. */
  pendingPct: number | null;
  /** A long job is working ON this plane (a split into layers): it glows. */
  working?: boolean;
  onPointerDown: (e: React.PointerEvent, board: Artboard) => void;
  onContextMenu: (e: React.MouseEvent, board: Artboard) => void;
  onTurnDown: (e: React.PointerEvent, board: Artboard) => void;
  onSizeDown: (e: React.PointerEvent, board: Artboard) => void;
  onStraighten: (id: string) => void;
  onZone: (r: CropRect | null) => void;
  onRetryRead: (path: string) => void;
  /**
   * The lines of text read on THIS plane, in fractions of the picture, and the
   * one being edited (doc 92 §20). Absent on every other plane, so their memo
   * holds.
   */
  textBoxes?: ReadonlyArray<CropRect>;
  textPick?: number | null;
  onTextBox?: (index: number) => void;
}

function StudioPlaneInner({
  board, url, selected, view, readError, zone, zoning, zoneLock = null, zoneGrid = false, pendingPct, working = false, onText,
  onPointerDown, onContextMenu, onTurnDown, onSizeDown, onStraighten, onZone, onRetryRead,
  textBoxes, textPick = null, onTextBox,
}: StudioPlaneProps) {
  const { t } = useI18n();
  /** The picture's own width, once it has loaded: 0 = not known, never « tiny ». */
  const [naturalW, setNaturalW] = useState(0);
    // Layering: a cut-out has to let the plane underneath show through, and
    // it cannot while its box is painted. The plate goes for every picture
    // — an opaque one covered it anyway — and the BORDER goes only for a
    // file whose own header says it carries an alpha channel, because a
    // hairline rectangle around a floating orchid is the very thing the
    // matte removed, while an opaque photograph needs its edge drawn.
    const showing = board.status === 'ready' && !!url;
    const cutout = showing && canCarryAlpha(url);
    return (
      <div
        key={board.id}
        data-testid={`artboard-${board.id}`}
        data-selected={selected ? 'true' : 'false'}
        onPointerDown={e => onPointerDown(e, board)}
        onContextMenu={e => onContextMenu(e, board)}
        style={{
          position: 'absolute',
          left: board.x * view.zoom + view.x,
          top: board.y * view.zoom + view.y,
          width: board.w * view.zoom,
          display: 'flex', flexDirection: 'column', gap: 4,
          cursor: 'move',
        }}
      >
        {/* Two boxes, not one. The frame only TURNS, so the handles ride
            the tilt and stay outside the clip; the picture holds the
            mirror, the clip and the adjustments. They used to be one box,
            and the handles were clipped flush against the corners AND
            dimmed by the picture's own brightness — a control wearing the
            image's filters. */}
        <div
          style={{
            position: 'relative',
            // How the plane SITS: the file is never turned by this.
            transform: `rotate(${board.rot}deg)`,
            transformOrigin: 'center',
          }}
        >
        <div
          data-testid={`picture-${board.id}`}
          className={working ? 'mnemo-working-glow' : undefined}
          style={{
            position: 'relative',
            borderRadius: 8,
            overflow: 'hidden',
            transform: `scale(${board.flipX ? -1 : 1}, ${board.flipY ? -1 : 1})`,
            transformOrigin: 'center',
            // Light, contrast and colour, on the compositor: an empty
            // string removes the property, where 'none' would still put
            // this element on a layer of its own.
            filter: filterCss(board.adjust),
            border: `1px solid ${
              selected
                ? 'var(--accent-violet, #7c4dff)'
                : cutout ? 'transparent' : 'var(--border-subtle)'}`,
            // Transparent under a picture, a surface under words: a pending
            // spinner and an error message still need something to sit on.
            background: showing ? 'transparent' : 'var(--bg-panel)',
            minHeight: 40 * view.zoom,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          {board.status === 'pending' && (
            <div style={{
              padding: 24, color: 'var(--text-muted)',
              display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6,
            }}>
              {/* The ∞ and a clock from the moment the plane was asked for:
                  a cloud picture takes tens of seconds, and a still spinner
                  over that long reads as a hang (doc 92 §16.3). */}
              <InfinityLoader compact startedAt={board.at} label={t('imageStudio.drawingNow')} />
              {/* A local run is minutes long. Two minutes of a silent
                  spinner reads as a hang, so the steps say themselves. */}
              {pendingPct !== null && (
                <span style={{ fontSize: 10.5 }}>{pendingPct}%</span>
              )}
            </div>
          )}
          {board.status === 'error' && (
            <div style={{ padding: 12, textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: 10.5, color: 'var(--accent-danger-text, #ef4444)' }}>{board.error}</span>
              {/* The words are shown HERE and nowhere else on the board: a
                  plane that produced nothing has no picture for them to
                  cover, and a red box with no words is an attempt nobody
                  can tell from the next one. */}
              <span
                title={board.prompt}
                style={{
                  fontSize: 10, color: 'var(--text-muted)', lineHeight: 1.35,
                  display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                }}
              >
                {board.prompt}
              </span>
            </div>
          )}
          {board.text && (
            <textarea
              value={board.text.value}
              onChange={e => onText(board.id, e.target.value)}
              onPointerDown={e => { if (selected) e.stopPropagation(); }}
              placeholder={t('imageStudio.text.placeholder')}
              aria-label={t('imageStudio.text.title')}
              spellCheck={false}
              style={{
                width: '100%', border: 'none', outline: 'none', resize: 'none',
                background: 'transparent', overflow: 'hidden',
                padding: 0, margin: 0, display: 'block',
                // The type IS the plane: what is on screen and what an export
                // draws come from the same five values.
                fontFamily: board.text.font,
                fontWeight: board.text.weight,
                fontStyle: board.text.italic ? 'italic' : 'normal',
                textDecoration: textDecorationCss(board.text) || 'none',
                fontSize: board.text.size * view.zoom,
                lineHeight: TEXT_LINE_HEIGHT,
                color: board.text.color,
                textAlign: board.text.align,
                // Grows with the words rather than scrolling inside itself.
                height: `${textHeight(board.text, Math.max(1, board.text.value.split('\n').length)) * view.zoom}px`,
                // 🪤 A textarea steals the drag that moves the plane. It only
                // takes the pointer once the plane is the one you picked.
                pointerEvents: selected ? 'auto' : 'none',
              }}
            />
          )}
          {board.status === 'ready' && url && (
            <img
              src={url}
              // The prompt IS the description: this picture was described by
              // the person who asked for it, and an empty alt throws that away.
              alt={board.prompt}
              draggable={false}
              onLoad={e => setNaturalW(e.currentTarget.naturalWidth)}
              style={{
                width: '100%', display: 'block',
                ...(showsPixels(board.w * view.zoom, naturalW) ? { imageRendering: 'pixelated' as const } : {}),
              }}
            />
          )}
          {board.status === 'ready' && !url && !board.text && (
            <button
              onClick={e => { e.stopPropagation(); if (board.path) onRetryRead(board.path); }}
              title={board.path ? (readError ?? t('imageStudio.pictureLoading')) : ''}
              style={{
                padding: 16, color: 'var(--text-muted)', display: 'flex', alignItems: 'center',
                gap: 6, fontSize: 10.5, background: 'transparent', border: 'none',
                cursor: 'pointer', textAlign: 'left', width: '100%',
              }}
            >
              {/* The words stay even when the file will not come: what was
                  asked for is part of what you tried. The reason is one
                  hover away and the retry is one click away, because an
                  unreadable picture is usually a passing thing. */}
              <ImageOff size={13} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {board.path && readError ? t('imageStudio.pictureUnreadable') : board.prompt}
              </span>
            </button>
          )}
          {zoning && <CropOverlay rect={zone} onChange={onZone} lock={zoneLock} grid={zoneGrid} />}
          {!zoning && textBoxes?.map((b, i) => (
            <button
              key={i}
              type="button"
              data-testid={`text-box-${i}`}
              // A press on a line picks it; it must not start dragging the plane.
              onPointerDown={e => e.stopPropagation()}
              onClick={e => { e.stopPropagation(); onTextBox?.(i); }}
              aria-label={t('imageStudio.textEdit')}
              style={{
                position: 'absolute', padding: 0, cursor: 'pointer', borderRadius: 3,
                left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%`,
                border: `${textPick === i ? 2 : 1}px solid var(--accent-violet, #7c4dff)`,
                background: textPick === i
                  ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 22%, transparent)'
                  : 'color-mix(in srgb, var(--accent-violet, #7c4dff) 8%, transparent)',
              }}
            />
          ))}
        </div>
          {/* The corners. Only on the plane you picked: a handle on every
              plane is a board full of things to catch by accident.

              They are the SAME two chips a canvas sticker has, in the same
              places, because it is the same gesture and the hand has
              already learned it once. The old pair were flat squares of
              accent colour with no icon, one at each opposite corner, and
              nothing said which one turned the picture. */}
          {selected && (
            <div
              data-testid={`rotate-${board.id}`}
              onPointerDown={e => onTurnDown(e, board)}
              onDoubleClick={e => { e.stopPropagation(); onStraighten(board.id); }}
              role="presentation"
              title={t('imageStudio.rotate')}
              style={{ ...handleStyle, right: -9, top: -9, cursor: 'grab' }}
            >
              {/* Counter-turned, so the icon stays upright on a tilted
                  plane the way the sticker's does. */}
              <span style={{ display: 'flex', transform: `rotate(${-board.rot}deg)` }}>
                <RotateCw size={11} strokeWidth={1.8} />
              </span>
            </div>
          )}
          {selected && (
            <div
              data-testid={`resize-${board.id}`}
              onPointerDown={e => onSizeDown(e, board)}
              role="presentation"
              title={t('imageStudio.resize')}
              style={{ ...handleStyle, right: -8, bottom: -8, cursor: 'nwse-resize' }}
            />
          )}
        </div>
      </div>
    );
}

/**
 * Re-render only when something this plane SHOWS has changed.
 *
 * The default shallow compare is already correct here — every prop is a
 * primitive, a stable callback or the plane's own object, which is replaced
 * whenever it changes. What makes the memo worth having is the prop LIST above:
 * no maps, no board array, nothing shared with the other seventy-nine.
 */
/** The two corner chips, shaped like a sticker's: round, outside the frame,
 *  and readable against the picture rather than painted over it. */
const handleStyle: React.CSSProperties = {
  position: 'absolute', width: 18, height: 18, borderRadius: 999,
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  touchAction: 'none',
  background: 'var(--bg-panel)',
  border: '1px solid var(--accent-violet, #7c4dff)',
  color: 'var(--accent-violet, #7c4dff)',
  boxShadow: 'var(--shadow-widget)',
};


const StudioPlane = memo(StudioPlaneInner);
export default StudioPlane;
