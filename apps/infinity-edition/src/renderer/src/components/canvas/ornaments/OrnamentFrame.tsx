// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrnamentFrame — the interaction shell EVERY ornament wears: click to select,
 * drag to move, a rotate handle, a size handle, a freeze, and a menu.
 *
 * It was written once inside ImageOrnament and lived there alone, which is why
 * a clock could not be resized, tilted or closed from the plane while a sticker
 * could. Sharing it is the fix: the stickers keep exactly the behaviour they
 * had, and the clocks, the weather chip and the world clocks inherit it whole.
 *
 * Two sizing modes, because the two families are not sized the same way:
 *  - 'width' — an image has a width in world pixels, and the child renders at it;
 *  - 'scale' — a text chip has no width to set, it has a size it is DRAWN at,
 *    so the box carries a scale() and the content keeps its own layout.
 * Both are driven from the same bottom-right handle, whose drag is projected
 * onto the item's OWN axis: on a chip rotated 90°, a drag "to the right" must
 * grow it, not shrink it.
 *
 * Freezing pins position, size and tilt — the appearance stays editable, and
 * the unfreeze button survives, so a freeze is never a one-way door.
 */
import { useState, useEffect, useRef, useCallback, type ReactNode } from 'react';
import { Lock, Unlock, RotateCw, RotateCcw, Palette, Trash2 } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { OrnamentChip, DRAG_THRESHOLD_PX } from './OrnamentChip';
import OrnamentMenu, { type OrnamentBgControls, type OrnamentFlipControls, type MenuExtra } from './OrnamentMenu';
import { readCanvasUnlocked } from '../../../theme/useCanvasUnlock';
import { getCanvasZoom } from '../canvasPan';
import { normalizeRotation, CHIP_MIN_SCALE, CHIP_MAX_SCALE, type ChipGeometry } from './useOrnaments';
import { useOrnamentSelection, setSelectedOrnament, ORNAMENT_ROOT_ATTR } from './ornamentSelection';

/** Shift while rotating snaps to this step (degrees). */
const ROTATE_SNAP_DEG = 15;

/** Two clicks closer together than this are ONE activation (see `activate`). */
const ACTIVATE_COALESCE_MS = 400;

/** The accent, never a literal — Settings overrides --accent-violet. */
const ACCENT = 'var(--accent-violet, #7c4dff)';
const accentMix = (pct: number) => `color-mix(in srgb, ${ACCENT} ${pct}%, transparent)`;

const handleBase: React.CSSProperties = {
  position: 'absolute',
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  width: 18, height: 18, padding: 0,
  borderRadius: '50%',
  color: 'var(--text-muted)',
  background: 'var(--bg-panel)',
  border: '1px solid var(--border-subtle)',
  boxShadow: 'var(--shadow-widget)',
  transition: 'opacity 120ms ease',
  touchAction: 'none',
};

const barButtonStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  width: 24, height: 24, padding: 0, borderRadius: 6,
  color: 'var(--text-secondary)', background: 'transparent',
  border: 'none', cursor: 'pointer',
};

export interface OrnamentSizing {
  /** 'width' = world pixels handed to the child; 'scale' = a multiplier on the box. */
  mode: 'width' | 'scale';
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}

