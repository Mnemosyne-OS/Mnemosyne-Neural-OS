// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FinishedCardsDock — the finished cards, as a NAVIGATOR before a broom (doc 110).
 *
 * Replaces the « Fermer les N terminées » pill. Tony, 2026-09-26: the finished
 * cards end up scattered across the board and across desktops, and the only
 * thing the pill could do with them was make them disappear. So:
 *
 *   - FOLDED, it is a small square: the count, and one dot per card in the
 *     colour its state is painted everywhere else (same palette as the cards,
 *     so a colour-blind choice follows here too).
 *   - UNFOLDED, it lists them and says WHERE each one is (on screen, on this
 *     board, on another desktop — or on no board at all). A press takes the
 *     camera there, switching desktop first when the card lives elsewhere, and
 *     rings the card once so the eye lands on the right box. ‹ › step from one
 *     to the next.
 *   - It sits where the person puts it (six spots, remembered).
 *
 * 🚨 Going to a card never MOVES the card. The camera travels; the board the
 * person arranged stays arranged. « Aligner » is the one control that does
 * move cards, and it is the house's own tidy (COCKPIT_ARRANGE_EVENT), named as
 * such, not a second layout algorithm.
 *
 * 🎭 A card on no board says so, in words, instead of flying the camera to
 * empty space: the trip that lands on nothing reads as a broken button.
 *
 * ⛔ No confirmation on "close all", as before: closing removes the card only
 * (transcript, files and session are untouched) and a live module puts its
 * card back on its next publish. It then frames the windows that are left.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCheck, ChevronLeft, ChevronRight, LayoutGrid, Minimize2, Move, X,
} from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { useFarView } from '../../../hooks/useFarView';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import { requestElementFocus, requestCanvasRecenter, getCanvasViewport } from '../canvasPan';
import { closeFinished, unpinCard, COCKPIT_ARRANGE_EVENT, type PinnedCard } from './cockpitStore';
import type { RoutableDesktop } from '../desktops/desktopProject';
import {
  DOCK_POSITIONS, dockAnchorStyle, stepIndex, whereOf, cardSelector,
  isFreePlacement, clampDock, orientationOf, freeAnchorStyle, squareFromBox,
  type CardWhere, type DockPosition, type DockFree, type DockOrientation,
} from './finishedDockModel';
import { useFinishedDockPosition, setFinishedDockPosition } from './useFinishedDockPosition';
import { useCockpitPalette } from './useCockpitPalette';
import FreeAgentMemory from './FreeAgentMemory';
import { PALETTES, STATE_GLYPH } from './cockpitPalette';

/** How long a desktop switch may take to draw the card before we say so. */
const ARRIVAL_WAIT_MS = 2000;
/** The ring's length — the CSS animation's, plus a frame of margin. */
const FOUND_RING_MS = 1700;
/** Dots on the folded square. More would stop being countable at a glance. */
const MAX_DOTS = 5;
/** Below this, a press is a click (open the list), not a move. */
const DRAG_THRESHOLD_PX = 4;

export interface FinishedDockProps {
  entries: readonly PinnedCard[];
  /** Whether hand-pinned cards count too — the menu checkbox, read once. */
  includeKept: boolean;
  desktops?: readonly RoutableDesktop[];
  activeDesktopId?: string | null;
  /** Absent = the host cannot switch desktop, so a card elsewhere says so. */
  onSwitchDesktop?: (desktopId: string) => void;
  /**
   * What the agents on the board declared (doc 110 §13.1): « libérer la
   * mémoire » is offered only when none says `working`. Absent = not offered.
   */
  agents?: { working: number; waiting: number };
}

