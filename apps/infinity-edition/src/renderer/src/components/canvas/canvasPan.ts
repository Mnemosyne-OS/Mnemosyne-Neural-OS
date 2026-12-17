// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * canvasPan — module-level pan state for the unlocked (endless) canvas.
 *
 * Same idiom as canvasZOrder: the canvas controller owns the live value, but
 * code that PLACES widgets — toggle/open in SpatialCanvas, every reveal in
 * useCanvasOpenEvents — needs to know where the user is currently looking, or
 * a widget opened while panned 3000px away would appear at world coordinates
 * nobody is watching and read as "nothing happened". A module singleton keeps
 * those placement sites out of the canvas's render loop.
 *
 * Screen and world relate as: screen = world * zoom + pan.
 */
import { LOD_FAR_ENTER, LOD_FAR_EXIT, centreBandHit, type WidgetAttention } from '../../lib/canvasLod';

export interface CanvasPan {
  x: number;
  y: number;
}

let pan: CanvasPan = { x: 0, y: 0 };
let zoom = 1;

/** While a widget is MAXIMIZED the world plane renders with pan/zoom
 *  neutralized (its inset:0 must fill the real viewport) — placement math
 *  must see that same reality, or a widget opened over the maximized one
 *  lands at coordinates of a view nobody is looking at and reads as
 *  « ça n'apparaît pas » (field 2026-08-24: the viewer from the fullscreen
 *  gallery). The stored values survive untouched for when max mode ends. */
let neutralized = false;
/** Which window is fullscreen, when one is — see {@link widgetAttention}. */
let fullscreenWidgetId: string | null = null;

export function setCanvasNeutralized(v: boolean, widgetId: string | null = null): void {
  const was = neutralized;
  neutralized = v;
  fullscreenWidgetId = v ? widgetId : null;
  if (was !== v) {
    notifyLookableChanged();
    // Entering or leaving fullscreen changes the zoom and pan every reader gets
    // (getCanvasZoom answers 1 while neutralized): that IS a view change, and a
    // window deciding its distance layout has to hear it, not wait for a wheel.
    notifyViewChanged();
  }
}

/** True while a window is fullscreen and the plane is not what is on screen. */
export function isCanvasNeutralized(): boolean {
  return neutralized;
}

/**
 * The board covered by a full-screen surface of the shell (the onboarding
 * walked again, lib/onboardingTour): the plane stays mounted under it, its
 * camera untouched, but nobody sees it, so what animates it sleeps. Apart
 * from `neutralized`, which also changes what zoom and pan answer.
 */
let covered = false;

export function setBoardCovered(v: boolean): void {
  if (covered === v) return;
  covered = v;
  notifyLookableChanged();
}

/** Whether the plane is what is on screen: no window fullscreen, nothing covering the board. */
export function isPlaneOnScreen(): boolean {
  return !neutralized && !covered;
}

/** Which window is fullscreen right now, or null. Lets a fullscreen surface
 *  that owns its own camera (the neural map) take the gesture channel's moves
 *  while the plane is neutralised (doc 106 §29.5). */
export function getFullscreenWidgetId(): string | null {
  return neutralized ? fullscreenWidgetId : null;
}

/**
 * Whether the camera the store answers with is the one the person sees.
 *
 * It is not, at three moments that all look like "the store has a pan and a
 * zoom": before the layout file has restored the boot camera (the store still
 * holds its defaults), while a window is maximized (the store answers `0 / 1`
 * on purpose, see above), and before the canvas element is measured. Anything
 * that PLACES something against the camera — an agent card arriving, a tidy —
 * asks this first, and waits for {@link subscribePlaneLookable} otherwise: a
 * spot computed against a camera nobody looks at is a card that lands
 * "somewhere" (field 2026-09-17, « mes tuiles partent en bas »).
 */
export function planeLookable(): boolean {
  if (neutralized || covered || !bootSettled) return false;
  const view = getCanvasViewport();
  return view.w > 0 && view.h > 0;
}

/**
 * The boot has restored whatever camera it was going to restore: the layout
 * file was read (or found missing) and the boot frame, if any, was committed.
 * Set ONCE by SpatialCanvas from the layout loader's completion callback, on
 * every branch of it — a boot that never settles would hold every deferred
 * placement forever, which is the failure this exists to end.
 */
let bootSettled = false;

export function markCanvasBootSettled(): void {
  if (bootSettled) return;
  bootSettled = true;
  notifyLookableChanged();
}

export function isCanvasBootSettled(): boolean {
  return bootSettled;
}

const lookableListeners = new Set<() => void>();

function notifyLookableChanged(): void {
  for (const l of Array.from(lookableListeners)) l();
}

/**
 * Be told when {@link planeLookable} MAY have changed: the boot settling, a
 * window leaving or entering fullscreen, the canvas element attaching, and
 * every committed view change (a camera that moved is a new answer to
 * "where is the top-right corner"). The callback re-asks; this never says
 * which of the four fired. Returns the unsubscribe.
 */
export function subscribePlaneLookable(cb: () => void): () => void {
  lookableListeners.add(cb);
  return () => { lookableListeners.delete(cb); };
}

/** Tests only: the boot flag and the listeners are module state. */
export function resetPlaneLookableForTests(): void {
  bootSettled = false;
  covered = false;
  lookableListeners.clear();
}

/** The canvas element, registered by SpatialCanvas so placement code can read
 *  the real viewport size without holding a ref to the controller. */
let canvasEl: HTMLElement | null = null;

export function setCanvasPan(x: number, y: number): void {
  if (pan.x === x && pan.y === y) return;
  pan = { x, y };
  notifyViewChanged();
}

export function getCanvasPan(): CanvasPan {
  return neutralized ? { x: 0, y: 0 } : pan;
}

/** Fired when the committed zoom changes — widgets cap themselves to what the
 *  viewport can actually show, and that ceiling is in WORLD units. */
export const CANVAS_ZOOM_EVENT = 'mnemo:canvas-zoom';

let zoomNotifyFrame: number | null = null;

export function setCanvasZoom(z: number): void {
  if (zoom === z) return;
  zoom = z;
  notifyViewChanged();
  // A wheel zoom commits on EVERY tick, and each listener is a widget shell
  // recomputing its cap: coalesce to one notification per frame, so a long
  // scroll costs one re-render per painted frame rather than one per event.
  if (zoomNotifyFrame !== null) return;
  zoomNotifyFrame = requestAnimationFrame(() => {
    zoomNotifyFrame = null;
    window.dispatchEvent(new Event(CANVAS_ZOOM_EVENT));
  });
}

/**
 * Fired when the view has MOVED — pan or zoom, one dispatch per painted frame.
 *
 * Separate from CANVAS_ZOOM_EVENT, which says "the scale changed" and is what a
 * widget listens to to recompute a size. This one says "what is on screen, and
 * where, has changed", which is a different question and has a different
 * answer: a camera trip that only pans never changes the zoom at all.
 *
 * 🪤 It is NOT fired during a pan drag. The drag writes motion values and never
 * commits until the pointer goes up — the day this fires per pointermove is the
 * day every open window re-renders on every mouse move.
 */
export const CANVAS_VIEW_EVENT = 'mnemo:canvas-view';

let viewNotifyFrame: number | null = null;

function notifyViewChanged(): void {
  if (viewNotifyFrame !== null) return;
  viewNotifyFrame = requestAnimationFrame(() => {
    viewNotifyFrame = null;
    window.dispatchEvent(new Event(CANVAS_VIEW_EVENT));
    // Same beat, same throttle: a deferred placement re-asks once per painted
    // frame at most, never once per wheel tick.
    notifyLookableChanged();
  });
}

// ── Where each window sits, in WORLD units ──────────────────────────────────
/**
 * Published by SpatialCanvas whenever the layout changes, so that anything
 * asking "is this window the one being looked at" can answer from the STORE
 * rather than from the DOM.
 *
 * 🚨 Measuring the node would be wrong exactly when it matters: a camera trip
 * commits its DESTINATION to this store the moment it starts, while the plane
 * is still animating towards it. `getBoundingClientRect` during that flight
 * reports where the window was BEFORE the trip, so the decision would be taken
 * against the view the user is leaving.
 */
