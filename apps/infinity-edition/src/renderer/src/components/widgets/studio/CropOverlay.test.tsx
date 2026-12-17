// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The frame you drag yourself. Its geometry is pure, and every failure it can
 * have is invisible in a screenshot: a rectangle with a negative width, one
 * that runs off the image, or a mis-click that Apply would happily cut.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import CropOverlay from './CropOverlay';
import { rectBetween, isUsableCrop, moveRect, resizeRect, fitRatio, lockFor, isWholePicture } from './cropGeometry';

describe('rectBetween', () => {
  it('orders the corners, whichever way the drag went', () => {
    const downRight = rectBetween({ x: 0.2, y: 0.3 }, { x: 0.6, y: 0.8 });
    const upLeft = rectBetween({ x: 0.6, y: 0.8 }, { x: 0.2, y: 0.3 });
    // Floats, not decimals: 0.6 − 0.2 is 0.39999999999999997 and rounding the
    // fractions here would be inventing a precision the pointer never had.
    expect(downRight.x).toBeCloseTo(0.2);
    expect(downRight.y).toBeCloseTo(0.3);
    expect(downRight.w).toBeCloseTo(0.4);
    expect(downRight.h).toBeCloseTo(0.5);
    // A drag that went up and to the left is the SAME rectangle — not a
    // negative width that CSS renders as nothing and a crop cuts as garbage.
    expect(upLeft).toEqual(downRight);
  });

  it('never leaves the image', () => {
    const r = rectBetween({ x: -0.5, y: -2 }, { x: 3, y: 1.4 });
    expect(r).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });
});

describe('isUsableCrop', () => {
  it('rejects a mis-click, accepts a frame', () => {
    expect(isUsableCrop(null)).toBe(false);
    expect(isUsableCrop({ x: 0.5, y: 0.5, w: 0.001, h: 0.4 })).toBe(false);
    expect(isUsableCrop({ x: 0.1, y: 0.1, w: 0.3, h: 0.3 })).toBe(true);
  });
});

