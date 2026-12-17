// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoListMenu — every list, at once, from the normal view.
 *
 * The tab strip scrolls sideways once the lists outgrow the window, and its
 * scrollbar is hidden (a 3px bar under 9px tabs is noise). Field 2026-09-07,
 * Tony: "all the lists line up and it's impossible to see them all". Both
 * halves of that are true and neither is visible — the lists are there, they
 * scroll, and nothing on screen says so. A person with eight lists could reach
 * the fourth and had no way to learn the eighth existed.
 *
 * So the strip keeps its job (it is also the DROP TARGET that moves a task to
 * another list — dragging onto a tab is the whole reason it is a strip) and
 * gains a door: one button that opens the complete list, with each one's colour
 * and its open count.
 *
 * ## Two things it must do that a plain `<div>` would get wrong
 *
 * 🪤 **It is PORTALLED out of the canvas.** Everything rendered inside the plane
 * is painted at the board's zoom, so at 40% this menu would be four screen
 * pixels tall — the exact problem it exists to solve. The portal is not in the
 * plane (same trick as TodoQuickAdd and the vault far-view menu).
 *
 * 🪤 **It closes on `pointerdown`, never `mousedown`.** The canvas pan calls
 * `preventDefault()` on its own pointerdown, which suppresses the compatibility
 * mouse events — so a click on the plane, the place people click to dismiss
 * something, produces no `mousedown` at all. `useDismissOnOutside` carries that
 * rule; a drift test refuses any renderer `mousedown` listener.
 *
 * 🎭 The counts are measured off the data in hand. A list showing 0 open tasks
 * holds none — the menu never renders a number it did not count.
 *
 * Pure and `t`-injected: no store, no canvas, so the rules above are testable.
 *
 * @module widgets/todo/TodoListMenu
 */
import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';

/** Above the canvas and its widgets, below nothing else the shell puts up. */
const MENU_Z = 9998;
const MENU_WIDTH = 232;
/** Enough for ~9 rows before it scrolls; past that the menu is the pile. */
const MENU_MAX_HEIGHT = 320;

export interface TodoListMenuEntry {
  key: string;
  label: string;
  color: string;
  /** Tasks not checked off. Measured by the caller off the same data it draws. */
  open: number;
}

export interface TodoListMenuProps {
  lists: readonly TodoListMenuEntry[];
  /** The list the window is showing, ticked in the menu. */
  activeKey: string;
  /** The button that opened it: the anchor, and "inside" for the dismiss rule. */
  anchorRef: RefObject<HTMLElement | null>;
  onPick: (key: string) => void;
  onClose: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

/**
 * Where the panel sits on SCREEN.
 *
 * `null` until the anchor has been measured. 🪤 A position guessed before the
 * first measurement is a menu painted somewhere the button is not — the same
 * fabricated-number trap as a cap computed on an unmeasured box (doc 59 §6.7).
 * So it renders nothing for one frame rather than a plausible wrong place.
 */
function useAnchoredPosition(anchorRef: RefObject<HTMLElement | null>): { top: number; left: number } | null {
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    const el = anchorRef.current;
    if (!el) return;
    const place = (): void => {
      const rect = el.getBoundingClientRect();
      // A zero-sized rect means the button is not laid out (a hidden window, a
      // detached node). Nothing to anchor to, so nothing is drawn.
      if (rect.width === 0 && rect.height === 0) { setAt(null); return; }
      // Kept on screen: a menu that opens off the right edge of a window parked
      // near the edge of the display is a menu nobody can read.
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - MENU_WIDTH - 8));
      const top = Math.min(rect.bottom + 4, window.innerHeight - 24);
      setAt({ top, left });
    };
    place();
    window.addEventListener('resize', place);
    // 🪤 This follows a SCROLL, and the tab strip is one: it scrolls sideways,
    // which moves the button the menu is pinned to. It does NOT follow a pan or
    // a zoom of the board — those are a CSS transform and emit no scroll event
    // — and it does not need to: a pan starts with a pointerdown on the plane,
    // which is outside the menu, so panning CLOSES it. The first version of
    // this comment claimed the menu followed the board, which it never did.
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchorRef]);
  return at;
}

export default function TodoListMenu({
  lists, activeKey, anchorRef, onPick, onClose, t,
}: TodoListMenuProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  // The trigger counts as INSIDE, or pressing it would close the menu and the
  // click would then re-open it — the menu would never appear.
  useDismissOnOutside(true, onClose, [panelRef, anchorRef]);
  const at = useAnchoredPosition(anchorRef);
  if (!at) return null;

  return createPortal(
    <div
      ref={panelRef}
      role="menu"
      aria-label={t('todo.lists.title')}
      style={{
        position: 'fixed', top: at.top, left: at.left, zIndex: MENU_Z,
        width: MENU_WIDTH, maxHeight: MENU_MAX_HEIGHT, overflowY: 'auto',
        background: 'var(--bg-menu)',
        border: '1px solid var(--border-subtle)',
        borderRadius: 10,
        boxShadow: 'var(--shadow-widget)',
        padding: 4,
        display: 'flex', flexDirection: 'column', gap: 1,
      }}
    >
      {lists.map(list => {
        const isActive = list.key === activeKey;
        return (
          <button
            key={list.key}
            role="menuitemradio"
            aria-checked={isActive}
            onClick={() => { onPick(list.key); onClose(); }}
            style={{
              display: 'flex', alignItems: 'center', gap: 8,
              background: isActive ? 'var(--chip-bg)' : 'transparent',
              border: 'none', borderRadius: 6,
              padding: '7px 8px', cursor: 'pointer', textAlign: 'left',
              color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
              fontSize: 12,
            }}
            onMouseEnter={e => { e.currentTarget.style.background = 'var(--active-bg)'; }}
            onMouseLeave={e => {
              e.currentTarget.style.background = isActive ? 'var(--chip-bg)' : 'transparent';
            }}
          >
            <span
              aria-hidden
              style={{
                width: 8, height: 8, borderRadius: 2, flexShrink: 0,
                background: list.color,
              }}
            />
            <span style={{
              flex: 1, minWidth: 0, overflow: 'hidden',
              textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              fontWeight: isActive ? 600 : 400,
            }}>
              {list.label}
            </span>
            <span style={{
              fontSize: 10, fontFamily: 'var(--font-mono)',
              color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums',
            }}>
              {list.open}
            </span>
            {isActive
              ? <Check size={11} style={{ flexShrink: 0, color: list.color }} />
              // A fixed-width spacer, so the names of the other rows line up
              // with the ticked one instead of shifting by 11px.
              : <span aria-hidden style={{ width: 11, flexShrink: 0 }} />}
          </button>
        );
      })}
    </div>,
    document.body,
  );
}
