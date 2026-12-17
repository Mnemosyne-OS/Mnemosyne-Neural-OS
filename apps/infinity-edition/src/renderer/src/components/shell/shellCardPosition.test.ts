// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import {
  clampPosition, readCardPosition, writeCardPosition,
  CARD_POSITION_KEY, MIN_VISIBLE_PX, HANDLE_HEIGHT_PX,
} from './shellCardPosition';

const view = { width: 1600, height: 900 };
const box = { width: 380, height: 200 };

describe('clampPosition', () => {
  it('leaves a position that is already fine alone', () => {
    expect(clampPosition({ x: 600, y: 100 }, view, box)).toEqual({ x: 600, y: 100 });
  });

  /**
   * The way a movable panel is lost forever: dropped near an edge, then the
   * window is resized smaller, and there is no gesture left to grab it back.
   */
  it('keeps a grabbable strip on screen when dragged off the right', () => {
    const out = clampPosition({ x: 5000, y: 100 }, view, box);

    expect(out.x).toBe(view.width - MIN_VISIBLE_PX);
    expect(out.x).toBeLessThan(view.width);
  });

  it('keeps a grabbable strip on screen when dragged off the left', () => {
    const out = clampPosition({ x: -5000, y: 100 }, view, box);

    // It may hang off the left, but not so far the handle is gone.
    expect(out.x + box.width).toBeGreaterThanOrEqual(MIN_VISIBLE_PX);
  });

  it('never lets the handle go under the chrome', () => {
    // The drag handle is the card's own header strip: above the title bar it
    // sits under a bar that swallows the pointer, and the card is stuck.
    expect(clampPosition({ x: 600, y: -400 }, view, box, 46).y).toBe(46);
    expect(clampPosition({ x: 600, y: 10 }, view, box, 46).y).toBe(46);
  });

  it('never lets the card fall past the bottom edge', () => {
    const out = clampPosition({ x: 600, y: 99999 }, view, box);

    expect(out.y).toBe(view.height - HANDLE_HEIGHT_PX);
  });

  /**
   * The resize case, which is the one that actually strands a card: a position
   * that was fine in a maximised window is off-screen in a restored one.
   */
  it('pulls a stored position back in when the window shrinks', () => {
    const wasFine = { x: 1500, y: 800 };
    const out = clampPosition(wasFine, { width: 800, height: 600 }, box);

    expect(out.x).toBeLessThanOrEqual(800 - MIN_VISIBLE_PX);
    expect(out.y).toBeLessThanOrEqual(600 - HANDLE_HEIGHT_PX);
  });

  it('survives a window smaller than the card itself', () => {
    const out = clampPosition({ x: 0, y: 0 }, { width: 200, height: 120 }, box);

    expect(Number.isFinite(out.x)).toBe(true);
    expect(Number.isFinite(out.y)).toBe(true);
  });
});

describe('readCardPosition', () => {
  const store = (v: string | null) => ({ getItem: vi.fn(() => v) });

  it('returns null when nothing was ever stored', () => {
    expect(readCardPosition(store(null))).toBeNull();
  });

  it('reads a stored geometry', () => {
    expect(readCardPosition(store('{"x":120,"y":80}'))).toEqual({ x: 120, y: 80 });
  });

  it('refuses anything that is not two finite numbers', () => {
    // A default placement is always on screen; a NaN one is nowhere.
    expect(readCardPosition(store('{"x":"left","y":80}'))).toBeNull();
    expect(readCardPosition(store('{"x":null}'))).toBeNull();
    expect(readCardPosition(store('garbage'))).toBeNull();
  });

  it('survives storage being unavailable', () => {
    expect(readCardPosition({ getItem: () => { throw new Error('blocked'); } })).toBeNull();
    expect(readCardPosition(null)).toBeNull();
  });
});

describe('writeCardPosition', () => {
  it('stores a position', () => {
    const setItem = vi.fn();
    writeCardPosition({ setItem, removeItem: vi.fn() }, { x: 10, y: 20 });

    expect(setItem).toHaveBeenCalledWith(CARD_POSITION_KEY, '{"x":10,"y":20}');
  });

  it('clears it when the card goes back to its default place', () => {
    const removeItem = vi.fn();
    writeCardPosition({ setItem: vi.fn(), removeItem }, null);

    expect(removeItem).toHaveBeenCalledWith(CARD_POSITION_KEY);
  });

  it('swallows a storage that throws', () => {
    const throwing = {
      setItem: () => { throw new Error('blocked'); },
      removeItem: () => { throw new Error('blocked'); },
    };
    expect(() => writeCardPosition(throwing, { x: 1, y: 2 })).not.toThrow();
    expect(() => writeCardPosition(throwing, null)).not.toThrow();
  });
});
