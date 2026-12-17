// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useHoverTip — themed hover tooltip positioned ABOVE the hovered element.
 *
 * Native `title` tooltips are slow and unstyled. This shows a CSS-variable themed
 * bubble using position:fixed (from the element's rect) so it escapes any widget
 * overflow clipping, and the shared `mnemoTipIn` keyframe from globals.css.
 * A short delay avoids flicker; the timer is always cleared on leave/unmount.
 *
 * The label may be a plain string (newlines render as line breaks) or a
 * ReactNode for richer multi-line content.
 *
 * Mirrors the NavBar rail tooltip (useRailTooltip), which points to the right.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

type Placement = 'top' | 'bottom' | 'left';

export function useHoverTip(): {
  show: (e: React.MouseEvent, label: ReactNode, placement?: Placement) => void;
  hide: () => void;
  node: ReactNode;
} {
  const [tip, setTip] = useState<{ x: number; y: number; label: ReactNode; placement: Placement } | null>(null);
  const timer = useRef<number | null>(null);
  const visible = useRef(false);

  const commit = (v: { x: number; y: number; label: ReactNode; placement: Placement } | null): void => {
    visible.current = v != null;
    setTip(v);
  };

  const show = (e: React.MouseEvent, label: ReactNode, placement: Placement = 'top'): void => {
    if (label == null || label === '') return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const pos = placement === 'left'
      ? { x: r.left - 8, y: r.top + r.height / 2 }
      : { x: r.left + r.width / 2, y: placement === 'bottom' ? r.bottom + 8 : r.top - 8 };
    if (timer.current) window.clearTimeout(timer.current);
    // Already visible (e.g. re-shown after a click that changed the value) →
    // update instantly so the label reflects the new state. Otherwise delay.
    if (visible.current) {
      commit({ x: pos.x, y: pos.y, label, placement });
    } else {
      timer.current = window.setTimeout(() => commit({ x: pos.x, y: pos.y, label, placement }), 260);
    }
  };

  const hide = (): void => {
    if (timer.current) { window.clearTimeout(timer.current); timer.current = null; }
    commit(null);
  };

  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);

  const placement = tip?.placement ?? 'top';
  const bubbleTransform =
    placement === 'left' ? 'translate(-100%, -50%)'
    : placement === 'bottom' ? 'translate(-50%, 0)'
    : 'translate(-50%, -100%)';
  const arrowStyle: React.CSSProperties =
    placement === 'left'
      ? { position: 'absolute', right: -4, top: '50%', transform: 'translateY(-50%) rotate(45deg)', width: 8, height: 8, background: 'var(--bg-menu)', borderTop: '1px solid var(--border-subtle)', borderRight: '1px solid var(--border-subtle)' }
    : placement === 'bottom'
      ? { position: 'absolute', left: '50%', top: -4, transform: 'translateX(-50%) rotate(45deg)', width: 8, height: 8, background: 'var(--bg-menu)', borderLeft: '1px solid var(--border-subtle)', borderTop: '1px solid var(--border-subtle)' }
      : { position: 'absolute', left: '50%', bottom: -4, transform: 'translateX(-50%) rotate(45deg)', width: 8, height: 8, background: 'var(--bg-menu)', borderRight: '1px solid var(--border-subtle)', borderBottom: '1px solid var(--border-subtle)' };

  // Render into document.body via a portal: the tooltip uses position:fixed with
  // viewport coordinates, but the chat widgets live inside a framer-motion
  // container whose `transform` would otherwise become the containing block for
  // fixed positioning — shifting the tooltip by the widget's offset.
  const node = tip ? createPortal(
    <div role="tooltip" style={{
      position: 'fixed', left: tip.x, top: tip.y,
      transform: bubbleTransform,
      zIndex: 12000, pointerEvents: 'none',
      background: 'var(--bg-menu)', color: 'var(--text-primary)',
      border: '1px solid var(--border-subtle)', borderRadius: 8,
      padding: '7px 11px', fontSize: 11, fontWeight: 500, letterSpacing: '0.02em',
      lineHeight: 1.5, textAlign: 'left', maxWidth: 260, whiteSpace: 'pre-line',
      boxShadow: '0 6px 22px rgba(0,0,0,0.45)',
      // Opacity-only fade — must not animate `transform`, which carries the
      // centering offset (translate(…)) for this tooltip.
      animation: 'mnemoTipFade 120ms ease',
    }}>
      {tip.label}
      {/* Arrow (rotated square sharing the bubble's bg + border) — points back
          toward the trigger, so it sits on the bubble edge nearest it. */}
      <span style={arrowStyle} />
    </div>,
    document.body,
  ) : null;

  return { show, hide, node };
}
