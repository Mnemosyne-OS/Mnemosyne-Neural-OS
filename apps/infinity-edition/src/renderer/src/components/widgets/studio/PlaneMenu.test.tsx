// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PlaneMenu.test.tsx — what a right-click on a plane may and may not offer.
 *
 * The rule the menu exists to hold: a plane that FAILED has no picture, so
 * saving, placing and duplicating it are dead controls — and the removal that
 * works on it is the one that removes the plane, not the one that throws a
 * picture away. That distinction is the whole reason there are two.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import PlaneMenu from './PlaneMenu';
import { makeBoard, type Artboard } from './studioBoardStore';

const handlers = () => ({
  onSaveToVault: vi.fn(),
  onExport: vi.fn(),
  onToCanvas: vi.fn(),
  onDuplicate: vi.fn(),
  onInfo: vi.fn(),
  onArrange: vi.fn(),
  onDiscard: vi.fn(),
  onRemove: vi.fn(),
  onRemoveFromPlan: vi.fn(),
  onClose: vi.fn(),
});

function show(board: Artboard, h = handlers()) {
  render(<PlaneMenu board={board} x={100} y={100} {...h} />);
  return h;
}

const ready = (): Artboard => ({
  ...makeBoard({ prompt: 'a cat', route: 'gemini', at: 1 }),
  path: 'C:/gen/a.png',
  status: 'ready',
});

const failed = (): Artboard => ({
  ...makeBoard({ prompt: 'a cat', route: 'gemini', at: 1 }),
  path: null,
  status: 'error',
  error: 'NO_IMAGE_RETURNED',
});

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(cleanup);

describe('a plane that produced a picture', () => {
  it('saving opens ONE picker, never a row per vault (doc 92 §27: 560 vaults was a wall)', () => {
    const h = show(ready());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Save to a vault…' }));
    expect(h.onSaveToVault).toHaveBeenCalledTimes(1);
  });

  it('exports the image from the right-click', () => {
    const h = show(ready());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export the image…' }));
    expect(h.onExport).toHaveBeenCalledTimes(1);
  });

  it('three removals, named apart, and none borrows another', () => {
    const rows: Array<[string, 'onDiscard' | 'onRemoveFromPlan' | 'onRemove']> = [
      ['Erase the picture, keep the prompt', 'onDiscard'],
      ['Remove from the plan', 'onRemoveFromPlan'],
      ['Delete the image', 'onRemove'],
    ];
    for (const [name, fn] of rows) {
      const h = show(ready());
      fireEvent.click(screen.getByRole('menuitem', { name }));
      for (const [, other] of rows) expect(h[other]).toHaveBeenCalledTimes(other === fn ? 1 : 0);
      cleanup();
    }
  });

  it('a text plane is deleted as a text, not as an image', () => {
    show({ ...ready(), path: null, text: { value: 'Title' } } as unknown as Artboard);
    expect(screen.getByRole('menuitem', { name: 'Delete the text' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Delete the image' })).toBeNull();
  });

  it('closes itself once an action is taken', () => {
    const h = show(ready());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate the plane' }));
    expect(h.onDuplicate).toHaveBeenCalled();
    expect(h.onClose).toHaveBeenCalled();
  });
});

describe('a plane that failed', () => {
  it('still offers to read what was asked', () => {
    // The words are worth reading whether or not a picture came back.
    const h = show(failed());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Details' }));
    expect(h.onInfo).toHaveBeenCalledTimes(1);
  });

  it('offers no dead control', () => {
    show(failed());
    for (const name of ['Save to a vault…', 'Export the image…', 'Duplicate the plane', 'On the canvas', 'Erase the picture, keep the prompt']) {
      expect(screen.queryByRole('menuitem', { name })).not.toBeInTheDocument();
    }
  });

  it('still offers the removals that actually remove it', () => {
    const h = show(failed());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete the image' }));
    expect(h.onRemove).toHaveBeenCalledTimes(1);
  });
});
