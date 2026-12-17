// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * canvasPan.test.ts — placement rule of the unlocked (endless) canvas.
 *
 * computeVisiblePosition decides where a widget is REVEALED: keep its position
 * when its TITLE BAR is in the current view, land it near the view's top-left
 * when it is not. Two traps it guards against: on a panned canvas, a widget
 * revealed at world coordinates nobody is looking at reads as "nothing
 * happened"; and a widget whose body is on screen while its bar is above the
 * top edge is there and out of reach (doc 59 §6.13).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  computeVisiblePosition, clampWindowsToViewport, HEADER_H, fitView, frameWindows, keepPlaneUnscrolled, isDoubleClick, planDoubleClickZoom,
  centeredOpenRect, attachCanvasElement, setCanvasPan, setCanvasZoom,
  notePlanePress, wouldClosePlaneDouble, resetPlanePress,
  setPlanePressHandler, forwardPlanePress, screenRectToWorld, cameraCueForMode,
  cameraCueForVisibility, CLOSE_OVERVIEW_SHARE,
  DOUBLE_CLICK_MS, ZOOM_DOUBLE_CLICK, ZOOM_MIN,
  setWidgetWorldRects, widgetAttention, setCanvasNeutralized,
  CANVAS_NUDGE_EVENT, nudgeCanvasBy, endCanvasNudge, type CanvasNudge,
  CANVAS_ZOOM_NUDGE_EVENT, nudgeCanvasZoomBy,
  CANVAS_RECENTER_EVENT, requestCanvasRecenter,
  CANVAS_DESKTOP_STEP_EVENT, requestCanvasDesktopStep,
  CANVAS_LAUNCH_EVENT, requestCanvasLaunch,
  gridLayout,
  planeLookable, subscribePlaneLookable, markCanvasBootSettled, isCanvasBootSettled,
  isCanvasNeutralized, resetPlaneLookableForTests,
} from './canvasPan';

const VIEW = { w: 1280, h: 800 };

describe('clampWindowsToViewport (doc 59 §6.13)', () => {
  it('pulls a window with a negative position onto the screen', () => {
    // Field 2026-10-26: Settings at (-105, -373), bigger than the view.
    const [w] = clampWindowsToViewport([{ x: -105, y: -373, w: 1350, h: 1192 }], VIEW.w, VIEW.h);
    expect(w).toEqual({ x: 0, y: 0, w: 1350, h: 1192 });
  });

  it('pulls a window past the right or bottom edge back in', () => {
    const [w] = clampWindowsToViewport([{ x: 3000, y: 2000, w: 400, h: 300 }], VIEW.w, VIEW.h);
    expect(w).toEqual({ x: VIEW.w - 400, y: VIEW.h - 300, w: 400, h: 300 });
  });

  it('keeps the bar of a window taller than the view on screen', () => {
    const [w] = clampWindowsToViewport([{ x: 100, y: 900, w: 400, h: 1192 }], VIEW.w, VIEW.h);
    expect(w).toEqual({ x: 100, y: VIEW.h - HEADER_H, w: 400, h: 1192 });
  });

  it('returns the same array when nothing moved, and the same object for a window that did not', () => {
    const still = { x: 200, y: 100, w: 400, h: 300 };
    const board = [still];
    expect(clampWindowsToViewport(board, VIEW.w, VIEW.h)).toBe(board);
    const mixed = clampWindowsToViewport([still, { x: -50, y: 100, w: 400, h: 300 }], VIEW.w, VIEW.h);
    expect(mixed[0]).toBe(still);
    expect(mixed[1]).toEqual({ x: 0, y: 100, w: 400, h: 300 });
  });

  it('clamps nothing against an unmeasured viewport', () => {
    const board = [{ x: -105, y: -373, w: 1350, h: 1192 }];
    expect(clampWindowsToViewport(board, 0, 0)).toBe(board);
    expect(clampWindowsToViewport(board, VIEW.w, 0)).toBe(board);
  });
});

