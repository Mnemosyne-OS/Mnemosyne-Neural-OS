// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * canvasPan.orbBeside.test.ts — doc 159 §7: a window the orb opens lands and is framed
 * beside her, in the emptier half, and nowhere special when she is not there
 * or when a half is too narrow to read a window in.
 */
import { describe, it, expect, afterEach } from 'vitest';
import {
  ORB_BESIDE_GAP, ORB_BESIDE_MIN_W, besideOrbFit, besideOrbLanding, emptierSide, landBesideOrb,
  orbSideRegions, setOrbZone, getOrbZone, requestWidgetFocus, WIDGET_FOCUS_EVENT, ORB_BESIDE_MIN_ZOOM,
} from './canvasPan';

const CANVAS = { x: 0, y: 0, w: 1920, h: 1080 };
// Her live box (440 × 560) at bottom centre.
const ORB = { x: 740, y: 424, w: 440, h: 560 };
const PAN = { x: 0, y: 0 };

describe('orbSideRegions', () => {
  it('the two halves beside her box, a gap away, full height', () => {
    expect(orbSideRegions(CANVAS, ORB)).toEqual({
      left: { x: 0, y: 0, w: 740 - ORB_BESIDE_GAP, h: 1080 },
      right: { x: 1180 + ORB_BESIDE_GAP, y: 0, w: 1920 - 1180 - ORB_BESIDE_GAP, h: 1080 },
    });
  });

  it('measures in the canvas\'s own coordinates when the rail pushes it right', () => {
    const canvas = { x: 64, y: 0, w: 1856, h: 1080 };
    const r = orbSideRegions(canvas, ORB);
    expect(r.left).toEqual({ x: 0, y: 0, w: 740 - 64 - ORB_BESIDE_GAP, h: 1080 });
    expect(r.right?.x).toBe(1180 - 64 + ORB_BESIDE_GAP);
  });

  it('a half too narrow to read a window in is not offered', () => {
    const canvas = { x: 0, y: 0, w: 1000, h: 800 };
    const orb = { x: 280, y: 200, w: 440, h: 560 };
    expect(orb.x - ORB_BESIDE_GAP).toBeLessThan(ORB_BESIDE_MIN_W);
    expect(orbSideRegions(canvas, orb)).toEqual({ left: null, right: null });
  });
});

describe('emptierSide', () => {
  const regions = orbSideRegions(CANVAS, ORB);

  it('an empty board: the right half', () => {
    expect(emptierSide(regions, [])).toBe('right');
  });

  it('a window already on the right: the left half', () => {
    expect(emptierSide(regions, [{ x: 1300, y: 100, w: 500, h: 400 }])).toBe('left');
  });

  it('more of the left covered: the right half', () => {
    expect(emptierSide(regions, [{ x: 50, y: 50, w: 600, h: 900 }, { x: 1300, y: 100, w: 100, h: 100 }])).toBe('right');
  });

  it('only the half that is offered, however full', () => {
    expect(emptierSide({ left: null, right: regions.right }, [{ x: 1300, y: 0, w: 600, h: 1080 }])).toBe('right');
    expect(emptierSide({ left: null, right: null }, [])).toBeNull();
  });
});

describe('besideOrbLanding', () => {
  it('centres the window on the emptier half, at its own size, in world units', () => {
    const right = orbSideRegions(CANVAS, ORB).right!;
    const pos = besideOrbLanding(CANVAS, ORB, PAN, 1, { w: 600, h: 400 }, []);
    expect(pos).toEqual({ x: Math.round(right.x + right.w / 2 - 300), y: Math.round(540 - 200) });
  });

  it('reads the pan and the zoom', () => {
    const right = orbSideRegions(CANVAS, ORB).right!;
    const pan = { x: -500, y: 120 };
    const pos = besideOrbLanding(CANVAS, ORB, pan, 0.5, { w: 600, h: 400 }, [])!;
    // Its centre lands on the half's centre on SCREEN.
    expect((pos.x + 300) * 0.5 + pan.x).toBeCloseTo(right.x + right.w / 2, 0);
    expect((pos.y + 200) * 0.5 + pan.y).toBeCloseTo(540, 0);
  });

  it('a second window goes to the other half (the others are in world units)', () => {
    const left = orbSideRegions(CANVAS, ORB).left!;
    const first = { x: 1300, y: 200, w: 500, h: 500 };
    const pos = besideOrbLanding(CANVAS, ORB, PAN, 1, { w: 400, h: 300 }, [first])!;
    expect(pos.x + 200).toBe(Math.round(left.w / 2));
  });

  it('no half wide enough: null, the caller keeps its own landing', () => {
    expect(besideOrbLanding({ x: 0, y: 0, w: 1000, h: 800 }, { x: 280, y: 200, w: 440, h: 560 }, PAN, 1, { w: 300, h: 300 }, [])).toBeNull();
  });
});