const widgetWorldRects = new Map<string, WorldRect>();

export function setWidgetWorldRects(rects: Array<WorldRect & { id: string }>): void {
  const same = rects.length === widgetWorldRects.size && rects.every(r => {
    const had = widgetWorldRects.get(r.id);
    return !!had && had.x === r.x && had.y === r.y && had.w === r.w && had.h === r.h;
  });
  if (same) return;
  widgetWorldRects.clear();
  for (const r of rects) widgetWorldRects.set(r.id, { x: r.x, y: r.y, w: r.w, h: r.h });
  // A window dragged into the middle of the screen is now the one being looked
  // at, and nothing about the camera moved: without this, the distance rule
  // only heard about it at the next wheel tick. Only on a real geometry change
  // (a click that raises a window rewrites the list with the same rects).
  notifyViewChanged();
}

/**
 * Fired when the human grabs a window by its chrome (title bar, its reach, a
 * rolled-up view). Detail: `{ id }`.
 *
 * Field 2026-10-10 (Tony): launching an app from the Hub's launcher flies the
 * camera to that app, so the Hub is no longer in the middle of the screen and
 * keeps its distance layout however far you zoom back in — the rule asked for
 * on 2026-08-29. Pressing its title bar is the gesture that says « this one »,
 * and it is the gesture someone makes to move a window that will not wake.
 * Only the chrome: a press on the launcher's icons is a launch, and swapping
 * the content under that press would swallow the click it was aimed at.
 */
export const WIDGET_CHROME_PRESS_EVENT = 'mnemo:widget-chrome-press';

export function notifyWidgetChromePress(id: string): void {
  window.dispatchEvent(new CustomEvent(WIDGET_CHROME_PRESS_EVENT, { detail: { id } }));
}

/**
 * Whether a window is the one the current view is about.
 *
 * `unknown` when nobody registered its place — the caller must not hold a
 * window in its distant layout because we could not say where it is.
 */
export function widgetAttention(id: string): WidgetAttention {
  const rect = widgetWorldRects.get(id);
  if (!rect) return 'unknown';
  const view = getCanvasViewport();
  if (view.w <= 0 || view.h <= 0) return 'unknown';
  if (neutralized) {
    // A window is fullscreen: it IS the viewport, and every other one is behind
    // it. Calling those `aside` leaves them exactly as the user left them,
    // instead of waking a board nobody can see.
    return id === fullscreenWidgetId ? 'attended' : 'aside';
  }
  // screen = world * zoom + pan, the canvas' own relation.
  const screen = {
    x: rect.x * zoom + pan.x,
    y: rect.y * zoom + pan.y,
    w: rect.w * zoom,
    h: rect.h * zoom,
  };
  return centreBandHit(screen, view) ? 'attended' : 'aside';
}

/** Current canvas zoom — 1 on the locked canvas, [ZOOM_MIN..ZOOM_MAX] unlocked. */
export function getCanvasZoom(): number {
  return neutralized ? 1 : zoom;
}

/**
 * The floor is deliberately far out: the plane is endless, and a user who has
 * spread widgets and stickers over a few thousand world pixels could not see
 * them all at 35% — "zoom out" stopped before the content did. 10% frames a
 * ~12 000px spread on a 1280px screen.
 */
export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 2;

/** A world-space rectangle — what fitView reasons about. */
export interface WorldRect { x: number; y: number; w: number; h: number }

/** The plane's fixed margins when laying windows out in a grid: the nav rail
 *  on the left, a hairline of air everywhere else, and the gap between cells. */
const GRID_NAV_W = 68;
const GRID_EDGE = 16;
export const GRID_GAP = 16;

export interface GridLayout {
  cols: number;
  /** World-unit cell size, clamped to what a window can be. */
  cellW: number;
  cellH: number;
  /** World-unit origin of cell (0, 0). */
  startX: number;
  startY: number;
}

/**
 * Where "organize in a grid" puts `n` windows, around ONE view.
 *
 * Both legs of the screen→world relation — the origin `(margin - pan) / zoom`
 * and the available area `screen / zoom` — are computed from the SAME `view`
 * argument. The canvas used to take the pan from its committed ref and the
 * zoom from the in-flight motion value, so organizing during a camera flight
 * mixed two instants and laid the grid beside where the camera was going
 * (sweep G14). One argument, one instant, by construction.
 *
 * Returns null for an empty plane — there is nothing to lay out.
 */
export function gridLayout(
  n: number,
  view: { x: number; y: number; zoom: number },
  screen: { w: number; h: number },
): GridLayout | null {
  if (n <= 0) return null;
  const cols = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  const z = view.zoom;
  const startX = (GRID_NAV_W - view.x) / z;
  const startY = (GRID_EDGE - view.y) / z;
  const availW = (screen.w - GRID_NAV_W - GRID_EDGE) / z;
  const availH = (screen.h - GRID_EDGE - GRID_EDGE) / z;
  const colWidth = Math.floor((availW - (cols - 1) * GRID_GAP) / cols);
  const rowHeight = Math.floor((availH - (rows - 1) * GRID_GAP) / rows);
  // Clamp dimensions to safe defaults
  const cellW = Math.max(320, Math.min(800, colWidth));
  const cellH = Math.max(300, Math.min(750, rowHeight));
  return { cols, cellW, cellH, startX, startY };
}

/**
 * Where the double-click gesture lands when it zooms IN. 80% is close enough to
 * read a widget and still wide enough to keep its neighbours in frame — the
 * point of the gesture is to travel to a NEIGHBOURHOOD, not to one widget.
 */
export const ZOOM_DOUBLE_CLICK = 0.8;

/**
 * The zoom is compared against the threshold with this much slack. The gesture
 * settles on EXACTLY ZOOM_DOUBLE_CLICK, so a value that came back as
 * 0.7999999996 would zoom in a second time instead of inverting — the toggle
 * would look broken every other press.
 */
const ZOOM_THRESHOLD_SLACK = 0.005;

/** Two presses this close in time and space are one double-click. */
export const DOUBLE_CLICK_MS = 400;
const DOUBLE_CLICK_SLOP_PX = 6;

/** A press on the plane, as the double-click detector remembers it. */
export interface CanvasClick { t: number; x: number; y: number }

/**
 * Whether `next` closes a double-click opened by `prev`.
 *
 * Detected from the pointer stream the canvas already owns rather than from a
 * `dblclick` listener: the pan handler calls preventDefault() on pointerdown,
 * and whether the compatibility click/dblclick pair survives that is a browser
 * detail the gesture should not be betting on. The distance test is what tells
 * a gesture from a fast double PAN — two drags in a row must not teleport the
 * view.
 */
export function isDoubleClick(prev: CanvasClick, next: CanvasClick): boolean {
  return next.t - prev.t <= DOUBLE_CLICK_MS
    && Math.hypot(next.x - prev.x, next.y - prev.y) <= DOUBLE_CLICK_SLOP_PX;
}

/**
 * The plane's memory of the last press — module state, not a canvas ref,
 * because the double-click is no longer detected in one place.
 *
 * A press that lands on a STICKER can be the second half of a double-click
 * aimed at the plane (the ornaments hand their presses over — see
 * forwardPlanePress), and the ornament has to know that BEFORE it decides
 * whether the press is its own drag: a sticker selected by the first click
 * would otherwise swallow the second one and the travel gesture would work
 * everywhere except over the things you actually want to travel to.
 */
let lastPlanePress: CanvasClick | null = null;

/**
 * Whether a press at (x, y) would close a double-click, WITHOUT recording it.
 * The ornaments peek; only the plane's own handler remembers.
 */
export function wouldClosePlaneDouble(x: number, y: number, t = performance.now()): boolean {
  return lastPlanePress !== null && isDoubleClick(lastPlanePress, { t, x, y });
}

/** Record a press on the plane; returns true when it closed a double-click. */
export function notePlanePress(x: number, y: number, t = performance.now()): boolean {
  const press = { t, x, y };
  const closed = lastPlanePress !== null && isDoubleClick(lastPlanePress, press);
  // A third press opens a new pair rather than extending the old one.
  lastPlanePress = closed ? null : press;
  return closed;
}