describe('computeVisiblePosition', () => {
  it('relocates a window whose body is in view but whose title bar is above the top edge (doc 59 §6.13)', () => {
    // Field 2026-10-26: Settings at y=-373, 1192 tall, on a view at the origin —
    // 800px of body on screen, and no bar to take it by.
    const rect = { x: -105, y: -373, w: 1350, h: 1192 };
    expect(computeVisiblePosition(rect, VIEW, { x: 0, y: 0 })).toEqual({ x: 140, y: 80 });
  });

  it('keeps a window whose title bar sits right on the top edge', () => {
    const rect = { x: 200, y: 0, w: 400, h: 300 };
    expect(computeVisiblePosition(rect, VIEW, { x: 0, y: 0 })).toEqual({ x: 200, y: 0 });
  });

  it('relocates a window whose title bar is under the bottom edge', () => {
    // 10px of bar left on screen: not enough to take it by.
    const rect = { x: 200, y: VIEW.h - 10, w: 400, h: 300 };
    expect(computeVisiblePosition(rect, VIEW, { x: 0, y: 0 })).toEqual({ x: 140, y: 80 });
  });

  it('zoomed far out, a bar thinner than the grab counts once it is wholly on screen', () => {
    // At 10% the bar is 3.6px tall: asking for 16px would relocate every window.
    const rect = { x: 2000, y: 100, w: 400, h: 300 };
    expect(computeVisiblePosition(rect, VIEW, { x: 0, y: 0 }, 0.1)).toEqual({ x: 2000, y: 100 });
  });

  it('keeps a rect that is inside the unpanned view', () => {
    const rect = { x: 200, y: 100, w: 400, h: 300 };
    expect(computeVisiblePosition(rect, VIEW, { x: 0, y: 0 })).toEqual({ x: 200, y: 100 });
  });

  it('keeps a rect that still pokes into the view (partial overlap)', () => {
    // Widget mostly off the right edge, but 100px remain visible.
    const rect = { x: 1180, y: 100, w: 400, h: 300 };
    expect(computeVisiblePosition(rect, VIEW, { x: 0, y: 0 })).toEqual({ x: 1180, y: 100 });
  });

  it('relocates a rect entirely out of the unpanned view', () => {
    const rect = { x: 3000, y: 100, w: 400, h: 300 };
    expect(computeVisiblePosition(rect, VIEW, { x: 0, y: 0 })).toEqual({ x: 140, y: 80 });
  });

  it('relocates into the CURRENT view when panned (world = screen - pan)', () => {
    // The user panned 2000px to the right of the origin (pan = -2000): a widget
    // sitting at the world origin is far off-screen and must land at the
    // view's landing spot, expressed in world coordinates.
    const rect = { x: 0, y: 0, w: 400, h: 300 };
    expect(computeVisiblePosition(rect, VIEW, { x: -2000, y: 0 })).toEqual({ x: 2140, y: 80 });
  });

  it('keeps a rect the pan currently shows, even far from the origin', () => {
    const rect = { x: 2200, y: 100, w: 400, h: 300 };
    expect(computeVisiblePosition(rect, VIEW, { x: -2000, y: 0 })).toEqual({ x: 2200, y: 100 });
  });

  it('trusts the stored position when the viewport is not measured yet', () => {
    const rect = { x: 3000, y: 2000, w: 400, h: 300 };
    expect(computeVisiblePosition(rect, { w: 0, h: 0 }, { x: 0, y: 0 })).toEqual({ x: 3000, y: 2000 });
  });

  it('a sliver under the visibility margin does not count as visible', () => {
    // Only 20px poke into the view — less than the 48px margin: relocate.
    const rect = { x: 1260, y: 100, w: 400, h: 300 };
    expect(computeVisiblePosition(rect, VIEW, { x: 0, y: 0 })).toEqual({ x: 140, y: 80 });
  });

  it('zoomed out, a far widget can be visible — screen = world * zoom + pan', () => {
    // World x=2000 at zoom 0.5 renders at screen 1000: inside a 1280 view.
    const rect = { x: 2000, y: 100, w: 400, h: 300 };
    expect(computeVisiblePosition(rect, VIEW, { x: 0, y: 0 }, 0.5)).toEqual({ x: 2000, y: 100 });
  });

  it('zoomed in, a near widget can be OUT of view, and lands in world units', () => {
    // World x=800 at zoom 2 renders at screen 1600: outside a 1280 view.
    // The landing spot (screen 140, 80) converts back through the zoom.
    const rect = { x: 800, y: 100, w: 400, h: 300 };
    expect(computeVisiblePosition(rect, VIEW, { x: 0, y: 0 }, 2)).toEqual({ x: 70, y: 40 });
  });
});

/**
 * fitView — "show me everything". The traps: framing a small plane must not
 * MAGNIFY it (a fit is not a zoom-in), a spread wider than the zoom floor must
 * still be centred rather than left off-screen, and an empty plane has no
 * bounding box to invent.
 */
describe('gridLayout', () => {
  const screen = { w: 1280, h: 800 };

  it('lays n windows out on ceil(sqrt(n)) columns, and nothing on an empty plane', () => {
    expect(gridLayout(0, { x: 0, y: 0, zoom: 1 }, screen)).toBeNull();
    expect(gridLayout(1, { x: 0, y: 0, zoom: 1 }, screen)?.cols).toBe(1);
    expect(gridLayout(4, { x: 0, y: 0, zoom: 1 }, screen)?.cols).toBe(2);
    expect(gridLayout(5, { x: 0, y: 0, zoom: 1 }, screen)?.cols).toBe(3);
  });

  // G14: the origin and the available area must describe the SAME view. At
  // zoom 0.5 with the plane panned by (100, 50), the first cell starts at
  // (68 - 100) / 0.5 on x and (16 - 50) / 0.5 on y — and the cells are
  // measured in the same world units, so a wide screen yields wide cells.
  it('reads the origin and the cell size from one view — pan and zoom of the same instant', () => {
    const g = gridLayout(4, { x: 100, y: 50, zoom: 0.5 }, screen)!;
    expect(g.startX).toBe((68 - 100) / 0.5);
    expect(g.startY).toBe((16 - 50) / 0.5);
    // (1280 - 68 - 16) / 0.5 = 2392 world px for 2 columns → clamped to 800.
    expect(g.cellW).toBe(800);
    const z1 = gridLayout(4, { x: 100, y: 50, zoom: 1 }, screen)!;
    // Same pan, zoom 1: the origin halves and the cells shrink with it.
    expect(z1.startX).toBe(68 - 100);
    expect(z1.cellW).toBe(Math.floor((1280 - 68 - 16 - 16) / 2));
  });

  it('clamps a cell between a usable minimum and a sane maximum', () => {
    const tiny = gridLayout(9, { x: 0, y: 0, zoom: 1 }, { w: 400, h: 300 })!;
    expect(tiny.cellW).toBe(320);
    expect(tiny.cellH).toBe(300);
    const huge = gridLayout(1, { x: 0, y: 0, zoom: 0.2 }, screen)!;
    expect(huge.cellW).toBe(800);
    expect(huge.cellH).toBe(750);
  });
});