export default function OrnamentFrame({
  id, x, y, rot, locked, sizing, title, chrome = false, tint, bg, flip,
  onMove, onRotate, onToggleLock, onRemove, onActivate, children, menuExtra,
}: {
  id: string;
  x: number;
  y: number;
  rot: number;
  locked: boolean;
  sizing: OrnamentSizing;
  /** Header of the right-click menu — the file name, the city, the label. */
  title: string;
  /** Paint the standard chip card behind the content (text chips do). */
  chrome?: boolean;
  /** Only images offer a tint; the menu drops the whole section without it. */
  tint?: { value: string | null; onChange: (tint: string | null) => void };
  /** Only images offer a background removal — same disappearing contract. */
  bg?: OrnamentBgControls;
  flip?: OrnamentFlipControls;
  onMove: (x: number, y: number) => void;
  onRotate: (rot: number) => void;
  onToggleLock: (locked: boolean) => void;
  onRemove: () => void;
  /**
   * What a CLICK on this ornament does, for the ones that DO something — today
   * a link chip, which opens where it points.
   *
   * It does not replace the selection: a click both activates and selects, so
   * the chip can still be dragged right after (an unselected chip hands its
   * presses to the plane — see OrnamentChip — so without the selection a
   * shortcut would be a chip you could never move).
   *
   * A FROZEN chip still activates. The freeze pins where it sits and how big it
   * is drawn; refusing to open would turn a freeze into "disabled", which is a
   * different promise than the lock icon makes.
   */
  onActivate?: () => void;
  /** Receives the live size: the width in 'width' mode, the scale in 'scale'. */
  children: (liveSize: number) => ReactNode;
  /** Entries this inhabitant adds at the bottom of the right-click menu. */
  menuExtra?: MenuExtra;
}) {
  const { t } = useI18n();
  const selected = useOrnamentSelection() === id;
  const [hover, setHover] = useState(false);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const [liveSize, setLiveSize] = useState(sizing.value);
  const [liveRot, setLiveRot] = useState(rot);
  const liveSizeRef = useRef(sizing.value);
  const liveRotRef = useRef(rot);
  const boxRef = useRef<HTMLDivElement | null>(null);
  // One gesture at a time (resize OR rotate) — a single cleanup slot, always
  // released on unmount so a torn-down ornament leaves no window listener.
  const gestureCleanupRef = useRef<(() => void) | null>(null);
  // Same idea for the pending "was this press a click?" listener.
  const selectCleanupRef = useRef<(() => void) | null>(null);
  // When the last activation fired — see `activate` below.
  const lastActivateRef = useRef(0);

  // Adopt store-side changes (another window, or the initial value).
  useEffect(() => { setLiveSize(sizing.value); liveSizeRef.current = sizing.value; }, [sizing.value]);
  useEffect(() => { setLiveRot(rot); liveRotRef.current = rot; }, [rot]);
  useEffect(() => () => { gestureCleanupRef.current?.(); selectCleanupRef.current?.(); }, []);

  /**
   * Shared gesture plumbing: capture the pointer, listen on the window, and
   * hand the final value to the store exactly once, on release.
   */
  const startGesture = useCallback((
    e: React.PointerEvent,
    onDelta: (ev: PointerEvent) => void,
    onCommit: () => void,
  ) => {
    e.preventDefault();
    e.stopPropagation(); // Never start a chip drag from a handle.
    const captureEl = e.currentTarget as HTMLElement;
    const pointerId = e.pointerId;
    try { captureEl.setPointerCapture(pointerId); } catch { /* capture unsupported */ }

    // 🚨 "One gesture at a time" is what the slot above ASSUMES, and nothing was
    // making it true. A second press before the first released overwrote the
    // only cleanup closure, and the first gesture's two window listeners were
    // then unreachable: its `pointermove` — the resize or rotate handler —
    // stayed live for the rest of the session, moving the sticker on every
    // mouse move, and outlived the ornament's own unmount, which can only call
    // the one slot. Two fingers on two grips is an ordinary touch gesture, and
    // a missed `pointerup` on a mouse gives the same shape (which is why
    // `setPointerCapture` is in a try/catch here).
    //
    // Releasing the previous gesture first makes the invariant true instead of
    // assumed — the same thing `selectOnClick` below already does for its own
    // pending listener.
    gestureCleanupRef.current?.();

    const onUp = () => {
      try { captureEl.releasePointerCapture(pointerId); } catch { /* already released */ }
      gestureCleanupRef.current?.();
      gestureCleanupRef.current = null;
      onCommit();
    };
    /**
     * 🚨 The browser took the pointer back; no `pointerup` follows. Not `onUp`
     * under another name — that one calls `onCommit()`, which writes the size or
     * the angle into the ornaments store. An interrupted gesture stops listening
     * and commits nothing.
     */
    const onCancel = () => {
      try { captureEl.releasePointerCapture(pointerId); } catch { /* already released */ }
      gestureCleanupRef.current?.();
      gestureCleanupRef.current = null;
    };
    gestureCleanupRef.current = () => {
      window.removeEventListener('pointermove', onDelta);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
    window.addEventListener('pointermove', onDelta);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }, []);

  const onResizeDown = useCallback((e: React.PointerEvent) => {
    if (e.button !== 0 || locked) return;
    const zoom = readCanvasUnlocked() ? getCanvasZoom() : 1;
    const startX = e.clientX;
    const startY = e.clientY;
    const startValue = liveSizeRef.current;
    // The handle sits at the bottom-right of a possibly TILTED box: project the
    // screen delta onto the item's own x-axis, or a drag "to the right" on a
    // chip rotated 90 degrees would shrink it instead of growing it.
    const rad = (liveRotRef.current * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    // Scale mode needs a reference: how wide the box is RIGHT NOW on screen.
    const startWidthPx = boxRef.current?.getBoundingClientRect().width ?? 0;

    startGesture(e, (ev: PointerEvent) => {
      const dxScreen = ev.clientX - startX;
      const dyScreen = ev.clientY - startY;
      const along = dxScreen * cos + dyScreen * sin;
      const next = sizing.mode === 'width'
        ? startValue + along / zoom
        // A ratio, so dragging feels the same whatever the chip's own size is.
        : (startWidthPx > 0 ? startValue * ((startWidthPx + along) / startWidthPx) : startValue);
      const clamped = Math.max(sizing.min, Math.min(sizing.max, next));
      liveSizeRef.current = clamped;
      setLiveSize(clamped);
    }, () => sizing.onChange(liveSizeRef.current));
  }, [locked, sizing, startGesture]);

  const onRotateDown = useCallback((e: React.PointerEvent) => {
    if (e.button !== 0 || locked) return;
    const rect = boxRef.current?.getBoundingClientRect();
    if (!rect) return;
    // Rotation is around the box centre, so the centre measured here holds for
    // the whole gesture — no need to re-measure on every pointermove.
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const angleAt = (px: number, py: number) => (Math.atan2(py - cy, px - cx) * 180) / Math.PI;
    const startAngle = angleAt(e.clientX, e.clientY);
    const startRot = liveRotRef.current;

    startGesture(e, (ev: PointerEvent) => {
      let next = startRot + (angleAt(ev.clientX, ev.clientY) - startAngle);
      if (ev.shiftKey) next = Math.round(next / ROTATE_SNAP_DEG) * ROTATE_SNAP_DEG;
      next = normalizeRotation(next);
      liveRotRef.current = next;
      setLiveRot(next);
    }, () => onRotate(liveRotRef.current));
  }, [locked, onRotate, startGesture]);

  /**
   * Selecting is what a CLICK does, not what a press does.
   *
   * An unselected item hands its presses to the plane (OrnamentChip), so a pan
   * very often STARTS on a sticker — and selecting on the press would leave
   * every sticker the pan crossed lit up behind it, with the next drag moving
   * the sticker instead of the board. So: press, release without travelling,
   * THEN it is selected — and only then does it drag.
   */
  /**
   * 🪤 Coalesced, because people DOUBLE-CLICK a shortcut. That is the desktop
   * habit this chip borrows its shape from, and each of the two clicks travels
   * less than the threshold — so an un-guarded activation opens two tabs for one
   * gesture. (Double-click is also the plane's travel gesture, so we cannot
   * simply claim it.) A second, deliberate click still works: it only has to
   * come after the double-click window.
   */
  const activate = useCallback(() => {
    if (!onActivate) return;
    const now = Date.now();
    if (now - lastActivateRef.current < ACTIVATE_COALESCE_MS) return;
    lastActivateRef.current = now;
    onActivate();
  }, [onActivate]);

  const selectOnClick = useCallback((e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const sx = e.clientX;
    const sy = e.clientY;
    const onUp = (ev: PointerEvent) => {
      selectCleanupRef.current?.();
      selectCleanupRef.current = null;
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > DRAG_THRESHOLD_PX) return;
      setSelectedOrnament(id);
      activate();
    };
    // A cancelled press selected nothing: `onUp` above only selects when the
    // pointer barely moved, and the browser taking the pointer is not a click.
    const onSelectCancel = () => {
      selectCleanupRef.current?.();
      selectCleanupRef.current = null;
    };
    selectCleanupRef.current?.();
    selectCleanupRef.current = () => {
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onSelectCancel);
    };
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onSelectCancel);
  }, [id, activate]);

  /** Double-click on the rotate handle puts the item back upright. */
  const onRotateReset = useCallback(() => {
    if (locked) return;
    liveRotRef.current = 0;
    setLiveRot(0);
    onRotate(0);
  }, [locked, onRotate]);

  // Selection is the loud state; hover stays as the quiet discovery hint.
  const showHandles = hover || selected;
  const handleRing = selected ? { border: `1px solid ${accentMix(70)}` } : null;
  // The handles ride the transformed box; their icons ride back so they stay
  // upright and legible whatever the tilt.
  const iconUpright: React.CSSProperties = { display: 'flex', transform: `rotate(${-liveRot}deg)` };
  const lockTitle = locked ? t('appearance.ornamentUnfreeze') : t('appearance.ornamentFreeze');

  const transform = sizing.mode === 'scale'
    ? `rotate(${liveRot}deg) scale(${liveSize})`
    : `rotate(${liveRot}deg)`;

  return (
    <OrnamentChip id={id} x={x} y={y} onMove={onMove} locked={locked}>
      <div
        ref={boxRef}
        {...{ [ORNAMENT_ROOT_ATTR]: id }}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onPointerDown={selectOnClick}
        onContextMenu={e => {
          // Screen coordinates: the menu portals out of the scaled world plane.
          e.preventDefault();
          e.stopPropagation();
          setSelectedOrnament(id);
          setMenuAt({ x: e.clientX, y: e.clientY });
        }}
        style={{
          position: 'relative',
          transform,
          transformOrigin: 'center center',
          ...(chrome ? {
            padding: '10px 16px', borderRadius: 12,
            background: 'var(--bg-panel)',
            border: '1px solid var(--border-subtle)',
            boxShadow: 'var(--shadow-widget)',
          } : null),
        }}
      >
        {children(liveSize)}

        {selected && (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute', inset: -6, borderRadius: 8, pointerEvents: 'none',
              border: `1.5px solid ${accentMix(70)}`,
              background: accentMix(6),
            }}
          />
        )}

        {selected && (
          <div
            role="toolbar"
            aria-label={t('appearance.ornamentActions')}
            onPointerDown={e => e.stopPropagation()}
            style={{
              position: 'absolute', left: '50%', top: -12,
              // Counter-rotated: the actions stay readable on a tilted chip.
              transform: `translate(-50%, -100%) rotate(${-liveRot}deg)`,
              display: 'flex', alignItems: 'center', gap: 2,
              padding: 3, borderRadius: 10, whiteSpace: 'nowrap',
              background: 'var(--bg-panel)',
              border: '1px solid var(--border-subtle)',
              boxShadow: 'var(--shadow-widget)',
            }}
          >
            {tint && (
              <button
                type="button"
                title={t('appearance.ornamentTint')}
                aria-label={t('appearance.ornamentTint')}
                onClick={e => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setMenuAt({ x: r.left, y: r.bottom + 6 });
                }}
                style={{ ...barButtonStyle, color: tint.value ?? 'var(--text-secondary)' }}
              >
                <Palette size={14} strokeWidth={1.8} />
              </button>
            )}
            <button
              type="button"
              title={lockTitle}
              aria-label={lockTitle}
              aria-pressed={locked}
              onClick={() => onToggleLock(!locked)}
              style={{ ...barButtonStyle, color: locked ? ACCENT : 'var(--text-secondary)' }}
            >
              {locked ? <Lock size={14} strokeWidth={1.8} /> : <Unlock size={14} strokeWidth={1.8} />}
            </button>
            {liveRot !== 0 && (
              <button
                type="button"
                title={t('appearance.ornamentStraighten')}
                aria-label={t('appearance.ornamentStraighten')}
                onClick={onRotateReset}
                disabled={locked}
                style={{ ...barButtonStyle, opacity: locked ? 0.45 : 1, cursor: locked ? 'default' : 'pointer' }}
              >
                <RotateCcw size={14} strokeWidth={1.8} />
              </button>
            )}
            <button
              type="button"
              title={t('appearance.ornamentRemove')}
              aria-label={t('appearance.ornamentRemove')}
              onClick={onRemove}
              style={barButtonStyle}
            >
              <Trash2 size={14} strokeWidth={1.8} />
            </button>
          </div>
        )}

        <button
          type="button"
          onPointerDown={e => e.stopPropagation()}
          onClick={() => onToggleLock(!locked)}
          title={lockTitle}
          aria-label={lockTitle}
          aria-pressed={locked}
          style={{
            ...handleBase,
            left: -9, top: -9,
            cursor: 'pointer',
            color: locked ? 'var(--text-secondary)' : 'var(--text-muted)',
            // A frozen item keeps a visible badge: "my handles are gone" must
            // have a reason on screen, or the freeze reads as a broken resize.
            opacity: showHandles ? 1 : locked ? 0.55 : 0,
            pointerEvents: showHandles || locked ? 'auto' : 'none',
            ...handleRing,
          }}
        >
          <span style={iconUpright}>
            {locked
              ? <Lock size={11} strokeWidth={1.8} />
              : <Unlock size={11} strokeWidth={1.8} />}
          </span>
        </button>

        <div
          onPointerDown={onRotateDown}
          onDoubleClick={onRotateReset}
          role="presentation"
          title={t('appearance.ornamentRotate')}
          style={{
            ...handleBase,
            right: -9, top: -9,
            cursor: 'grab',
            opacity: showHandles && !locked ? 1 : 0,
            // Hit-testable whenever it can act. The handle sticks OUT of the
            // box, so gating this on `hover` made it unreachable for a pointer
            // arriving from outside — hover only fades it in.
            pointerEvents: locked ? 'none' : 'auto',
            ...handleRing,
          }}
        >
          <span style={iconUpright}>
            <RotateCw size={11} strokeWidth={1.8} />
          </span>
        </div>

        <div
          onPointerDown={onResizeDown}
          role="presentation"
          style={{
            ...handleBase,
            right: -8, bottom: -8, width: 16, height: 16,
            cursor: 'nwse-resize',
            opacity: showHandles && !locked ? 1 : 0,
            pointerEvents: locked ? 'none' : 'auto',
            ...handleRing,
          }}
        />
      </div>

      {menuAt && (
        <OrnamentMenu
          x={menuAt.x} y={menuAt.y}
          title={title}
          tint={tint}
          bg={bg}
          flip={flip}
          locked={locked}
          rotated={liveRot !== 0}
          onToggleLock={onToggleLock}
          onStraighten={onRotateReset}
          onRemove={() => { setMenuAt(null); onRemove(); }}
          onClose={() => setMenuAt(null)}
          extra={menuExtra}
        />
      )}
    </OrnamentChip>
  );
}