/** Forget the last press — tests, and any gesture that is not a plane press. */
export function resetPlanePress(): void {
  lastPlanePress = null;
}

/**
 * The shape of a press the plane can act on. Deliberately structural, so both
 * a React synthetic event and a native PointerEvent satisfy it — the same
 * handler serves the pan surface, the ornaments and the canvas-wide
 * middle-button claim.
 */
export interface PlanePress {
  button: number;
  clientX: number;
  clientY: number;
  pointerId: number;
  preventDefault: () => void;
}

/**
 * The canvas' own press handler, published so that things sitting ON the plane
 * can hand a press back to it.
 *
 * A sticker is scenery: once a board carries a dozen of them, a press that
 * always belonged to whatever pixel it landed on left almost no plane to grab,
 * and the board stopped panning (field 2026-08-28). The rule is now
 * « the item keeps the press only while it is the one being worked on »
 * (selected, and not frozen); every other press is the plane's — pan, travel,
 * zoom. Registered by SpatialCanvas while the canvas is unlocked; null on the
 * locked canvas, where there is no plane to pan and the item keeps its press.
 */
let planePressHandler: ((p: PlanePress) => void) | null = null;

export function setPlanePressHandler(fn: ((p: PlanePress) => void) | null): void {
  planePressHandler = fn;
}

/** Hand a press to the plane. False = nobody took it (locked canvas). */
export function forwardPlanePress(p: PlanePress): boolean {
  if (!planePressHandler) return false;
  planePressHandler(p);
  return true;
}

/**
 * The double-click navigation gesture on the empty plane, as a pure decision.
 *
 * Far out, the board is a map: you can see where things are but not what they
 * say. The gesture is the trip in — it brings the neighbourhood you pointed at
 * to the middle of the screen at a readable zoom, so the wheel only has the
 * last few percent to cover. Pressed again from up close it inverts and hands
 * the map back, which is what makes it a way to travel BETWEEN two clusters
 * rather than a zoom button.
 *
 * @param point - The press, in screen coordinates relative to the canvas box
 * @param view - Canvas viewport size in px
 * @param panValue - Current pan
 * @param zoomValue - Current zoom
 * @returns The view to animate to, `overview` when the caller should frame
 *          everything instead, or null when there is no measured viewport to
 *          reason about (boot, tests) — the caller then does nothing.
 */
export function planDoubleClickZoom(
  point: { x: number; y: number },
  view: { w: number; h: number },
  panValue: CanvasPan,
  zoomValue: number,
): { kind: 'in'; x: number; y: number; zoom: number } | { kind: 'overview' } | null {
  if (!view.w || !view.h) return null;
  if (!Number.isFinite(zoomValue) || zoomValue <= 0) return null;
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  if (zoomValue >= ZOOM_DOUBLE_CLICK - ZOOM_THRESHOLD_SLACK) return { kind: 'overview' };

  // The world point under the cursor, brought to the centre of the viewport at
  // the new zoom: screen = world * zoom + pan, solved for pan.
  const wx = (point.x - panValue.x) / zoomValue;
  const wy = (point.y - panValue.y) / zoomValue;
  return {
    kind: 'in',
    x: view.w / 2 - wx * ZOOM_DOUBLE_CLICK,
    y: view.h / 2 - wy * ZOOM_DOUBLE_CLICK,
    zoom: ZOOM_DOUBLE_CLICK,
  };
}

/**
 * The view that frames every rect at once: the zoom that fits the bounding box
 * inside the viewport (minus a margin), and the pan that centres it.
 *
 * Never magnifies — the cap is 1:1, so framing three stickers does not blow
 * them up to 200% — and never goes below ZOOM_MIN, in which case the result
 * still centres the content: a partial view of the middle beats a correct
 * number nobody can read. Returns null when there is nothing to frame; the
 * caller decides what that means (the canvas recentres).
 */
export function fitView(
  rects: WorldRect[],
  viewW: number,
  viewH: number,
  pad = 48,
): { x: number; y: number; zoom: number } | null {
  if (rects.length === 0 || !viewW || !viewH) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const r of rects) {
    if (!Number.isFinite(r.x) || !Number.isFinite(r.y) || !Number.isFinite(r.w) || !Number.isFinite(r.h)) continue;
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.w);
    maxY = Math.max(maxY, r.y + r.h);
  }
  if (!Number.isFinite(minX)) return null;

  const contentW = Math.max(1, maxX - minX);
  const contentH = Math.max(1, maxY - minY);
  const usableW = Math.max(1, viewW - pad * 2);
  const usableH = Math.max(1, viewH - pad * 2);
  const zoom = Math.max(ZOOM_MIN, Math.min(1, Math.min(usableW / contentW, usableH / contentH)));
  return {
    x: viewW / 2 - (minX + contentW / 2) * zoom,
    y: viewH / 2 - (minY + contentH / 2) * zoom,
    zoom,
  };
}

/**
 * The zoom a trip to ONE window lands at, at the least: just past the way back
 * from the far view (LOD_FAR_EXIT), so the window wakes when it arrives.
 */
export const FOCUS_WAKE_ZOOM = LOD_FAR_EXIT + 0.02;

/**
 * A trip to one window that would land too far away to wake it, raised to
 * FOCUS_WAKE_ZOOM and centred on that window.
 *
 * A trip to a window exists to show its content up close (a press in its far
 * view, an alert dragged towards the Agenda). A tall window fitted whole
 * inside the screen can land between LOD_FAR_ENTER and LOD_FAR_EXIT, where it
 * keeps its far layout: the trip happens and nothing changes. Field 2026-11-10:
 * an alert dragged towards the Agenda left it on its dial, which has no day to
 * drop on. A window that overflows the screen a little is readable; one stuck
 * on its far layout is not.
 */
export function wakeFocusFit(
  fit: { x: number; y: number; zoom: number },
  rect: WorldRect,
  viewW: number,
  viewH: number,
): { x: number; y: number; zoom: number } {
  if (!(fit.zoom < FOCUS_WAKE_ZOOM)) return fit;
  const zoom = FOCUS_WAKE_ZOOM;
  return {
    x: viewW / 2 - (rect.x + rect.w / 2) * zoom,
    y: viewH / 2 - (rect.y + rect.h / 2) * zoom,
    zoom,
  };
}

/** The part of a window's state the boot frame reads: where it is, and whether it is on the board. */
export interface FramedWindow { visible: boolean; x: number; y: number; w: number; h: number }

/**
 * The view that frames every VISIBLE window, from state rather than the DOM.
 *
 * fitAll measures the DOM on purpose (a rotated sticker, a height still in a
 * motion value). At boot there is no DOM to measure: the restored windows mount
 * in a cascade, one every CASCADE_STEP_MS, and a window whose chunk is still
 * loading is a Suspense fallback without a data-widget-id. The layout file is
 * the only thing that knows the whole board at that moment, so the boot frame
 * reads it — windows only, decor excluded. Same fit rule as fitView: never
 * magnifies, never below the zoom floor, null on an empty board.
 */
export function frameWindows(
  windows: readonly FramedWindow[],
  viewW: number,
  viewH: number,
): { x: number; y: number; zoom: number } | null {
  const rects: WorldRect[] = windows
    .filter(w => w.visible)
    .map(w => ({ x: w.x, y: w.y, w: w.w, h: w.h }));
  return fitView(rects, viewW, viewH);
}

/**
 * A DOM rect, read against the canvas box, expressed in WORLD units.
 *
 * `screen = world * zoom + pan`, solved the other way. Measured rather than
 * modelled on purpose: a rotated sticker's real footprint is not its w/h, and a
 * widget's height is a motion value the layout may not have committed yet.
 *
 * @param r - getBoundingClientRect() of the node
 * @param origin - getBoundingClientRect() of the canvas viewport (its left/top)
 */