describe('fitView', () => {
  const centreOf = (fit: { x: number; y: number; zoom: number }, r: { x: number; y: number; w: number; h: number }) => ({
    // screen = world * zoom + pan
    sx: (r.x + r.w / 2) * fit.zoom + fit.x,
    sy: (r.y + r.h / 2) * fit.zoom + fit.y,
  });

  it('returns null when there is nothing to frame', () => {
    expect(fitView([], VIEW.w, VIEW.h)).toBeNull();
    expect(fitView([{ x: 0, y: 0, w: 10, h: 10 }], 0, 0)).toBeNull();
  });

  it('centres a small plane WITHOUT magnifying it', () => {
    const rect = { x: 100, y: 100, w: 200, h: 150 };
    const fit = fitView([rect], VIEW.w, VIEW.h)!;
    expect(fit.zoom).toBe(1);
    const { sx, sy } = centreOf(fit, rect);
    expect(sx).toBeCloseTo(VIEW.w / 2);
    expect(sy).toBeCloseTo(VIEW.h / 2);
  });

  it('zooms out to fit a spread the old 35% floor could not show', () => {
    const rects = [
      { x: -2000, y: -1500, w: 500, h: 400 },
      { x: 2000, y: 1500, w: 500, h: 400 },
    ];
    const fit = fitView(rects, VIEW.w, VIEW.h)!;
    expect(fit.zoom).toBeLessThan(0.35);
    expect(fit.zoom).toBeGreaterThanOrEqual(ZOOM_MIN);
    // The whole bounding box lands inside the viewport.
    for (const r of rects) {
      expect(r.x * fit.zoom + fit.x).toBeGreaterThanOrEqual(0);
      expect((r.x + r.w) * fit.zoom + fit.x).toBeLessThanOrEqual(VIEW.w);
      expect((r.y + r.h) * fit.zoom + fit.y).toBeLessThanOrEqual(VIEW.h);
    }
  });

  it('stops at the zoom floor but still centres what it cannot fit', () => {
    const rect = { x: 0, y: 0, w: 100_000, h: 100_000 };
    const fit = fitView([rect], VIEW.w, VIEW.h)!;
    expect(fit.zoom).toBe(ZOOM_MIN);
    const { sx, sy } = centreOf(fit, rect);
    expect(sx).toBeCloseTo(VIEW.w / 2);
    expect(sy).toBeCloseTo(VIEW.h / 2);
  });

  it('ignores a corrupted rect instead of poisoning the box with NaN', () => {
    const good = { x: 0, y: 0, w: 200, h: 200 };
    const fit = fitView([good, { x: NaN, y: 0, w: 10, h: 10 }], VIEW.w, VIEW.h)!;
    expect(Number.isFinite(fit.x)).toBe(true);
    expect(Number.isFinite(fit.zoom)).toBe(true);
  });
});

/**
 * The plane is translated, never scrolled. A widget that calls scrollIntoView()
 * scrolls the canvas viewport too — and `screen = world * zoom + pan` has no
 * term for scrollTop, so the board slides while the pointer math does not.
 * Field 2026-08-25: the runtime-logs panel did exactly this, leaving a dead
 * black band under a board nobody could drag back.
 */
/**
 * frameWindows — the BOOT frame, read from the layout file rather than the
 * DOM (the windows are still mounting in the cascade). The traps: a hidden
 * window is not on the board and must not stretch the frame, an all-hidden
 * board is EMPTY (null, never a fabricated view), and the fit rule is fitView's
 * — a single small window lands at 1:1, never magnified.
 */
describe('frameWindows', () => {
  const win = (x: number, y: number, w = 400, h = 300, visible = true) => ({ visible, x, y, w, h });

  it('frames the visible windows and ignores the hidden ones', () => {
    // Two windows on screen, one hidden far away at x=9000: the hidden one
    // must not pull the zoom down.
    const near = [win(100, 100), win(700, 300)];
    const withHidden = [...near, win(9000, 9000, 400, 300, false)];
    expect(frameWindows(withHidden, VIEW.w, VIEW.h)).toEqual(frameWindows(near, VIEW.w, VIEW.h));
    expect(frameWindows(withHidden, VIEW.w, VIEW.h)).toEqual(
      fitView(near.map(({ x, y, w, h }) => ({ x, y, w, h })), VIEW.w, VIEW.h),
    );
  });

  it('returns null on an empty or all-hidden board, and on a canvas not laid out', () => {
    expect(frameWindows([], VIEW.w, VIEW.h)).toBeNull();
    expect(frameWindows([win(0, 0, 400, 300, false)], VIEW.w, VIEW.h)).toBeNull();
    expect(frameWindows([win(0, 0)], 0, 0)).toBeNull();
  });

  it('zooms out for a spread board, never in for a small one', () => {
    const spread = frameWindows([win(0, 0), win(3000, 2000)], VIEW.w, VIEW.h)!;
    expect(spread.zoom).toBeLessThan(1);
    expect(spread.zoom).toBeGreaterThanOrEqual(ZOOM_MIN);
    // Every corner of the spread lands inside the viewport (screen = world * zoom + pan).
    expect(0 * spread.zoom + spread.x).toBeGreaterThanOrEqual(0);
    expect(3400 * spread.zoom + spread.x).toBeLessThanOrEqual(VIEW.w);
    expect(2300 * spread.zoom + spread.y).toBeLessThanOrEqual(VIEW.h);

    const small = frameWindows([win(100, 100, 200, 150)], VIEW.w, VIEW.h)!;
    expect(small.zoom).toBe(1);
  });
});

