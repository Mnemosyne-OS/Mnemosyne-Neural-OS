// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useRailTooltip — themed hover tooltip for a narrow icon rail.
 *
 * Native `title` tooltips are slow and unstyled. This shows a CSS-variable themed
 * bubble beside the hovered button, positioned with position:fixed from the
 * button's bounding rect. The bubble is portaled to document.body: rendered inline it
 * would live inside the rail's stacking context and any higher-stacked surface
 * (e.g. a focused widget window) would paint over it. A short delay avoids flicker;
 * the timer is always cleared on leave/unmount.
 *
 * `side` picks which edge the bubble hugs: 'auto' (default) opens towards the
 * side of the screen with more room — a rail docked on the RIGHT edge (the
 * NavBar can be moved there) would otherwise open its bubble off-screen and
 * the label was cut ("Régla…", field 2026-09-02). 'right' / 'left' force a
 * side for a rail whose position is known.
 *
 * 🚨 'auto' is an axis as much as a side. A bubble that opens sideways is right
 * for a COLUMN, where its neighbours are above and below it; on a ROW it is laid
 * straight across the next icons in the bar, so the label covers the buttons it
 * is meant to explain. 'auto-y' is the same question asked vertically, and it is
 * what a horizontal rail passes (field 2026-09-15).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { readNavSide, isVerticalNav } from '../../../theme/useNavSide';

/**
 * The axis a RAIL button's bubble should use, from the edge the rail is docked
 * to. Read at render rather than subscribed: every rail button re-renders with
 * the NavBar, which does subscribe, and the placement is computed again on each
 * hover anyway. A caller that is NOT the rail (a settings page) keeps 'auto'.
 */
export function railTooltipSide(): TooltipSide {
  return isVerticalNav(readNavSide()) ? 'auto' : 'auto-y';
}

export type TooltipSide = 'right' | 'left' | 'top' | 'bottom' | 'auto' | 'auto-y';
type OpenSide = 'right' | 'left' | 'top' | 'bottom';
interface TipState { x: number; y: number; label: string; open: OpenSide }

/**
 * Which way the bubble opens for a button at `rect`, on a viewport this big.
 * Pure, so the choice is held by a test: a forced side is kept, 'auto' opens
 * towards the horizontal side with more room, 'auto-y' towards the vertical one.
 *
 * `innerHeight` is optional so the old two-argument call sites keep working; an
 * 'auto-y' asked without one has nothing to compare and opens upwards, which is
 * where a rail's buttons have room in every layout this app ships.
 */
export function pickTooltipSide(
  side: TooltipSide,
  rect: { left: number; right: number; top?: number; bottom?: number },
  innerWidth: number,
  innerHeight?: number,
): OpenSide {
  if (side === 'auto') {
    const roomRight = innerWidth - rect.right;
    const roomLeft = rect.left;
    return roomRight >= roomLeft ? 'right' : 'left';
  }
  if (side === 'auto-y') {
    if (innerHeight == null || rect.top == null || rect.bottom == null) return 'top';
    const roomBelow = innerHeight - rect.bottom;
    const roomAbove = rect.top;
    return roomAbove >= roomBelow ? 'top' : 'bottom';
  }
  return side;
}

export function useRailTooltip(side: TooltipSide = 'auto'): {
  show: (e: React.MouseEvent, label: string) => void;
  hide: () => void;
  node: ReactNode;
} {
  const [tip, setTip] = useState<TipState | null>(null);
  const timer = useRef<number | null>(null);

  const show = (e: React.MouseEvent, label: string): void => {
    if (!label) return;
    // React empties currentTarget once the handler returns: keep the element.
    const el = e.currentTarget as HTMLElement;
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      // Measured when the bubble shows, not when the pointer came in: a dock
      // icon swells under the pointer in between (doc 59 §8.1), and a bubble
      // placed from its rest box touched the swollen icon.
      if (!el.isConnected) return;
      const r = el.getBoundingClientRect();
      const open = pickTooltipSide(side, r, window.innerWidth, window.innerHeight);
      const horizontal = open === 'left' || open === 'right';
      setTip({
        x: horizontal ? (open === 'left' ? r.left - 10 : r.right + 10) : r.left + r.width / 2,
        y: horizontal ? r.top + r.height / 2 : (open === 'top' ? r.top - 10 : r.bottom + 10),
        label,
        open,
      });
    }, 300);
  };

  const hide = (): void => {
    if (timer.current) { window.clearTimeout(timer.current); timer.current = null; }
    setTip(null);
  };

  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);

  const node = tip
    ? createPortal(<RailTooltipBubble x={tip.x} y={tip.y} label={tip.label} open={tip.open} />, document.body)
    : null;
  return { show, hide, node };
}

function RailTooltipBubble({ x, y, label, open }: TipState): React.ReactElement {
  const isLeft = open === 'left';
  const isTop = open === 'top';
  const isBottom = open === 'bottom';
  const vertical = isTop || isBottom;
  return (
    <div role="tooltip" style={{
      // Above every widget/shell surface — a hover tooltip must never be occluded.
      position: 'fixed', left: x, top: y,
      // A 'left' bubble is anchored by its right edge, so shift it fully left of x.
      // A vertical one is centred on the button and anchored by the edge facing it.
      transform: vertical
        ? `translateX(-50%)${isTop ? ' translateY(-100%)' : ''}`
        : `translateY(-50%)${isLeft ? ' translateX(-100%)' : ''}`,
      zIndex: 999999, pointerEvents: 'none',
      background: 'var(--bg-menu)', color: 'var(--text-primary)',
      border: '1px solid var(--border-subtle)', borderRadius: 7,
      padding: '5px 10px', fontSize: 11, fontWeight: 500, letterSpacing: '0.02em',
      whiteSpace: 'nowrap', boxShadow: '0 6px 22px rgba(0,0,0,0.45)',
      animation: 'mnemoTipIn 120ms cubic-bezier(0.16,1,0.3,1)',
    }}>
      {/* Arrow pointing at the button: a rotated square sharing the bubble bg +
          border, on the side facing the rail. */}
      <span style={{
        position: 'absolute',
        width: 8, height: 8, background: 'var(--bg-menu)',
        ...(vertical
          ? {
            left: '50%',
            transform: 'translateX(-50%) rotate(45deg)',
            ...(isTop
              ? { bottom: -4, borderBottom: '1px solid var(--border-subtle)', borderRight: '1px solid var(--border-subtle)' }
              : { top: -4, borderTop: '1px solid var(--border-subtle)', borderLeft: '1px solid var(--border-subtle)' }),
          }
          : {
            top: '50%',
            transform: 'translateY(-50%) rotate(45deg)',
            ...(isLeft
              ? { right: -4, borderTop: '1px solid var(--border-subtle)', borderRight: '1px solid var(--border-subtle)' }
              : { left: -4, borderLeft: '1px solid var(--border-subtle)', borderBottom: '1px solid var(--border-subtle)' }),
          }),
      }} />
      {label}
    </div>
  );
}
