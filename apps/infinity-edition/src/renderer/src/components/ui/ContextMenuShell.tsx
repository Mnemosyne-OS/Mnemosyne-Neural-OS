// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ContextMenuShell — the frame every right-click menu in this app shares.
 *
 * Extracted from OrnamentMenu when the image studio needed a second one. What
 * it carries is the part nobody should re-derive: a position clamped inside the
 * viewport BEFORE the first paint and again against the real height after it,
 * a height capped to the viewport so a long menu scrolls instead of falling off
 * the bottom, a stacking order that beats the docked nav rail, a dismiss that
 * survives a widget swallowing the pointer event, and a portal to the body so
 * no transformed ancestor can move or clip it.
 *
 * 🚨 The z-index is not a taste question. The nav rail sits at 11000, so at the
 * shell's old 10000 every menu opened near a docked edge had its last rows
 * PAINTED OVER by the dock — visible enough to look like a rendering glitch,
 * and unclickable where the dock covered them. It must beat the rail (11000)
 * and stay under the full-screen overlays (12000+), which are modal and must
 * never have a context menu floating on top of them.
 *
 * 🪤 Position alone is not enough: a menu TALLER than the viewport has no
 * position that fits, and clamping quietly gives up on it. That is why the cap
 * and the scroll live here — see contextMenuPlacement.
 *
 * The rows are the caller's business — a menu about an ornament and a menu
 * about a generation have nothing in common below the frame.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { placeContextMenu, menuMaxHeight, VIEWPORT_MARGIN } from './contextMenuPlacement';
import { titleBarBottom } from './titleBarBottom';

export const MENU_W = 236;
/** Close enough that the first frame is not off-screen; the real height wins
 *  immediately after (useLayoutEffect below). */
const MENU_H_ESTIMATE = 400;

/**
 * Above the nav rail (11000), below the full-screen overlays (12000+).
 * Changing this is changing what can hide the menu — read the note above.
 */
export const MENU_Z = 11_500;

/** The row style shared by every menu built on this shell. */
export const menuItemStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 8, width: '100%',
  padding: '7px 9px', borderRadius: 8, fontSize: 12,
  border: 'none', color: 'var(--text-primary)',
  cursor: 'pointer', textAlign: 'left',
};
// 🪤 The background is deliberately NOT here. An inline style beats every CSS
// selector, so a row that declares `background: transparent` inline can never
// be given a :hover -- which is why the base and the hover both live in
// globals.css instead. A caller that DOES set a background inline (the tint
// swatches) still wins, which is what it wants.

export default function ContextMenuShell({
  x, y, title, width = MENU_W, onClose, children,
}: {
  x: number;
  y: number;
  /** Named for the screen reader, and shown as the menu's first line. */
  title: string;
  width?: number;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState(() => placeContextMenu({
    x, y, width, height: MENU_H_ESTIMATE,
    viewportW: window.innerWidth, viewportH: window.innerHeight,
    viewportTop: titleBarBottom(),
  }));

  /**
   * Re-place against the height the menu really has. Called at mount and again
   * whenever the content changes size — a menu whose rows appear later (a busy
   * label, an inhabitant's extra switches) would otherwise keep the position
   * computed for the height it no longer has.
   */
  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const { height } = el.getBoundingClientRect();
    const next = placeContextMenu({
      x, y, width, height,
      viewportW: window.innerWidth, viewportH: window.innerHeight,
      viewportTop: titleBarBottom(),
    });
    setPos(prev => (
      prev.left === next.left && prev.top === next.top && prev.maxHeight === next.maxHeight
        ? prev
        : next
    ));
  }, [x, y, width]);

  useLayoutEffect(() => {
    measure();
    const el = ref.current;
    // The mock in the test setup never fires; the arithmetic is proven in
    // contextMenuPlacement.test.ts, this only keeps it applied over time.
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    // Capture: a pointerdown swallowed by a widget below must still close us.
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  const menu = (
    <div
      ref={ref}
      role="menu"
      aria-label={title}
      // Hook for the one CSS rule this frame needs (globals.css): in a flex
      // column that scrolls, children shrink by default — rows would squash
      // and the 1px separators would collapse to nothing instead of the list
      // simply scrolling. Inline styles cannot reach the caller's children.
      data-context-menu=""
      onPointerDown={e => e.stopPropagation()}
      onContextMenu={e => e.preventDefault()}
      style={{
        position: 'fixed', left: pos.left, top: pos.top, width,
        // The cap is read from the viewport, not from state: it must already be
        // in force on the frame we measure, or we would measure the uncapped
        // height and place the menu against a size it never had.
        maxHeight: menuMaxHeight(window.innerHeight, VIEWPORT_MARGIN, titleBarBottom()),
        overflowY: 'auto',
        // A wheel inside the menu belongs to the menu — never to whatever is
        // behind it once the list hits its end.
        overscrollBehavior: 'contain',
        zIndex: MENU_Z,
        display: 'flex', flexDirection: 'column', gap: 2,
        padding: 6, borderRadius: 12,
        background: 'var(--bg-panel)',
        border: '1px solid var(--border-subtle)',
        boxShadow: 'var(--shadow-widget)',
      }}
    >
      <p
        style={{
          margin: '2px 8px 4px', fontSize: 11, color: 'var(--text-muted)',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          flexShrink: 0,
        }}
        title={title}
      >
        {title}
      </p>
      {children}
    </div>
  );

  return createPortal(menu, document.body);
}