describe('keepPlaneUnscrolled', () => {
  it('snaps a scrolled viewport back to the origin', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const detach = keepPlaneUnscrolled(el);

    el.scrollTop = 320;
    el.scrollLeft = 45;
    el.dispatchEvent(new Event('scroll'));

    expect(el.scrollTop).toBe(0);
    expect(el.scrollLeft).toBe(0);
    detach();
    el.remove();
  });

  it('stops snapping once detached', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    keepPlaneUnscrolled(el)();

    el.scrollTop = 320;
    el.dispatchEvent(new Event('scroll'));

    expect(el.scrollTop).toBe(320);
    el.remove();
  });
});

/**
 * Double-click on the empty plane: the travel gesture. Far out it brings the
 * neighbourhood under the cursor to the middle of the screen at a readable
 * zoom; from up close it inverts and hands the whole map back.
 */
describe('planDoubleClickZoom', () => {
  const at = (x: number, y: number) => ({ x, y });

  it('brings the clicked world point to the centre of the view', () => {
    const pan = { x: -300, y: -120 };
    const zoom = 0.25;
    const plan = planDoubleClickZoom(at(400, 300), VIEW, pan, zoom);
    expect(plan).toEqual(expect.objectContaining({ kind: 'in', zoom: ZOOM_DOUBLE_CLICK }));

    // Re-project through the canvas' own relation: the point that was under
    // the cursor must now sit at the centre. That is the whole promise.
    const world = { x: (400 - pan.x) / zoom, y: (300 - pan.y) / zoom };
    const p = plan as { x: number; y: number; zoom: number };
    expect(world.x * p.zoom + p.x).toBeCloseTo(VIEW.w / 2);
    expect(world.y * p.zoom + p.y).toBeCloseTo(VIEW.h / 2);
  });

  it('inverts into an overview once the view is close in', () => {
    expect(planDoubleClickZoom(at(10, 10), VIEW, { x: 0, y: 0 }, 1)).toEqual({ kind: 'overview' });
    expect(planDoubleClickZoom(at(10, 10), VIEW, { x: 0, y: 0 }, ZOOM_DOUBLE_CLICK))
      .toEqual({ kind: 'overview' });
  });

  it('inverts on a zoom that only MISSED the threshold by float drift', () => {
    // The gesture lands on exactly ZOOM_DOUBLE_CLICK; a value that came back a
    // hair under must still invert, or the toggle breaks every other press.
    expect(planDoubleClickZoom(at(10, 10), VIEW, { x: 0, y: 0 }, 0.7999999996))
      .toEqual({ kind: 'overview' });
  });

  it('still zooms in from a zoom clearly below the threshold', () => {
    const plan = planDoubleClickZoom(at(10, 10), VIEW, { x: 0, y: 0 }, 0.79);
    expect(plan).toEqual(expect.objectContaining({ kind: 'in' }));
  });

  it('declines when there is no measured viewport, or nonsense geometry', () => {
    expect(planDoubleClickZoom(at(10, 10), { w: 0, h: 0 }, { x: 0, y: 0 }, 0.25)).toBeNull();
    expect(planDoubleClickZoom(at(10, 10), VIEW, { x: 0, y: 0 }, 0)).toBeNull();
    expect(planDoubleClickZoom(at(NaN, 10), VIEW, { x: 0, y: 0 }, 0.25)).toBeNull();
  });
});

describe('isDoubleClick', () => {
  it('accepts two presses close in time and place', () => {
    expect(isDoubleClick({ t: 1000, x: 400, y: 300 }, { t: 1180, x: 402, y: 301 })).toBe(true);
  });

  it('rejects a press that came too late', () => {
    expect(isDoubleClick({ t: 1000, x: 400, y: 300 }, { t: 1000 + DOUBLE_CLICK_MS + 1, x: 400, y: 300 }))
      .toBe(false);
  });

  it('rejects two fast PANS — the distance is what tells them apart', () => {
    expect(isDoubleClick({ t: 1000, x: 400, y: 300 }, { t: 1100, x: 460, y: 320 })).toBe(false);
  });
});

/**
 * A window opened on purpose — the viewer behind a double-click — has no
 * history to respect and one job: to be looked at. Landing it at its nominal
 * size while the board sits at 22% gives a 158px window on screen.
 */
