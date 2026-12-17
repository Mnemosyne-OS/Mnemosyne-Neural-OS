// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PlacementOverlay.test.tsx — the sticker lands where the human aimed.
 *
 * The rule under test is the one the old behaviour broke: a picture must not
 * appear at a spot nobody chose. So the click's screen point has to survive the
 * pan and the zoom and come out as the world point the ornament store is given.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { createRef } from 'react';
import PlacementOverlay from './PlacementOverlay';
import { armPlacement, cancelPlacement, getPendingPlacement, screenToWorld } from './stickerPlacement';

const addImageItem = vi.fn(() => true);
vi.mock('./useOrnaments', async () => {
  const actual = await vi.importActual<typeof import('./useOrnaments')>('./useOrnaments');
  return { ...actual, addImageItem: (...args: unknown[]) => addImageItem(...args as []) };
});

let pan = { x: 0, y: 0 };
let zoom = 1;
vi.mock('../canvasPan', () => ({
  getCanvasPan: () => pan,
  getCanvasZoom: () => zoom,
}));

/** A canvas element with a known rect, so the maths has something real to bite. */
function mountOverlay(rect = { left: 40, top: 60 }) {
  const ref = createRef<HTMLDivElement>();
  const el = document.createElement('div');
  el.getBoundingClientRect = () => ({ left: rect.left, top: rect.top, width: 1000, height: 800, right: 0, bottom: 0, x: rect.left, y: rect.top, toJSON: () => ({}) });
  (ref as { current: HTMLDivElement | null }).current = el;
  render(<PlacementOverlay canvasRef={ref} />);
  return ref;
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  pan = { x: 0, y: 0 };
  zoom = 1;
  addImageItem.mockClear();
  addImageItem.mockReturnValue(true);
});
afterEach(() => { cancelPlacement(); cleanup(); });

describe('screenToWorld', () => {
  it('inverts screen = world * zoom + pan', () => {
    expect(screenToWorld({ x: 140, y: 260 }, { left: 40, top: 60 }, { x: 0, y: 0 }, 1))
      .toEqual({ x: 100, y: 200 });
    // Panned 300 right and zoomed to half: the same pixel is elsewhere entirely.
    expect(screenToWorld({ x: 140, y: 260 }, { left: 40, top: 60 }, { x: 300, y: 100 }, 0.5))
      .toEqual({ x: -400, y: 200 });
  });

  it('treats a zero zoom as 1 rather than dividing by it', () => {
    // A division by zero would place the item at Infinity, which the store
    // would accept and nobody would ever find.
    const at = screenToWorld({ x: 140, y: 260 }, { left: 40, top: 60 }, { x: 0, y: 0 }, 0);
    expect(Number.isFinite(at.x)).toBe(true);
    expect(Number.isFinite(at.y)).toBe(true);
  });
});

describe('aiming', () => {
  it('shows nothing until a placement is armed', () => {
    mountOverlay();
    expect(screen.queryByTestId('placement-overlay')).not.toBeInTheDocument();
  });

  it('takes over the canvas once armed', async () => {
    mountOverlay();
    await act(async () => { armPlacement({ kind: 'stickers', path: 'C:/a.png' }); });
    expect(screen.getByTestId('placement-overlay')).toBeInTheDocument();
    expect(screen.getByText('Click to place · Esc to cancel')).toBeInTheDocument();
  });

  it('places at the clicked point, through the pan and the zoom', async () => {
    pan = { x: 300, y: 100 };
    zoom = 0.5;
    mountOverlay({ left: 40, top: 60 });
    await act(async () => { armPlacement({ kind: 'stickers', path: 'C:/a.png' }); });
    fireEvent.click(screen.getByTestId('placement-overlay'), { clientX: 140, clientY: 260 });
    expect(addImageItem).toHaveBeenCalledWith('stickers', 'C:/a.png', { x: -400, y: 200 });
  });

  it('disarms after placing, so the next click is an ordinary click', async () => {
    mountOverlay();
    await act(async () => { armPlacement({ kind: 'stickers', path: 'C:/a.png' }); });
    fireEvent.click(screen.getByTestId('placement-overlay'), { clientX: 100, clientY: 100 });
    expect(getPendingPlacement()).toBeNull();
    expect(screen.queryByTestId('placement-overlay')).not.toBeInTheDocument();
  });

  it('says so when the board is full instead of pretending it landed', async () => {
    addImageItem.mockReturnValue(false);
    mountOverlay();
    await act(async () => { armPlacement({ kind: 'stickers', path: 'C:/a.png' }); });
    fireEvent.click(screen.getByTestId('placement-overlay'), { clientX: 100, clientY: 100 });
    expect(screen.getByText(/no room|full/i)).toBeInTheDocument();
  });

  it('gives up on Escape without placing anything', async () => {
    mountOverlay();
    await act(async () => { armPlacement({ kind: 'stickers', path: 'C:/a.png' }); });
    await act(async () => { fireEvent.keyDown(window, { key: 'Escape' }); });
    expect(addImageItem).not.toHaveBeenCalled();
    expect(getPendingPlacement()).toBeNull();
  });

  it('gives up on a right-click too', async () => {
    mountOverlay();
    await act(async () => { armPlacement({ kind: 'stickers', path: 'C:/a.png' }); });
    await act(async () => { fireEvent.contextMenu(screen.getByTestId('placement-overlay')); });
    expect(addImageItem).not.toHaveBeenCalled();
    expect(getPendingPlacement()).toBeNull();
  });

  it('refuses to place when there is no canvas rather than dropping at the origin', async () => {
    const ref = createRef<HTMLDivElement>();
    render(<PlacementOverlay canvasRef={ref} />);
    await act(async () => { armPlacement({ kind: 'stickers', path: 'C:/a.png' }); });
    fireEvent.click(screen.getByTestId('placement-overlay'), { clientX: 100, clientY: 100 });
    expect(addImageItem).not.toHaveBeenCalled();
  });
});