export function screenRectToWorld(
  r: { left: number; top: number; width: number; height: number },
  origin: { left: number; top: number },
  panValue: CanvasPan,
  zoomValue: number,
): WorldRect | null {
  // A zero-sized node is not laid out (hidden, an image still loading): it has
  // no place in a bounding box, and dividing by a zoom of 0 has none either.
  if (!r.width || !r.height) return null;
  if (!Number.isFinite(zoomValue) || zoomValue <= 0) return null;
  return {
    x: (r.left - origin.left - panValue.x) / zoomValue,
    y: (r.top - origin.top - panValue.y) / zoomValue,
    w: r.width / zoomValue,
    h: r.height / zoomValue,
  };
}

/** A widget's window mode, as the shell reports it to the canvas. */
export type WidgetMode = 'normal' | 'mini' | 'max';

/**
 * What the camera should do when a widget changes mode.
 *
 * Rolling a window up is a way of saying "not this, show me the board", and
 * unfolding one is the opposite: "this, and nothing else". So the two gestures
 * carry the view with them instead of leaving the user to zoom by hand each
 * time (field request 2026-08-28).
 *
 * It reacts to the TRANSITION, never to the state, and that distinction is the
 * whole function: `normal` is also where you land when you leave FULLSCREEN,
 * and flying the view to a widget that just gave the screen back would move a
 * board the user never asked to move. Same on the other side — a mode change
 * that does not actually change the mode (a re-render, a restored layout) must
 * cost nothing.
 *
 * @param prev - The mode this widget was in, or undefined the first time it is seen
 * @param next - The mode it just entered
 */
export function cameraCueForMode(prev: WidgetMode | undefined, next: WidgetMode): 'overview' | 'focus' | null {
  if (prev === next) return null;
  if (next === 'mini') return 'overview';
  if (next === 'normal' && prev === 'mini') return 'focus';
  return null;
}

/**
 * How much of the viewport a window must cover for closing it to hand the board
 * back. Below this you closed something you had beside you and the view is
 * still about the rest; at or above it, the view was ABOUT that window and what
 * closing leaves behind is empty plane.
 */
export const CLOSE_OVERVIEW_SHARE = 0.35;

/** What changed about which windows are on the board, in one beat. */
export interface VisibilityChange {
  /** Ids that just appeared. */
  opened: readonly string[];
  /** World rects of the windows that just left. */
  closed: readonly WorldRect[];
}

/**
 * What the camera should do about windows appearing or disappearing.
 *
 * Opening one window while the board is a map is the same statement as
 * unfolding one: "this, and nothing else". The window does land in the current
 * view already — every reveal path goes through ensureVisiblePosition — but it
 * lands at its WORLD size, and 340 world px at 22% zoom is a 75px postage
 * stamp. The trip is what makes it readable.
 *
 * Two things it deliberately does NOT do:
 *
 *  - move when the board is already close enough to read. Above the far
 *    threshold the window arrives legible and the view is where the user put
 *    it; travelling then is motion nobody asked for, which is the whole
 *    complaint this family of behaviours has to avoid.
 *  - move when SEVERAL windows changed at once. That is a layout being
 *    restored, a preset being applied, a board being reset — a rearrangement,
 *    never a single intention, and there is no one window to travel to.
 *
 * @param change - Which ids appeared, which rects left
 * @param view - Canvas viewport size in px
 * @param zoom - Current zoom
 */
export function cameraCueForVisibility(
  change: VisibilityChange,
  view: { w: number; h: number },
  zoom: number,
): { kind: 'focus'; id: string } | { kind: 'overview' } | null {
  const { opened, closed } = change;
  if (opened.length + closed.length !== 1) return null;
  if (!Number.isFinite(zoom) || zoom <= 0) return null;

  const openedId = opened[0];
  if (openedId !== undefined) {
    return zoom < LOD_FAR_ENTER ? { kind: 'focus', id: openedId } : null;
  }

  const rect = closed[0];
  if (!rect || !view.w || !view.h) return null;
  const share = (rect.w * zoom * rect.h * zoom) / (view.w * view.h);
  if (!Number.isFinite(share)) return null;
  return share >= CLOSE_OVERVIEW_SHARE ? { kind: 'overview' } : null;
}

export function attachCanvasElement(el: HTMLElement | null): void {
  canvasEl = el;
  notifyLookableChanged();
}

/**
 * Keeps the canvas viewport pinned at scroll 0 — the plane is TRANSLATED, never
 * scrolled.
 *
 * `screen = world * zoom + pan` has no term for scrollTop, yet widget content
 * overflows the viewport box, which makes it a genuine scroll container. One
 * `scrollIntoView()` deep inside any widget (the runtime-logs panel did it on
 * every new line and on every filter change, field 2026-08-25) — or the
 * browser's own "reveal the focused field" — therefore scrolled the canvas out
 * from under the pan state, and two things broke at once:
 *
 * - the CHROME left the plane behind. The pan surface and the backdrop are
 *   `inset: 0`, so they ride the scrolled content and slide off the top: the
 *   board appears to jump up and the strip it vacates at the bottom is bare
 *   void with nothing to grab — the "black band you cannot drag".
 * - every screen↔world conversion silently gained an offset. fitAll, the
 *   zoom anchor and ensureVisiblePosition all read geometry against the
 *   viewport, so a widget opened (or a fit computed) while scrolled lands where
 *   nobody is looking. Widget drags survive — they are deltas — which is
 *   exactly why this reads as "the canvas is stuck" rather than "the canvas
 *   moved".
 *
 * Nothing in here is ever meant to scroll, so anything that does is a bug in
 * someone else's widget: snap it back before it can reach the plane.
 *
 * @param el - The canvas viewport element
 * @returns Detach function for the effect cleanup
 */
export function keepPlaneUnscrolled(el: HTMLElement): () => void {
  const snapBack = () => {
    if (el.scrollTop !== 0) el.scrollTop = 0;
    if (el.scrollLeft !== 0) el.scrollLeft = 0;
  };
  el.addEventListener('scroll', snapBack);
  return () => el.removeEventListener('scroll', snapBack);
}

/** Current canvas viewport size, 0×0 when the canvas is not mounted/measured. */
export function getCanvasViewport(): { w: number; h: number } {
  return { w: canvasEl?.clientWidth ?? 0, h: canvasEl?.clientHeight ?? 0 };
}

/**
 * The canvas element's box in WINDOW coordinates (where an overlay drawn over
 * the board, like the orb, measures itself), or null before it mounts.
 */
export function getCanvasScreenBox(): { x: number; y: number; w: number; h: number } | null {
  if (!canvasEl || !canvasEl.clientWidth || !canvasEl.clientHeight) return null;
  const r = canvasEl.getBoundingClientRect();
  return { x: r.left, y: r.top, w: canvasEl.clientWidth, h: canvasEl.clientHeight };
}

/** How much of a widget must poke into the viewport to count as "visible". */
const VISIBLE_MARGIN = 48;

/**
 * The title bar's height, in world pixels: the strip a hand takes a window
 * by. It lives with the placement rules because they reason about it, and
 * widgetShellInteraction re-exports it for the shells.
 */
export const HEADER_H = 36;

/** How much of the title bar must be on screen for a window to be reachable. */
const HEADER_GRAB_PX = 16;

/**
 * Pure placement rule: given a widget rect in WORLD coordinates, the viewport
 * size and the current pan, return the position the widget should be revealed
 * at. A rect whose TITLE BAR is in the view keeps its position (reopening a
 * widget must not move what the user arranged); any other rect is brought to
 * a fixed landing spot near the top-left of the CURRENT view.
 *
 * The bar, not the body (doc 59 §6.13, field 2026-10-26): a Settings window
 * kept at y=-373 on a view at the origin showed 800px of body and no bar at
 * all. On screen, and nothing to take it by.
 */