describe('centeredOpenRect', () => {
  const canvas = (w: number, h: number) => {
    const el = document.createElement('div');
    Object.defineProperty(el, 'clientWidth', { value: w });
    Object.defineProperty(el, 'clientHeight', { value: h });
    return el;
  };

  afterEach(() => { attachCanvasElement(null); setCanvasZoom(1); setCanvasPan(0, 0); });

  it('keeps the nominal size at 100%, centred on the view', () => {
    attachCanvasElement(canvas(1280, 800));
    setCanvasZoom(1);
    setCanvasPan(0, 0);
    expect(centeredOpenRect(720, 560)).toEqual({ x: 280, y: 120, w: 720, h: 560 });
  });

  it('grows it in WORLD units so it stays the same size on screen', () => {
    attachCanvasElement(canvas(1280, 800));
    setCanvasZoom(0.25);
    setCanvasPan(0, 0);
    const rect = centeredOpenRect(720, 560);
    // 720 world px at 25% would paint at 180: the world rect has to be 4x.
    expect(rect.w).toBe(2880);
    expect(rect.h).toBe(2240);
    // …and still centred: its middle sits under the middle of the viewport.
    expect(rect.x + rect.w / 2).toBe(2560);
    expect(rect.y + rect.h / 2).toBe(1600);
  });

  it('never opens wider than the world currently in frame', () => {
    attachCanvasElement(canvas(600, 400));
    setCanvasZoom(1);
    expect(centeredOpenRect(720, 560).w).toBe(516); // 600 * 0.86
  });

  it('follows the pan: centred on what you are LOOKING at', () => {
    attachCanvasElement(canvas(1280, 800));
    setCanvasZoom(1);
    setCanvasPan(-3000, -1000);
    const rect = centeredOpenRect(720, 560);
    expect(rect.x + rect.w / 2).toBe(3640);
    expect(rect.y + rect.h / 2).toBe(1400);
  });

  it('falls back to the plain size when no canvas is measured', () => {
    attachCanvasElement(null);
    expect(centeredOpenRect(720, 560)).toEqual({ x: 200, y: 90, w: 720, h: 560 });
  });
});

/**
 * The plane's press memory and the handover.
 *
 * Both exist for the same field failure (2026-08-28): a board covered in
 * stickers could not be panned, because every press belonged to whatever pixel
 * it landed on. The ornaments now hand their presses back — which means the
 * double-click detector can no longer live inside the canvas component: the
 * ornament has to PEEK at it before deciding whether a press is its own.
 */
describe('plane press memory', () => {
  beforeEach(() => { resetPlanePress(); });

  it('a lone press closes nothing', () => {
    expect(notePlanePress(100, 100, 0)).toBe(false);
  });

  it('two presses close together are one double-click', () => {
    notePlanePress(100, 100, 0);
    expect(notePlanePress(102, 101, 120)).toBe(true);
  });

  it('two presses far apart in TIME are two singles', () => {
    notePlanePress(100, 100, 0);
    expect(notePlanePress(100, 100, DOUBLE_CLICK_MS + 1)).toBe(false);
  });

  it('two presses far apart in SPACE are two pans, never a travel', () => {
    notePlanePress(100, 100, 0);
    expect(notePlanePress(400, 300, 50)).toBe(false);
  });

  it('a third press opens a new pair rather than extending the old one', () => {
    notePlanePress(100, 100, 0);
    expect(notePlanePress(100, 100, 100)).toBe(true);
    // The pair is closed: this one starts over.
    expect(notePlanePress(100, 100, 200)).toBe(false);
  });

  it('peeking never records — the ornaments look, the plane remembers', () => {
    notePlanePress(100, 100, 0);
    expect(wouldClosePlaneDouble(100, 100, 100)).toBe(true);
    expect(wouldClosePlaneDouble(100, 100, 150)).toBe(true); // still true: unrecorded
    expect(notePlanePress(100, 100, 160)).toBe(true);
  });

  it('peeks false when nothing is pending', () => {
    expect(wouldClosePlaneDouble(100, 100, 0)).toBe(false);
  });
});

describe('plane press handover', () => {
  afterEach(() => { setPlanePressHandler(null); });

  const press = { button: 0, clientX: 10, clientY: 10, pointerId: 1, preventDefault: () => {} };

  it('answers false when no plane is listening — the locked canvas', () => {
    expect(forwardPlanePress(press)).toBe(false);
  });

  it('hands the press over while the canvas is unlocked', () => {
    const seen: number[] = [];
    setPlanePressHandler(p => seen.push(p.clientX));
    expect(forwardPlanePress(press)).toBe(true);
    expect(seen).toEqual([10]);
  });

  it('unregisters cleanly — an unmounted canvas takes no more presses', () => {
    setPlanePressHandler(() => { throw new Error('should not be called'); });
    setPlanePressHandler(null);
    expect(forwardPlanePress(press)).toBe(false);
  });
});

describe('screenRectToWorld', () => {
  const origin = { left: 100, top: 50 };

  it('undoes the plane transform', () => {
    // screen = world * zoom + pan, read backwards. At 50% zoom a 200px box on
    // screen is a 400px box in the world.
    const rect = screenRectToWorld(
      { left: 300, top: 250, width: 200, height: 100 },
      origin,
      { x: 20, y: 10 },
      0.5,
    );
    expect(rect).toEqual({ x: (300 - 100 - 20) / 0.5, y: (250 - 50 - 10) / 0.5, w: 400, h: 200 });
  });

  it('is the identity at rest', () => {
    expect(screenRectToWorld({ left: 100, top: 50, width: 30, height: 40 }, origin, { x: 0, y: 0 }, 1))
      .toEqual({ x: 0, y: 0, w: 30, h: 40 });
  });

  it('refuses a node that is not laid out rather than framing a point', () => {
    // A hidden widget or an image still loading measures 0x0. Folded into a
    // bounding box it would drag the frame to wherever its corner sits.
    for (const box of [{ width: 0, height: 10 }, { width: 10, height: 0 }]) {
      expect(screenRectToWorld({ left: 0, top: 0, ...box }, origin, { x: 0, y: 0 }, 1)).toBeNull();
    }
  });

  it('refuses a zoom that would divide by zero or by nonsense', () => {
    for (const z of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(screenRectToWorld({ left: 0, top: 0, width: 10, height: 10 }, origin, { x: 0, y: 0 }, z), String(z)).toBeNull();
    }
  });
});

