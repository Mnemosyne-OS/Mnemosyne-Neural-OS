// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { unionBox, veilBands, placeBubble, aimPoint, gapPoint, onScreen, HOLE_PAD, BUBBLE_GAP, type Box } from './tourGeometry';

const VP = { width: 1000, height: 800 };

describe('unionBox', () => {
  it('is the padded union of every laid-out box', () => {
    const a: Box = { left: 100, top: 100, width: 40, height: 40 };
    const b: Box = { left: 300, top: 200, width: 100, height: 50 };
    expect(unionBox([a, b], VP)).toEqual({
      left: 100 - HOLE_PAD, top: 100 - HOLE_PAD,
      width: 300 + HOLE_PAD * 2, height: 150 + HOLE_PAD * 2,
    });
  });

  it('ignores boxes with no size, and is null when nothing is left (fail open)', () => {
    expect(unionBox([{ left: 5, top: 5, width: 0, height: 0 }], VP)).toBeNull();
    expect(unionBox([], VP)).toBeNull();
  });

  it('is clipped to the viewport', () => {
    expect(unionBox([{ left: 0, top: 0, width: 20, height: 20 }], VP)).toEqual({
      left: 0, top: 0, width: 20 + HOLE_PAD, height: 20 + HOLE_PAD,
    });
  });
});

describe('veilBands', () => {
  it('tiles the viewport exactly, the hole left open', () => {
    const hole: Box = { left: 200, top: 150, width: 120, height: 90 };
    const bands = veilBands(hole, VP);
    const area = bands.reduce((s, b) => s + b.width * b.height, 0);
    expect(area + hole.width * hole.height).toBe(VP.width * VP.height);
    for (const b of bands) {
      const overlapsHole = b.left < hole.left + hole.width && b.left + b.width > hole.left
        && b.top < hole.top + hole.height && b.top + b.height > hole.top;
      expect(overlapsHole).toBe(false);
    }
  });
});

describe('placeBubble', () => {
  const size = { width: 300, height: 160 };

  it('goes to the right of a hole on the left edge (the rail)', () => {
    const hole: Box = { left: 0, top: 100, width: 60, height: 400 };
    const p = placeBubble(hole, size, VP);
    expect(p.side).toBe('right');
    expect(p.left).toBe(60 + BUBBLE_GAP);
  });

  it('goes to the left of a hole on the right edge', () => {
    const p = placeBubble({ left: 940, top: 100, width: 60, height: 400 }, size, VP);
    expect(p.side).toBe('left');
    expect(p.left + size.width).toBe(940 - BUBBLE_GAP);
  });

  it('goes below a hole across the top (a rail docked on top)', () => {
    const p = placeBubble({ left: 0, top: 0, width: 1000, height: 60 }, size, VP);
    expect(p.side).toBe('below');
    expect(p.top).toBe(60 + BUBBLE_GAP);
  });

  it('is centred with no hole, and always inside the viewport', () => {
    const p = placeBubble(null, size, VP);
    expect(p.side).toBe('center');
    expect(p.left).toBe(350);
    const low = placeBubble({ left: 0, top: 780, width: 60, height: 20 }, size, VP);
    expect(low.top + size.height).toBeLessThanOrEqual(VP.height);
  });
});

describe('gapPoint', () => {
  it('is after the last button of a column', () => {
    const dock: Box = { left: 0, top: 100, width: 52, height: 400 };
    const p = gapPoint(dock, [{ left: 8, top: 110, width: 36, height: 36 }, { left: 8, top: 150, width: 36, height: 36 }]);
    expect(p.x).toBe(26);
    expect(p.y).toBe((186 + 500) / 2);
  });

  it('is after the last button of a row', () => {
    const dock: Box = { left: 100, top: 0, width: 600, height: 52 };
    const p = gapPoint(dock, [{ left: 110, top: 8, width: 36, height: 36 }]);
    expect(p).toEqual({ x: (146 + 700) / 2, y: 26 });
  });

  it('is the far edge (the trailing drop zone) when the dock is full', () => {
    const dock: Box = { left: 0, top: 100, width: 52, height: 100 };
    const p = gapPoint(dock, [{ left: 8, top: 100, width: 36, height: 92 }]);
    expect(p.y).toBe(196);
  });
});

describe('gapPoint on a dock that scrolls', () => {
  it('never lands on an icon when the apps run past the dock (16 apps, 400 px)', () => {
    const dock: Box = { left: 0, top: 100, width: 52, height: 400 };
    const apps: Box[] = Array.from({ length: 16 }, (_, i) => ({ left: 8, top: 108 + i * 40, width: 36, height: 36 }));
    const p = gapPoint(dock, apps);
    expect(p.y).toBeGreaterThanOrEqual(100);
    expect(p.y).toBeLessThanOrEqual(500);
    for (const a of apps) {
      expect(p.y > a.top && p.y < a.top + a.height, `on the app at ${a.top}`).toBe(false);
    }
  });
});

describe('onScreen', () => {
  it('is false for a rail still sliding in from off screen', () => {
    expect(onScreen({ left: -20, top: 0, width: 52, height: 500 }, VP)).toBe(false);
    expect(onScreen({ left: 0, top: 0, width: 52, height: 500 }, VP)).toBe(true);
  });
});

describe('aimPoint', () => {
  it('is the centre of the box', () => {
    expect(aimPoint({ left: 10, top: 20, width: 40, height: 60 })).toEqual({ x: 30, y: 50 });
  });
});
