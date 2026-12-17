// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WidgetShell — Universal shell for all Mnemosyne OS floating widgets
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * A single component that handles:
 *   ✦ Drag (window-level pointer events, clamped inside the canvas)
 *   ✦ Magnetism / snap (via computeSnap)
 *   ✦ Resize (SE corner, clamped min/max)
 *   ✦ Mini mode : collapse to header (double-click or ▁ button)
 *   ✦ Max mode  : fullscreen (position:fixed inset:0)
 *   ✦ CSS theme : var(--bg-panel), var(--border-subtle), var(--shadow-widget)
 *   ✦ Animations: framer-motion (entry/exit)
 *
 * Usage:
 *   <WidgetShell icon="◈" title="NEURAL MAP" minW={480} minH={360} {...sharedProps}>
 *     {/* contenu du widget *\/}
 *   </WidgetShell>
 */
import { motion, useMotionValue, type MotionStyle, type MotionValue } from 'framer-motion';
import {
  useState, useRef, useEffect, useCallback,
  type ReactNode, type RefObject,
} from 'react';
import type { WidgetRect } from '../../utils/snapUtils';
import type { WidgetId } from '../canvas/SpatialCanvas';
import InfinityLoader from '../shell/InfinityLoader';
import { loadWidgetGeometry, saveWidgetGeometry, type WidgetGeometry } from './widgetGeometryStore';
import { LAYOUT_APPLIED_EVENT, type LayoutAppliedDetail } from '../../hooks/useLayoutPersistence';
import {
  useDrag, useResize, getCursorForDir, setBodyInteracting, HEADER_H,
  type ResizeDirection,
} from './widgetShellInteraction';
import WidgetShellHeader from './WidgetShellHeader';
import WidgetShellResizeHandles from './WidgetShellResizeHandles';
import { useCanvasUnlock } from '../../theme/useCanvasUnlock';
import { useWidgetViewportCap } from '../../theme/useWidgetViewportCap';
import { getCanvasPan, getCanvasZoom, GESTURE_WINDOW_MOVE_EVENT, notifyWidgetChromePress, type WindowMoveRequest } from '../canvas/canvasPan';
// The opaque panel background lives in a sibling .ts: this is the most-imported
// component file of the renderer, and a value export here made it a Fast
// Refresh boundary for the whole canvas (sweep G10).
import { useCanvasZoom } from '../../hooks/useCanvasZoom';
import { useFarView } from '../../hooks/useFarView';
import { ACTIVITY_COLOR, activityRingPx, type WidgetActivity } from '../../lib/widgetActivity';
import WidgetFarGlyph from './WidgetFarGlyph';
import { useWidgetFarGlyph } from '../../theme/useWidgetFarGlyph';
import { useWidgetHost } from './widgetHost';
import { fullscreenCover } from './fullscreenCover';
import { WIDGET_MODE_EVENT, widgetModeFromEvent } from '../../lib/keybindings';
import { useBugReport } from '../feedback/bugReportContext';
import { useI18n } from '../../i18n/useI18n';

// The pointer layer (drag/resize + the body-interacting flag) lives in its own
// module; the type it speaks in is re-exported here so the shell keeps its
// public surface.
export type { ResizeDirection } from './widgetShellInteraction';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface WidgetShellProps {
  /** Widget ID — passed from SpatialCanvas */
  id: WidgetId;
  /** Initial position (provided by SpatialCanvas, persisted in its state) */
  initialX: number;
  initialY: number;
  /** Z-index (managed by SpatialCanvas via bringToFront) */
  zIndex: number;
  /** Ref to parent container for drag clamping */
  canvasRef: RefObject<HTMLDivElement | null>;
  /** Other visible widgets — for magnetic guide calculation */
  others: WidgetRect[];
  /** Callbacks SpatialCanvas */
  onFocus: () => void;
  onClose: () => void;
  onDragEnd: (x: number, y: number) => void;
  onResizeEnd: (w: number, h: number) => void;
  onGuide: (gx: number | null, gy: number | null) => void;
  // ── Shell customization ──
  /** Icon in the header (e.g. "◈", "🧠", "📦") */
  icon?: string;
  /** Title displayed in the header */
  title: string;
  /** Additional action buttons in the header (e.g. "+ Vault") */
  headerActions?: ReactNode;
  /** Initial width */
  initW?: number;
  /** Initial height */
  initH?: number;
  /** Minimum width */
  minW?: number;
  /** Minimum height */
  minH?: number;
  /** If true, maximized (fullscreen) mode is available */
  canMaximize?: boolean;
  /** If true, resize is available */
  canResize?: boolean;
  /**
   * Offer "report a problem" in this window's header. On by default: a defect
   * can happen in any of them, and the one that has no button is the one where
   * it happened.
   *
   * Turn it off for a surface where the report would be meaningless (a window
   * that IS the report). The button is also absent when no BugReportProvider is
   * mounted, which is what a test or a bare window gets.
   */
  canReportBug?: boolean;
  /**
   * An opaque panel for the standalone window (`isStandalone`) only.
   *
   * It was written for a 96%-alpha panel through which the canvas pattern
   * showed in dense readouts. Every theme's panel is opaque now, so a framed
   * window ignores the flag: in Glass it is glass like the others, and its
   * blur is what keeps the readout legible.
   */
  opaque?: boolean;
  /** Widget content */
  children: ReactNode;
  /** Optional callback when the mode changes */
  onModeChange?: (mode: 'normal' | 'mini' | 'max') => void;
  /** Skip floating shell styling and windowing when in standalone mode */
  isStandalone?: boolean;
  /** Front-most/focused widget — applies the accent selection tint */
  isActive?: boolean;
  /**
   * Minimum width the content currently needs (e.g. when a chat opens its
   * history sidebar). The shell grows to this width if it is currently
   * narrower — it never shrinks, so a manual resize is preserved. Capped to
   * the canvas width.
   */
  ensureMinWidth?: number;
  /**
   * Open filling the canvas height, docked against its right edge.
   *
   * For a panel that is consulted rather than arranged — Settings, whose section
   * rail is a fixed vertical stack that should be readable without scrolling. It
   * overrides the remembered geometry on purpose: every open is a full-height
   * open. Do NOT set this on a widget the user positions as part of a workspace;
   * it would undo their arrangement each time.
   */
  fitOnOpen?: boolean;
  /**
   * What this window is DOING right now, worn on its frame: working, under
   * load, in error, or nothing at all.
   *
   * For state a human should be able to read WITHOUT opening or approaching the
   * widget — the diagnostics panel wears the machine's own state. It is not a
   * decoration for "this widget exists": a frame that is always lit says
   * nothing, so leave it undefined unless the widget genuinely has a state to
   * report, and never report one you have not measured.
   */
  activity?: WidgetActivity;
  /**
   * This widget draws its OWN distance view — a layout it swaps in when the
   * board pulls away (the diagnostics panel, the Hub launcher).
   *
   * The shell then keeps its identity glyph to itself: that view was designed
   * for exactly this distance, and washing a glyph over it covers the thing
   * the widget went to the trouble of making readable. The glyph is for the
   * windows that have nothing else to say from far away.
   */
  hasFarView?: boolean;
  /**
   * That distance view is SCENERY, not a panel: the window drops its frame
   * around it once the board pulls away, exactly as it does around a rolled-up
   * view of its own.
   *
   * For the chat, whose distance view is her orb. An orb inside a rectangle
   * with a title bar is a picture of an orb; on the board it should be the
   * thing itself, sized by its window's own handles so it can be a small mark
   * or a landmark. Implies `hasFarView`.
   *
   * Not the default for a distance view: the diagnostics panel and the Hub
   * launcher draw READOUTS at that distance, and a readout without a frame is
   * text lying on the plane.
   */
  bareFarView?: boolean;
  /**
   * What this window becomes when it is ROLLED UP, if a bar with its name on it
   * is not the best answer.
   *
   * The chat's is her orb: a conversation collapsed to a title bar says nothing
   * a conversation is about, while the orb is the thing you actually look for
   * on the board. Supplied as a node so the widget owns what it draws and the
   * shell owns the window around it — the shell only decides that it is square,
   * that it can be resized on its own, and that the title bar comes back under
   * the pointer so the ▲ and the ✕ stay reachable.
   *
   * A window that supplies none rolls up to its header bar exactly as before.
   */
  miniView?: ReactNode;
  /**
   * Consulted when the ✕ is pressed, BEFORE the power-down starts: the window
   * calls `proceed` to close now, later (after asking), or never (the person
   * chose to stay). Settings uses it to ask about unsaved changes (doc 154 §8.1).
   */
  beforeClose?: (proceed: () => void) => void;
}

// ── Constants ────────────────────────────────────────────────────────────────

/** Reverse-boot "power down" duration before the widget actually closes (ms). */
const POWER_DOWN_MS = 520;

/**
 * The glyph a widget wears when it names none of its own — every cartridge
 * window, today, since PluginWidget passes no icon. Named because the far
 * glyph has to RECOGNISE it: a diamond shared by nine windows identifies
 * nothing, and painting it big just adds noise to each of them.
 */
// Not exported: nothing outside this file has ever read it, and an exported
// value beside a component is what Fast Refresh refuses.
const DEFAULT_WIDGET_ICON = '◈';

/** Side of the square a window with its own rolled-up view opens at, world px. */
const MINI_VIEW_SIZE = 132;
/** Small enough to be scenery, big enough to still be aimed at with a mouse. */
const MINI_VIEW_MIN = 56;

/**
 * How far past its own edge a title bar still answers to the pointer, in SCREEN
 * pixels.
 *
 * A header is 36 world px tall, which is 14 on screen at 40% zoom and 8 at 22%.
 * Aiming a double-click at that is a coin toss, and the miss is not neutral:
 * the press lands on the empty plane, where a double-click is the canvas travel
 * gesture — so a near miss does not do nothing, it flies the board somewhere
 * (field 2026-08-28, Tony: "je veux ouvrir mais je clic à côté").
 *
 * Expressed on screen and converted to world units at the current zoom, so the
 * target keeps the same real size however far away the board is.
 */
const HEADER_HIT_PAD_PX = 10;
/** Ceiling in world units: at 10% zoom the conversion alone would ask for 100. */
const HEADER_HIT_PAD_MAX = 64;

// ── WidgetShell ───────────────────────────────────────────────────────────────

export default function WidgetShell(props: WidgetShellProps) {
  // Standalone mode renders a bare container with no drag/resize machinery.
  // Branching BEFORE any hook keeps both render paths hook-free / hook-stable
  // (react-hooks/rules-of-hooks): all hooks live in FramedWidgetShell below.
  if (props.isStandalone) {
    return (
      <div style={{
        width: '100%', height: '100%', display: 'flex', flexDirection: 'column',
        // The detached window is the shell itself, not a surface raised
        // inside one: fully opaque, never Glass's 93% raised ground.
        background: props.opaque ? 'var(--widget-panel-solid)' : 'var(--bg-panel)',
      }}>
        {props.children}
      </div>
    );
  }
  return <FramedWidgetShell {...props} />;
}

function FramedWidgetShell({
  id,
  initialX, initialY,
  zIndex,
  canvasRef, others,
  onFocus, onClose, onDragEnd, onResizeEnd, onGuide,
  icon = DEFAULT_WIDGET_ICON,
  title,
  headerActions,
  initW = 340, initH = 440,
  minW = 240,  minH = 200,
  canMaximize = true,
  canResize = true,
  canReportBug = true,
  children,
  onModeChange,
  isActive = false,
  ensureMinWidth,
  fitOnOpen = false,
  activity = 'idle',
  hasFarView = false,
  bareFarView = false,
  miniView,
  beforeClose,
}: WidgetShellProps) {
  // ── Remembered geometry ───────────────────────────────────────────────────
  // Read ONCE, synchronously, before the motion values exist: a widget must
  // reopen at the size it was closed at rather than at its component's default.
  // A stored size is floored at minW/minH (an old record from a widget whose
  // minimum has since grown must not reopen unusably small); the panel caps
  // itself to the canvas, so an oversized record stays reachable.
  const remembered = useRef(loadWidgetGeometry(id)).current;

  /**
   * `fitOnOpen` — open filling the canvas height, docked to the right edge.
   *
   * For a panel whose content is a fixed vertical stack that must be readable in
   * one glance (Settings and its section rail). Such a panel is not a canvas
   * object you arrange next to your work: it is consulted and closed, and the
   * only thing that matters is that nothing is cut off on a FIRST open.
   *
   * It used to outrank the remembered geometry — every open was a full-height
   * open. That is exactly backwards once the user has resized it: they told us
   * how big they want this panel, and re-imposing a full-height one on every
   * open ignores the answer. So a remembered size wins, and the fit is what
   * happens when there is nothing to remember.
   *
   * Read once, synchronously, alongside the geometry it replaces: computing it in
   * an effect would paint the old size first and snap.
   */
  const fitted = useRef(
    fitOnOpen && !remembered && canvasRef.current
      ? fitToCanvas(canvasRef.current, initW, initH, minW, minH)
      : null,
  ).current;

  const startW = openingSide(fitted?.w, remembered?.w, minW, initW);
  const startH = openingSide(fitted?.h, remembered?.h, minH, initH);

  // A stored 'max' is deliberately not restored — reopening a widget fullscreen
  // over the canvas is a surprise, and only the canvas may own that state.
  // Endless-canvas switch (Appearance): read here rather than threaded through
  // every widget's props — the shell is the only consumer, and the hook's
  // change-event sync flips every mounted shell live.
  const { unlocked } = useCanvasUnlock();
  // Opt-in (Appearance): let the view's size cap a window. OFF by default — a
  // window then keeps the size it was given, and zooming leaves it alone.
  const { capped } = useWidgetViewportCap();
  const host = useWidgetHost();
  // One modal for the whole window, addressed by surface (see bugReportContext).
  // `available` is false when nothing is mounted to answer, and then no button
  // is drawn at all.
  const bugReport = useBugReport();
  const { t } = useI18n();

  const [mode, setMode] = useState<'normal' | 'mini' | 'max'>(openingMode(remembered));
  /**
   * Rolled up to a view of its OWN — the chat's orb rather than a bar with a
   * name on it. Read this early: it decides how small the resize may go, and
   * the resize is wired long before the render.
   */
  const onMiniView = mode === 'mini' && !!miniView;
  const [isDragging, setIsDragging] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const [closing, setClosing] = useState(false);
  const [activeResizeDir, setActiveResizeDir] = useState<ResizeDirection | null>(null);
  const othersRef = useRef(others);
  othersRef.current = others;

  // Create shared motion values at the top level
  const x = useMotionValue(fitted ? fitted.x : initialX);
  const y = useMotionValue(fitted ? fitted.y : initialY);
  /**
   * A window left rolled up on its own view reopens AS that view, so the motion
   * values start on the orb: they are what the resize handles drive, and a
   * square rendered from anything else could not be resized at all.
   */
  const width = useMotionValue(openingMotionSide(remembered, miniView, startW));
  const height = useMotionValue(openingMotionSide(remembered, miniView, startH));
  /** The size the window comes back to when it unrolls. */
  const openSizeRef = useRef({ w: startW, h: startH });

  // Track the canvas size so an oversized widget is capped to it (kept fully
  // visible, header reachable) instead of overflowing past the bottom edge.
  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  useEffect(function trackCanvasSize() {
    const el = canvasRef.current;
    if (!el) return;
    const update = () => {
      setCanvasSize(prev => {
        const w = el.clientWidth, h = el.clientHeight;
        // Bail when unchanged so the observer can't drive a re-render loop.
        return (prev.w === w && prev.h === h) ? prev : { w, h };
      });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [canvasRef]);

  /**
   * The committed zoom, so the caps below are expressed in WORLD units: at 50%
   * the viewport shows twice as many world pixels, so a widget may render twice
   * as tall before it starts falling off the screen. Event-driven (commit time),
   * never per pan frame.
   */
  const zoom = useCanvasZoom();

  /**
   * Far enough that this window can no longer say what it is. Same threshold
   * and same hysteresis as the widgets that swap their own content out — one
   * distance, one answer everywhere, or the board would change its mind in
   * pieces as you scroll.
   */
  const far = useFarView(id);

  /** Whether the distant glyph is wanted at all — OFF unless asked for. */
  const { farGlyph } = useWidgetFarGlyph();

  /**
   * A window rolled up to a view of its OWN is a square, sized on its own
   * number: one pair of w/h cannot remember both an open chat and its orb, and
   * resizing the orb must not come back as the chat's new size.
   */
  const [miniSize, setMiniSize] = useState(() => remembered?.miniSize ?? MINI_VIEW_SIZE);
  /**
   * Pointer over a window that is currently showing SCENERY — its rolled-up
   * view, or a distance view it declared as such. Tracked only there (handlers
   * on every widget would re-render each shell on every mouse crossing of the
   * board) and used to bring the title bar back, because the ▲ and the ✕ still
   * have to be aimed at.
   */
  const [hoveringBare, setHoveringBare] = useState(false);

  // Every size report also lands in the geometry store, so the next open starts
  // here. Wraps SpatialCanvas's own callback rather than replacing it — the canvas
  // still needs the live size for snapping and for its layout autosave.
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const miniViewRef = useRef(!!miniView);
  miniViewRef.current = !!miniView;
  const reportResize = useCallback(function reportResizeImpl(w: number, h: number) {
    // Resizing the ORB writes the orb's number and leaves the window's alone —
    // otherwise unrolling the chat would give back the size of its icon. The
    // open size is not readable from the motion values here: while rolled up
    // they ARE the orb, which is what makes the resize live at all.
    if (modeRef.current === 'mini' && miniViewRef.current) {
      const side = Math.max(MINI_VIEW_MIN, Math.round(Math.min(w, h)));
      setMiniSize(side);
      width.set(side);
      height.set(side);
      const open = openSizeRef.current;
      saveWidgetGeometry(id, { w: open.w, h: open.h, mini: true, miniSize: side });
      onResizeEnd(side, side);
      return;
    }
    openSizeRef.current = { w, h };
    saveWidgetGeometry(id, { w, h, mini: modeRef.current === 'mini' });
    onResizeEnd(w, h);
  }, [id, onResizeEnd, width, height]);

  // Sync actual dimensions back to SpatialCanvas on mount so the snap
  // system always knows the real size of every widget — the RESTORED size, which
  // is what the canvas would otherwise never learn about.
  useEffect(() => { onResizeEnd(startW, startH); }, []); // eslint-disable-line

  // A fitted widget also tells the canvas where it put itself, or the layout
  // would keep — and later persist — the position it was opened from.
  useEffect(function reportFittedGeometry() {
    if (fitted) onDragEnd(fitted.x, fitted.y);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync if SpatialCanvas resets position/size (e.g. preset loaded).
  //
  // Skipped on mount for a fitted widget: this effect runs there too, and it
  // would immediately overwrite the position just computed from the canvas with
  // the stale one held in state — the panel would flash right, then jump back.
  const firstPosSync = useRef(true);
  useEffect(function syncPositionFromCanvas() {
    if (firstPosSync.current) {
      firstPosSync.current = false;
      if (fitted) return;
    }
    x.set(initialX);
    y.set(initialY);
  }, [initialX, initialY, x, y, fitted]);

  // initW/initH are per-widget constants, so this only fires for a widget that
  // computes them. Skipped on mount: running it there would overwrite the size we
  // just restored with the component's default.
  const firstSizeSync = useRef(true);
  useEffect(function syncSizeFromProps() {
    if (firstSizeSync.current) { firstSizeSync.current = false; return; }
    width.set(initW);
    height.set(initH);
  }, [initW, initH, width, height]);

  // A whole layout took over (boot restore or a preset): adopt the size it holds
  // for THIS widget. The canvas state alone could never reach us — the size lives
  // in a motion value seeded once at mount — so an already-open widget used to
  // ignore a loaded preset and keep whatever size it happened to have.
  useEffect(() => {
    const onLayoutApplied = (e: Event) => {
      const entry = (e as CustomEvent<LayoutAppliedDetail>).detail?.sizes?.find(s => s.id === id);
      if (!entry) return;
      const w = Math.max(entry.w, minW);
      const h = Math.max(entry.h, minH);
      if (!Number.isFinite(w) || !Number.isFinite(h)) return;
      if (w === width.get() && h === height.get()) return;
      width.set(w);
      height.set(h);
      onResizeEnd(w, h);
    };
    window.addEventListener(LAYOUT_APPLIED_EVENT, onLayoutApplied);
    return () => window.removeEventListener(LAYOUT_APPLIED_EVENT, onLayoutApplied);
  }, [id, minW, minH, width, height, onResizeEnd]);

  // Grow the widget when its content needs more room (e.g. the chat history
  // sidebar opens). Never shrinks, so a manual resize the user made is kept.
  useEffect(function growToEnsuredWidth() {
    if (!ensureMinWidth) return;
    if (width.get() >= ensureMinWidth) return;
    const cap = canvasSize.w > 0 ? canvasSize.w : ensureMinWidth;
    const target = Math.min(ensureMinWidth, cap);
    width.set(target);
    // Nudge left if growing would push the widget past the right edge.
    // Unlocked canvas: there is no right edge — grow in place, never reposition.
    if (!unlocked && canvasSize.w > 0 && x.get() + target > canvasSize.w) {
      const nx = Math.max(0, canvasSize.w - target);
      x.set(nx);
      onDragEnd(nx, y.get());
    }
    reportResize(target, height.get());
  }, [ensureMinWidth, canvasSize.w]); // eslint-disable-line

  const { onPointerDown: onResizeDown } = useResize(
    // An orb may go far smaller than a window: 240×200 is a floor for something
    // that has to hold a toolbar and a scroll area, and this holds neither.
    x, y, width, height,
    onMiniView ? MINI_VIEW_MIN : minW,
    onMiniView ? MINI_VIEW_MIN : minH,
    canvasRef, reportResize, onDragEnd, setIsResizing, setActiveResizeDir,
    unlocked,
  );

  const getSize   = useCallback(() => ({
    w: width.get(),
    // A window rolled up to a view of its own is a square, not a header bar —
    // the snap system would otherwise align the board against a 36px ghost.
    h: mode === 'mini' && !miniView ? HEADER_H : height.get(),
  }), [width, height, mode, miniView]);

  const getOthers = useCallback(() => othersRef.current, []);

  const { onPointerDown: onDragDown } = useDrag(
    x, y,
    getSize, canvasRef, getOthers, onDragEnd, onGuide, setIsDragging,
    unlocked,
  );
  // A press on the chrome also tells the distance rule « this window » (a
  // window left in its far layout wakes when grabbed, see useFarView), then
  // starts the drag exactly as before.
  const onHeaderDown = useCallback((e: React.PointerEvent) => {
    notifyWidgetChromePress(id);
    onDragDown(e);
  }, [id, onDragDown]);

  // A window carried by hand (gesture/windowGrip.ts): a pinch on its top-left
  // corner takes it, the hand moves it, opening the pinch puts it down and
  // saves it like a drag of the title bar. A maximised window stays put.
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  useEffect(() => {
    const onMove = (e: Event) => {
      const req = (e as CustomEvent<WindowMoveRequest>).detail;
      if (!req || req.id !== id || mode === 'max') return;
      if (req.phase === 'start') { onFocus?.(); return; }
      if (req.phase === 'end') { onDragEnd(x.get(), y.get()); return; }
      if (!Number.isFinite(req.dx) || !Number.isFinite(req.dy)) return;
      const z = zoomRef.current > 0 ? zoomRef.current : 1;
      let nx = x.get() + req.dx / z;
      let ny = y.get() + req.dy / z;
      // The bounded board keeps its windows on it, like a title-bar drag.
      if (!unlocked) { nx = Math.max(0, nx); ny = Math.max(0, ny); }
      x.set(nx);
      y.set(ny);
    };
    window.addEventListener(GESTURE_WINDOW_MOVE_EVENT, onMove);
    return () => window.removeEventListener(GESTURE_WINDOW_MOVE_EVENT, onMove);
  }, [id, mode, x, y, onFocus, onDragEnd, unlocked]);

  const handleModeChange = (next: 'normal' | 'mini' | 'max') => {
    const wasMiniView = mode === 'mini' && !!miniView;
    setMode(next);
    // Leaving the rolled-up state also leaves the hover that reveals its chrome.
    if (next !== 'mini') setHoveringBare(false);
    // A window with its own rolled-up view swaps SIZES as it rolls: the motion
    // values carry the orb while it is rolled up, and the open size waits in
    // the ref. Done here rather than in an effect, so the two are never on
    // screen with the wrong one of the pair.
    if (miniView) {
      if (next === 'mini' && !wasMiniView) {
        openSizeRef.current = { w: width.get(), h: height.get() };
        width.set(miniSize);
        height.set(miniSize);
      } else if (next !== 'mini' && wasMiniView) {
        width.set(openSizeRef.current.w);
        height.set(openSizeRef.current.h);
      }
    }
    // Remember the roll-up too, but never 'max' (see the mode state above).
    if (next !== 'max') {
      const open = miniView ? openSizeRef.current : { w: width.get(), h: height.get() };
      saveWidgetGeometry(id, { w: open.w, h: open.h, mini: next === 'mini' });
    }
    onModeChange?.(next);
    // And ALWAYS the canvas itself, through the host. A maximized widget must
    // neutralize the plane's pan/zoom, or its inset:0 fills the TRANSFORMED
    // plane instead of the viewport — with the view panned 2 300px down, that
    // is a fullscreen app rendered 2 300px below the fold. This must not depend
    // on the widget component in between forwarding a prop (widgetHost).
    host.onModeChange?.(id, next);
  };

  /**
   * A fullscreen window that leaves the board says so on its way out.
   *
   * 🪤 The mode lives here, the plane's neutralization lives in the canvas, and
   * only `handleModeChange` keeps the two in step. A shell unmounted while in
   * 'max' (an error boundary's retry, a hot reload, any remount that is not the
   * ✕) used to leave the canvas believing that window was still fullscreen:
   * plane neutralized, rail folded, while the shell that came back was a plain
   * window at its stored world position. On a top dock that read as a
   * fullscreen app whose title bar and header were cut off under the dock,
   * narrower than the screen (field 2026-12-08, MascotStudio). Both sides now
   * end in 'normal'. Through refs (`modeRef` is the one declared above): the
   * cleanup must see the LAST mode and host, and must run once, at unmount.
   */
  const hostRef = useRef(host);
  hostRef.current = host;
  useEffect(() => () => {
    if (modeRef.current === 'max') hostRef.current.onModeChange?.(id, 'normal');
  }, [id]);

  // A mode asked from OUTSIDE — a spoken or typed "mets en plein écran" /
  // "taille normale" (lib/keybindings.requestWidgetMode). The canvas resolved
  // which window and answered; the mode is this shell's, so it takes the same
  // path as a click on its own button. Through a ref: `handleModeChange` is
  // rebuilt every render, and the listener must not be.
  const handleModeChangeRef = useRef(handleModeChange);
  handleModeChangeRef.current = handleModeChange;
  useEffect(() => {
    const onMode = (e: Event) => {
      const req = widgetModeFromEvent(e);
      if (!req || req.id !== id) return;
      handleModeChangeRef.current(req.mode);
    };
    window.addEventListener(WIDGET_MODE_EVENT, onMode);
    return () => window.removeEventListener(WIDGET_MODE_EVENT, onMode);
  }, [id]);

  // Reverse-boot: play a brief "power down" (the neural core collapsing) before
  // the widget is actually removed. Mirror of the BootSplash power-up. Honors
  // reduced-motion by closing immediately.
  //
  // 🚨 The timer is HELD and cancelled on unmount (rule 10/13). `onClose` asks
  // the canvas to hide the widget with THIS id, and the canvas answers against
  // whatever it is showing when the call lands — which, half a second later,
  // may not be the same board: desktop keys are `${worldKey}:${id}`, so a
  // desktop switch unmounts every shell and mounts the other world's. Ids are
  // unique WITHIN a desktop and never between them (doc 95), so closing `notes`
  // on the pro board and switching to perso inside 520 ms closed the perso
  // `notes` too — and `markDirty` persisted it.
  const closeTimerRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
  }, []);
  // Read through a ref so a new `beforeClose` closure each render does not
  // rebuild `handleClose`.
  const beforeCloseRef = useRef(beforeClose);
  useEffect(() => { beforeCloseRef.current = beforeClose; });
  const handleClose = useCallback(function handleCloseImpl() {
    if (closing) return;
    const powerDown = () => {
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { onClose(); return; }
      setClosing(true);
      closeTimerRef.current = window.setTimeout(onClose, POWER_DOWN_MS);
    };
    const gate = beforeCloseRef.current;
    if (gate) { gate(powerDown); return; }
    powerDown();
  }, [closing, onClose]);

  const isMax  = mode === 'max';
  const isMini = mode === 'mini';
  // Hidden while another window is fullscreen above it (fullscreenCover).
  const cover = fullscreenCover(isMax, zIndex, host.fullscreenZ);
  /**
   * The window is showing something SELF-CONTAINED: its own rolled-up view, or
   * a distance view it declared as scenery. It then drops its whole container —
   * a plate around an orb is a box around something that already has a shape —
   * except under the pointer, where the ▲ and the ✕ still have to be aimed at.
   */
  const selfContained = onMiniView || (far && bareFarView);
  /** The fold mark's height, from the orb's side: 9%, kept between 14 and 26px. */
  const foldMarkPx = Math.round(Math.max(14, Math.min(26, miniSize * 0.09)));
  /**
   * What the pointer brings back, and what it does NOT.
   *
   * Restoring the whole plate on hover put the window back the moment you
   * reached for a resize handle, so the one thing you were trying to judge —
   * how big the orb should be — was hidden by the frame you were using to
   * change it (field 2026-08-28, Tony: "je peux pas redimensionner juste
   * l'orbe"). Scenery therefore keeps NO fill, no shadow and no blur, ever.
   * Hovering adds a hairline and the title bar: the outline of what you are
   * about to resize, and the two buttons you might be aiming at. Nothing else.
   *
   * Held through the resize as well as the hover — the pointer leaves the box
   * the instant you drag a corner outward.
   */
  const showBareChrome = selfContained && (hoveringBare || isResizing);
  const interacting = isDragging || isResizing;

  // Flag the body while this widget is being dragged/resized → backgrounds pause
  // their animation so the compositor isn't re-painting an animated backdrop on
  // every interaction frame. Balanced: cleanup decrements only when it was set.
  useEffect(function markBodyInteracting() {
    if (!interacting) return;
    setBodyInteracting(true);
    return () => setBodyInteracting(false);
  }, [interacting]);

  /**
   * The halo's thickness in WORLD units — what `HEADER_HIT_PAD_PX` costs at the
   * zoom the board is actually at.
   */
  const hitPad = Math.min(HEADER_HIT_PAD_MAX, Math.round(HEADER_HIT_PAD_PX / Math.max(zoom, 0.05)));

  return (
    <motion.div
      // The widget's identity in the DOM. Every widget goes through this shell,
      // so this is the one place an outside observer (the render E2E) can name a
      // widget without depending on its translated title or its z-order.
      data-widget-id={id}
      // Read by the spread gesture: full screen, or back (windowGrip/spreadGesture).
      data-widget-mode={mode}
      onPointerDownCapture={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest('select, option')) return;
        onFocus?.();
      }}
      style={isMax
        // "Max" fills the CANVAS (not the viewport): position:absolute inset:0 is
        // relative to the canvas, which the shell stacks beside the rail on
        // whichever edge it is docked (useNavSide) — so it never covers the
        // menu. The rail's own fold under a fullscreen window is decided by
        // `railFoldsUnderFullscreen`. It keeps its managed zIndex
        // (the highest, since maximizing focuses it) instead of a hardcoded 9999,
        // so it sits above the current widgets yet a widget opened afterwards
        // (higher zCounter) can still layer on top. x/y:0 neutralizes the leftover
        // drag transform so inset:0 isn't offset by the last dragged position.
        // pointerEvents 'auto' is explicit because the world layer that hosts
        // every widget on the canvas is pointer-transparent (SpatialCanvas): the
        // empty plane must let pan gestures fall through, the widgets must not.
        ? { x: 0, y: 0, position: 'absolute', inset: 0, zIndex, touchAction: 'none', pointerEvents: 'auto' }
        : { x, y, position: 'absolute', zIndex, top: 0, left: 0, touchAction: 'none', pointerEvents: 'auto' }}
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.94 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
    >
      {/* ── The title bar's reach ────────────────────────────────────────────
          An invisible band around the header (around the whole square, when the
          window is rolled up into a view of its own). It answers to the same
          two gestures the bar does — drag to move, double-click to roll — so a
          press that lands a few pixels off still does what it meant to, instead
          of falling through to the plane and triggering the canvas travel
          gesture.

          Rendered BEFORE the panel and out of flow: the panel paints over it
          and keeps every press on its own surface, so this only ever catches
          what would otherwise have missed. Being absolutely positioned, it also
          leaves the widget's measured box alone — fitAll and the focus trip read
          that box, and a halo folded into it would frame every window loose. */}
      <ShellHeaderHit handleModeChange={handleModeChange} hitPad={hitPad} isMax={isMax} isMini={isMini} onHeaderDown={onHeaderDown} selfContained={selfContained} />

      <motion.div
        className="mnemo-widget-panel"
        // Read by the themes that draw on the shell itself (HUD's corner
        // brackets, globals.css): a chromeless window gets none, the focused
        // one gets them lit.
        data-widget-bare={selfContained ? '' : undefined}
        data-widget-active={isActive ? '' : undefined}
        data-widget-behind-fullscreen={cover.attr}
        style={panelStyle({ canvasSize, capped, cover, height, interacting, isActive, isMax, isMini, isResizing, miniView, selfContained, showBareChrome, unlocked, width, zoom })}
      onMouseEnter={selfContained ? () => setHoveringBare(true) : undefined}
      onMouseLeave={selfContained ? () => setHoveringBare(false) : undefined}
      >

        {/* ── The window's own rolled-up view ────────────────────────────
            Filling the square, under a title bar that only shows itself when
            the pointer is there. Dragging works from anywhere on it — a chat
            collapsed to an orb is something you push around the board, and
            hunting for an invisible 36px strip to move it is not a gesture.
            Double-click unrolls, which is what the title bar has always done. */}
        <ShellMiniView foldMarkPx={foldMarkPx} handleModeChange={handleModeChange} miniView={miniView} onHeaderDown={onHeaderDown} onMiniView={onMiniView} t={t} />

        {/* ── Header ─────────────────────────────────────────────────────────
            Over the rolled-up view rather than beside it: the square belongs to
            the widget, and the shell's controls are a layer that fades in. */}
        <ShellHeaderLayer bugReport={bugReport} canMaximize={canMaximize} canReportBug={canReportBug} handleClose={handleClose} handleModeChange={handleModeChange} headerActions={headerActions} icon={icon} id={id} isMax={isMax} isMini={isMini} onHeaderDown={onHeaderDown} onMiniView={onMiniView} selfContained={selfContained} showBareChrome={showBareChrome} t={t} title={title} zoom={zoom} />

        {/* ── Content ─────────────────────────────────────────────────────── */}
        <ShellBody activeResizeDir={activeResizeDir} isDragging={isDragging} isMini={isMini} isResizing={isResizing}>{children}</ShellBody>

        {/* ── Identity, at a distance ────────────────────────────────────────
            Only for a window with nothing else to say from far away:
              - a widget with its own far view already says what it is, and a
                glyph over it covers the readout it built for this exact
                distance (field 2026-08-26, over the diagnostics and the Hub);
              - the DEFAULT glyph identifies nothing, since every cartridge
                window wears it;
              - mini has no body left to wash, and a maximized widget is not
                far away (the canvas neutralizes its zoom, so `far` is false
                there anyway — the guard says so out loud);
              - and OFF unless the human turned it on in Appearance: a board
                you arranged yourself is a place you already know, so the wash
                helps the boards that are not yours and reads as a malfunction
                on the ones that are. */}
        <ShellOverlays activity={activity} canResize={canResize} closing={closing} far={far} farGlyph={farGlyph} hasFarView={hasFarView} icon={icon} isMax={isMax} isMini={isMini} onMiniView={onMiniView} onResizeDown={onResizeDown} zoom={zoom} />
      </motion.div>
    </motion.div>
  );
}

/** The title bar's reach: an invisible band answering to the bar's own gestures. */
function ShellHeaderHit({ handleModeChange, hitPad, isMax, isMini, onHeaderDown, selfContained }: {
  handleModeChange: (next: 'normal' | 'mini' | 'max') => void;
  hitPad: number;
  isMax: boolean;
  isMini: boolean;
  onHeaderDown: (e: React.PointerEvent) => void;
  selfContained: boolean;
}) {
  return (
    <>
      {!isMax && (
        <div
          data-widget-header-hit=""
          aria-hidden="true"
          onPointerDown={onHeaderDown}
          onDoubleClick={() => handleModeChange(isMini ? 'normal' : 'mini')}
          style={{
            position: 'absolute',
            top: -hitPad,
            left: -hitPad,
            right: -hitPad,
            ...(selfContained
              ? { bottom: -hitPad }
              : { height: HEADER_H + hitPad * 2 }),
            background: 'transparent',
            cursor: 'grab',
          }}
        />
      )}
    </>
  );
}

/** The panel's own surface: size, cap, theme surface, border and motion (see the notes inline). */
function panelStyle({ canvasSize, capped, cover, height, interacting, isActive, isMax, isMini, isResizing, miniView, selfContained, showBareChrome, unlocked, width, zoom }: {
  canvasSize: { w: number; h: number };
  capped: boolean;
  cover: ReturnType<typeof fullscreenCover>;
  height: MotionValue<number>;
  interacting: boolean;
  isActive: boolean;
  isMax: boolean;
  isMini: boolean;
  isResizing: boolean;
  miniView: ReactNode;
  selfContained: boolean;
  showBareChrome: boolean;
  unlocked: boolean;
  width: MotionValue<number>;
  zoom: number;
}): MotionStyle {
  return {
    ...cover.style,
    width:  isMax ? '100%' : width,
    height: isMax ? '100%' : (isMini && !miniView) ? HEADER_H : height,
    // Never exceed what the viewport can SHOW: an oversized widget renders
    // capped, so its own scroll area takes over and its bottom rows stay
    // reachable — instead of the panel running off the screen with nothing
    // left to scroll (the content fits the widget; the widget does not fit
    // the screen). On the unlocked plane the ceiling is in world units, so
    // zooming out gives the widget its full size back: this is a CSS cap,
    // it never rewrites the stored geometry.
    // Off by default: measuring the ceiling against the zoom means a window
    // visibly shrinks as you zoom in, which reads as the board resizing your
    // windows behind your back. Whoever wants the fit turns it on.
    maxWidth:  viewportCap(isMax || !capped, canvasSize.w, unlocked, zoom),
    maxHeight: viewportCap(isMax || isMini || !capped, canvasSize.h, unlocked, zoom),
    // The theme's window surface (globals.css): opaque in every theme but
    // Glass. A maximized window keeps the same surface: under Glass the
    // opaque panel it used to take turned the whole window grey the moment
    // it went full screen, while the same window on the board was the
    // wallpaper's colour. `opaque` is not read here: every theme's panel is
    // opaque already, and in Glass the blur is what keeps a dense readout
    // legible.
    background: selfContained ? 'transparent' : 'var(--widget-panel-bg)',
    // `none` in every theme but Glass: an opaque panel has nothing behind
    // it left to blur, and the effect would be pure compositor cost. Glass
    // keeps it while dragging, or the windows below would ghost through.
    backdropFilter: selfContained ? 'none' : 'var(--widget-backdrop)',
    willChange: interacting ? 'width, height, transform' : 'auto',
    border: isMax || (selfContained && !showBareChrome) ? 'none' : `1px solid ${isActive ? 'var(--widget-active-border)' : 'var(--border-subtle)'}`,
    // The theme's corner (globals.css): 14px everywhere but HUD, which is square.
    borderRadius: isMax ? 0 : 'var(--widget-shell-radius)',
    boxShadow: isMax || selfContained ? 'none' : (isActive ? 'var(--widget-active-shadow)' : 'var(--shadow-widget)'),
    display: 'flex', flexDirection: 'column',
    overflow: 'hidden', position: 'relative',
    userSelect: 'none',
    transition: isResizing
      ? 'none'
      : 'height 180ms cubic-bezier(0.16,1,0.3,1), border-radius 180ms ease, border-color 160ms ease, box-shadow 160ms ease, background-color 160ms ease',
  };
}

/** The window's own rolled-up view, with its fold mark. */
function ShellMiniView({ foldMarkPx, handleModeChange, miniView, onHeaderDown, onMiniView, t }: {
  foldMarkPx: number;
  miniView: ReactNode;
  handleModeChange: (next: 'normal' | 'mini' | 'max') => void;
  onHeaderDown: (e: React.PointerEvent) => void;
  onMiniView: boolean;
  t: ReturnType<typeof useI18n>['t'];
}) {
  return (
    <>
      {onMiniView && (
        <div
          data-widget-mini-view=""
          onPointerDown={onHeaderDown}
          onDoubleClick={() => handleModeChange('normal')}
          style={{
            position: 'absolute', inset: 0,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'grab', overflow: 'hidden',
          }}
        >
          {miniView}
          {/* The fold mark. Rolled up, the chat is the SAME orb it shows from
              across the board, and the two states answer to different
              gestures: the distance wakes with the wheel, a roll-up only with
              a double-click or the ▲. Field 2026-09-22 ("ma vue farview ne se
              débloque pas dans le chat"): the window was rolled up at 86%
              zoom and nothing on screen said so, so the zoom looked broken.
              The pip carries the unroll glyph — it names the gesture that
              works here, not a state word. Sized on the orb's own number so
              it neither covers a 56px mark nor vanishes on a 560px landmark.
              Not inside `miniView`: the widget does not know it is rolled
              up, the shell does, and any future rolled-up view needs it. */}
          <span
            data-widget-fold-mark=""
            role="img"
            aria-label={t('widget.rolledUp')}
            title={t('widget.rolledUp')}
            style={{
              position: 'absolute',
              bottom: '5%', left: '50%', transform: 'translateX(-50%)',
              height: foldMarkPx, minWidth: foldMarkPx, padding: '0 6px',
              borderRadius: 999,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: Math.round(foldMarkPx * 0.55), lineHeight: 1,
              color: 'var(--text-muted)',
              background: 'var(--bg-panel)',
              border: '1px solid var(--border-subtle)',
              // Over the orb's glow, never through it.
              zIndex: 1,
            }}
          >
            ▲
          </span>
        </div>
      )}
    </>
  );
}

/** The header, a layer over the rolled-up view when the window is chromeless. */
function ShellHeaderLayer({ bugReport, canMaximize, canReportBug, handleClose, handleModeChange, headerActions, icon, id, isMax, isMini, onHeaderDown, onMiniView, selfContained, showBareChrome, t, title, zoom }: {
  bugReport: ReturnType<typeof useBugReport>;
  canMaximize: boolean;
  canReportBug: boolean;
  handleClose: () => void;
  handleModeChange: (next: 'normal' | 'mini' | 'max') => void;
  headerActions: ReactNode;
  icon: string;
  id: WidgetId;
  isMax: boolean;
  isMini: boolean;
  onHeaderDown: (e: React.PointerEvent) => void;
  onMiniView: boolean;
  selfContained: boolean;
  showBareChrome: boolean;
  t: ReturnType<typeof useI18n>['t'];
  title: string;
  zoom: number;
}) {
  return (
    <>
      <div style={selfContained
        ? {
            position: 'absolute', top: 0, left: 0, right: 0, zIndex: 2,
            opacity: showBareChrome ? 1 : 0,
            pointerEvents: showBareChrome ? 'auto' : 'none',
            transition: 'opacity 140ms ease',
          }
        : undefined}
      >
        <WidgetShellHeader
          icon={icon}
          title={onMiniView ? '' : title}
          headerActions={selfContained ? undefined : headerActions}
          isMini={isMini}
          isMax={isMax}
          canMaximize={canMaximize}
          onHeaderDown={isMax ? undefined : onHeaderDown}
          onToggleMini={() => handleModeChange(isMini ? 'normal' : 'mini')}
          onToggleMax={() => handleModeChange(isMax ? 'normal' : 'max')}
          onClose={handleClose}
          onReportBug={bugReport.available && canReportBug
            ? () => bugReport.open({ surface: id, title })
            : undefined}
          reportBugLabel={t('feedback.bug.reportAction')}
          // Resolved here, where `t` already lives, so the header stays a
          // pure render — same shape `reportBugLabel` has always had.
          toggleMiniLabel={isMini ? t('widget.restore') : t('widget.minimize')}
          toggleMaxLabel={isMax ? t('widget.exitFullscreen') : t('widget.fullscreen')}
          closeLabel={t('widget.close')}
          zoom={zoom}
        />
      </div>
    </>
  );
}

/** The widget's own content, with the shield laid over it during a drag or a resize. */
function ShellBody({ activeResizeDir, children, isDragging, isMini, isResizing }: {
  activeResizeDir: ResizeDirection | null;
  children: ReactNode;
  isDragging: boolean;
  isMini: boolean;
  isResizing: boolean;
}) {
  return (
    <>
      {!isMini && (
        <div
          // The widget's own content, header excluded — what the E2E reads to
          // decide whether the widget RENDERED or is still showing a loader.
          data-widget-body=""
          style={{
            flex: 1, overflow: 'hidden', position: 'relative',
            display: 'flex', flexDirection: 'column',
            userSelect: 'text',
            WebkitUserSelect: 'text',
          }}>
          {children}
          {(isDragging || isResizing) && (
            <div style={{
              position: 'absolute',
              inset: 0,
              zIndex: 9999,
              background: 'transparent',
              cursor: isDragging ? 'grabbing' : getCursorForDir(activeResizeDir),
            }} />
          )}
        </div>
      )}
    </>
  );
}

/** What sits over the panel: the far glyph, the activity ring, the resize handles, the power-down. */
function ShellOverlays({ activity, canResize, closing, far, farGlyph, hasFarView, icon, isMax, isMini, onMiniView, onResizeDown, zoom }: {
  activity: WidgetActivity;
  canResize: boolean;
  closing: boolean;
  far: boolean;
  farGlyph: boolean;
  hasFarView: boolean;
  icon: string;
  isMax: boolean;
  isMini: boolean;
  onMiniView: boolean;
  onResizeDown: (e: React.PointerEvent, dir: ResizeDirection) => void;
  zoom: number;
}) {
  return (
    <>
      {farGlyph && far && !isMini && !isMax && !hasFarView && icon !== DEFAULT_WIDGET_ICON && (
        <WidgetFarGlyph icon={icon} />
      )}

      {/* ── Activity ring: the window's own state, readable from anywhere ──
          Its own layer rather than the panel's border, which already carries
          FOCUS: two signals sharing one border would overwrite each other.
          Drawn in WORLD pixels scaled by the zoom, so the ring that is a
          hairline up close is still a visible edge when the board is at 22% —
          which is the whole point of putting the state on the frame. */}
      {activity !== 'idle' && (
        <div
          className={`mnemo-widget-activity${activity === 'working' ? ' is-working' : ''}`}
          data-activity={activity}
          aria-hidden="true"
          style={{ boxShadow: `inset 0 0 0 ${activityRingPx(zoom)}px ${ACTIVITY_COLOR[activity]}` }}
        />
      )}

      {/* ── Resize handles ──────────────────────────────────────────────── */}
      {/* The orb is resizable too: it is scenery on a board, and how big a
          piece of scenery should be is the human's call, not a constant. */}
      {canResize && !isMax && (!isMini || onMiniView) && <WidgetShellResizeHandles onResizeDown={onResizeDown} />}

      {/* ── Power-down overlay (reverse boot) ──────────────────────────────── */}
      {closing && (
        <div className="widget-powerdown" aria-hidden="true">
          <div className="pd-brain"><InfinityLoader size={96} /></div>
        </div>
      )}
    </>
  );
}

/** `fitOnOpen`: docked right, full height, in world units (see the note at its call). Null on a canvas not laid out yet. */
function fitToCanvas(canvas: HTMLDivElement, initW: number, initH: number, minW: number, minH: number): { w: number; h: number; x: number; y: number } | null {
  const M = 20; // breathing room, and it keeps the drop shadow visible
  const cw = canvas.clientWidth;
  const ch = canvas.clientHeight;
  // Guard against a canvas that has not been laid out yet (0×0): a widget
  // sized from that would open as a sliver.
  if (cw < 200 || ch < 200) return null;
  // Clamped to the canvas alone. There used to be `maxW`/`maxH` props
  // that looked like they belonged here and were read NOWHERE — one
  // widget passed them (DetachedNoteWidget, 1400×1200) and nothing
  // applied them, so the surface promised a ceiling the shell has
  // never had. Removed rather than honoured: making one window obey a
  // rule none of the others follow is a behaviour change nobody asked
  // for, and it is a decision for a human, not a tidy-up.
  //
  // "Docked right, full height" is a SCREEN intention, but the shell
  // lives on the world plane (screen = world * zoom + pan). Computing
  // this in raw viewport coordinates put Settings entirely out of view
  // the moment the unlocked canvas had panned anywhere — it "opened"
  // invisibly, which read as opening then closing by itself.
  const pan = getCanvasPan();
  const z = getCanvasZoom();
  const w = Math.min(Math.max(initW, minW), (cw - M * 2) / z);
  const h = Math.min(Math.max(initH, minH), (ch - M * 2) / z);
  const screenX = Math.max(M, cw - w * z - M);
  return { w, h, x: (screenX - pan.x) / z, y: (M - pan.y) / z };
}

/** One side of the opening size: the fit wins, then the remembered size (floored), then the default. */
function openingSide(fit: number | undefined, kept: number | undefined, min: number, init: number): number {
  return fit !== undefined ? fit : kept !== undefined ? Math.max(kept, min) : init;
}

/** The panel's cap to what the viewport can show, in world units on the unlocked plane. */
function viewportCap(off: boolean, size: number, unlocked: boolean, zoom: number): number | undefined {
  return off || !size ? undefined : (unlocked ? size / zoom : size);
}

/** Where a motion side starts: on the orb for a window left rolled up on its own view, else the opening size. */
function openingMotionSide(remembered: WidgetGeometry | null, miniView: ReactNode, start: number): number {
  const miniStart = remembered?.miniSize ?? MINI_VIEW_SIZE;
  const startsOnMiniView = remembered?.mini === true && !!miniView;
  return startsOnMiniView ? miniStart : start;
}

/** The mode a window reopens in: rolled up if it was closed rolled up. A stored 'max' is never restored. */
function openingMode(remembered: WidgetGeometry | null): 'normal' | 'mini' {
  return remembered?.mini ? 'mini' : 'normal';
}