export function computeVisiblePosition(
  rect: { x: number; y: number; w: number; h: number },
  view: { w: number; h: number },
  panValue: CanvasPan,
  zoomValue = 1,
): { x: number; y: number } {
  // No measured viewport (boot, tests): trust the stored position.
  if (!view.w || !view.h) return { x: rect.x, y: rect.y };
  const sx = rect.x * zoomValue + panValue.x;
  const sy = rect.y * zoomValue + panValue.y;
  const overlapsX = sx + rect.w * zoomValue > VISIBLE_MARGIN && sx < view.w - VISIBLE_MARGIN;
  // Zoomed far out the whole bar is thinner than the grab: wholly on screen
  // is then all that can be asked of it.
  const barH = HEADER_H * zoomValue;
  const barOnScreen = Math.min(sy + barH, view.h) - Math.max(sy, 0);
  const barInView = barOnScreen >= HEADER_GRAB_PX || (sy >= 0 && sy + barH <= view.h);
  if (overlapsX && barInView) return { x: rect.x, y: rect.y };
  return { x: (140 - panValue.x) / zoomValue, y: (80 - panValue.y) / zoomValue };
}

/** Room kept between a launched window and the edges of the view, in screen px. */
const LAUNCH_FIT_MARGIN = 16;

/**
 * Pure rule: a window that is LAUNCHED opens whole in the view.
 *
 * A cartridge declares the size it would like (MascotStudio: 1180×820), and a
 * window remembers the size it was closed at. Neither knows the screen it is
 * opening on: on a laptop with the dock on top, the canvas is about 810px tall,
 * so an 820px window opened at y=100 ran off the bottom and read as "too big
 * for my screen" (field 2026-12-08). The size is cut to what the view can show
 * and the window is nudged inside it, title bar first. A rect that already fits
 * is returned unchanged, and an unmeasured view (boot, tests) changes nothing.
 *
 * Only for a launch: reopening the board a person arranged must not move it.
 */
export function fitRectInView(
  rect: WorldRect,
  view: { w: number; h: number },
  panValue: CanvasPan,
  zoomValue = 1,
): WorldRect {
  if (!view.w || !view.h || !Number.isFinite(zoomValue) || zoomValue <= 0) return rect;
  const m = LAUNCH_FIT_MARGIN;
  const w = Math.min(rect.w, Math.max(1, (view.w - m * 2) / zoomValue));
  const h = Math.min(rect.h, Math.max(1, (view.h - m * 2) / zoomValue));
  const sx = rect.x * zoomValue + panValue.x;
  const sy = rect.y * zoomValue + panValue.y;
  // Right/bottom edge first, then left/top: the title bar wins a tie.
  const fx = Math.max(m, Math.min(sx, view.w - m - w * zoomValue));
  const fy = Math.max(m, Math.min(sy, view.h - m - h * zoomValue));
  if (w === rect.w && h === rect.h && fx === sx && fy === sy) return rect;
  return {
    x: Math.round((fx - panValue.x) / zoomValue),
    y: Math.round((fy - panValue.y) / zoomValue),
    w: Math.round(w),
    h: Math.round(h),
  };
}

/** `fitRectInView` against the live canvas. */
export function fitInCurrentView(rect: WorldRect): WorldRect {
  return fitRectInView(rect, getCanvasViewport(), getCanvasPan(), getCanvasZoom());
}

/**
 * The locked board keeps every window within reach (doc 59 §6.13).
 *
 * A locked canvas has no pan and no zoom: a window at a negative position,
 * or past an edge, sits with its title bar out of reach and no gesture left
 * to get it. Every window is pulled into [0, view - size]; one bigger than
 * the view keeps its bar on screen instead. Pure, so the lock flip, the boot
 * and a desktop switch all pull the same way.
 *
 * Windows that did not move are returned as the same objects, and a board
 * where nothing moved is returned as the same array: a caller can tell
 * without a second pass. An unmeasured viewport (0) clamps nothing — pinning
 * a board to {0} because the canvas is not laid out yet is a worse board.
 */
export function clampWindowsToViewport<T extends { x: number; y: number; w: number; h: number }>(
  board: readonly T[],
  viewW: number,
  viewH: number,
): T[] {
  if (!viewW || !viewH) return board as T[];
  let moved = false;
  const next = board.map(w => {
    const maxX = w.w <= viewW ? viewW - w.w : viewW - HEADER_H;
    const maxY = w.h <= viewH ? viewH - w.h : viewH - HEADER_H;
    const nx = Math.max(0, Math.min(maxX, w.x));
    const ny = Math.max(0, Math.min(maxY, w.y));
    if (nx === w.x && ny === w.y) return w;
    moved = true;
    return { ...w, x: nx, y: ny };
  });
  return moved ? next : (board as T[]);
}

/**
 * Convenience wrapper over {@link computeVisiblePosition} reading the live
 * pan/zoom and viewport. Every "reveal a widget" site funnels through this.
 */
export function ensureVisiblePosition(
  rect: { x: number; y: number; w: number; h: number },
): { x: number; y: number } {
  return computeVisiblePosition(rect, getCanvasViewport(), getCanvasPan(), getCanvasZoom());
}

/**
 * Where a window opened ON PURPOSE should land: centred on what you are
 * looking at, and as big on SCREEN as it would be at 100%.
 *
 * `ensureVisiblePosition` is the right rule for reopening something the user
 * arranged — it leaves a remembered position alone. This is the opposite case:
 * a viewer asked for by a double-click has no history and one job, to be
 * looked at. Landing it at 720 world px while the board sits at 22% gives a
 * 158px window on screen: technically visible, actually unreadable.
 *
 * So the size is expressed in world units that RENDER as `screenW × screenH`,
 * bounded by the world the viewport can show, and the position centres it.
 *
 * @param screenW - Width it should occupy on screen, in real pixels
 * @param screenH - Same, height
 * @returns World rect for the new widget; falls back to the screen size when
 *          the canvas is not measured (boot, tests, locked canvas).
 */
export function centeredOpenRect(screenW: number, screenH: number): WorldRect {
  const view = getCanvasViewport();
  const zoom = getCanvasZoom();
  const pan = getCanvasPan();
  if (!view.w || !view.h || !Number.isFinite(zoom) || zoom <= 0) {
    return { x: 200, y: 90, w: screenW, h: screenH };
  }
  // Never wider than the world currently in frame, minus a margin: a window
  // bigger than the view cannot be read either.
  const w = Math.round(Math.min(screenW / zoom, (view.w / zoom) * 0.86));
  const h = Math.round(Math.min(screenH / zoom, (view.h / zoom) * 0.86));
  return {
    x: Math.round((view.w / 2 - pan.x) / zoom - w / 2),
    y: Math.round((view.h / 2 - pan.y) / zoom - h / 2),
    w,
    h,
  };
}

// ── Asking the camera to come to a window ───────────────────────────────────
/**
 * "Bring me to that window" — raised by a DISTANCE view whose control opened,
 * revealed or changed something inside its own window.
 *
 * 🚨 A far view is a working surface, not a signpost: pressing a note in the
 * Notes window's distance layout opens that note in a panel that is, from out
 * there, three pixels tall. Without the trip the press reads as a dead button —
 * the window did exactly what was asked and looks like it did nothing.
 *
 * An EVENT rather than a callback threaded down, for the same reason as every
 * other open request (useCanvasOpenEvents): the sender is a leaf inside a
 * widget's body and has no business knowing the canvas exists. SpatialCanvas
 * owns the only camera and is the only listener.
 */
export const WIDGET_FOCUS_EVENT = 'mnemo:focus-widget';

/**
 * Open (or front) the Vaults widget on a stashed vault (lib/vaultDeepLink). The
 * NAME lives here and not in that module so the shell's listener does not pull
 * the module into the boot graph (bootImportsDrift): the stash is read lazily,
 * by the widget, when it mounts.
 */
export const OPEN_VAULT_EVENT = 'mnemo:open-vault';

/**
 * @param id - The window to fly to, as the canvas knows it. A window that is
 *   not on the board is simply not found by the listener — no trip, no error:
 *   asking for somewhere that does not exist must not move the view at all.
 * @param opts.besideOrb - The orb asked for it: the trip frames the window
 *   beside her, never under her (doc 159 §7). Ignored when she is not on the
 *   board.
 */
export function requestWidgetFocus(id: string, opts?: { besideOrb?: boolean }): void {
  window.dispatchEvent(new CustomEvent(WIDGET_FOCUS_EVENT, { detail: { id, ...(opts?.besideOrb ? { besideOrb: true } : {}) } }));
}

