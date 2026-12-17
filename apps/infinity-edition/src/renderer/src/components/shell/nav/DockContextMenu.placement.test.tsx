// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DockContextMenu.placement.test.tsx — the dock's right-click panel, opened
 * from each of the FOUR edges the rail can be docked to.
 *
 * Field ask, 2026-09-15: "le clic droit fait apparaître la modale — faut
 * vérifier ça pour les 4 états de la barre de menu". The rail docks left, right,
 * top or bottom (useNavSide), so the same gesture happens at four very different
 * places on the screen, and the menu only ever shipped with one of them checked.
 *
 * 🚨 The two that were broken are the two nobody had opened: on a RIGHT rail
 * `left: x + 4` sent a 280px panel off the right edge, and on a BOTTOM rail the
 * item menu opened downwards off the bottom of the window. Neither is a menu
 * that fails loudly — it is a menu whose rows are simply not there.
 *
 * jsdom lays nothing out, so the first paint runs on the variant's ESTIMATE and
 * a stubbed box exercises the measured re-place. Both are asserted: a menu that
 * is only on screen once measured spends its first frame off it.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { DockContextMenu } from './DockContextMenu';
import { DEFAULT_DOCK_CONFIG } from '../../../lib/dockConfig';
import { VIEWPORT_MARGIN } from '../../ui/contextMenuPlacement';

const W = 1280;
const H = 800;
/** Where the rail sits, and therefore where the cursor is when it right-clicks. */
const RAIL_SPOT = {
  left:   { x: 26,     y: H / 2 },
  right:  { x: W - 26, y: H / 2 },
  top:    { x: W / 2,  y: 26 },
  bottom: { x: W / 2,  y: H - 26 },
} as const;

type Side = keyof typeof RAIL_SPOT;
const SIDES = Object.keys(RAIL_SPOT) as Side[];

beforeEach(() => {
  window.innerWidth = W;
  window.innerHeight = H;
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function openAt(
  side: Side,
  kind: 'dock' | 'item' | 'folder',
  extra: { itemId?: string; folderId?: string } = {},
) {
  const { x, y } = RAIL_SPOT[side];
  const { container } = render(
    <DockContextMenu
      menu={{ x, y, kind, ...extra }}
      dockConfig={DEFAULT_DOCK_CONFIG}
      onUnpin={vi.fn()} onAddItem={vi.fn()} onCreateFolder={vi.fn()}
      onDeleteFolder={vi.fn()} onRenameFolder={vi.fn()} onSetFolderIcon={vi.fn()}
      onSetFolderColor={vi.fn()} onSetItemIcon={vi.fn()} onSetItemColor={vi.fn()}
      onSetItemLaunchMode={vi.fn()} onLaunchItem={vi.fn()} onResetDock={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  return container.querySelector('[data-dock-ctx]') as HTMLElement;
}

/** The whole box, at the size it believes it has, inside the viewport. */
function expectOnScreen(el: HTMLElement, width: number, height: number) {
  const left = parseFloat(el.style.left);
  const top = parseFloat(el.style.top);
  expect(Number.isFinite(left)).toBe(true);
  expect(Number.isFinite(top)).toBe(true);
  expect(left).toBeGreaterThanOrEqual(VIEWPORT_MARGIN);
  expect(top).toBeGreaterThanOrEqual(VIEWPORT_MARGIN);
  expect(left + width).toBeLessThanOrEqual(W - VIEWPORT_MARGIN);
  expect(top + height).toBeLessThanOrEqual(H - VIEWPORT_MARGIN);
}

describe('DockContextMenu — the four edges the rail docks to', () => {
  it.each(SIDES)('the empty-dock panel stays on screen with the rail on the %s', side => {
    // 280 × 520 is what this variant is worth before anything measures it.
    expectOnScreen(openAt(side, 'dock'), 280, 520);
  });

  it.each(SIDES)('the item menu stays on screen with the rail on the %s', side => {
    expectOnScreen(openAt(side, 'item', { itemId: 'notes' }), 180, 220);
  });

  it.each(SIDES)('the folder menu stays on screen with the rail on the %s', side => {
    expectOnScreen(openAt(side, 'folder', { folderId: 'nope' }), 180, 160);
  });

  it('never opens off the RIGHT edge — the axis nothing used to watch', () => {
    const el = openAt('right', 'dock');
    // The shipped rule was `left: menu.x + 4`, i.e. 1258 here: a quarter of the
    // panel past the edge of the window.
    expect(parseFloat(el.style.left)).toBeLessThan(RAIL_SPOT.right.x);
  });

  it('never opens off the BOTTOM edge — the item menu had no vertical rule at all', () => {
    const el = openAt('bottom', 'item', { itemId: 'notes' });
    expect(parseFloat(el.style.top)).toBeLessThan(RAIL_SPOT.bottom.y);
  });

  it('caps its height so a panel taller than the window scrolls instead of spilling', () => {
    const el = openAt('top', 'dock');
    expect(parseFloat(el.style.maxHeight)).toBeLessThanOrEqual(H - 2 * VIEWPORT_MARGIN);
    expect(el.style.overflowY).toBe('auto');
  });
});

describe('DockContextMenu — placed again against the box it really has', () => {
  it('re-places on the measured size, not on the estimate', () => {
    // A panel far WIDER than the estimate: only a re-place can keep it in.
    const measured = { width: 520, height: 300 };
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      ...measured, x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}),
    } as DOMRect);
    const el = openAt('right', 'dock');
    expectOnScreen(el, measured.width, measured.height);
    // 1280 - 520 - 8
    expect(parseFloat(el.style.left)).toBe(752);
  });

  it('ignores a box of zero — an unlaid-out element is not a measurement', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 0, height: 0, x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}),
    } as DOMRect);
    // Believing it would place every menu as if it were a point, i.e. flush
    // against the cursor and off the edge on two of the four sides.
    expectOnScreen(openAt('right', 'dock'), 280, 520);
  });
});