describe('besideOrbFit', () => {
  it('frames a window in the half it is on, never past 100 %', () => {
    const left = orbSideRegions(CANVAS, ORB).left!;
    const rect = { x: 100, y: 100, w: 300, h: 200 };
    const fit = besideOrbFit(CANVAS, ORB, PAN, 1, rect)!;
    expect(fit.zoom).toBe(1);
    // Its centre on the left half's centre.
    expect(fit.x + (rect.x + rect.w / 2) * fit.zoom).toBeCloseTo(left.x + left.w / 2, 5);
    expect(fit.y + (rect.y + rect.h / 2) * fit.zoom).toBeCloseTo(540, 5);
  });

  it('a window centred under her goes to the right half, zoomed to fit it while it stays readable', () => {
    const right = orbSideRegions(CANVAS, ORB).right!;
    const rect = { x: 760, y: 200, w: 600, h: 600 };
    const fit = besideOrbFit(CANVAS, ORB, PAN, 1, rect)!;
    expect(fit.zoom).toBeCloseTo(1, 5);
    expect(fit.zoom).toBeGreaterThanOrEqual(ORB_BESIDE_MIN_ZOOM);
    expect(fit.x + (rect.x + rect.w / 2) * fit.zoom).toBeCloseTo(right.x + right.w / 2, 5);
    // On screen it now ends before the right edge and starts past her box.
    expect(fit.x + rect.x * fit.zoom).toBeGreaterThan(ORB.x + ORB.w);
  });

  it('a window that would only be a tile beside her is refused: the usual frame, readable, under her', () => {
    const right = orbSideRegions(CANVAS, ORB).right!;
    // Sideways only the gap is charged: Notes (750) fits a 1920 half at 0.89.
    expect(besideOrbFit(CANVAS, ORB, PAN, 1, { x: 1300, y: 100, w: 750, h: 550 })!.zoom).toBeCloseTo((right.w - 48) / 750, 5);
    // Atlas (1180) would be 0.57 there, under the far-view exit: refused.
    expect(besideOrbFit(CANVAS, ORB, PAN, 1, { x: 560, y: 100, w: 1180, h: 840 })).toBeNull();
    expect(besideOrbLanding(CANVAS, ORB, PAN, 1, { w: 1180, h: 840 }, [])).toBeNull();
    // A laptop: Notes needs more than its 439 px halves.
    const laptop = { x: 0, y: 0, w: 1366, h: 768 };
    const orb = { x: 463, y: 208, w: 440, h: 560 };
    expect(besideOrbFit(laptop, orb, PAN, 1, { x: 900, y: 100, w: 750, h: 550 })).toBeNull();
    expect(besideOrbLanding(laptop, orb, PAN, 1, { w: 750, h: 550 }, [])).toBeNull();
    // 0.74 is above the far-view ENTER (0.70) and below its EXIT (0.78): a board
    // already seen from afar would not come back, so it is refused too.
    expect(besideOrbFit(CANVAS, ORB, PAN, 1, { x: 1300, y: 100, w: Math.round((right.w - 48) / 0.74), h: 300 })).toBeNull();
    // At the threshold itself it is still offered, one step over it is not.
    const w = Math.floor((right.w - 48) / ORB_BESIDE_MIN_ZOOM);
    expect(besideOrbFit(CANVAS, ORB, PAN, 1, { x: 1300, y: 100, w, h: 300 })).not.toBeNull();
    expect(besideOrbLanding(CANVAS, ORB, PAN, 1, { w, h: 300 }, [])).not.toBeNull();
    expect(besideOrbLanding(CANVAS, ORB, PAN, 1, { w: w + 40, h: 300 }, [])).toBeNull();
  });

  it('the half it is on is not offered: the other one', () => {
    const canvas = { x: 0, y: 0, w: 1400, h: 900 };
    const orb = { x: 200, y: 300, w: 440, h: 560 };
    const regions = orbSideRegions(canvas, orb);
    expect(regions.left).toBeNull();
    const fit = besideOrbFit(canvas, orb, PAN, 1, { x: 0, y: 0, w: 200, h: 200 })!;
    expect(fit.x + 100 * fit.zoom).toBeCloseTo(regions.right!.x + regions.right!.w / 2, 5);
  });

  it('no half at all: null, the usual frame', () => {
    expect(besideOrbFit({ x: 0, y: 0, w: 1000, h: 800 }, { x: 280, y: 200, w: 440, h: 560 }, PAN, 1, { x: 0, y: 0, w: 100, h: 100 })).toBeNull();
  });
});

describe('the published box', () => {
  afterEach(() => setOrbZone(null));

  it('no orb in a conversation = no landing beside her', () => {
    setOrbZone(null);
    expect(getOrbZone()).toBeNull();
    expect(landBesideOrb({ w: 300, h: 300 }, [])).toBeNull();
  });

  it('keeps what she published', () => {
    setOrbZone(ORB);
    expect(getOrbZone()).toEqual(ORB);
  });
});

describe('requestWidgetFocus — her hint rides the trip', () => {
  const asked = (run: () => void) => {
    let detail: unknown = null;
    const on = (e: Event) => { detail = (e as CustomEvent).detail; };
    window.addEventListener(WIDGET_FOCUS_EVENT, on);
    try { run(); } finally { window.removeEventListener(WIDGET_FOCUS_EVENT, on); }
    return detail;
  };

  it('beside her when she asked, the usual trip otherwise', () => {
    expect(asked(() => requestWidgetFocus('notes', { besideOrb: true }))).toEqual({ id: 'notes', besideOrb: true });
    expect(asked(() => requestWidgetFocus('notes'))).toEqual({ id: 'notes' });
    expect(asked(() => requestWidgetFocus('notes', { besideOrb: false }))).toEqual({ id: 'notes' });
  });
});