/**
 * Same trip, aimed at anything on the plane that is not a window — a cockpit
 * card, today (the finished-cards dock flies to the card it lists). A CSS
 * selector rather than an id because those boxes are not `data-widget-id`, and
 * giving them one would make every window count on the board count them too.
 *
 * @param selector - Matched inside the canvas only. No match = no trip, like
 *   a window that is not on the board.
 */
export function requestElementFocus(selector: string): void {
  if (!selector) return;
  window.dispatchEvent(new CustomEvent(WIDGET_FOCUS_EVENT, { detail: { selector } }));
}

/**
 * How long a trip waits for the window it aims at to be drawn.
 *
 * A window is a lazy chunk: on its first open of the session the board draws a
 * loader in its place, and the box the camera measures (`data-widget-id`) only
 * exists once the chunk has arrived. Long enough for a cold chunk on a dev
 * server, short enough that the camera never leaves on its own long after the
 * press.
 */
export const FOCUS_TRIP_WAIT_MS = 6000;

/** Frames between a request and its first look at the board: the commit, then the paint. */
export const FOCUS_TRIP_BEAT_FRAMES = 2;

/** One request for a trip to a window (or, by selector, to anything else on the plane). */
export interface FocusTripAsk {
  id?: string;
  selector?: string;
  /** The orb asked: framed beside her (doc 159 §7). */
  besideOrb?: boolean;
  /** Must arrive awake, out of its far layout (wakeFocusFit). */
  wake?: boolean;
}

/** The trip that is waiting to leave. The canvas holds one at a time. */
export interface FocusTrip {
  id: string;
  selector?: string;
  besideOrb: boolean;
  wake: boolean;
  /** When it was asked, in ms. */
  askedAt: number;
  /** The view the person had when it was asked. */
  view: { x: number; y: number; zoom: number };
  /** Frames it has waited so far. */
  frames: number;
}

/**
 * Put a request in the canvas's one waiting trip.
 *
 * Opening a window raises two requests in the same beat: the open path asks
 * for the window, and the canvas sees one window appear. Each used to start
 * its own glide two frames later, and the second one overrode the first, so a
 * trip asked awake could land on the plain frame and leave a tall window on
 * its far layout. Two requests for the SAME target are one trip that keeps
 * what either asked (awake, beside the orb) and the time and view of the
 * first. A request for another target replaces the one waiting: the last
 * thing asked for is where the person wants to go.
 *
 * @param pending - The trip already waiting, if any
 * @param ask - The new request; one that names nothing changes nothing
 * @param now - Current time in ms
 * @param view - The committed view at this moment
 */
export function queueFocusTrip(
  pending: FocusTrip | null,
  ask: FocusTripAsk,
  now: number,
  view: { x: number; y: number; zoom: number },
): FocusTrip | null {
  const selector = typeof ask.selector === 'string' && ask.selector ? ask.selector : undefined;
  const id = !selector && typeof ask.id === 'string' ? ask.id : '';
  if (!selector && !id) return pending;
  if (pending && pending.id === id && pending.selector === selector) {
    return { ...pending, besideOrb: pending.besideOrb || ask.besideOrb === true, wake: pending.wake || ask.wake === true };
  }
  return {
    id,
    ...(selector ? { selector } : {}),
    besideOrb: ask.besideOrb === true,
    wake: ask.wake === true,
    askedAt: now,
    view: { x: view.x, y: view.y, zoom: view.zoom },
    frames: 0,
  };
}

/**
 * What the waiting trip does on this frame: leave, wait one more, or give up.
 *
 * It gives up when the camera cannot move (locked canvas, a window in full
 * screen), when the view is no longer the one the person had when they asked
 * (they moved it, or another trip left meanwhile: flying now would take the
 * board from under them), and when the target has not been drawn within
 * FOCUS_TRIP_WAIT_MS. It waits out the two-frame beat every trip keeps, then
 * for as long as the target is not drawn: the trip used to be dropped there,
 * so a window opened for the first time stayed a postage stamp on a far board.
 *
 * @param trip - The waiting trip
 * @param at.now - Current time in ms
 * @param at.view - The committed view now
 * @param at.canMove - Unlocked canvas, nothing in full screen
 * @param at.drawn - The target is in the DOM with a box that can be measured
 */
export function stepFocusTrip(
  trip: FocusTrip,
  at: { now: number; view: { x: number; y: number; zoom: number }; canMove: boolean; drawn: boolean },
): 'go' | 'wait' | 'drop' {
  if (!at.canMove) return 'drop';
  const moved = Math.abs(trip.view.x - at.view.x) >= 1
    || Math.abs(trip.view.y - at.view.y) >= 1
    || Math.abs(trip.view.zoom - at.view.zoom) >= 0.001;
  if (moved) return 'drop';
  // `frames` counts the frames already waited; this one is the next.
  if (trip.frames + 1 < FOCUS_TRIP_BEAT_FRAMES) return 'wait';
  if (at.drawn) return 'go';
  return at.now - trip.askedAt >= FOCUS_TRIP_WAIT_MS ? 'drop' : 'wait';
}

/**
 * A pointing device that is not a pointer, asking the camera to move BY a
 * delta (a hand in front of the camera, today; anything else tomorrow).
 *
 * An event rather than a callback, for the same reason as WIDGET_FOCUS_EVENT:
 * the sender has no business knowing the canvas exists, and SpatialCanvas owns
 * the only camera.
 *
 * 🚨 Deliberately NOT synthetic pointer events, which would have been shorter.
 * A synthetic pointer is indistinguishable from a real one, so it can press
 * anything on the board — and a tracker's false positive would then be able to
 * click a control the human never chose. A camera may move the view. It may
 * not act. The narrow channel is the point.
 *
 * The phases mirror the mouse drag exactly: `move` writes the motion values and
 * commits nothing, `end` commits once. Committing per frame would write a
 * desktop layout on every painted frame of every gesture.
 *
 * The canvas half of the seam whose other half is
 * `components/canvas/gesture/gestureIntent.ts` — live since doc 106 §7,
 * called every frame a pan or dock-select grab is active
 * (`gestureEngine.ts`'s `flushPan`/`stepSingleHand`).
 */
export const CANVAS_NUDGE_EVENT = 'mnemo:canvas-nudge';

export type CanvasNudge =
  | { phase: 'move'; dx: number; dy: number }
  | { phase: 'end' };

/**
 * @param dx - Screen pixels to move the view by, this frame.
 *
 * 🪤 A non-finite delta is dropped rather than forwarded. A motion value set to
 * NaN never recovers, and every widget position is computed from it — one bad
 * frame out of a tracker would leave the whole board at NaN until restart.
 */
export function nudgeCanvasBy(dx: number, dy: number): void {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
  const detail: CanvasNudge = { phase: 'move', dx, dy };
  window.dispatchEvent(new CustomEvent(CANVAS_NUDGE_EVENT, { detail }));
}

/** The gesture is over, however it ended. Safe to call when none was live. */
export function endCanvasNudge(): void {
  const detail: CanvasNudge = { phase: 'end' };
  window.dispatchEvent(new CustomEvent(CANVAS_NUDGE_EVENT, { detail }));
}

/**
 * Same idea as {@link CANVAS_NUDGE_EVENT}, for zoom: a two-hand pinch-spread
 * asking the camera to scale the view BY a multiplicative factor, mirroring
 * the +/− buttons and the wheel (`zoomAt` in SpatialCanvas — around the
 * viewport CENTRE, never a point "under the hands": a camera has no cursor,
 * the two spaces don't correspond).
 *
 * 🪤 No `move`/`end` phases here, unlike the pan channel. `zoomAt` already
 * no-ops when the clamped zoom doesn't actually change and its `markDirty`
 * call is a cheap ref flag checked on a 60s timer (see useLayoutPersistence)
 * — the two-phase discipline pan needs to avoid "committing a gesture that
 * moved nothing" buys nothing extra here, since zoomAt already refuses that
 * on its own.
 */
export const CANVAS_ZOOM_NUDGE_EVENT = 'mnemo:canvas-zoom-nudge';

