// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ContextMenuShell.test.tsx — the frame every right-click menu shares.
 *
 * What must hold: it portals to the body (so a transformed/overflow ancestor
 * cannot clip it), it dismisses on Escape, on a resize, and on a pointerdown
 * anywhere outside it — including one a widget below has already swallowed
 * (capture phase) — but a press INSIDE the menu never closes it. And the
 * first-paint position never lands off-screen for a trigger near an edge.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import ContextMenuShell, { menuItemStyle, MENU_Z } from './ContextMenuShell';
import { VIEWPORT_MARGIN } from './contextMenuPlacement';

afterEach(() => { cleanup(); });

describe('ContextMenuShell', () => {
  it('portals into document.body, named for the screen reader', () => {
    render(
      <ContextMenuShell x={10} y={10} title="Ornament" onClose={vi.fn()}>
        <button>row</button>
      </ContextMenuShell>,
    );
    const menu = screen.getByRole('menu', { name: 'Ornament' });
    expect(menu.closest('body')).toBe(document.body);
    expect(screen.getByText('row')).toBeInTheDocument();
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();
    render(<ContextMenuShell x={10} y={10} title="M" onClose={onClose}><button>row</button></ContextMenuShell>);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('ignores other keys', () => {
    const onClose = vi.fn();
    render(<ContextMenuShell x={10} y={10} title="M" onClose={onClose}><button>row</button></ContextMenuShell>);
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on a window resize', () => {
    const onClose = vi.fn();
    render(<ContextMenuShell x={10} y={10} title="M" onClose={onClose}><button>row</button></ContextMenuShell>);
    fireEvent.resize(window);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on a pointerdown outside, even one captured before it reaches a widget below', () => {
    const onClose = vi.fn();
    render(<ContextMenuShell x={10} y={10} title="M" onClose={onClose}><button>row</button></ContextMenuShell>);
    fireEvent.pointerDown(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not close on a pointerdown inside the menu', () => {
    const onClose = vi.fn();
    render(<ContextMenuShell x={10} y={10} title="M" onClose={onClose}><button>row</button></ContextMenuShell>);
    fireEvent.pointerDown(screen.getByText('row'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('removes all its listeners on unmount', () => {
    const onClose = vi.fn();
    const { unmount } = render(<ContextMenuShell x={10} y={10} title="M" onClose={onClose}><button>row</button></ContextMenuShell>);
    unmount();
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.resize(window);
    fireEvent.pointerDown(document.body);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('clamps the first-paint position so a menu near the right/bottom edge stays on screen', () => {
    render(
      <ContextMenuShell x={window.innerWidth + 500} y={window.innerHeight + 500} title="M" onClose={vi.fn()}>
        <button>row</button>
      </ContextMenuShell>,
    );
    const menu = screen.getByRole('menu');
    const left = parseFloat(menu.style.left);
    const top = parseFloat(menu.style.top);
    expect(left).toBeLessThanOrEqual(window.innerWidth);
    expect(top).toBeLessThanOrEqual(window.innerHeight);
  });

  it('paints above the docked nav rail and under the full-screen overlays', () => {
    // The rail is 11000: at the old 10000 the dock painted OVER the last rows
    // of any menu opened near a docked edge. The overlays start at 12000 and
    // are modal — a context menu must never float on top of one.
    render(<ContextMenuShell x={10} y={10} title="M" onClose={vi.fn()}><button>row</button></ContextMenuShell>);
    const z = Number(screen.getByRole('menu').style.zIndex);
    expect(z).toBe(MENU_Z);
    expect(z).toBeGreaterThan(11_000);
    expect(z).toBeLessThan(12_000);
  });

  it('caps its height to the viewport and scrolls past it, instead of overflowing', () => {
    render(<ContextMenuShell x={10} y={10} title="M" onClose={vi.fn()}><button>row</button></ContextMenuShell>);
    const menu = screen.getByRole('menu');
    expect(menu.style.maxHeight).toBe(`${window.innerHeight - 2 * VIEWPORT_MARGIN}px`);
    expect(menu.style.overflowY).toBe('auto');
    // A wheel that reaches the end of the list must not scroll what is behind.
    expect(menu.style.overscrollBehavior).toBe('contain');
  });

  it('re-places itself against its REAL height, not the pre-paint estimate', () => {
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
      height: 500, width: 236, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}),
    } as DOMRect);
    try {
      render(
        <ContextMenuShell x={10} y={window.innerHeight - 8} title="M" onClose={vi.fn()}>
          <button>row</button>
        </ContextMenuShell>,
      );
      const top = parseFloat(screen.getByRole('menu').style.top);
      expect(top).toBe(window.innerHeight - 500 - VIEWPORT_MARGIN);
    } finally {
      spy.mockRestore();
    }
  });

  it('exports the shared row style used by every menu built on it', () => {
    expect(menuItemStyle.cursor).toBe('pointer');
    expect(menuItemStyle.width).toBe('100%');
  });
});
