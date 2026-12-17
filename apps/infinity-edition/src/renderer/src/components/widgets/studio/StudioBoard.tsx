// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StudioBoard — the spatial plane the studio works on.
 *
 * Same arithmetic as the main canvas, on its own surface: screen = world × zoom
 * + pan. Its own, deliberately — a draft image is not a memory, and drafts have
 * no business landing on the plane where the vaults live (doc 92 §1).
 *
 * A plane is dragged by its picture, the background is dragged to pan, and the
 * wheel zooms where the cursor is. A child is drawn to its parent by a hairline,
 * so a board full of variations still says which one came from which.
 *
 * The bytes are handed in by the host (`urls`), because the CSP forbids file://
 * and every picture in this app is read through the main process.
 */
import { useCallback, useEffect, useRef, useState, useMemo } from 'react';
import type { CropRect } from './cropGeometry';
import { normaliseAngle, snapAngle, type Artboard } from './studioBoardStore';
import StudioPlane from './StudioPlane';
import { ZOOM_MAX, ZOOM_MIN, type BoardView } from './boardView';


/** The part of a pointer event a gesture reads, kept past the event itself. */
interface MovePoint { clientX: number; clientY: number; shiftKey: boolean }

/** Below this a drag is a click that wobbled, not a move. */
const DRAG_SLOP_PX = 3;

/** How small and how large a plane may be made, in world px. Small enough to
 *  line up a dozen tries side by side, large enough to judge a face. */
const MIN_BOARD_W = 120;
const MAX_BOARD_W = 1400;

export interface StudioBoardProps {
  boards: Artboard[];
  /** path → data URL, read through the host. A missing entry is a missing file. */
  urls: Record<string, string>;
  selectedId: string | null;
  view: BoardView;
  onView: (v: BoardView) => void;
  onSelect: (id: string | null, additive?: boolean) => void;
  onMove: (id: string, x: number, y: number) => void;
  /** New display width in world px, from the corner handle. */
  onResize: (id: string, w: number) => void;
  /** New angle in degrees, from the rotation handle. */
  onRotate: (id: string, rot: number) => void;
  /** Right-click on a plane: the screen point, so the menu opens under the
   *  cursor rather than at the plane's corner. */
  onContextMenu: (board: Artboard, at: { x: number; y: number }) => void;
  /** The plane whose zone is being drawn, and the zone so far. */
  zoning: string | null;
  zone: CropRect | null;
  onZone: (r: CropRect | null) => void;
  /** Why a picture could not be read, per path. A plane with an entry here
   *  says it, rather than showing an empty frame nobody can explain. */
  readErrors: Record<string, string>;
  /** Read that file again — the placeholder is a button, not a shrug. */
  onRetryRead: (path: string) => void;
  /** Shown centred when the board is empty. */
  emptyLabel: string;
  /**
   * How far the pending generation is, when the route can say.
   *
   * null on a cloud call, which is one round trip with nothing to report: a
   * spinner is honest there, a bar would be measuring nothing.
   */
  pendingPct: number | null;
  /** The plane a long job is working ON (a split into layers): it glows. */
  workingId?: string | null;
  /** The crop frame's locked shape (image fractions), or null for free. */
  zoneLock?: number | null;
  /** Draw the rule-of-thirds grid in the frame (a crop, not a zone). */
  zoneGrid?: boolean;
  /** The format's frame in board points, or null on the infinite plane. */
  frame: { x: number; y: number; w: number; h: number } | null;
  /**
   * Scenery: drop the board's own surface, border and corner radius so what is
   * left is the pictures and the format's page, standing on the canvas.
   *
   * ⛔ The format frame STAYS — it is the page being composed, not chrome. What
   * goes is the container: a plate under something that already has a shape.
   *
   * Used by the studio's distance view, which the shell renders without a
   * window frame (`bareFarView`, doc 59 §6). Without this the frame would go and
   * an opaque rectangle would remain, which is the same box one layer down.
   */
  bare?: boolean;
  onText: (id: string, value: string) => void;
  /**
   * Every plane picked, primary first.
   *
   * `selectedId` stays the one the panels talk about: a details panel showing
   * four planes at once shows nothing. This is what MOVES together and what the
   * board outlines.
   */
  selectedIds: string[];
  /** Picks a group at once, from the marquee. */
  onSelectMany: (ids: string[]) => void;
  /**
   * Puts every plane of the group at its new place.
   *
   * Absolute, not a delta: the board captured where each plane started, and
   * every frame applies the drag to THOSE. Sending a delta each frame would let
   * rounding drift a group apart over a long drag.
   */
  onMoveMany: (moves: Array<{ id: string; x: number; y: number }>) => void;
  /** The text read on one plane, and the line being edited (doc 92 §20). */
  textScan?: { planeId: string; boxes: ReadonlyArray<CropRect>; pick: number | null } | null;
  onTextBox?: (index: number) => void;
}