/**
 * @param factor - Multiplicative zoom change for this frame (1 = unchanged).
 *
 * 🪤 A non-finite or non-positive factor is dropped rather than forwarded —
 * same reasoning as `nudgeCanvasBy`: one bad frame must not poison the zoom
 * motion value with NaN or a sign flip.
 */
export function nudgeCanvasZoomBy(factor: number): void {
  if (!Number.isFinite(factor) || factor <= 0) return;
  window.dispatchEvent(new CustomEvent(CANVAS_ZOOM_NUDGE_EVENT, { detail: factor }));
}

/**
 * "Bring the plane back to the origin at 1:1" — a two-open-hands-held gesture
 * asking for the same trip `recenter()` already makes for Ctrl+0 and the
 * view-bar button (SpatialCanvas.tsx). A discrete, ONE-SHOT request: unlike
 * pan/zoom there is no delta to carry, so no `move`/`end` phases either — the
 * gesture engine fires this once, having already decided (via its own
 * hold-to-confirm timer) that the pose was held long enough to mean it.
 */
export const CANVAS_RECENTER_EVENT = 'mnemo:canvas-recenter';

/**
 * What a canvas request carries so its listener can ANSWER, in the same call:
 * `dispatchEvent` is synchronous, so the listener sets `handled` before the
 * request returns. The same « répondu en synchrone » shape as doc 121's
 * close command.
 *
 * 🚨 Why it answers at all: a locked canvas has no camera to frame and a
 * single desktop has no neighbour, so both requests can change NOTHING. The
 * gesture engine used to acknowledge them anyway (« Recentré », « Bureau
 * suivant ») over a view that had not moved (doc 106 §28.7).
 */
export interface CanvasRequestAnswer {
  handled: boolean;
}

/**
 * @returns true when something listened AND moved the view. False when no
 *   canvas is mounted, the canvas is locked, or there was nothing to do.
 */
export function requestCanvasRecenter(): boolean {
  const answer: CanvasRequestAnswer = { handled: false };
  window.dispatchEvent(new CustomEvent<CanvasRequestAnswer>(CANVAS_RECENTER_EVENT, { detail: answer }));
  return answer.handled;
}

/**
 * Step to the next/previous canvas desktop (doc 95) — a two-open-hands swipe.
 * Mirrors the `Ctrl+Alt+←/→` shortcut, which already calls
 * `desktopsApiRef.current?.step(dir)` in SpatialCanvas.tsx; this is the same
 * request from a different source.
 */
export const CANVAS_DESKTOP_STEP_EVENT = 'mnemo:canvas-desktop-step';

/** The desktop-step request: a direction, and the answer the canvas writes. */
export interface CanvasDesktopStepRequest extends CanvasRequestAnswer {
  dir: 1 | -1;
}

/**
 * @param dir - 1 = next desktop, -1 = previous.
 * @returns true when the canvas actually entered another desktop. False with
 *   a single desktop (there is no neighbour) or no canvas mounted.
 */
export function requestCanvasDesktopStep(dir: 1 | -1): boolean {
  const request: CanvasDesktopStepRequest = { dir, handled: false };
  window.dispatchEvent(new CustomEvent<CanvasDesktopStepRequest>(CANVAS_DESKTOP_STEP_EVENT, { detail: request }));
  return request.handled;
}

/**
 * Open (launch/focus) a dock item by id — the gesture cursor's "click",
 * scoped deliberately narrow: this is not a synthetic pointer event that
 * could land on anything (canvasPan.ts's own CANVAS_NUDGE_EVENT header
 * explains why that was rejected outright for pan). It is the SAME call a
 * dock icon's onClick already makes — `toggleWidget(id)` in SpatialCanvas.tsx
 * — reached through an id the gesture engine read off a `data-dock-item-id`
 * attribute, never off arbitrary DOM content.
 */
export const CANVAS_LAUNCH_EVENT = 'mnemo:canvas-launch';

/**
 * One step of a window carried by hand (gesture/windowGrip.ts, 2026-10-01):
 * taken, moved by (dx, dy) SCREEN px, put down. WidgetShell answers for its
 * own id; the board itself never moves for it.
 */
export interface WindowMoveRequest {
  id: string;
  phase: 'start' | 'move' | 'end';
  dx: number;
  dy: number;
}

export const GESTURE_WINDOW_MOVE_EVENT = 'mnemo:gesture-window-move';

/** Ask a window to move. */
export function requestWindowMove(req: WindowMoveRequest): void {
  window.dispatchEvent(new CustomEvent<WindowMoveRequest>(GESTURE_WINDOW_MOVE_EVENT, { detail: req }));
}

export function requestCanvasLaunch(id: string): void {
  if (!id) return;
  window.dispatchEvent(new CustomEvent(CANVAS_LAUNCH_EVENT, { detail: id }));
}

// ── Beside the orb (doc 159 §7) ─────────────────────────────────────────────
//
// A window the orb opens lands BESIDE her, never under her (field 2026-10-15:
// « si elle ouvre widget ou app, que ce soit à droite ou à gauche »).
//
// The orb the rail's button calls sits over the board, in the middle of an
// empty desktop or at bottom centre. Every open ended with a camera trip that
// CENTRES the window (fitView), so what she opened landed under her by
// construction. While she is in a conversation she publishes the box she
// covers; an open she asked for (`besideOrb` on the request) lands in the
// emptier half beside that box, and the trip frames it in that half.
//
// No published box (no orb, the chat's orb, the floating one in its own
// window) or no half wide enough to read a window in = null everywhere here,
// and the caller keeps its usual rule: a postage stamp beside her is worse
// than a window under her.
//
// Here and not in a module of its own: the canvas reads it at boot, and the
// boot graph has a ceiling (bootImportsDrift).

/** A box on the screen, in CSS pixels. */
export interface ScreenBox { x: number; y: number; w: number; h: number }

export type OrbSide = 'left' | 'right';

/** Air between her box and a window beside her. */
export const ORB_BESIDE_GAP = 24;

/** Narrower than this, a half beside her is not offered: the window would be unreadable. */
export const ORB_BESIDE_MIN_W = 320;

/**
 * Air above and below a window framed beside her: the rail can dock at the
 * bottom (64 to 96 px), and a half is the full height of the board. Sideways
 * the window needs only the gap that already separates it from her box (it was
 * charged the 72 px of a window framed alone, which sent Notes under the floor
 * by 0.017 on 1920 px).
 */
export const ORB_BESIDE_PAD_Y = 72;

/**
 * The lowest zoom a window beside her may be framed at. Under the far-view
 * threshold Notes hides its editor and a cartridge shows its far face (doc 59
 * §6.6), so a laptop half would have shown a tile where a window was asked for
 * (verifier pass 2026-10-15: Notes at 0.39 on 1366 px). The EXIT threshold,
 * because a board already seen from afar only comes back above it. Below: the
 * usual centred frame, readable, under her.
 */
export const ORB_BESIDE_MIN_ZOOM = LOD_FAR_EXIT;

/**
 * The zoom a window of `size` gets in a half beside her: never past 100 %.
 * ONE helper for the landing and the camera, so a window is never placed
 * beside her and then framed away from her.
 */
function besideFitZoom(region: ScreenBox, size: { w: number; h: number }): number {
  const usableW = Math.max(1, region.w - ORB_BESIDE_GAP * 2);
  const usableH = Math.max(1, region.h - ORB_BESIDE_PAD_Y * 2);
  return Math.max(ZOOM_MIN, Math.min(1, usableW / size.w, usableH / size.h));
}

let orbZone: ScreenBox | null = null;

/** The box the orb covers, in WINDOW coordinates, or null when she is not in a conversation. */
export function setOrbZone(next: ScreenBox | null): void {
  orbZone = next;
}

/** What the orb covers now, or null. */
export function getOrbZone(): ScreenBox | null {
  return orbZone;
}

let brainZone: ScreenBox | null = null;

// Whether the backdrop on the plane is a face (doc 180 §36).
let faceOnPlane = false;