export default function FinishedDock({
  entries, includeKept, desktops, activeDesktopId, onSwitchDesktop, agents,
}: FinishedDockProps) {
  const { t } = useI18n();
  const far = useFarView();
  const pos = useFinishedDockPosition();
  const palette = PALETTES[useCockpitPalette()];
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const pickerBtnRef = useRef<HTMLButtonElement | null>(null);
  const waitRef = useRef<number | null>(null);
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const squareRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  /** Live spot during a drag — the store is written once, on release. */
  const [live, setLive] = useState<{ pos: DockFree; o: DockOrientation } | null>(null);
  const dragCleanup = useRef<(() => void) | null>(null);
  /** A drag ends with a click on the square; that click is not "open". */
  const justDragged = useRef(false);
  /** Re-render on resize: a dragged spot is re-clamped to the new screen. */
  const [, setViewportTick] = useState(0);

  useDismissOnOutside(pickerOpen, () => setPickerOpen(false), [pickerRef, pickerBtnRef]);

  useEffect(() => {
    const onResize = () => setViewportTick(n => n + 1);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      dragCleanup.current?.();
      if (waitRef.current !== null) cancelAnimationFrame(waitRef.current);
      for (const id of timers) clearTimeout(id);
      timers.clear();
    };
  }, []);

  const ring = useCallback((selector: string) => {
    const el = document.querySelector<HTMLElement>(selector);
    if (!el) return;
    // Restart the animation when the same card is found twice in a row.
    el.classList.remove('cockpit-found');
    void el.offsetWidth;
    el.classList.add('cockpit-found');
    const id = setTimeout(() => {
      timersRef.current.delete(id);
      el.classList.remove('cockpit-found');
    }, FOUND_RING_MS);
    timersRef.current.add(id);
  }, []);

  const goTo = useCallback((index: number) => {
    const entry = entries[index];
    if (!entry) return;
    setCursor(index);
    setNotice(null);
    if (waitRef.current !== null) { cancelAnimationFrame(waitRef.current); waitRef.current = null; }
    const selector = cardSelector(entry);
    const where = whereOf(entry, desktops, activeDesktopId);

    if (where.kind === 'screen') { ring(selector); return; }
    if (where.kind === 'here') { requestElementFocus(selector); ring(selector); return; }
    if (where.kind === 'nowhere' || !onSwitchDesktop) {
      setNotice(t('cockpit.finishedDock.nowhereHint'));
      return;
    }

    onSwitchDesktop(where.desktopId);
    // The other board mounts its cards on the next renders: wait for the box,
    // bounded, and say it when it never comes rather than flying to nothing.
    const deadline = Date.now() + ARRIVAL_WAIT_MS;
    const poll = () => {
      if (document.querySelector(selector)) {
        waitRef.current = null;
        requestElementFocus(selector);
        ring(selector);
        return;
      }
      if (Date.now() > deadline) {
        waitRef.current = null;
        setNotice(t('cockpit.finishedDock.notArrived'));
        return;
      }
      waitRef.current = requestAnimationFrame(poll);
    };
    waitRef.current = requestAnimationFrame(poll);
  }, [entries, desktops, activeDesktopId, onSwitchDesktop, ring, t]);

  const step = (dir: 1 | -1) => {
    const next = stepIndex(cursor, entries.length, dir);
    if (next !== null) goTo(next);
  };

  const count = entries.length;
  const size = far ? 62 : 44;
  const viewport = getCanvasViewport();
  const free = isFreePlacement(pos) ? clampDock(pos, size, viewport) : null;
  const orient = live?.o ?? orientationOf(free ?? pos, size, viewport);
  const anchor = live
    ? freeAnchorStyle(live.pos, size, viewport, live.o, open)
    : free
      ? freeAnchorStyle(free, size, viewport, orient, open)
      : dockAnchorStyle(pos as DockPosition, far);
  const bottom = orient.v === 'up';

  /**
   * Move the dock by hand — the square, or the unfolded list by its header.
   *
   * The drag works on the SQUARE's spot even when the list is what is held:
   * the list is drawn from the square's corner, so moving that corner by the
   * pointer's delta moves the list by exactly the same amount. The orientation
   * is frozen for the gesture (a list that flipped side under the pointer as
   * it crossed the middle of the screen would jump away from the hand), and
   * re-chosen at the release from where the list was DROPPED, so it stays
   * where it was let go.
   */
  const startDrag = (e: React.PointerEvent<HTMLElement>, unfolded: boolean) => {
    if (e.button !== 0) return;
    if (unfolded && (e.target as HTMLElement).closest('button')) return;
    e.stopPropagation();
    const box = (unfolded ? panelRef : squareRef).current;
    const parent = (box?.offsetParent as HTMLElement | null) ?? box?.parentElement ?? null;
    if (!box || !parent) return;
    dragCleanup.current?.();
    const r = box.getBoundingClientRect();
    const pr = parent.getBoundingClientRect();
    const rel = { left: r.left - pr.left, top: r.top - pr.top, right: r.right - pr.left, bottom: r.bottom - pr.top };
    const o = orient;
    const start = squareFromBox(rel, size, o, unfolded);
    const pointerId = e.pointerId;
    const sx = e.clientX;
    const sy = e.clientY;
    let moved = false;
    let dx = 0;
    let dy = 0;

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      dx = ev.clientX - sx;
      dy = ev.clientY - sy;
      if (!moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      moved = true;
      setLive({ pos: clampDock({ x: start.x + dx, y: start.y + dy }, size, getCanvasViewport()), o });
    };
    const finish = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      cleanup();
      setLive(null);
      if (!moved) return;
      justDragged.current = true;
      const vp = getCanvasViewport();
      const sq = clampDock({ x: start.x + dx, y: start.y + dy }, size, vp);
      if (!unfolded) { setFinishedDockPosition(sq); return; }
      // Where the list was let go, read back with the side it will open to
      // from there — so releasing it does not make it jump.
      const dropped = { left: rel.left + dx, top: rel.top + dy, right: rel.right + dx, bottom: rel.bottom + dy };
      const o2 = orientationOf(sq, size, vp);
      setFinishedDockPosition(clampDock(squareFromBox(dropped, size, o2, true), size, vp));
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      dragCleanup.current = null;
    };
    dragCleanup.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  };

  if (!open) {
    return (
      <div ref={squareRef} style={{ position: 'absolute', ...anchor, pointerEvents: 'auto' }}>
        <button
          type="button"
          data-cockpit-finished-dock=""
          onPointerDown={e => startDrag(e, false)}
          onClick={e => {
            e.stopPropagation();
            if (justDragged.current) { justDragged.current = false; return; }
            setOpen(true);
          }}
          title={t('cockpit.finishedDock.open', { n: String(count) })}
          aria-label={t('cockpit.finishedDock.open', { n: String(count) })}
          aria-expanded={false}
          style={{
            width: size, height: size, padding: 0, borderRadius: far ? 14 : 10,
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            gap: far ? 5 : 3, cursor: live ? 'grabbing' : 'pointer', touchAction: 'none',
            background: 'var(--bg-panel)',
            border: '1px solid var(--accent-danger-border)',
            color: 'var(--accent-danger-text)',
            boxShadow: 'var(--shadow-widget)',
          }}
        >
          <span style={{ fontSize: far ? 24 : 16, fontWeight: 700, lineHeight: 1 }}>{count}</span>
          <span aria-hidden style={{ display: 'flex', gap: far ? 3 : 2 }}>
            {entries.slice(0, MAX_DOTS).map(e => (
              <span
                key={e.key}
                style={{
                  width: far ? 7 : 5, height: far ? 7 : 5, borderRadius: '50%',
                  background: e.card.state ? palette.ink[e.card.state] : 'var(--text-muted)',
                }}
              />
            ))}
          </span>
        </button>
      </div>
    );
  }

  const fs = far ? 14 : 12;
  const iconSize = far ? 17 : 14;

  return (
    <div
      ref={panelRef}
      data-cockpit-finished-panel=""
      onPointerDown={e => e.stopPropagation()}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } }}
      style={{
        position: 'absolute', ...anchor, pointerEvents: 'auto',
        width: far ? 340 : 280, maxHeight: '60vh',
        display: 'flex', flexDirection: 'column',
        borderRadius: 12, overflow: 'visible',
        background: 'var(--bg-panel)',
        border: '1px solid var(--accent-danger-border)',
        boxShadow: 'var(--shadow-widget)',
        fontSize: fs, color: 'var(--text-primary)',
      }}
    >
      <div
        data-cockpit-finished-grip=""
        onPointerDown={e => startDrag(e, true)}
        title={t('cockpit.finishedDock.drag')}
        style={{
          display: 'flex', alignItems: 'center', gap: 6,
          padding: far ? '9px 10px' : '7px 8px',
          borderBottom: '1px solid var(--border-subtle)',
          position: 'relative',
          cursor: live ? 'grabbing' : 'grab', touchAction: 'none',
        }}
      >
        <CheckCheck size={iconSize} strokeWidth={2} style={{ color: 'var(--accent-danger-text)', flexShrink: 0 }} />
        <span style={{ fontWeight: 600, flex: 1, minWidth: 0 }}>
          {t('cockpit.finishedDock.title', { n: String(count) })}
        </span>
        <IconButton label={t('cockpit.finishedDock.prev')} size={iconSize} onClick={() => step(-1)}>
          <ChevronLeft size={iconSize} strokeWidth={2} />
        </IconButton>
        <IconButton label={t('cockpit.finishedDock.next')} size={iconSize} onClick={() => step(1)}>
          <ChevronRight size={iconSize} strokeWidth={2} />
        </IconButton>
        <IconButton
          label={t('cockpit.finishedDock.arrange')}
          size={iconSize}
          onClick={() => window.dispatchEvent(new Event(COCKPIT_ARRANGE_EVENT))}
        >
          <LayoutGrid size={iconSize} strokeWidth={2} />
        </IconButton>
        <IconButton
          label={t('cockpit.finishedDock.position')}
          size={iconSize}
          buttonRef={pickerBtnRef}
          expanded={pickerOpen}
          onClick={() => setPickerOpen(o => !o)}
        >
          <Move size={iconSize} strokeWidth={2} />
        </IconButton>
        <IconButton label={t('cockpit.finishedDock.collapse')} size={iconSize} onClick={() => setOpen(false)}>
          <Minimize2 size={iconSize} strokeWidth={2} />
        </IconButton>
        {pickerOpen && (
          <PositionPicker
            refEl={pickerRef}
            current={isFreePlacement(pos) ? null : pos}
            below={!bottom}
            label={p => t(`cockpit.finishedDock.pos.${p}`)}
            onPick={p => { setFinishedDockPosition(p); setPickerOpen(false); }}
          />
        )}
      </div>

      <div role="list" style={{ overflowY: 'auto', padding: 4, display: 'flex', flexDirection: 'column', gap: 2 }}>
        {entries.map((entry, i) => {
          const where = whereOf(entry, desktops, activeDesktopId);
          const st = entry.card.state;
          const active = cursor === i;
          return (
            <div
              key={entry.key}
              role="listitem"
              data-cockpit-finished-row={entry.key}
              style={{
                display: 'flex', alignItems: 'center', gap: 6,
                borderRadius: 7,
                background: active ? 'var(--bg-surface-hover)' : 'transparent',
              }}
            >
              <button
                type="button"
                onClick={e => { e.stopPropagation(); goTo(i); }}
                title={t('cockpit.finishedDock.goTo')}
                style={{
                  flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 8,
                  padding: far ? '7px 8px' : '5px 7px', textAlign: 'left',
                  background: 'transparent', border: 'none', cursor: 'pointer',
                  color: 'var(--text-primary)', fontSize: fs,
                }}
              >
                <span
                  aria-hidden
                  style={{
                    flexShrink: 0, width: far ? 10 : 8, height: far ? 10 : 8, borderRadius: '50%',
                    background: st ? palette.ink[st] : 'var(--text-muted)',
                  }}
                />
                {palette.glyphs && st && (
                  <span aria-hidden style={{ flexShrink: 0, color: palette.ink[st] }}>{STATE_GLYPH[st]}</span>
                )}
                <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {entry.card.title}
                  </span>
                  <span style={{
                    fontSize: fs - 2, color: where.kind === 'nowhere' ? 'var(--accent-danger-text)' : 'var(--text-muted)',
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  }}>
                    {whereLabel(where, t)}
                  </span>
                </span>
              </button>
              <IconButton
                label={t('cockpit.finishedDock.closeOne')}
                size={iconSize}
                onClick={() => unpinCard(entry.sourceId, entry.card.id)}
              >
                <X size={iconSize - 1} strokeWidth={2} />
              </IconButton>
            </div>
          );
        })}
      </div>

      {notice && (
        <div role="status" style={{
          padding: '6px 10px', fontSize: fs - 1, color: 'var(--text-secondary)',
          borderTop: '1px solid var(--border-subtle)',
        }}>
          {notice}
        </div>
      )}

      <div style={{ padding: 6, borderTop: '1px solid var(--border-subtle)' }}>
        <button
          type="button"
          data-cockpit-clear-finished=""
          onClick={e => {
            e.stopPropagation();
            setOpen(false);
            // Tony, 2026-09-26: « recentrer la vue quand on a tout fermé ». The
            // stepping above left the camera on whichever card was visited
            // last, often another corner of the board: once the finished ones
            // are gone, frame what is left. The SAME request the recenter
            // gesture makes (fitAll: the real windows, or the origin on an
            // empty plane). Nothing closed = the view is not touched.
            if (closeFinished(includeKept) > 0) requestCanvasRecenter();
          }}
          title={t('cockpit.closeFinishedHint')}
          style={{
            width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
            padding: far ? '8px 10px' : '5px 8px', borderRadius: 8, cursor: 'pointer',
            fontSize: fs, fontWeight: 500,
            background: 'transparent',
            border: '1px solid var(--accent-danger-border)',
            color: 'var(--accent-danger-text)',
          }}
        >
          <CheckCheck size={iconSize} strokeWidth={2} />
          <span>{t('cockpit.closeFinished', { n: String(count) })}</span>
        </button>
      </div>

      {agents && agents.working === 0 && <FreeAgentMemory waiting={agents.waiting} fs={fs} />}
    </div>
  );
}