export default function StudioBoard({
  boards, urls, selectedId, view, onView, onSelect, onMove, onResize, onRotate, onContextMenu, zoning, zone, onZone,
  readErrors, onRetryRead, emptyLabel,
  pendingPct, workingId = null, zoneLock = null, zoneGrid = false, frame, onText, selectedIds, onSelectMany, onMoveMany, bare = false,
  textScan = null, onTextBox,
}: StudioBoardProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  /** The gesture in flight: panning the plane, moving a board, or sizing one. */
  const drag = useRef<
    | { kind: 'pan'; sx: number; sy: number; ox: number; oy: number }
    | { kind: 'marquee'; sx: number; sy: number }
    | {
      kind: 'board'; id: string; sx: number; sy: number; ox: number; oy: number; moved: boolean;
      origins: Array<{ id: string; x: number; y: number }>;
    }
    | { kind: 'size'; id: string; sx: number; sy: number; ow: number }
    | { kind: 'turn'; id: string; cx: number; cy: number; start: number; orot: number }
    | null
  >(null);
  const [panning, setPanning] = useState(false);
  /**
   * Everything picked, from either half of the contract.
   *
   *  is the group and  is the primary. A caller that
   * only knows about one plane still gets a working board: the group falls back
   * to the primary rather than to nothing, which would outline no plane at all.
   */
  // Read through refs inside the drag handlers below.
  //
  // 🪤 Capturing them in the dependency list makes the handler NEW on every
  // move, which breaks the memo on every plane: dragging one picture would
  // re-render forty. The board already paid for this once (doc 92).
  const pickedRef = useRef<string[]>([]);
  const boardsRef = useRef<Artboard[]>([]);

  const picked = useMemo(
    () => (selectedIds.length > 0 ? selectedIds : (selectedId ? [selectedId] : [])),
    [selectedIds, selectedId],
  );
  /** The rectangle being dragged over the board, in SCREEN px inside the host.
   *  Screen rather than world so it draws without un-turning anything. */
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  /** The same rectangle, read at release: the last frame's state may not have
   *  rendered yet when the pointer comes up, and the pick must use the last one. */
  const marqueeRef = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const putMarquee = useCallback((m: { x0: number; y0: number; x1: number; y1: number } | null) => {
    marqueeRef.current = m;
    setMarquee(m);
  }, []);

  /**
   * A screen vector read back into the UNTURNED layout the planes live in.
   *
   * Every gesture goes through this one function. Turning the plane moves the
   * pixels but not the coordinates the planes are placed in, so a drag of 100px
   * to the right is 100px along a direction that depends on the angle. Without
   * it, a turned plane sends every picture sideways of the cursor.
   */
  const unturn = useCallback(function unturnImpl(dx: number, dy: number) {
    const deg = view.rot ?? 0;
    if (!deg) return { x: dx, y: dy };
    const rad = (-deg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return { x: dx * cos - dy * sin, y: dx * sin + dy * cos };
  }, [view.rot]);

  const onWheel = useCallback(function onWheelImpl(e: React.WheelEvent) {
    const el = hostRef.current;
    if (!el) return;
    const b = el.getBoundingClientRect();
    // The point under the cursor, back in layout space: the plane turns around
    // the middle of the panel, so that is what the inverse turns around too.
    const raw = unturn(e.clientX - b.left - b.width / 2, e.clientY - b.top - b.height / 2);
    const px = raw.x + b.width / 2;
    const py = raw.y + b.height / 2;
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    const zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, view.zoom * factor));
    // Keep the world point under the cursor exactly where it is: zooming
    // toward the middle of the panel moves what you were looking at.
    const wx = (px - view.x) / view.zoom;
    const wy = (py - view.y) / view.zoom;
    onView({ zoom, x: px - wx * zoom, y: py - wy * zoom });
  }, [view, onView, unturn]);

  const onBackgroundDown = useCallback(function onBackgroundDownImpl(e: React.PointerEvent) {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    // 🪤 Dragging the background already MOVES the plane, and both gestures
    // start the same way. Shift is what tells them apart: without a modifier,
    // one of the two would have to be taken away from someone who uses it.
    if (e.shiftKey) {
      const b = (e.currentTarget as HTMLElement).getBoundingClientRect();
      drag.current = { kind: 'marquee', sx: e.clientX, sy: e.clientY };
      putMarquee({ x0: e.clientX - b.left, y0: e.clientY - b.top, x1: e.clientX - b.left, y1: e.clientY - b.top });
      return;
    }
    drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, ox: view.x, oy: view.y };
    setPanning(true);
    onSelect(null);
  }, [view, onSelect, putMarquee]);

  const onBoardDown = useCallback(function onBoardDownImpl(e: React.PointerEvent, board: Artboard) {
    if (e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    drag.current = {
      kind: 'board', id: board.id, sx: e.clientX, sy: e.clientY, ox: board.x, oy: board.y, moved: false,
      // Where every picked plane started, so a group moves by ONE delta from
      // its own origins. Accumulating per frame drifts them apart.
      origins: pickedRef.current.includes(board.id)
        ? boardsRef.current.filter(b => pickedRef.current.includes(b.id)).map(b => ({ id: b.id, x: b.x, y: b.y }))
        : [],
    };
    // Ctrl or Cmd adds to the group instead of replacing it.
    onSelect(board.id, e.ctrlKey || e.metaKey);
  }, [onSelect]);

  /** Grabs the corner of a plane. Its own gesture: a resize that also moved
   *  the plane would fight the drag it starts inside. */
  const onSizeDown = useCallback((e: React.PointerEvent, board: Artboard) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    drag.current = { kind: 'size', id: board.id, sx: e.clientX, sy: e.clientY, ow: board.w };
    onSelect(board.id);
  }, [onSelect]);

  /**
   * Grabs the rotation handle.
   *
   * The angle is measured from the plane's CENTRE to the cursor, so the picture
   * turns under the hand rather than by an amount derived from how far the
   * pointer travelled.
   */
  const onTurnDown = useCallback(function onTurnDownImpl(e: React.PointerEvent, board: Artboard) {
    if (e.button !== 0) return;
    e.stopPropagation();
    const frame = (e.currentTarget as HTMLElement).parentElement?.getBoundingClientRect();
    if (!frame) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const cx = frame.left + frame.width / 2;
    const cy = frame.top + frame.height / 2;
    drag.current = {
      kind: 'turn', id: board.id, cx, cy,
      start: Math.atan2(e.clientY - cy, e.clientX - cx) * (180 / Math.PI),
      orot: board.rot,
    };
    onSelect(board.id);
  }, [onSelect]);

  /** Right-click on a plane: select it, then open the menu where the cursor is.
   *  A menu about something other than what is highlighted is a trap. */
  const onPlaneMenu = useCallback((e: React.MouseEvent, board: Artboard) => {
    e.preventDefault();
    onSelect(board.id);
    onContextMenu(board, { x: e.clientX, y: e.clientY });
  }, [onSelect, onContextMenu]);

  /** Double-click on the rotate handle puts the plane back upright. */
  const straighten = useCallback((id: string) => onRotate(id, 0), [onRotate]);

  /** Applies one pointer position to the gesture in flight. */
  const applyMove = useCallback(function applyMoveImpl(e: MovePoint) {
    const d = drag.current;
    if (!d) return;
    if (d.kind === 'turn') {
      const now = Math.atan2(e.clientY - d.cy, e.clientX - d.cx) * (180 / Math.PI);
      const raw = d.orot + (now - d.start);
      // Snapped near the right angles: straightening a plane by hand is the
      // one thing a free rotation makes impossible. Shift lets go of the
      // magnet, for the deliberately crooked plane it would otherwise fight.
      onRotate(d.id, e.shiftKey ? normaliseAngle(raw) : snapAngle(raw));
      return;
    }
    if (d.kind === 'marquee') {
      const host = hostRef.current;
      if (!host) return;
      const b = host.getBoundingClientRect();
      const m = marqueeRef.current;
      if (m) putMarquee({ ...m, x1: e.clientX - b.left, y1: e.clientY - b.top });
      return;
    }
    const moved = unturn(e.clientX - d.sx, e.clientY - d.sy);
    const dx = moved.x;
    if (d.kind === 'size') {
      // Screen pixels back into world pixels, like the move: at 50% zoom a
      // 100px drag is 200 world px, and a plane that resists the cursor reads
      // as a broken handle.
      onResize(d.id, Math.round(Math.max(MIN_BOARD_W, Math.min(MAX_BOARD_W, d.ow + dx / view.zoom))));
      return;
    }
    const dy = moved.y;
    if (d.kind === 'pan') {
      onView({ ...view, x: d.ox + dx, y: d.oy + dy });
      return;
    }
    if (Math.abs(dx) < DRAG_SLOP_PX && Math.abs(dy) < DRAG_SLOP_PX && !d.moved) return;
    d.moved = true;
    // Screen pixels back into world pixels, or a plane would run away from the
    // cursor at any zoom other than 1.
    if (d.origins.length > 1) {
      const wx = dx / view.zoom;
      const wy = dy / view.zoom;
      onMoveMany(d.origins.map(o => ({ id: o.id, x: Math.round(o.x + wx), y: Math.round(o.y + wy) })));
      return;
    }
    onMove(d.id, Math.round(d.ox + dx / view.zoom), Math.round(d.oy + dy / view.zoom));
  }, [view, onView, onMove, onMoveMany, onResize, onRotate, unturn, putMarquee]);

  // 🪤 One update per painted frame, never one per pointer event: a mouse
  // reports far more often than the screen paints, and each report re-rendered
  // the whole studio and every plane (field 2026-09-29, the drag stuttered).
  // Only the LATEST position of a frame matters, so the others are dropped.
  const applyRef = useRef(applyMove);
  applyRef.current = applyMove;
  const pending = useRef<MovePoint | null>(null);
  const frameId = useRef<number | null>(null);
  const flushMove = useCallback(function flushMoveImpl() {
    if (frameId.current !== null) {
      cancelAnimationFrame(frameId.current);
      frameId.current = null;
    }
    const p = pending.current;
    pending.current = null;
    if (p) applyRef.current(p);
  }, []);
  const onPointerMove = useCallback(function onPointerMoveImpl(e: React.PointerEvent) {
    if (!drag.current) return;
    pending.current = { clientX: e.clientX, clientY: e.clientY, shiftKey: e.shiftKey };
    if (frameId.current !== null) return;
    frameId.current = requestAnimationFrame(() => {
      frameId.current = null;
      flushMove();
    });
  }, [flushMove]);
  // A frame still queued when the board goes away must not run on a dead one.
  useEffect(() => () => {
    if (frameId.current !== null) cancelAnimationFrame(frameId.current);
  }, []);

  const endDrag = useCallback(function endDragImpl(e: React.PointerEvent) {
    // The last position lands before the gesture ends, or a quick release
    // leaves the plane one frame short of where the hand let go.
    flushMove();
    (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
    const box = marqueeRef.current;
    if (drag.current?.kind === 'marquee' && box) {
      // Screen back into world, corner by corner, so the rectangle means the
      // same thing on a turned plane as on a straight one.
      const host = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const toWorld = (px: number, py: number) => {
        const u = unturn(px - host.width / 2, py - host.height / 2);
        return {
          x: (u.x + host.width / 2 - view.x) / view.zoom,
          y: (u.y + host.height / 2 - view.y) / view.zoom,
        };
      };
      const a = toWorld(box.x0, box.y0);
      const b = toWorld(box.x1, box.y1);
      const left = Math.min(a.x, b.x);
      const right = Math.max(a.x, b.x);
      const top = Math.min(a.y, b.y);
      const bottom = Math.max(a.y, b.y);
      // TOUCHED, not enclosed: dragging a box that has to swallow a plane whole
      // makes picking a row of wide planes a full-board gesture.
      const hit = boards.filter(bd => (
        bd.x < right && bd.x + bd.w > left && bd.y < bottom && bd.y + bd.w > top
      ));
      onSelectMany(hit.map(bd => bd.id));
    }
    drag.current = null;
    putMarquee(null);
    setPanning(false);
  }, [boards, view, unturn, onSelectMany, flushMove, putMarquee]);

  pickedRef.current = picked;
  boardsRef.current = boards;

  const byId = new Map(boards.map(b => [b.id, b]));

  return (
    <div
      ref={hostRef}
      data-testid="studio-board"
      onWheel={onWheel}
      onPointerDown={onBackgroundDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      style={{
        position: 'relative', flex: 1, minHeight: 0, overflow: 'hidden',
        borderRadius: bare ? 0 : 10,
        border: bare ? 'none' : '1px solid var(--border-subtle)',
        background: bare ? 'transparent' : 'var(--bg-surface)',
        cursor: bare ? 'default' : (panning ? 'grabbing' : 'grab'),
        touchAction: 'none',
      }}
    >
      {marquee && (
        <div
          data-testid="studio-marquee"
          aria-hidden="true"
          style={{
            position: 'absolute', zIndex: 20, pointerEvents: 'none',
            left: Math.min(marquee.x0, marquee.x1),
            top: Math.min(marquee.y0, marquee.y1),
            width: Math.abs(marquee.x1 - marquee.x0),
            height: Math.abs(marquee.y1 - marquee.y0),
            border: '1px solid var(--accent-violet, #7c4dff)',
            background: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 10%, transparent)',
          }}
        />
      )}

      {/*
        Everything below turns together, around the middle of the panel.

        🚨 This is the EYE, never the work: a plane's own `rot` is a property of
        that picture and rides into an export, while this one changes nothing
        that leaves the studio. The pointer is read back through `unturn`, so
        every gesture keeps meaning what it meant.
      */}
      <div
        data-testid="studio-world"
        style={{
          position: 'absolute', inset: 0,
          transform: view.rot ? `rotate(${view.rot}deg)` : undefined,
          transformOrigin: '50% 50%',
        }}
      >
      {/* The format's frame: what an export will render, drawn UNDER the planes
          and inert to the pointer. Everything you leave around it stays visible
          while you work and is cut at the edge on the way out, exactly like the
          pasteboard of a layout app. */}
      {frame && (
        <div
          data-testid="studio-frame"
          aria-hidden="true"
          style={{
            position: 'absolute', pointerEvents: 'none',
            left: frame.x * view.zoom + view.x,
            top: frame.y * view.zoom + view.y,
            width: frame.w * view.zoom,
            height: frame.h * view.zoom,
            border: '1px dashed var(--accent-violet, #7c4dff)',
            borderRadius: 2,
            // A ground under the frame, so the page you are composing reads as
            // a page rather than as four lines on the plane.
            background: 'var(--bg-panel)',
          }}
        />
      )}

      {boards.length === 0 && (
        <div style={emptyStyle}>{emptyLabel}</div>
      )}

      {/* Lineage, under everything. One line per child, parent centre to child
          centre, so a board of variations still says what came from what. */}
      <svg
        aria-hidden="true"
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'visible' }}
      >
        {boards.map(b => {
          const parent = b.parentId ? byId.get(b.parentId) : undefined;
          if (!parent) return null;
          const p = { x: parent.x + parent.w / 2, y: parent.y + parent.w / 2 };
          const c = { x: b.x + b.w / 2, y: b.y + b.w / 2 };
          return (
            <line
              key={`l-${b.id}`}
              x1={p.x * view.zoom + view.x} y1={p.y * view.zoom + view.y}
              x2={c.x * view.zoom + view.x} y2={c.y * view.zoom + view.y}
              stroke="var(--border-subtle)" strokeWidth={1} strokeDasharray="3 4"
            />
          );
        })}
      </svg>

      {boards.map(board => (
        <StudioPlane
          key={board.id}
          board={board}
          url={board.path ? urls[board.path] : undefined}
          selected={picked.includes(board.id)}
          view={view}
          readError={board.path ? readErrors[board.path] : undefined}
          zoning={zoning === board.id}
          zone={zoning === board.id ? zone : null}
          zoneLock={zoning === board.id ? zoneLock : null}
          zoneGrid={zoning === board.id && zoneGrid}
          pendingPct={pendingPct}
          working={workingId === board.id}
          onPointerDown={onBoardDown}
          onContextMenu={onPlaneMenu}
          onTurnDown={onTurnDown}
          onSizeDown={onSizeDown}
          onStraighten={straighten}
          onZone={onZone}
          onRetryRead={onRetryRead}
          onText={onText}
          textBoxes={textScan?.planeId === board.id ? textScan.boxes : undefined}
          textPick={textScan?.planeId === board.id ? textScan.pick : null}
          onTextBox={textScan?.planeId === board.id ? onTextBox : undefined}
        />
      ))}
      </div>
    </div>
  );
}


const emptyStyle: React.CSSProperties = {
  position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
  color: 'var(--text-muted)', fontSize: 12, textAlign: 'center', padding: 24, pointerEvents: 'none',
};