describe('cameraCueForMode', () => {
  it('pulls back to the board when a window is rolled up', () => {
    expect(cameraCueForMode('normal', 'mini')).toBe('overview');
  });

  it('flies to the window that was just unfolded', () => {
    expect(cameraCueForMode('mini', 'normal')).toBe('focus');
  });

  it('leaves the view alone when fullscreen ends', () => {
    // Leaving max also lands on 'normal'. Treating that as an unfold would fly
    // the board somewhere the user never asked to go, right after they gave the
    // screen back — the one case where the state alone cannot tell you what
    // happened, which is why the previous mode is an argument.
    expect(cameraCueForMode('max', 'normal')).toBeNull();
  });

  it('says nothing about going fullscreen', () => {
    // The plane is neutralized there: a trip would be invisible, and the view
    // it landed on would be a surprise for whenever fullscreen ends.
    expect(cameraCueForMode('normal', 'max')).toBeNull();
    expect(cameraCueForMode('mini', 'max')).toBeNull();
  });

  it('costs nothing when the mode did not actually change', () => {
    // A re-render or a restored layout can report the mode it already had.
    for (const m of ['normal', 'mini', 'max'] as const) {
      expect(cameraCueForMode(m, m), m).toBeNull();
    }
  });

  it('reads a window it has never seen as normal-to-that-mode', () => {
    // First sight: a widget restored already rolled up must not fly the camera
    // on the frame it appears, and one that opens normally must not either.
    expect(cameraCueForMode(undefined, 'normal')).toBeNull();
    expect(cameraCueForMode(undefined, 'max')).toBeNull();
    expect(cameraCueForMode(undefined, 'mini')).toBe('overview');
  });
});

describe('cameraCueForVisibility', () => {
  const none = { opened: [], closed: [] };
  /** A window covering `share` of the viewport at zoom 1. */
  const covering = (share: number) => ({
    x: 0, y: 0,
    w: VIEW.w * Math.sqrt(share),
    h: VIEW.h * Math.sqrt(share),
  });

  it('flies to a window opened while the board is a map', () => {
    // It already lands in view, but at its WORLD size: 340px at 22% zoom is a
    // 75px stamp. The trip is what makes it readable.
    expect(cameraCueForVisibility({ opened: ['notes'], closed: [] }, VIEW, 0.22))
      .toEqual({ kind: 'focus', id: 'notes' });
  });

  it('leaves the view alone when the board is already close enough to read', () => {
    // Motion nobody asked for is the failure this whole family has to avoid.
    expect(cameraCueForVisibility({ opened: ['notes'], closed: [] }, VIEW, 1)).toBeNull();
    expect(cameraCueForVisibility({ opened: ['notes'], closed: [] }, VIEW, 0.9)).toBeNull();
  });

  it('hands the board back when what you close was what you were looking at', () => {
    expect(cameraCueForVisibility({ opened: [], closed: [covering(CLOSE_OVERVIEW_SHARE + 0.1)] }, VIEW, 1))
      .toEqual({ kind: 'overview' });
  });

  it('stays put when you close something you merely had beside you', () => {
    // The view is still about the rest of the board; pulling out would change a
    // zoom the user chose, for a window that was not the subject.
    expect(cameraCueForVisibility({ opened: [], closed: [covering(0.05)] }, VIEW, 1)).toBeNull();
  });

  it('measures the closed window on SCREEN, not in the world', () => {
    // The same world rect is most of the view up close and a speck from far.
    const rect = covering(0.6);
    expect(cameraCueForVisibility({ opened: [], closed: [rect] }, VIEW, 1)).toEqual({ kind: 'overview' });
    expect(cameraCueForVisibility({ opened: [], closed: [rect] }, VIEW, 0.2)).toBeNull();
  });

  it('says nothing when a whole board changes at once', () => {
    // A restored layout, a preset, a reset: a rearrangement, never one
    // intention — and no single window to travel to.
    expect(cameraCueForVisibility({ opened: ['a', 'b'], closed: [] }, VIEW, 0.2)).toBeNull();
    expect(cameraCueForVisibility({ opened: [], closed: [covering(0.9), covering(0.9)] }, VIEW, 1)).toBeNull();
    expect(cameraCueForVisibility({ opened: ['a'], closed: [covering(0.9)] }, VIEW, 0.2)).toBeNull();
  });

  it('says nothing when nothing changed', () => {
    expect(cameraCueForVisibility(none, VIEW, 0.2)).toBeNull();
  });

  it('is safe with no measured viewport or a nonsense zoom', () => {
    expect(cameraCueForVisibility({ opened: [], closed: [covering(0.9)] }, { w: 0, h: 0 }, 1)).toBeNull();
    for (const z of [0, -1, Number.NaN]) {
      expect(cameraCueForVisibility({ opened: ['notes'], closed: [] }, VIEW, z), String(z)).toBeNull();
    }
  });
});


/**
 * widgetAttention — "is this the window the view is about", answered from the
 * store rather than from the DOM (see the module's own note on why measuring
 * the node during a camera trip answers for the view being left).
 */