function whereLabel(where: CardWhere, t: (k: string, v?: Record<string, string>) => string): string {
  switch (where.kind) {
    case 'screen': return t('cockpit.finishedDock.where.screen');
    case 'here': return t('cockpit.finishedDock.where.here');
    case 'desktop': return where.name
      ? t('cockpit.finishedDock.where.desktop', { name: where.name })
      : t('cockpit.finishedDock.where.desktopUnnamed');
    case 'nowhere': return t('cockpit.finishedDock.where.nowhere');
  }
}

function IconButton({ label, size, onClick, children, buttonRef, expanded }: {
  label: string; size: number; onClick: () => void; children: React.ReactNode;
  buttonRef?: React.Ref<HTMLButtonElement>; expanded?: boolean;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      aria-label={label}
      title={label}
      aria-expanded={expanded}
      onClick={e => { e.stopPropagation(); onClick(); }}
      style={{
        flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
        width: size + 10, height: size + 10, padding: 0, borderRadius: 6,
        background: expanded ? 'var(--bg-surface-hover)' : 'transparent',
        border: 'none', cursor: 'pointer', color: 'var(--text-muted)',
      }}
    >
      {children}
    </button>
  );
}

/** A 3 × 2 map of the screen: the cell pressed is where the dock goes. */
function PositionPicker({ refEl, current, below, label, onPick }: {
  /** Null = the dock was dragged somewhere of its own: no preset is checked. */
  refEl: React.Ref<HTMLDivElement>; current: DockPosition | null; below: boolean;
  label: (p: DockPosition) => string; onPick: (p: DockPosition) => void;
}) {
  return (
    <div
      ref={refEl}
      role="radiogroup"
      style={{
        position: 'absolute', right: 6, ...(below ? { top: '100%', marginTop: 4 } : { bottom: '100%', marginBottom: 4 }),
        zIndex: 1, padding: 6, borderRadius: 8,
        display: 'grid', gridTemplateColumns: 'repeat(3, 26px)', gridTemplateRows: 'repeat(2, 18px)', gap: 4,
        background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)', boxShadow: 'var(--shadow-widget)',
      }}
    >
      {DOCK_POSITIONS.map(p => (
        <button
          key={p}
          type="button"
          role="radio"
          aria-checked={p === current}
          aria-label={label(p)}
          title={label(p)}
          data-dock-position={p}
          onClick={e => { e.stopPropagation(); onPick(p); }}
          style={{
            padding: 0, borderRadius: 3, cursor: 'pointer',
            background: p === current ? 'var(--accent-danger-border)' : 'var(--bg-surface)',
            border: `1px solid ${p === current ? 'var(--accent-danger)' : 'var(--border-subtle)'}`,
          }}
        />
      ))}
    </div>
  );
}
