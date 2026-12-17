// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StudioBoard.test.tsx — the two corner handles have to be tellable apart.
 *
 * Turning a plane by hand was already possible and nobody found it (field
 * 2026-08-28): both handles were flat squares of the same accent colour at
 * opposite corners, with no icon between them, and the rotate one sat INSIDE
 * the clipped, filtered picture box — so on a darkened plane the control was
 * darkened too. They are the sticker's two chips now, which is the gesture the
 * hand already learned on the canvas.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import StudioBoard from './StudioBoard';
import { makeBoard, type Artboard } from './studioBoardStore';

const plane = (over: Partial<Artboard> = {}): Artboard => ({
  ...makeBoard({ id: 'p1', prompt: 'a moon', route: 'gemini', at: 1 }),
  path: 'C:/gen/a.png', status: 'ready', ...over,
});

/** A genuine PNG header, so the alpha reader is answering the FILE. */
function pngUrl(colourType: number): string {
  const bytes = [
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x08, 0x00, 0x00, 0x00, 0x08,
    0x08, colourType, 0x00, 0x00, 0x00,
  ];
  return `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
}

const OPAQUE = pngUrl(2);
const CUTOUT = pngUrl(6);
const URLS = { 'C:/gen/a.png': OPAQUE };

function show(board = plane(), selected: string | null = 'p1', urls: Record<string, string> = URLS) {
  const h = {
    onView: vi.fn(), onSelect: vi.fn(), onMove: vi.fn(), onResize: vi.fn(), onRotate: vi.fn(),
    onContextMenu: vi.fn(), onZone: vi.fn(), onRetryRead: vi.fn(),
  };
  render(
    <StudioBoard
      boards={[board]} urls={urls} selectedId={selected}
      view={{ x: 0, y: 0, zoom: 1 }} zoning={null} zone={null}
      readErrors={{}} emptyLabel="nothing yet" pendingPct={null} frame={null} onText={() => {}} selectedIds={[]} onSelectMany={() => {}} onMoveMany={() => {}}
      {...h}
    />,
  );
  return h;
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(cleanup);

describe('the corner handles', () => {
  it('shows neither on a plane nobody picked', () => {
    show(plane(), null);
    expect(screen.queryByTestId('rotate-p1')).not.toBeInTheDocument();
    expect(screen.queryByTestId('resize-p1')).not.toBeInTheDocument();
  });

  it('gives the rotate handle an icon, so it is not the resize square again', () => {
    show();
    expect(screen.getByTestId('rotate-p1').querySelector('svg')).toBeTruthy();
    expect(screen.getByTestId('resize-p1').querySelector('svg')).toBeFalsy();
  });

  it('hangs them outside the frame, where a sticker keeps its own', () => {
    show();
    // 🪤 Inside the picture box they were clipped flush to the corners AND
    // wore the picture's own brightness filter.
    expect(screen.getByTestId('rotate-p1').style.top).toBe('-9px');
    expect(screen.getByTestId('resize-p1').style.bottom).toBe('-8px');
  });

  it('keeps the icon upright on a tilted plane', () => {
    show(plane({ rot: 45 }));
    const icon = screen.getByTestId('rotate-p1').firstElementChild as HTMLElement;
    expect(icon.style.transform).toBe('rotate(-45deg)');
  });

  it('straightens the plane on a double-click, like the sticker does', () => {
    const h = show(plane({ rot: 37 }));
    fireEvent.doubleClick(screen.getByTestId('rotate-p1'));
    expect(h.onRotate).toHaveBeenCalledWith('p1', 0);
  });
});

describe('what carries what', () => {
  it('turns the frame and mirrors the picture, so a handle is never flipped', () => {
    show(plane({ rot: 20, flipX: true }));
    const frame = screen.getByTestId('rotate-p1').parentElement as HTMLElement;
    expect(frame.style.transform).toBe('rotate(20deg)');
    // The mirror lives one box deeper, with the clip and the adjustments.
    expect(frame.style.transform).not.toContain('scale');
  });

  it('leaves the handles out of the picture own filter', () => {
    // A control dimmed by the image it controls reads as disabled.
    show(plane({ adjust: { brightness: 40 } }));
    const frame = screen.getByTestId('rotate-p1').parentElement as HTMLElement;
    expect(frame.style.filter).toBe('');
  });
});

describe('layering one picture over another', () => {
  const pictureBox = () => screen.getByTestId('picture-p1');

  it('paints no plate under a picture, so what is below shows through', () => {
    // 🚨 Field 2026-08-28: a matted orchid sat on a white rectangle over the
    // plane it was meant to overlap. The plate was `var(--bg-panel)`.
    show(plane(), null, { 'C:/gen/a.png': CUTOUT });
    expect(pictureBox().style.background).toBe('transparent');
  });

  it('drops the hairline too on a file that carries alpha', () => {
    // A rectangle drawn around a floating cut-out is exactly what the cut-out
    // was made to remove.
    show(plane(), null, { 'C:/gen/a.png': CUTOUT });
    expect(pictureBox().style.border).toContain('transparent');
  });

  it('keeps the edge on an opaque picture, which needs one on a pale board', () => {
    show(plane(), null, { 'C:/gen/a.png': OPAQUE });
    expect(pictureBox().style.background).toBe('transparent');
    expect(pictureBox().style.border).toContain('var(--border-subtle)');
  });

  it('still outlines the plane you picked, whatever its file', () => {
    // Selection has to stay findable: a cut-out with no plate and no accent is
    // a plane you cannot tell you are holding.
    show(plane(), 'p1', { 'C:/gen/a.png': CUTOUT });
    expect(pictureBox().style.border).toContain('accent-violet');
  });

  it('keeps a surface under words, where there is no picture to show', () => {
    // A spinner and an error message need something to sit on.
    show(plane({ status: 'pending', path: null }), null);
    expect(pictureBox().style.background).toBe('var(--bg-panel)');
  });
});

/**
 * Picking several planes at once (2026-08-29).
 *
 * 🪤 Dragging the background already MOVES the plane, and a marquee starts the
 * same way. Shift is what tells them apart: without a modifier, one of the two
 * gestures has to be taken away from someone who uses it.
 */
describe('picking several planes', () => {
  const two = [plane({ id: 'p1', x: 0, y: 0 }), plane({ id: 'p2', x: 400, y: 0 })];

  // The board applies a move once per painted frame. Frames are queued here
  // and painted by hand, so a test says exactly when the screen refreshed.
  let frames: Array<FrameRequestCallback | null> = [];
  const paint = (): void => {
    const run = frames;
    frames = [];
    run.forEach(cb => cb?.(0));
  };
  beforeEach(() => {
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames[id - 1] = null; });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  function group(picked: string[] = []) {
    const h = {
      onView: vi.fn(), onSelect: vi.fn(), onMove: vi.fn(), onResize: vi.fn(), onRotate: vi.fn(),
      onContextMenu: vi.fn(), onZone: vi.fn(), onRetryRead: vi.fn(),
      onSelectMany: vi.fn(), onMoveMany: vi.fn(),
    };
    render(
      <StudioBoard
        boards={two} urls={URLS} selectedId={picked[0] ?? null}
        view={{ x: 0, y: 0, zoom: 1 }} zoning={null} zone={null}
        readErrors={{}} emptyLabel="nothing yet" pendingPct={null} frame={null}
        onText={() => {}} selectedIds={picked}
        {...h}
      />,
    );
    return h;
  }

  it('pans on a plain background drag, and clears the pick', () => {
    const h = group();
    const board = screen.getByTestId('studio-board');
    fireEvent.pointerDown(board, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(board, { clientX: 40, clientY: 30 });
    paint();
    expect(h.onView).toHaveBeenCalled();
    expect(h.onSelect).toHaveBeenCalledWith(null);
    expect(screen.queryByTestId('studio-marquee')).not.toBeInTheDocument();
  });

  it('draws a rectangle on a shift drag instead of panning', () => {
    const h = group();
    const board = screen.getByTestId('studio-board');
    fireEvent.pointerDown(board, { button: 0, shiftKey: true, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(board, { clientX: 60, clientY: 50 });
    paint();
    expect(screen.getByTestId('studio-marquee')).toBeInTheDocument();
    // The plane must not travel while a rectangle is being drawn over it.
    expect(h.onView).not.toHaveBeenCalled();
  });

  it('hands back the planes the rectangle touched', () => {
    const h = group();
    const board = screen.getByTestId('studio-board');
    fireEvent.pointerDown(board, { button: 0, shiftKey: true, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(board, { clientX: 4000, clientY: 4000 });
    paint();
    fireEvent.pointerUp(board, { clientX: 4000, clientY: 4000 });
    expect(h.onSelectMany).toHaveBeenCalledWith(['p1', 'p2']);
  });

  it('picks nothing from a rectangle drawn on empty plane', () => {
    // An empty box hands back an empty list, which CLEARS the pick. Handing
    // back nothing at all would leave a stale group travelling with the cursor.
    const h = group();
    const board = screen.getByTestId('studio-board');
    fireEvent.pointerDown(board, { button: 0, shiftKey: true, clientX: 3000, clientY: 3000 });
    fireEvent.pointerMove(board, { clientX: 3010, clientY: 3010 });
    paint();
    fireEvent.pointerUp(board, { clientX: 3010, clientY: 3010 });
    expect(h.onSelectMany).toHaveBeenCalledWith([]);
  });

  it('adds to the group on ctrl-click rather than replacing it', () => {
    const h = group(['p1']);
    fireEvent.pointerDown(screen.getByTestId('artboard-p2'), { button: 0, ctrlKey: true });
    expect(h.onSelect).toHaveBeenCalledWith('p2', true);
  });

  it('replaces the group on a plain click', () => {
    const h = group(['p1']);
    fireEvent.pointerDown(screen.getByTestId('artboard-p2'), { button: 0 });
    expect(h.onSelect).toHaveBeenCalledWith('p2', false);
  });

  it('moves the whole group from where each plane started', () => {
    // 🪤 Absolute, never a delta per frame: rounding a delta every frame lets
    // a group drift apart over a long drag.
    const h = group(['p1', 'p2']);
    fireEvent.pointerDown(screen.getByTestId('artboard-p1'), { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(screen.getByTestId('studio-board'), { clientX: 30, clientY: 20 });
    paint();
    expect(h.onMoveMany).toHaveBeenCalledWith([
      { id: 'p1', x: 30, y: 20 },
      { id: 'p2', x: 430, y: 20 },
    ]);
    // The single-plane path stays out of it.
    expect(h.onMove).not.toHaveBeenCalled();
  });

  it('moves one plane the old way when only one is picked', () => {
    const h = group(['p1']);
    fireEvent.pointerDown(screen.getByTestId('artboard-p1'), { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(screen.getByTestId('studio-board'), { clientX: 30, clientY: 20 });
    paint();
    expect(h.onMove).toHaveBeenCalledWith('p1', 30, 20);
    expect(h.onMoveMany).not.toHaveBeenCalled();
  });

  it('applies one move per painted frame, at the latest position', () => {
    // 🪤 A mouse reports far more often than the screen paints, and each
    // report re-rendered the whole studio: the drag stuttered (field 2026-09-29).
    const h = group(['p1']);
    const board = screen.getByTestId('studio-board');
    fireEvent.pointerDown(screen.getByTestId('artboard-p1'), { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(board, { clientX: 10, clientY: 10 });
    fireEvent.pointerMove(board, { clientX: 20, clientY: 15 });
    fireEvent.pointerMove(board, { clientX: 30, clientY: 20 });
    expect(h.onMove).not.toHaveBeenCalled();
    paint();
    expect(h.onMove).toHaveBeenCalledTimes(1);
    expect(h.onMove).toHaveBeenCalledWith('p1', 30, 20);
  });

  it('lands the last position on release, before the frame paints', () => {
    const h = group(['p1']);
    const board = screen.getByTestId('studio-board');
    fireEvent.pointerDown(screen.getByTestId('artboard-p1'), { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(board, { clientX: 30, clientY: 20 });
    fireEvent.pointerUp(board, { clientX: 30, clientY: 20 });
    expect(h.onMove).toHaveBeenCalledWith('p1', 30, 20);
    // The queued frame was cancelled: painting now moves nothing twice.
    paint();
    expect(h.onMove).toHaveBeenCalledTimes(1);
  });

  it('picks with the rectangle as it was at release, not a frame late', () => {
    const h = group();
    const board = screen.getByTestId('studio-board');
    fireEvent.pointerDown(board, { button: 0, shiftKey: true, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(board, { clientX: 4000, clientY: 4000 });
    fireEvent.pointerUp(board, { clientX: 4000, clientY: 4000 });
    expect(h.onSelectMany).toHaveBeenCalledWith(['p1', 'p2']);
  });

  it('drops a queued frame when the board goes away', () => {
    const h = group(['p1']);
    const board = screen.getByTestId('studio-board');
    fireEvent.pointerDown(screen.getByTestId('artboard-p1'), { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(board, { clientX: 30, clientY: 20 });
    cleanup();
    paint();
    expect(h.onMove).not.toHaveBeenCalled();
  });
});