describe('widgetAttention', () => {
  /** A canvas element of a known size, so the viewport is measurable. */
  function mountCanvas(w = 1000, h = 800) {
    const el = document.createElement('div');
    Object.defineProperty(el, 'clientWidth', { value: w, configurable: true });
    Object.defineProperty(el, 'clientHeight', { value: h, configurable: true });
    document.body.appendChild(el);
    attachCanvasElement(el);
    return el;
  }

  beforeEach(() => {
    setCanvasNeutralized(false);
    setCanvasPan(0, 0);
    setCanvasZoom(1);
    setWidgetWorldRects([]);
  });

  afterEach(() => {
    attachCanvasElement(null);
    document.body.innerHTML = '';
    setCanvasNeutralized(false);
    setCanvasPan(0, 0);
    setCanvasZoom(1);
  });

  it('does not guess about a window nobody registered', () => {
    mountCanvas();
    expect(widgetAttention('ghost')).toBe('unknown');
  });

  it('does not guess before the canvas has been measured', () => {
    setWidgetWorldRects([{ id: 'notes', x: 400, y: 300, w: 200, h: 200 }]);
    expect(widgetAttention('notes')).toBe('unknown');
  });

  it('reads a window sitting in the middle of the screen', () => {
    mountCanvas();
    setWidgetWorldRects([{ id: 'notes', x: 400, y: 300, w: 200, h: 200 }]);
    expect(widgetAttention('notes')).toBe('attended');
  });

  it('reads a window pushed off to the side', () => {
    mountCanvas();
    setWidgetWorldRects([{ id: 'wallet', x: 800, y: 20, w: 150, h: 120 }]);
    expect(widgetAttention('wallet')).toBe('aside');
  });

  it('follows the PAN: the same window, panned into the middle, is attended', () => {
    mountCanvas();
    setWidgetWorldRects([{ id: 'wallet', x: 2000, y: 300, w: 200, h: 200 }]);
    expect(widgetAttention('wallet')).toBe('aside');
    setCanvasPan(-1600, 0);
    expect(widgetAttention('wallet')).toBe('attended');
  });

  it('follows the ZOOM: the same window shrinks out of the middle as the board pulls away', () => {
    mountCanvas();
    setWidgetWorldRects([{ id: 'studio', x: 400, y: 300, w: 200, h: 200 }]);
    expect(widgetAttention('studio')).toBe('attended');
    // screen = world * zoom + pan: at 20% it sits in the top-left corner,
    // nowhere near the middle of the screen.
    setCanvasZoom(0.2);
    expect(widgetAttention('studio')).toBe('aside');
  });

  it('while one window is fullscreen, it is the only one attended', () => {
    mountCanvas();
    setWidgetWorldRects([
      { id: 'gallery', x: 400, y: 300, w: 200, h: 200 },
      { id: 'notes', x: 420, y: 320, w: 200, h: 200 },
    ]);
    setCanvasNeutralized(true, 'gallery');
    expect(widgetAttention('gallery')).toBe('attended');
    // The others are BEHIND it: calling them aside leaves them exactly as the
    // user left them instead of waking a board nobody can see.
    expect(widgetAttention('notes')).toBe('aside');
  });
});

describe('nudging the camera from something that is not a pointer', () => {
  it('carries the delta, and says when the gesture is over', () => {
    const seen: CanvasNudge[] = [];
    const onNudge = (e: Event) => seen.push((e as CustomEvent).detail as CanvasNudge);
    window.addEventListener(CANVAS_NUDGE_EVENT, onNudge);
    try {
      nudgeCanvasBy(12, -4);
      endCanvasNudge();
    } finally {
      window.removeEventListener(CANVAS_NUDGE_EVENT, onNudge);
    }
    expect(seen).toEqual([{ phase: 'move', dx: 12, dy: -4 }, { phase: 'end' }]);
  });

  it('drops a non-finite delta instead of forwarding it', () => {
    // A motion value set to NaN never recovers, and every widget position is
    // computed from it: one bad frame out of a tracker would leave the whole
    // board at NaN until restart.
    const seen: CanvasNudge[] = [];
    const onNudge = (e: Event) => seen.push((e as CustomEvent).detail as CanvasNudge);
    window.addEventListener(CANVAS_NUDGE_EVENT, onNudge);
    try {
      nudgeCanvasBy(NaN, 0);
      nudgeCanvasBy(0, Infinity);
      nudgeCanvasBy(3, 3);
    } finally {
      window.removeEventListener(CANVAS_NUDGE_EVENT, onNudge);
    }
    expect(seen).toEqual([{ phase: 'move', dx: 3, dy: 3 }]);
  });
});

describe('nudging the zoom from something that is not a wheel', () => {
  it('carries the factor', () => {
    const seen: number[] = [];
    const onZoom = (e: Event) => seen.push((e as CustomEvent<number>).detail);
    window.addEventListener(CANVAS_ZOOM_NUDGE_EVENT, onZoom);
    try {
      nudgeCanvasZoomBy(1.05);
    } finally {
      window.removeEventListener(CANVAS_ZOOM_NUDGE_EVENT, onZoom);
    }
    expect(seen).toEqual([1.05]);
  });

  it('drops a non-finite or non-positive factor instead of forwarding it', () => {
    const seen: number[] = [];
    const onZoom = (e: Event) => seen.push((e as CustomEvent<number>).detail);
    window.addEventListener(CANVAS_ZOOM_NUDGE_EVENT, onZoom);
    try {
      nudgeCanvasZoomBy(NaN);
      nudgeCanvasZoomBy(0);
      nudgeCanvasZoomBy(-1);
      nudgeCanvasZoomBy(2);
    } finally {
      window.removeEventListener(CANVAS_ZOOM_NUDGE_EVENT, onZoom);
    }
    expect(seen).toEqual([2]);
  });
});

