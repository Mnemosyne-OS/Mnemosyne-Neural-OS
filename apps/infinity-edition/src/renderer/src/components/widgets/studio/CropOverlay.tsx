// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CropOverlay — the frame you drag yourself.
 *
 * The studio's other crop finds the subject and cuts, in one press. That is the
 * right tool for "just tighten this up", and the wrong one the moment you had a
 * frame in mind: « j'ai pas le temps de crop, ça calcule direct » (field
 * 2026-08-27). So this one does nothing until you say where.
 *
 * Once a frame exists it behaves like every crop tool since Photoshop (doc 92
 * §18): eight handles resize it, its inside moves it, the outside is dimmed,
 * and a rule-of-thirds grid helps compose. With a `lock` the frame keeps its
 * shape. Without a frame, a drag draws one — how a ZONE is chosen.
 *
 * It works in FRACTIONS of the image, never pixels: the picture is displayed at
 * whatever width the panel happens to be, and the crop has to mean the same
 * thing on the full-resolution file the caller will cut.
 */
import { useCallback, useRef, useState } from 'react';
// 🪤 The geometry lives NEXT DOOR, not here: a module that exports a component
// and values is re-executed inconsistently by React Fast Refresh, and the
// import fails for something that plainly exists (doc 92 §10.8).
import {
  clamp01, isUsableCrop, moveRect, rectBetween, resizeRect, CROP_HANDLES,
  type CropHandle, type CropRect,
} from './cropGeometry';

type Gesture =
  | { kind: 'draw'; from: { x: number; y: number } }
  | { kind: 'move'; from: { x: number; y: number }; start: CropRect }
  | { kind: 'size'; handle: CropHandle; from: { x: number; y: number }; start: CropRect };

const CURSOR: Record<CropHandle, string> = {
  n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize',
  ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize',
};

/** Where a handle sits on the frame, as fractions of the frame. */
const SPOT: Record<CropHandle, { x: number; y: number }> = {
  nw: { x: 0, y: 0 }, n: { x: 0.5, y: 0 }, ne: { x: 1, y: 0 }, e: { x: 1, y: 0.5 },
  se: { x: 1, y: 1 }, s: { x: 0.5, y: 1 }, sw: { x: 0, y: 1 }, w: { x: 0, y: 0.5 },
};