/** The knobs every chip ornament shares, so the three of them wire alike. */
export interface ChipControls extends ChipGeometry {
  id: string;
  title: string;
  onMove: (x: number, y: number) => void;
  onRotate: (rot: number) => void;
  onScale: (scale: number) => void;
  onToggleLock: (locked: boolean) => void;
  onRemove: () => void;
}

/** One place decides how a chip is framed: same handles, same menu, same ring. */
export function ChipFrame({ c, x, y, children, onActivate, menuExtra }: {
  c: ChipControls; x: number; y: number; children: ReactNode;
  /** A chip that DOES something on click (a shortcut). Absent for the clocks. */
  onActivate?: () => void;
  /** Entries this chip adds at the bottom of its right-click menu. */
  menuExtra?: MenuExtra;
}) {
  return (
    <OrnamentFrame
      id={c.id}
      x={x} y={y} rot={c.rot} locked={c.locked}
      title={c.title}
      chrome
      sizing={{ mode: 'scale', value: c.scale, min: CHIP_MIN_SCALE, max: CHIP_MAX_SCALE, onChange: c.onScale }}
      onMove={c.onMove}
      onRotate={c.onRotate}
      onToggleLock={c.onToggleLock}
      onRemove={c.onRemove}
      onActivate={onActivate}
      menuExtra={menuExtra}
    >
      {() => children}
    </OrnamentFrame>
  );
}