describe('requesting a recenter from something that is not Ctrl+0', () => {
  it('fires the event', () => {
    let count = 0;
    const onRecenter = () => { count++; };
    window.addEventListener(CANVAS_RECENTER_EVENT, onRecenter);
    try {
      requestCanvasRecenter();
    } finally {
      window.removeEventListener(CANVAS_RECENTER_EVENT, onRecenter);
    }
    expect(count).toBe(1);
  });

  it('reports whether the canvas actually framed something', () => {
    expect(requestCanvasRecenter()).toBe(false);  // no canvas listening
    const onRecenter = (e: Event) => { (e as CustomEvent<{ handled: boolean }>).detail.handled = true; };
    window.addEventListener(CANVAS_RECENTER_EVENT, onRecenter);
    try {
      expect(requestCanvasRecenter()).toBe(true);
    } finally {
      window.removeEventListener(CANVAS_RECENTER_EVENT, onRecenter);
    }
  });
});

describe('requesting a desktop step from something that is not the keyboard', () => {
  it('carries the direction', () => {
    const seen: number[] = [];
    const onStep = (e: Event) => seen.push((e as CustomEvent<{ dir: number }>).detail.dir);
    window.addEventListener(CANVAS_DESKTOP_STEP_EVENT, onStep);
    try {
      requestCanvasDesktopStep(1);
      requestCanvasDesktopStep(-1);
    } finally {
      window.removeEventListener(CANVAS_DESKTOP_STEP_EVENT, onStep);
    }
    expect(seen).toEqual([1, -1]);
  });

  it('reports whether the canvas actually stepped', () => {
    expect(requestCanvasDesktopStep(1)).toBe(false);  // no canvas listening
    const onStep = (e: Event) => { (e as CustomEvent<{ handled: boolean }>).detail.handled = true; };
    window.addEventListener(CANVAS_DESKTOP_STEP_EVENT, onStep);
    try {
      expect(requestCanvasDesktopStep(1)).toBe(true);
    } finally {
      window.removeEventListener(CANVAS_DESKTOP_STEP_EVENT, onStep);
    }
  });
});

describe('requesting a dock launch from something that is not a click', () => {
  it('carries the dock item id', () => {
    const seen: string[] = [];
    const onLaunch = (e: Event) => seen.push((e as CustomEvent<string>).detail);
    window.addEventListener(CANVAS_LAUNCH_EVENT, onLaunch);
    try {
      requestCanvasLaunch('notes');
    } finally {
      window.removeEventListener(CANVAS_LAUNCH_EVENT, onLaunch);
    }
    expect(seen).toEqual(['notes']);
  });

  it('drops an empty id instead of forwarding it', () => {
    const seen: string[] = [];
    const onLaunch = (e: Event) => seen.push((e as CustomEvent<string>).detail);
    window.addEventListener(CANVAS_LAUNCH_EVENT, onLaunch);
    try {
      requestCanvasLaunch('');
    } finally {
      window.removeEventListener(CANVAS_LAUNCH_EVENT, onLaunch);
    }
    expect(seen).toEqual([]);
  });
});

/**
 * Whether the camera the store answers with is the one the person sees. Three
 * moments say no and all three look like "there is a pan and a zoom": before
 * the boot restored the view, behind a maximized window, before the canvas is
 * measured. Anything placed against the camera asks this first.
 */
describe('planeLookable', () => {
  const el = { clientWidth: 1200, clientHeight: 800 } as unknown as HTMLElement;

  beforeEach(() => {
    resetPlaneLookableForTests();
    setCanvasNeutralized(false);
    attachCanvasElement(null);
  });
  afterEach(() => {
    resetPlaneLookableForTests();
    setCanvasNeutralized(false);
    attachCanvasElement(null);
  });

  it('is false until the boot settled, then true on a measured, unmaximized canvas', () => {
    attachCanvasElement(el);
    expect(isCanvasBootSettled()).toBe(false);
    expect(planeLookable()).toBe(false);
    markCanvasBootSettled();
    expect(planeLookable()).toBe(true);
  });

  it('is false behind a maximized window and false on an unmeasured canvas', () => {
    markCanvasBootSettled();
    expect(planeLookable()).toBe(false);
    attachCanvasElement(el);
    expect(planeLookable()).toBe(true);
    setCanvasNeutralized(true, 'chat');
    expect(isCanvasNeutralized()).toBe(true);
    expect(planeLookable()).toBe(false);
    setCanvasNeutralized(false);
    expect(planeLookable()).toBe(true);
  });

  it('tells a subscriber when the answer may have changed, and stops after unsubscribe', () => {
    const cb = vi.fn();
    const off = subscribePlaneLookable(cb);
    markCanvasBootSettled();
    expect(cb).toHaveBeenCalledTimes(1);
    // Settling twice is one event: the flag is a one-shot.
    markCanvasBootSettled();
    expect(cb).toHaveBeenCalledTimes(1);
    setCanvasNeutralized(true, 'chat');
    setCanvasNeutralized(true, 'chat');
    expect(cb).toHaveBeenCalledTimes(2);
    setCanvasNeutralized(false);
    expect(cb).toHaveBeenCalledTimes(3);
    attachCanvasElement(el);
    expect(cb).toHaveBeenCalledTimes(4);
    off();
    setCanvasNeutralized(true, 'chat');
    expect(cb).toHaveBeenCalledTimes(4);
  });
});