describe('CropOverlay', () => {
  /** jsdom measures nothing: hand the overlay a box so fractions mean something. */
  function stubBox(el: HTMLElement, w = 400, h = 200) {
    el.getBoundingClientRect = () => ({
      x: 0, y: 0, left: 0, top: 0, right: w, bottom: h, width: w, height: h,
      toJSON: () => ({}),
    }) as DOMRect;
  }

  it('reports the dragged frame in fractions of the image', () => {
    const onChange = vi.fn();
    render(<CropOverlay rect={null} onChange={onChange} />);
    const overlay = screen.getByTestId('crop-overlay');
    stubBox(overlay);

    fireEvent.pointerDown(overlay, { clientX: 100, clientY: 50, pointerId: 1 });
    fireEvent.pointerMove(overlay, { clientX: 300, clientY: 150, pointerId: 1 });
    fireEvent.pointerUp(overlay, { clientX: 300, clientY: 150, pointerId: 1 });

    // 100/400 → 0.25, 50/200 → 0.25, and half the width, half the height.
    expect(onChange).toHaveBeenLastCalledWith({ x: 0.25, y: 0.25, w: 0.5, h: 0.5 });
  });

  it('a tap clears the selection instead of leaving a frame nobody can see', () => {
    const onChange = vi.fn();
    render(<CropOverlay rect={null} onChange={onChange} />);
    const overlay = screen.getByTestId('crop-overlay');
    stubBox(overlay);

    fireEvent.pointerDown(overlay, { clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerUp(overlay, { clientX: 11, clientY: 11, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('draws the frame it was given', () => {
    render(<CropOverlay rect={{ x: 0.1, y: 0.2, w: 0.5, h: 0.25 }} onChange={() => {}} />);
    const box = screen.getByTestId('crop-rect');
    expect(box.style.left).toBe('10%');
    expect(box.style.top).toBe('20%');
    expect(box.style.width).toBe('50%');
    expect(box.style.height).toBe('25%');
  });
});

describe('moving and resizing the frame (doc 92 §18)', () => {
  const close = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
    (['x', 'y', 'w', 'h'] as const).forEach(k => expect(a[k]).toBeCloseTo(b[k], 6));

  it('slides the frame, and stops it whole at the picture edge', () => {
    close(moveRect({ x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, 0.1, 0), { x: 0.3, y: 0.2, w: 0.5, h: 0.5 });
    close(moveRect({ x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, 1, -1), { x: 0.5, y: 0, w: 0.5, h: 0.5 });
  });

  it('moves only the edges the handle holds', () => {
    close(resizeRect({ x: 0, y: 0, w: 1, h: 1 }, 'se', -0.2, -0.3, null), { x: 0, y: 0, w: 0.8, h: 0.7 });
    close(resizeRect({ x: 0, y: 0, w: 1, h: 1 }, 'w', 0.25, 0.4, null), { x: 0.25, y: 0, w: 0.75, h: 1 });
  });

  it('never lets an edge cross the other side, nor leave the picture', () => {
    const r = resizeRect({ x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, 'e', -5, 0, null);
    expect(r.w).toBeGreaterThan(0);
    expect(resizeRect({ x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, 'nw', -5, -5, null)).toMatchObject({ x: 0, y: 0 });
  });

  it('keeps a locked shape, anchored at the opposite corner', () => {
    const r = resizeRect({ x: 0, y: 0, w: 0.5, h: 0.5 }, 'se', 0.1, 0, 1);
    expect(r.w / r.h).toBeCloseTo(1, 6);
    expect(r).toMatchObject({ x: 0, y: 0 });
  });

  it('shrinks a locked frame as a whole rather than break its shape at an edge', () => {
    // Tall: a full-width drag would need a height of 1 from y = 0.5.
    const r = resizeRect({ x: 0.5, y: 0.5, w: 0.2, h: 0.4 }, 'se', 1, 1, 0.5);
    expect(r.w / r.h).toBeCloseTo(0.5, 6);
    expect(r.x + r.w).toBeLessThanOrEqual(1 + 1e-9);
    expect(r.y + r.h).toBeLessThanOrEqual(1 + 1e-9);
  });

  it('fits the largest frame of a shape, centred', () => {
    close(fitRatio(1), { x: 0, y: 0, w: 1, h: 1 });
    close(fitRatio(2), { x: 0, y: 0.25, w: 1, h: 0.5 });
    close(fitRatio(0.5), { x: 0.25, y: 0, w: 0.5, h: 1 });
  });

  it("turns a pixel ratio into image fractions, 1 meaning the picture's own shape", () => {
    expect(lockFor(16 / 9, 16 / 9)).toBeCloseTo(1, 6);
    expect(lockFor(1, 2)).toBeCloseTo(0.5, 6);
    expect(lockFor(1, 0)).toBeNull();
  });
});

describe('the frame on screen', () => {
  function stubBox(el: HTMLElement, w = 400, h = 200) {
    el.getBoundingClientRect = () => ({
      x: 0, y: 0, left: 0, top: 0, right: w, bottom: h, width: w, height: h, toJSON: () => ({}),
    }) as DOMRect;
  }

  it('has eight handles and, for a crop, a rule-of-thirds grid', () => {
    render(<CropOverlay rect={{ x: 0, y: 0, w: 1, h: 1 }} onChange={() => {}} grid />);
    for (const h of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) expect(screen.getByTestId(`crop-handle-${h}`)).toBeInTheDocument();
    expect(screen.getByTestId('crop-grid')).toBeInTheDocument();
  });

  it('draws no grid over a zone to redraw', () => {
    render(<CropOverlay rect={{ x: 0, y: 0, w: 1, h: 1 }} onChange={() => {}} />);
    expect(screen.queryByTestId('crop-grid')).not.toBeInTheDocument();
  });

  it('resizes by a handle and moves by the inside', () => {
    const onChange = vi.fn();
    render(<CropOverlay rect={{ x: 0, y: 0, w: 1, h: 1 }} onChange={onChange} />);
    const overlay = screen.getByTestId('crop-overlay');
    stubBox(overlay);
    fireEvent.pointerDown(screen.getByTestId('crop-handle-se'), { clientX: 400, clientY: 200, pointerId: 1 });
    fireEvent.pointerMove(overlay, { clientX: 200, clientY: 100, pointerId: 1 });
    fireEvent.pointerUp(overlay, { clientX: 200, clientY: 100, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith({ x: 0, y: 0, w: 0.5, h: 0.5 });
  });

  it('moves the frame when its inside is dragged', () => {
    const onChange = vi.fn();
    render(<CropOverlay rect={{ x: 0, y: 0, w: 0.5, h: 0.5 }} onChange={onChange} />);
    const overlay = screen.getByTestId('crop-overlay');
    stubBox(overlay);
    fireEvent.pointerDown(screen.getByTestId('crop-rect'), { clientX: 100, clientY: 50, pointerId: 1 });
    fireEvent.pointerMove(overlay, { clientX: 200, clientY: 100, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith({ x: 0.25, y: 0.25, w: 0.5, h: 0.5 });
  });

  it('draws a new frame when the frame is the whole picture, since it cannot move', () => {
    const onChange = vi.fn();
    render(<CropOverlay rect={{ x: 0, y: 0, w: 1, h: 1 }} onChange={onChange} />);
    const overlay = screen.getByTestId('crop-overlay');
    stubBox(overlay);
    fireEvent.pointerDown(screen.getByTestId('crop-rect'), { clientX: 100, clientY: 50, pointerId: 1 });
    fireEvent.pointerMove(overlay, { clientX: 300, clientY: 150, pointerId: 1 });
    fireEvent.pointerUp(overlay, { clientX: 300, clientY: 150, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith({ x: 0.25, y: 0.25, w: 0.5, h: 0.5 });
  });

  it('keeps every handle inside the frame, where the picture box cannot clip it', () => {
    render(<CropOverlay rect={{ x: 0, y: 0, w: 1, h: 1 }} onChange={() => {}} />);
    expect(screen.getByTestId('crop-handle-nw').style.left).toBe('calc(0% - 0px)');
    expect(screen.getByTestId('crop-handle-se').style.left).toBe('calc(100% - 16px)');
  });

  it('does not draw a free frame over a locked one', () => {
    const onChange = vi.fn();
    render(<CropOverlay rect={{ x: 0, y: 0, w: 1, h: 1 }} onChange={onChange} lock={1} />);
    const overlay = screen.getByTestId('crop-overlay');
    stubBox(overlay);
    fireEvent.pointerDown(overlay, { clientX: 10, clientY: 10, pointerId: 1 });
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('isWholePicture', () => {
  it('says a frame that has not moved is not a crop yet', () => {
    expect(isWholePicture({ x: 0, y: 0, w: 1, h: 1 })).toBe(true);
    expect(isWholePicture({ x: 0.1, y: 0, w: 0.9, h: 1 })).toBe(false);
    expect(isWholePicture(null)).toBe(false);
  });
});