export default function CropOverlay({ rect, onChange, lock = null, grid = false }: {
  rect: CropRect | null;
  onChange: (rect: CropRect | null) => void;
  /** Width/height in image fractions to keep, or null for a free frame. */
  lock?: number | null;
  /** The rule-of-thirds grid, for a crop (not for a zone to redraw). */
  grid?: boolean;
}) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const [active, setActive] = useState(false);

  /** Pointer position as a fraction of the displayed image. */
  const pointAt = useCallback(function pointAtImpl(e: { clientX: number; clientY: number }): { x: number; y: number } | null {
    const el = boxRef.current;
    if (!el) return null;
    const b = el.getBoundingClientRect();
    if (b.width <= 0 || b.height <= 0) return null;
    return { x: clamp01((e.clientX - b.left) / b.width), y: clamp01((e.clientY - b.top) / b.height) };
  }, []);

  const begin = useCallback((e: React.PointerEvent, g: Gesture) => {
    // The overlay owns the gesture: without capture, a drag that leaves the
    // image stops reporting and the frame freezes half-moved.
    boxRef.current?.setPointerCapture?.(e.pointerId);
    e.preventDefault();
    e.stopPropagation();
    gesture.current = g;
    setActive(true);
  }, []);

  const onDown = useCallback(function onDownImpl(e: React.PointerEvent) {
    const p = pointAt(e);
    if (!p) return;
    // A locked frame is shaped by its handles; drawing a free one would break it.
    if (rect && lock) { e.preventDefault(); e.stopPropagation(); return; }
    begin(e, { kind: 'draw', from: p });
    onChange(rectBetween(p, p));
  }, [pointAt, rect, lock, begin, onChange]);

  const onMove = useCallback(function onMoveImpl(e: React.PointerEvent) {
    const g = gesture.current;
    if (!g) return;
    const p = pointAt(e);
    if (!p) return;
    if (g.kind === 'draw') onChange(rectBetween(g.from, p));
    else if (g.kind === 'move') onChange(moveRect(g.start, p.x - g.from.x, p.y - g.from.y));
    else onChange(resizeRect(g.start, g.handle, p.x - g.from.x, p.y - g.from.y, lock));
  }, [pointAt, lock, onChange]);

  const onUp = useCallback(function onUpImpl(e: React.PointerEvent) {
    const g = gesture.current;
    if (!g) return;
    boxRef.current?.releasePointerCapture?.(e.pointerId);
    gesture.current = null;
    setActive(false);
    if (g.kind !== 'draw') return;
    const p = pointAt(e);
    const next = p ? rectBetween(g.from, p) : rect;
    // A tap with no drag clears the selection instead of leaving a 1px frame
    // nobody can see and Apply would happily cut.
    onChange(isUsableCrop(next) ? next : null);
  }, [pointAt, rect, onChange]);

  return (
    <div
      ref={boxRef}
      data-testid="crop-overlay"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      style={{
        position: 'absolute', inset: 0, cursor: rect && lock ? 'default' : 'crosshair', touchAction: 'none',
        background: rect ? 'transparent' : 'rgba(0,0,0,0.18)',
      }}
    >
      {rect && (
        <div
          data-testid="crop-rect"
          onPointerDown={e => {
            const p = pointAt(e);
            if (!p) return;
            // 🪤 A frame the size of the picture cannot move, so a drag inside it
            // did NOTHING, and Apply then "cropped" to the whole picture (field
            // 2026-09-29, "marche pas"). There, a drag draws a new frame, the way
            // it did before handles existed. A locked shape keeps its handles.
            if (!lock && rect.w >= FULL && rect.h >= FULL) {
              begin(e, { kind: 'draw', from: p });
              onChange(rectBetween(p, p));
              return;
            }
            begin(e, { kind: 'move', from: p, start: rect });
          }}
          style={{
            position: 'absolute',
            left: `${rect.x * 100}%`, top: `${rect.y * 100}%`,
            width: `${rect.w * 100}%`, height: `${rect.h * 100}%`,
            border: '1px solid var(--accent-violet, #7c4dff)',
            // Dims everything outside the frame: the picture box clips it, so
            // what is cut away reads darker and what is kept reads true.
            boxShadow: '0 0 0 9999px rgba(0,0,0,0.5)',
            boxSizing: 'border-box',
            cursor: active && gesture.current?.kind === 'move' ? 'grabbing' : 'move',
          }}
        >
          {grid && (
            <div data-testid="crop-grid" aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
              {[1 / 3, 2 / 3].map(f => (
                <div key={`v${f}`} style={{ ...lineStyle, left: `${f * 100}%`, top: 0, bottom: 0, width: 1 }} />
              ))}
              {[1 / 3, 2 / 3].map(f => (
                <div key={`h${f}`} style={{ ...lineStyle, top: `${f * 100}%`, left: 0, right: 0, height: 1 }} />
              ))}
            </div>
          )}
          {CROP_HANDLES.map(h => (
            <div
              key={h}
              data-testid={`crop-handle-${h}`}
              onPointerDown={e => {
                const p = pointAt(e);
                if (p) begin(e, { kind: 'size', handle: h, from: p, start: rect });
              }}
              style={{
                // 🪤 INSIDE the frame, never astride its edge: the picture box
                // clips what overflows, so a handle on a full-picture frame was a
                // 3 px sliver nobody could grab (field 2026-09-29).
                position: 'absolute', width: HANDLE, height: HANDLE, borderRadius: 3,
                left: `calc(${SPOT[h].x * 100}% - ${SPOT[h].x * HANDLE}px)`,
                top: `calc(${SPOT[h].y * 100}% - ${SPOT[h].y * HANDLE}px)`,
                background: 'var(--bg-panel)', border: '2px solid var(--accent-violet, #7c4dff)',
                boxSizing: 'border-box', cursor: CURSOR[h],
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** A handle's side, in screen px: big enough to grab on a trackpad. */
const HANDLE = 16;

/** A frame at least this share of the picture on both axes counts as the whole picture. */
const FULL = 0.999;

const lineStyle: React.CSSProperties = {
  position: 'absolute', background: 'color-mix(in srgb, var(--text-primary) 40%, transparent)',
};