/** The backdrop says whether it shows a face now (BrainBackdrop sets it, and clears it when it leaves). */
export function setFaceOnPlane(next: boolean): void {
  faceOnPlane = next;
}

/**
 * Whether a double click on the empty plane travels the board (zoom in, then overview). Not on a
 * face: there the double click pulls a grimace, and a board that teleported at each one ended up
 * with a window over her face, swallowing the next clicks (doc 180 §36).
 */
export function planeDoubleClickTravels(): boolean {
  return !faceOnPlane;
}

/**
 * The middle of the screen the brain backdrop keeps in view, in WINDOW
 * coordinates, or null when that backdrop is off (doc 173 §8.2). A window the
 * camera flies to is framed beside it, like beside the orb, so the brain's
 * swing and comets stay visible instead of being covered.
 */
export function setBrainZone(next: ScreenBox | null): void {
  brainZone = next;
}

/** The brain's box now, or null. */
export function getBrainZone(): ScreenBox | null {
  return brainZone;
}

/**
 * The two halves beside her, in CANVAS coordinates (the canvas element's own
 * origin, which is where the pan is measured from). A half narrower than
 * {@link ORB_BESIDE_MIN_W} is null.
 *
 * @param canvas - The canvas element's box in window coordinates
 * @param orb - Her box in window coordinates
 */
export function orbSideRegions(canvas: ScreenBox, orb: ScreenBox): Record<OrbSide, ScreenBox | null> {
  const leftW = orb.x - canvas.x - ORB_BESIDE_GAP;
  const rightX = orb.x + orb.w - canvas.x + ORB_BESIDE_GAP;
  const rightW = canvas.w - rightX;
  return {
    left: leftW >= ORB_BESIDE_MIN_W ? { x: 0, y: 0, w: leftW, h: canvas.h } : null,
    right: rightW >= ORB_BESIDE_MIN_W ? { x: rightX, y: 0, w: rightW, h: canvas.h } : null,
  };
}

function overlapArea(a: ScreenBox, b: ScreenBox): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * The half with the least of the other windows in it, so a second window does
 * not land on the first. Equal = the right one (the first open, on an empty
 * desktop). null when neither half is offered.
 */
export function emptierSide(regions: Record<OrbSide, ScreenBox | null>, occupied: readonly ScreenBox[]): OrbSide | null {
  const filled = (r: ScreenBox | null) => (r ? occupied.reduce((sum, o) => sum + overlapArea(r, o), 0) : Infinity);
  const left = filled(regions.left);
  const right = filled(regions.right);
  if (left === Infinity && right === Infinity) return null;
  return left < right ? 'left' : 'right';
}

function toScreen(r: WorldRect, pan: CanvasPan, zoom: number): ScreenBox {
  return { x: r.x * zoom + pan.x, y: r.y * zoom + pan.y, w: r.w * zoom, h: r.h * zoom };
}

/**
 * Where a window the orb opens lands, in world coordinates: its centre on the
 * centre of the emptier half beside her, at its own size. The camera trip
 * that follows ({@link besideOrbFit}) zooms it to fit that half.
 *
 * @param size - The window's size in world units
 * @param others - The other windows on the board (world rects, visible ones)
 */
export function besideOrbLanding(
  canvas: ScreenBox,
  orb: ScreenBox,
  pan: CanvasPan,
  zoom: number,
  size: { w: number; h: number },
  others: readonly WorldRect[],
): { x: number; y: number } | null {
  if (!Number.isFinite(zoom) || zoom <= 0) return null;
  const regions = orbSideRegions(canvas, orb);
  const side = emptierSide(regions, others.map(r => toScreen(r, pan, zoom)));
  const region = side ? regions[side] : null;
  // A half where the window could only be framed as a tile is not offered.
  if (!region || !size.w || !size.h || besideFitZoom(region, size) < ORB_BESIDE_MIN_ZOOM) return null;
  return {
    x: Math.round((region.x + region.w / 2 - pan.x) / zoom - size.w / 2),
    y: Math.round((region.y + region.h / 2 - pan.y) / zoom - size.h / 2),
  };
}

/**
 * The camera that frames a window in the half beside her it is already on
 * (the shortest trip), or the other half when that one is not offered. Same
 * rule as fitView inside that half: never magnifies past 100 %, never below
 * the zoom floor.
 *
 * @param rect - The window in world coordinates
 */
export function besideOrbFit(
  canvas: ScreenBox,
  orb: ScreenBox,
  pan: CanvasPan,
  zoom: number,
  rect: WorldRect,
): { x: number; y: number; zoom: number } | null {
  if (!Number.isFinite(zoom) || zoom <= 0 || !rect.w || !rect.h) return null;
  const regions = orbSideRegions(canvas, orb);
  const centre = (rect.x + rect.w / 2) * zoom + pan.x;
  const orbCentre = orb.x - canvas.x + orb.w / 2;
  const near: OrbSide = centre < orbCentre ? 'left' : 'right';
  const region = regions[near] ?? regions[near === 'left' ? 'right' : 'left'];
  if (!region) return null;
  const z = besideFitZoom(region, rect);
  if (z < ORB_BESIDE_MIN_ZOOM) return null;
  return {
    x: region.x + region.w / 2 - (rect.x + rect.w / 2) * z,
    y: region.y + region.h / 2 - (rect.y + rect.h / 2) * z,
    zoom: z,
  };
}

/**
 * {@link besideOrbLanding} on the live board: her published box, the canvas
 * as mounted, the current pan and zoom. null = the caller's usual landing.
 */
export function landBesideOrb(size: { w: number; h: number }, others: readonly WorldRect[]): { x: number; y: number } | null {
  const orb = orbZone;
  const canvas = getCanvasScreenBox();
  if (!orb || !canvas) return null;
  return besideOrbLanding(canvas, orb, getCanvasPan(), getCanvasZoom(), size, others);
}

/*
 * ── What the backdrop hears (doc 173 §8) ──────────────────────────────────
 * Two cues the brain backdrop reacts to. They live here, in a module the boot
 * graph already holds, because the canvas sends the first one and the brain
 * is lazy: a module of their own would be one more boot file for two names.
 * Nothing waits for an answer: with any other backdrop, nobody listens.
 */

/** A window that reached the board: its id, and its cartridge when it has one. */
export interface BoardWindowOpened {
  id: string;
  pluginId?: string;
}

/**
 * Windows that arrived on the board, in one change. Sent from the one place
 * that sees every arrival (SpatialCanvas, the camera's diff), so a board
 * restored or a desktop switched never sends it: those reseed the diff.
 */
export const BOARD_WINDOWS_OPENED_EVENT = 'mnemo:board-windows-opened';

/**
 * Tell the backdrop which windows just arrived. Nothing is sent for an empty
 * change, and nobody answers: the backdrop decides alone what it does.
 */
export function announceWindowsOpened(opened: readonly BoardWindowOpened[]): void {
  if (opened.length === 0) return;
  window.dispatchEvent(new CustomEvent(BOARD_WINDOWS_OPENED_EVENT, { detail: { opened: [...opened] } }));
}

/**
 * An answer that was given memory: `memory` text sources from the vaults,
 * `images` from the image memory. Counts of what was SERVED, so zero of both
 * sends nothing (no comet without a source behind it).
 */
export interface MemoryServedDetail {
  /** The window the answer is in. */
  widgetId: string;
  memory: number;
  images: number;
}

/** An answer that was given memory, with what was served counted ({@link MemoryServedDetail}). */
export const MEMORY_SERVED_EVENT = 'mnemo:memory-served';

/**
 * Tell the backdrop how much memory an answer was given. Counts only, never
 * the sources themselves; a count that is not a whole number of at least one
 * counts as none, and nothing at all is sent when both are none.
 */
export function announceMemoryServed(detail: MemoryServedDetail): void {
  const memory = Math.max(0, Math.floor(detail.memory) || 0);
  const images = Math.max(0, Math.floor(detail.images) || 0);
  if (memory === 0 && images === 0) return;
  window.dispatchEvent(new CustomEvent(MEMORY_SERVED_EVENT, { detail: { widgetId: detail.widgetId, memory, images } }));
}
