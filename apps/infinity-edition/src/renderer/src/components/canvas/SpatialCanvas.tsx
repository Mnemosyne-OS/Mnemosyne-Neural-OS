// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { Suspense, useState, useRef, useCallback, useEffect, type ReactNode } from 'react';
import { takeAvatarStudioAfterOnboarding } from '../../lib/avatarStudioAfterOnboarding';
import { takeWalletAfterOnboarding } from '../../lib/walletAfterOnboarding';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { motion, useMotionValue, animate } from 'framer-motion';
import { useLayoutPersistence, applyLayoutSizes, type PersistedWidget } from '../../hooks/useLayoutPersistence';
import { useI18n } from '../../i18n/useI18n';
import { useBackground } from '../../theme/useBackground';
import { usePerfMode } from '../../theme/usePerfMode';
import { useCanvasUnlock, readCanvasUnlocked } from '../../theme/useCanvasUnlock';
import { useNavSide, shellDirection, railFoldsUnderFullscreen } from '../../theme/useNavSide';
import {
  setCanvasPan, setCanvasZoom, setCanvasNeutralized, attachCanvasElement, ensureVisiblePosition,
  markCanvasBootSettled,
  keepPlaneUnscrolled, planDoubleClickZoom, notePlanePress, planeDoubleClickTravels, setPlanePressHandler,
  getCanvasPan, getCanvasZoom, getCanvasViewport, setWidgetWorldRects, gridLayout, GRID_GAP,
  ZOOM_MIN, ZOOM_MAX, fitView, wakeFocusFit, frameWindows, clampWindowsToViewport, screenRectToWorld, cameraCueForMode, cameraCueForVisibility,
  WIDGET_FOCUS_EVENT, CANVAS_NUDGE_EVENT, CANVAS_ZOOM_NUDGE_EVENT, requestWidgetFocus,
  queueFocusTrip, stepFocusTrip, type FocusTrip, type FocusTripAsk,
  landBesideOrb, besideOrbFit, getOrbZone, getBrainZone,
  CANVAS_RECENTER_EVENT, CANVAS_DESKTOP_STEP_EVENT, announceWindowsOpened,
  type WorldRect, type PlanePress, type WidgetMode, type CanvasNudge,
  type CanvasRequestAnswer, type CanvasDesktopStepRequest,
} from './canvasPan';
import { blankWindowSpotId } from './windowBlankSpot';
import { useFrameFocusRaise } from './useFrameFocusRaise';
import { rememberView, type CanvasView } from './viewHistory';
import { useCloseUninstalledCartridges, useDesktops } from './desktops/useDesktops';
import { createRefusal, mergeCatalogueRows, type Desktop } from './desktops/desktopModel';
import { desktopByName, namedDesktopAction, showsUnroutedCards } from './desktops/desktopProject';
import { setBodyInteracting } from '../widgets/widgetShellInteraction';
import { reclaimOrnaments, useDecorDirty } from './ornaments/useOrnaments';
import { reclaimTodoPins } from '../widgets/todo/todoActions';
import CanvasOrnaments from './ornaments/CanvasOrnaments';
import TodoCanvasLayer from '../widgets/todo/TodoCanvasLayer';
import AgendaCanvasBridge from '../widgets/agenda/AgendaCanvasBridge';
import { setOrbConversationOpen } from '../../lib/notificationPrefs';

/**
 * Cockpit layers (doc 110) — OUTSIDE the boot graph. A board where nobody
 * pinned a card pays nothing for them: they are fetched the first time a pin
 * exists, which is either on disk at boot or announced by the store through
 * COCKPIT_CHANGE_EVENT (the literal is mirrored in cockpitStore.ts and pinned
 * by its test, so it cannot drift silently).
 */
const CockpitPlaneLayer = lazyWithRetry(() => import('./cockpit/CockpitPlaneLayer'));
const CockpitHudLayer = lazyWithRetry(() => import('./cockpit/CockpitHudLayer'));
const DesktopLicenseWall = lazyWithRetry(() => import('./desktops/DesktopLicenseWall'), { name: 'DesktopLicenseWall' });
/** Beside each open app window, the sentences it takes by voice (doc 149 §19); fetched once an app window is open. */
const VoiceCommandsLayer = lazyWithRetry(() => import('./VoiceCommandsLayer'));
const BuiltinAppsAgentActions = lazyWithRetry(() => import('./builtinApps/BuiltinAppsAgentActions'));
// The Guard's ears (doc 152): the microphone while armed, primary window only.
const GuardEngine = lazyWithRetry(() => import('./guard/GuardEngine'));
const SentinelScreen = lazyWithRetry(() => import('./guard/SentinelScreen'));
// What the orb taken out of Mnemosyne asks of the board (doc 156), replayed here.
const FloatingOrbRelayReceiver = lazyWithRetry(() => import('../shell/floatingOrb/FloatingOrbRelayReceiver'));
// The orb fixed on this screen, and « keep this window on top » (doc 156 lots 2-3).
const ScreenOrb = lazyWithRetry(() => import('../shell/floatingOrb/ScreenOrb'));
// The orb the rail's button calls, and the one resting on an empty desktop (doc 159).
const SummonedOrb = lazyWithRetry(() => import('../shell/floatingOrb/SummonedOrb'));
// [DOC-31 §14.14] Opens the orb studio when an orb's gear asks: one host for the board.
const OrbStudioHost = lazyWithRetry(() => import('../shell/floatingOrb/OrbStudioHost'));
// [doc 31 §14.16] A local model picked on the orb's ring loads here, over the board.
const OrbModelLoadHost = lazyWithRetry(() => import('../shell/floatingOrb/OrbModelLoadHost'));
const CartridgeMailDialog = lazyWithRetry(() => import('../shell/CartridgeMailDialog'));
// [DOC-31 §14.14] The far view explained once, after onboarding.
const FarViewIntro = lazyWithRetry(() => import('./FarViewIntro'));
// [DOC-265] The chubi that walk on the screen for the agent conversations.
const ChubiSwarmLayer = lazyWithRetry(() => import('./mascots/ChubiSwarmLayer'));
// [DOC-164] Scenarios: the chip on an empty desktop and the running scenario's panel.
const ScenarioHost = lazyWithRetry(() => import('./scenario/ScenarioHost'));
// [DOC-247] Interactive tours: the spotlight and ghost cursor over the real interface.
const TourHost = lazyWithRetry(() => import('../tours/TourHost'));
// [DOC-31 §14] The orb's continuous listen, whatever window or desktop is shown.
const OrbListenEngine = lazyWithRetry(() => import('../shell/floatingOrb/OrbListenEngine'));
const WidgetOnTopBridge = lazyWithRetry(() => import('./WidgetOnTopBridge'));
const COCKPIT_CHANGE_EVENT = 'mnemo:cockpit-changed';
/** "Tidy everything" tells the cockpit layer to lay its cards out again — same
 *  mirror, same reason, same test. */
/** The board « Open the Dev desktop » opens or creates (doc 131). A name, like any board. */
const DEV_DESKTOP_NAME = 'Dev';
/** The creator dashboard's four windows, opened with the Dev desktop. */
const DEV_DESK_WINDOWS = ['dev-stats', 'dev-apps-published', 'dev-apps-work', 'dev-kanban'] as const;
/** Cartridges opened with the Dev desktop (Ariadne: the agents' transcripts, doc 93). */
const DEV_DESK_CARTRIDGES = ['@mnemosyne-plugins/ariadne'] as const;

/** Opens the Dev desktop's cartridges on the active board; lazy, off the boot graph. */
function openDevDeskCartridges(): void {
  void import('../widgets/launchApp').then(async ({ launchAppById }) => {
    for (const id of DEV_DESK_CARTRIDGES) {
      const r = await launchAppById(id, { quiet: true });
      if (!r.success) console.warn(`[CANVAS] the Dev desktop opened without ${id}: ${r.error ?? 'FAILED'}`);
    }
  }, (err: unknown) => console.error('[CANVAS] could not load the app launcher for the Dev desktop:', err));
}
const COCKPIT_ARRANGE_EVENT = 'mnemo:cockpit-arrange';
const COCKPIT_PINS_KEY = 'mnemo_cockpit_pins_v1';

/**
 * The blank-desktop line. Lazy for the same reason the cockpit layers are: a
 * board that has windows on it never mounts this, so it has no business in the
 * first paint (bootImportsDrift). It is fetched on the frame a desktop becomes
 * empty, which is never boot — a restored layout has windows.
 */
const EmptyDeskAsk = lazyWithRetry(() => import('./ask/EmptyDeskAsk'));
/** "Ctrl + wheel to zoom out", offered when someone clicks one spot again and again. */
const ZoomHint = lazyWithRetry(() => import('./ZoomHint'));
/** The plane's right-click menu, and the shortcut dialog it carries: both mount
 *  on a gesture and nothing else, so neither belongs in a first paint. */
const CanvasPlaneMenu = lazyWithRetry(() => import('./CanvasPlaneMenu'));

/** Any pin persisted from a previous session? Read once, at mount. */
function cockpitPinsOnDisk(): boolean {
  try {
    const raw = localStorage.getItem(COCKPIT_PINS_KEY);
    return !!raw && raw !== '{}';
  } catch (err) {
    console.warn('[cockpit] could not read pins at boot:', err);
    return false;
  }
}
import BackgroundLayer from './BackgroundLayer';
import CanvasViewControls from './CanvasViewControls';
import CanvasWidgets, {
  INITIAL_WIDGETS,
  type WidgetId,
  type WidgetState,
} from './CanvasWidgets';
import { nextZ, currentZ, setZCounter, compactZ, WIDGET_Z_CEILING } from './canvasZOrder';
import { useCanvasOpenEvents } from './useCanvasOpenEvents';
import { resolveOpenWidget, isChatWidgetId } from './dockTarget';
import { withoutFocusedNode } from './focusedNodeRow';
import NavBar from '../shell/NavBar';
import CommandPalette, { type PaletteEntry } from '../shell/CommandPalette';
import { stopOrbListen, useOrbListenActive } from '../shell/floatingOrb/orbListenStore';
import { ORB_KEEP_EVENT, summonedOrbMount } from '../shell/floatingOrb/summonedOrbModel';
/**
 * The assistant renders nothing until the orb is opened, yet it carried the
 * whole voice layer (orb, turn pipeline, the TTS engines and their chunking)
 * into every boot. Lazy, and mounted on the FIRST open only — see
 * assistantMounted for why it then stays.
 */
const VoiceAssistant = lazyWithRetry(() => import('../shell/voice/VoiceAssistant').then(m => ({ default: m.VoiceAssistant })), { name: 'VoiceAssistant' });
import { useKeyboardShortcuts } from '../../hooks/useKeyboardShortcuts';
import {
  ALL_ACTIONS, loadKeybindings, formatCombo, KEYBINDINGS_CHANGED_EVENT, VOICE_ACTION_EVENT, ORB_SUMMON_EVENT, voiceActionFromEvent, requestVoiceAction,
  WINDOW_OP_EVENT, windowOpFromEvent, requestWidgetMode, type Keybindings, type OrbSummonDetail,
} from '../../lib/keybindings';
import { OPEN_SETTINGS_EVENT } from '../../lib/settingsDeepLink';
import { CARTRIDGE_BOARD_EVENT, CARTRIDGE_BOARD_LEAVE_EVENT, boardClosedWith, centreGroup, fillLayout, type CartridgeBoardDetail, type CartridgeLeaveDetail } from '../../lib/cartridgeBoard';
import { OPEN_DEV_DESKTOP_EVENT, OPEN_DEV_WINDOW_EVENT, DEV_WINDOW_IDS, type DevDesktopOutcome, type DevOutcomeDetail } from '../../lib/hubDeepLink';
import { OPEN_MESSAGES_EVENT, MESSAGES_WIDGET_ID } from '../../lib/founderMessages';
import { OPEN_TODO_EVENT, OPEN_AGENDA_EVENT, MY_DAY_DOCK_ID, openMyDay } from '../../lib/plannerDeepLink';
import { OPEN_RECORDER_EVENT } from '../../lib/recorderDeepLink';
/**
 * 🚨 LAZY on purpose, and it is not about the HUD's own size.
 *
 * Statically imported, it dragged `DocumentPrereqNotice` into the first paint,
 * which drags `settings/api/models.catalog` — the entire model catalogue, in
 * the boot chunk of every launch, for a component that renders `null` the
 * moment the quest is retired (doc 63 §13.10).
 *
 * The chain, traced 2026-09-04:
 *   main.tsx → App.tsx → SpatialCanvas → BetaQuestHud → DocumentPrereqNotice
 *            → settings/api/models.catalog
 *
 * `fallback={null}` is exact rather than lazy shorthand: a retired HUD renders
 * null anyway, so there is nothing to hold a space for.
 */
const BetaQuestHud = lazyWithRetry(() => import('../beta/BetaQuestHud'));
import CanvasCapture from './CanvasCapture';
import PlacementOverlay from './ornaments/PlacementOverlay';
import { screenToWorld } from './ornaments/stickerPlacement';
import type { PlaneMenuAt } from './planeMenuTarget';
import { isPlaneTarget } from './planeMenuTarget';
import { isInsideOrnamentNode } from './ornaments/ornamentSelection';
import type { WidgetRect } from '../../utils/snapUtils';
import type { FocusedNode } from '../widgets/chat/chatTypes';
import { BoardAgentActions } from './BoardAgentActions';
import { useLicensed } from '../../lib/useLicensed';
import { listWindows, windowLabel } from './boardAgent';
import { isFirstBoardSession } from '../../lib/firstBoardClock';

// Re-exported for the many widgets that import WidgetId from this module.
export type { WidgetId };

const IS_MAC = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);

/**
 * A layer of the canvas that must be able to fail alone: Suspense, and a
 * boundary that keeps the failure inside itself.
 *
 * Used for two kinds of child. The lazy ones, whose code arrives on its own
 * schedule, and the siblings that are imported eagerly but own lazy chunks of
 * their own (the background, the ornaments, the capture doors): a throw in any
 * of them reached App's boundary just the same, and took the board with it.
 * The extra Suspense around an eager child never suspends and costs nothing.
 *
 * Field 2026-09-12, through the widget door: one lazy chunk that failed to
 * fetch replaced the ENTIRE canvas with a crash screen, because the nearest
 * boundary above it was App's. These five overlays had the same shape — a bare
 * `<Suspense fallback={null}>` — so each was another door to a black desktop.
 * The plane, the windows and the dock do not depend on a HUD arriving.
 *
 * ⚠️ On failure the layer is ABSENT, and that is the lesser of two bad
 * answers, not a good one: for a layer a person just asked for (the voice
 * assistant is the case) nothing visibly happens, and only the journal says
 * why — `componentDidCatch` logs it under `name`, so a bug report carries it.
 * A card in its place needs a placement decision nobody has made; a black
 * desktop needed none. Not to be copied to a WINDOW, which shows a card
 * exactly where it would have been (CanvasWidgets).
 */
function CanvasLayer({ name, children }: { name: string; children: ReactNode }) {
  return (
    <Suspense fallback={null}>
      <ErrorBoundary fallbackLabel={name} surface={`canvas-layer:${name}`} wrapFallback={() => null}>
        {children}
      </ErrorBoundary>
    </Suspense>
  );
}

interface SpatialCanvasProps {
  onReset: () => void;
}



/** Boot mount cascade: delay between two consecutive widget mounts on layout restore. */
const CASCADE_STEP_MS = 180;

/**
 * Margin around a window the camera was asked to frame, in screen px. Wider
 * than fitAll's: framing everything wants the content to fill the view, while
 * framing ONE window wants it to sit in it.
 */
const FOCUS_PAD = 72;
/** How long after a hand gesture's last move the plane still counts as held (ms). */
const PLANE_HAND_QUIET_MS = 300;



/** What a cartridge board request reaches in the canvas. */
interface BoardContext {
  desktopsApiRef: React.MutableRefObject<ReturnType<typeof useDesktops> | null>;
  widgetsRef: React.MutableRefObject<WidgetState[]>;
  closeWidget: (id: WidgetId) => void;
  setWidgets: React.Dispatch<React.SetStateAction<WidgetState[]>>;
  boardReturnRef: React.MutableRefObject<Map<string, string>>;
  maximizedWidgetIdRef: React.MutableRefObject<WidgetId | null>;
  canvasRef: React.RefObject<HTMLDivElement>;
  glideTo: (x: number, y: number, z: number, duration?: number, remember?: boolean, spring?: boolean) => void;
}

/** What the person is looking at, in world px, when the board was asked for. */
interface BoardView { view: { w: number; h: number }; measured: boolean; cx: number; cy: number }

/** A cartridge asks for its board: on its own desktop, or HERE on the one shown. */
function openBoard(e: Event, b: BoardContext): void {
  const { desktopsApiRef } = b;
  const d = (e as CustomEvent<CartridgeBoardDetail>).detail;
  if (!d) return;
  const api = desktopsApiRef.current;
  if (!api) { d.outcome = 'unheard'; return; }
  const prefix = `plugin-${d.pluginId}-`;
  const ids = new Set(d.windows.map(w => prefix + w.id));
  // what the person is looking at now (world = (screen - pan) / zoom)
  const view = getCanvasViewport(), pan = getCanvasPan(), z = getCanvasZoom();
  const measured = view.w > 0 && view.h > 0 && Number.isFinite(z) && z > 0;
  const cx = measured ? (view.w / 2 - pan.x) / z : 0, cy = measured ? (view.h / 2 - pan.y) / z : 0;
  if (d.here) {
    boardHere(d, prefix, ids, b);
  } else if (!boardOnItsDesktop(d, api, b)) {
    return;
  }
  launchBoard(d, prefix, { view, measured, cx, cy }, b);
}

/** HERE: the cartridge's other windows close when `replace` asks, and there is no way back to keep. */
function boardHere(d: CartridgeBoardDetail, prefix: string, ids: Set<string>, b: BoardContext): void {
  const { widgetsRef, closeWidget, setWidgets, boardReturnRef } = b;
  const others = new Set(widgetsRef.current.filter(w => w.visible && w.id.startsWith(prefix) && !ids.has(w.id)).map(w => w.id));
  if (d.replace && others.size) {
    for (const id of others) closeWidget(id);
    setWidgets(prev => prev.map(w => (others.has(w.id) ? { ...w, boardHid: d.pluginId } : w)));
  }
  boardReturnRef.current.delete(d.pluginId);
}

/** Its own desktop, found or made; false when none could be (the outcome says why). */
function boardOnItsDesktop(d: CartridgeBoardDetail, api: ReturnType<typeof useDesktops>, b: BoardContext): boolean {
  const { boardReturnRef } = b;
  const found = desktopByName(api.desktops, d.desktopName);
  if (!found.ok && found.reason === 'AMBIGUOUS') {
    console.warn(`[CANVAS] two desktops are named ${d.desktopName}: the board of ${d.pluginId} opened none`);
    d.outcome = 'ambiguous';
    return false;
  }
  // Where « back to the single view » goes: the desktop the press came from, never the board
  // itself (a second press on the board must not make the board its own way back). Read
  // before the switch, kept only once the board exists (a refused press leaves no way back).
  const from = api.activeId;
  if (found.ok) api.switchTo(found.desktop.id);
  else if (!api.createNew(d.desktopName)) {
    // createNew raised the license wall on `license`: the menu must not also say « full »
    d.outcome = createRefusal(api.addVerdict);
    console.warn(d.outcome === 'license'
      ? `[CANVAS] the board of ${d.pluginId} was not created: the free desktop cap needs a license`
      : `[CANVAS] the board of ${d.pluginId} could not be created: the pager is full`);
    return false;
  }
  if (!found.ok || found.desktop.id !== from) boardReturnRef.current.set(d.pluginId, from);
  return true;
}

/** The launch with the board's windows, then the camera once it has landed. */
function launchBoard(d: CartridgeBoardDetail, prefix: string, v: BoardView, b: BoardContext): void {
  const { view, measured, cx, cy } = v;
  const { widgetsRef, maximizedWidgetIdRef, canvasRef, glideTo } = b;
  // shares of the view → windows that fill it at the zoom asked; else world rects, centred here
  const filled = d.fill && measured ? fillLayout(d.windows, view.w, view.h, cx, cy, d.fill.zoom) : null;
  const windows = filled ? filled.windows : d.here && measured ? centreGroup(d.windows, cx, cy) : d.windows;
  window.dispatchEvent(new CustomEvent('mnemo:launch-cartridge', {
    detail: { id: d.pluginId, manifest: d.manifest, quiet: true, board: windows, ...(filled ? { boardArrange: true } : {}) },
  }));
  d.outcome = 'opened';
  // The camera, once the launch has landed (two frames: the update, then its render): the
  // fill's own view when every window stands where it was asked, else a frame of where the
  // person had moved them. Read from STATE.
  const want = new Map(windows.map(w => [prefix + w.id, w]));
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (!readCanvasUnlocked() || maximizedWidgetIdRef.current) return;
    const el = canvasRef.current;
    if (!el) return;
    const shown = widgetsRef.current.filter(w => want.has(w.id));
    const asked = !!filled && shown.length === want.size && shown.every(w => { const r = want.get(w.id); return !!r && w.x === r.x && w.y === r.y && w.w === r.w && w.h === r.h; });
    const cam = asked && filled ? filled.camera : frameWindows(shown, el.clientWidth, el.clientHeight);
    if (cam) glideTo(cam.x, cam.y, cam.zoom, 0.4, true, true);
  }));
}

export default function SpatialCanvas({ onReset }: SpatialCanvasProps) {
  const { t, lang } = useI18n();
  const [assistantOpen, setAssistantOpen] = useState(false);
  /**
   * Mounted on the first open and never unmounted after: the assistant's
   * CLOSE branch is what stops the mic, the stream and the voice. Unmounting
   * it instead of passing open=false would skip that branch and leave a live
   * microphone behind a closed orb. Its open branch resets every piece of
   * state, so staying mounted costs nothing.
   */
  const [assistantMounted, setAssistantMounted] = useState(false);
  useEffect(() => {
    if (assistantOpen) setAssistantMounted(true);
    // Whatever speaks unasked (the morning briefing, doc 154 lot 3) waits for
    // the conversation to close rather than talking over it.
    setOrbConversationOpen(assistantOpen);
  }, [assistantOpen]);
  const { layers, customPath, modulePath, config } = useBackground();
  // Perf "light" mode (manual toggle or hardware auto-detect): drives the body
  // class app-wide and tells BackgroundLayer to drop the heavy backdrops.
  const { enabled: perfLite } = usePerfMode();
  const [widgets, setWidgets] = useState<WidgetState[]>(INITIAL_WIDGETS);
  const [guides, setGuides] = useState<{ x: number | null; y: number | null }>({ x: null, y: null });
  const [maximizedWidgetId, setMaximizedWidgetId] = useState<WidgetId | null>(null);
  /**
   * Solo: one window, and the plane under it goes to nothing.
   *
   * Not maximize. A maximized window fills the viewport and loses where it was;
   * this one keeps its size and its place and takes everything else away, so
   * what you are working on is the only thing left. Z turns it on and off, and
   * Escape leaves.
   */
  const [soloWidgetId, setSoloWidgetId] = useState<WidgetId | null>(null);

  // Cockpit layers mount the first time a pin exists, and stay mounted: a
  // one-way gate, so the chunk is fetched once and a later unpin costs nothing.
  const [cockpitWanted, setCockpitWanted] = useState<boolean>(cockpitPinsOnDisk);
  useEffect(() => {
    if (cockpitWanted) return;
    const wake = () => setCockpitWanted(true);
    window.addEventListener(COCKPIT_CHANGE_EVENT, wake);
    return () => window.removeEventListener(COCKPIT_CHANGE_EVENT, wake);
  }, [cockpitWanted]);
  // The agent door (doc 110 §9): an agent's status update arrives from main
  // whether or not a card exists yet, so the listener is canvas-wide and eager
  // — but the code that applies it is fetched on the first update, which keeps
  // the store out of the boot graph. Every request MUST be answered, or main
  // waits 15 s and tells the agent the app did not answer.
  useEffect(() => {
    const api = window.mnemo?.cockpit;
    if (!api?.onExternalUpdate) return;
    return api.onExternalUpdate((raw) => {
      const req = raw as { requestId?: unknown } | null;
      if (!req || typeof req.requestId !== 'string') return;
      const requestId = req.requestId;
      import('./cockpit/agentDoor')
        .then(m => {
          // Set on every update, not once: idempotent, and it cannot be
          // ordered wrong. The ref is read when the door asks, so the answer
          // is the board list of that moment and never a stale closure.
          m.setDesktopSource(() => desktopsApiRef.current?.desktops ?? null);
          api.externalUpdateDone(m.answerExternalUpdate(raw));
        })
        .catch(err => {
          console.error('[COCKPIT-DOOR] could not apply the update:', err);
          api.externalUpdateDone({ requestId, ok: false, error: 'DOOR_FAILED' });
        });
    });
  }, []);

  /**
   * Enters or leaves solo on the window IN FRONT.
   *
   * One implementation for the key and the button. Two would drift, and the
   * button is the one that works when the cursor is in a text box, which is
   * exactly where it was when the key first looked broken.
   */
  const toggleSolo = useCallback(() => {
    setSoloWidgetId(prev => {
      if (prev) return null;
      const front = widgetsRef.current
        .filter(w => w.visible)
        .sort((a, b) => b.zIndex - a.zIndex)[0];
      // Nothing open: staying out of the mode beats an empty screen with no way
      // to tell whether anything happened.
      return front ? front.id : null;
    });
  }, []);
  const toggleSoloRef = useRef(toggleSolo);
  toggleSoloRef.current = toggleSolo;

  // ── Boot mount cascade ───────────────────────────────────────────────────
  // Restoring a saved layout used to mount every visible widget in the same
  // beat: N lazy-chunk fetches + N mounts + N initial IPC bursts at once.
  // Widgets still in this set are held out of the render tree; a timer
  // releases one every CASCADE_STEP_MS, topmost (highest zIndex) first, so
  // the widget the user was working in appears immediately and the rest
  // follow in a visible cascade. User toggles bypass the queue.
  const [deferredMounts, setDeferredMounts] = useState<ReadonlySet<WidgetId>>(() => new Set());
  const cascadeTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const releaseFromCascade = useCallback((id: WidgetId) => {
    setDeferredMounts(prev => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);

  const beginMountCascade = useCallback((restored: WidgetState[]) => {
    if (cascadeTimer.current) clearInterval(cascadeTimer.current);
    const queue = restored
      .filter(w => w.visible)
      .sort((a, b) => b.zIndex - a.zIndex) // topmost mounts first
      .map(w => w.id)
      .slice(1);                           // the front widget mounts immediately
    setDeferredMounts(new Set(queue));
    if (queue.length === 0) return;
    cascadeTimer.current = setInterval(() => {
      const nextId = queue.shift();
      if (nextId !== undefined) releaseFromCascade(nextId);
      if (queue.length === 0 && cascadeTimer.current) {
        clearInterval(cascadeTimer.current);
        cascadeTimer.current = null;
      }
    }, CASCADE_STEP_MS);
  }, [releaseFromCascade]);

  useEffect(() => () => {
    if (cascadeTimer.current) clearInterval(cascadeTimer.current);
  }, []);

  // While a widget is maximized it fills the canvas with a live, opaque surface.
  // Flag the body so floating widgets opened ON TOP drop their frosted-glass blur
  // (globals.css): blurring over a busy fullscreen dashboard re-rasterizes it every
  // repaint — the lag when opening e.g. a chat over a fullscreen Founders Console.
  /** Read inside callbacks that must not re-create on every maximize. */
  const maximizedWidgetIdRef = useRef<WidgetId | null>(null);
  maximizedWidgetIdRef.current = maximizedWidgetId;

  useEffect(() => {
    document.body.classList.toggle('mnemo-has-max', !!maximizedWidgetId);
    // Placement math must see the NEUTRALIZED plane the user actually sees
    // (canvasPan.ts) — a viewer opened over a maximized widget used to land
    // in a view nobody was looking at.
    // The id too: while one window is fullscreen it IS the viewport, and the
    // others are behind it — the distance rule has to tell those two apart.
    setCanvasNeutralized(!!maximizedWidgetId, maximizedWidgetId);
    return () => {
      document.body.classList.remove('mnemo-has-max');
      setCanvasNeutralized(false);
    };
  }, [maximizedWidgetId]);

  /**
   * The camera moves declared far below, reachable from here.
   *
   * A window reports its mode change through the widget host, which is wired
   * before the pan machinery exists in this component's body. Refs rather than
   * a reorder: fitAll and focusWidget need the motion values, and the motion
   * values need the canvas element.
   */
  const fitAllRef = useRef<(() => void) | null>(null);
  const focusWidgetRef = useRef<((id: string, selector?: string, besideOrb?: boolean, wake?: boolean) => void) | null>(null);
  /** The mode each window was last seen in — the camera follows TRANSITIONS. */
  const widgetModeRef = useRef(new Map<WidgetId, WidgetMode>());
  /** Which windows were on the board last beat, and where they were. */
  const onBoardRef = useRef<WidgetState[]>(INITIAL_WIDGETS.filter(w => w.visible));

  const handleWidgetModeChange = useCallback((id: WidgetId, mode: WidgetMode) => {
    if (mode === 'max') {
      setMaximizedWidgetId(id);
    } else {
      setMaximizedWidgetId(prev => prev === id ? null : prev);
    }

    const cue = cameraCueForMode(widgetModeRef.current.get(id), mode);
    widgetModeRef.current.set(id, mode);
    // Only the endless plane has a camera to move. On the locked canvas there
    // is no pan and no zoom, so there is nothing to say — and while a window is
    // fullscreen the plane is neutralized, which makes any trip invisible and
    // the view it lands on a surprise for whenever fullscreen ends.
    if (!cue || !readCanvasUnlocked() || maximizedWidgetIdRef.current) return;
    // After the layout, not before: the window whose size decides the frame has
    // just changed height, and React has not committed it yet. Two frames,
    // because the first is the commit and the second is the paint that follows.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (cue === 'overview') fitAllRef.current?.();
      else focusWidgetRef.current?.(id);
    }));
  }, []);

  const canvasRef = useRef<HTMLDivElement>(null);
  /**
   * Right-click on the EMPTY plane (doc 119) — until this, the one surface in
   * the app where that gesture did nothing at all.
   *
   * The point is captured with the menu because the press IS the answer to
   * "where does it go" (doc 87 §6.4b), and the plane can be panned under the
   * menu before the human picks an entry.
   */
  const [planeMenuAt, setPlaneMenuAt] = useState<PlaneMenuAt | null>(null);

  // ── Endless canvas: pan the widget plane (Appearance → unlock) ──────────
  // The pan lives in motion values so a drag never re-renders the canvas; the
  // committed value is mirrored into canvasPan's module store, where every
  // "place a widget" site reads it to land things in the CURRENT view.
  const { unlocked } = useCanvasUnlock();
  const { side: navSide } = useNavSide();
  const panX = useMotionValue(0);
  const panY = useMotionValue(0);
  const zoomMv = useMotionValue(1);
  const panRef = useRef({ x: 0, y: 0 });
  /** The committed zoom, mirrored like panRef — see organizeGrid for why. */
  const zoomRef = useRef(1);
  /** Views left behind by deliberate trips — see glideTo/viewBack. */
  const viewHistoryRef = useRef<CanvasView[]>([]);
  const [canGoBack, setCanGoBack] = useState(false);
  const [panning, setPanning] = useState(false);
  const panCleanup = useRef<(() => void) | null>(null);
  /** When a hand gesture last moved the plane (ms). It commits only at its end, like the drag. */
  const lastNudgeAtRef = useRef(0);
  /**
   * Whether nudges moved the plane since their last commit. A trip (glideTo) clears it: the trip commits its
   * destination at once and animates there, so a nudge end that arrives during the trip (panBy commits 300 ms after
   * its last move) must not commit a mid-trip view over it.
   */
  const nudgeMovedRef = useRef(false);
  const panSurfaceRef = useRef<HTMLDivElement>(null);
  // markDirty comes from useLayoutPersistence below; the pan handlers are
  // created before it exists, so they reach it through this ref.
  const markDirtyRef = useRef<(() => void) | null>(null);

  /**
   * 🚨 A DECOR CHANGE DIRTIES THE LAYOUT (field 2026-09-15: « les boutons
   * disparaissent apres reboot »).
   *
   * The ornaments live in localStorage, which survives everything — but a boot
   * RESTORES them from the layout file (useDesktops' `restoreFromSaved`, because
   * decor is per-desktop and localStorage only ever holds the active one). That
   * file is written by the 60 s autosave and by `beforeunload`, and BOTH are
   * gated on the dirty flag. Nothing was raising it for the decor, so a sticker
   * pinned — or a shortcut added — and then nothing else touched meant the file
   * never learned, and the next boot wrote its older decor back over the top.
   *
   * It looked like "the chips do not persist". They persisted perfectly; they
   * were overwritten by a file that had never been told.
   *
   * ⚠️ This is the decor's ONLY door into the file, so it covers stickers,
   * photos, clocks and shortcuts alike — the bug was never specific to one.
   */
  useDecorDirty(() => markDirtyRef.current?.());
  // Same reason, one row down: the double-click gesture is built on fitAll,
  // which is defined after the pan handler that has to reach it.
  const planeDoubleClickRef = useRef<((cx: number, cy: number) => void) | null>(null);
  // Space held = "pan from anywhere": the classic escape hatch, and the one
  // that still works when the press would otherwise belong to a widget.
  const [spacePan, setSpacePan] = useState(false);

  useEffect(() => {
    attachCanvasElement(canvasRef.current);
    return () => {
      attachCanvasElement(null);
      panCleanup.current?.();
    };
  }, []);

  // The plane is TRANSLATED, never scrolled — see keepPlaneUnscrolled for what
  // a stray scrollIntoView() inside a widget did to the pan math.
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    return keepPlaneUnscrolled(el);
  }, []);

  // The grid background pans and zooms with the plane through three CSS
  // variables — a direct style write per frame, so the backdrop follows
  // without any React work (BackgroundLayer reads them in its background
  // position/size).
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const ux = panX.on('change', v => el.style.setProperty('--mnemo-pan-x', `${v}px`));
    const uy = panY.on('change', v => el.style.setProperty('--mnemo-pan-y', `${v}px`));
    const uz = zoomMv.on('change', v => el.style.setProperty('--mnemo-zoom', String(v)));
    return () => { ux(); uy(); uz(); };
  }, [panX, panY, zoomMv]);

  /**
   * Publish the view to the stores and the pan ref.
   *
   * 🚨 Deliberately writes NO React state. It runs on every wheel tick and on
   * every frame of a pan, and it used to call `setZoomPct` + `setIsPanned` —
   * which re-rendered this controller, `CanvasWidgets`, and every open window
   * behind it (three.js scene included) for the sake of a percentage in the
   * corner. That readout now subscribes to the motion values itself, in
   * `CanvasViewControls`.
   */
  const commitView = useCallback((px: number, py: number, z: number) => {
    panRef.current = { x: px, y: py };
    zoomRef.current = z;
    setCanvasPan(px, py);
    setCanvasZoom(z);
  }, []);

  /** Zoom by `factor` keeping the screen point (cx, cy) fixed under the cursor. */
  const zoomAt = useCallback((cx: number, cy: number, factor: number) => {
    const oldZ = zoomMv.get();
    const newZ = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, oldZ * factor));
    if (newZ === oldZ) return;
    const k = newZ / oldZ;
    const npx = cx - (cx - panX.get()) * k;
    const npy = cy - (cy - panY.get()) * k;
    panX.set(npx);
    panY.set(npy);
    zoomMv.set(newZ);
    commitView(npx, npy, newZ);
    markDirtyRef.current?.();
  }, [panX, panY, zoomMv, commitView]);

  /** Zoom around the viewport centre — the +/− buttons and the % reset. */
  const zoomStep = useCallback((factor: number) => {
    const el = canvasRef.current;
    if (!el) return;
    zoomAt(el.clientWidth / 2, el.clientHeight / 2, factor);
  }, [zoomAt]);

  // Bound once each, rather than as arrows in the view bar's props: the bar
  // subscribes to the motion values itself, so a fresh closure per render of
  // this controller would undo exactly the re-render it exists to avoid.
  const zoomOutStep = useCallback(() => zoomStep(1 / 1.2), [zoomStep]);
  const zoomInStep = useCallback(() => zoomStep(1.2), [zoomStep]);
  const zoomResetToOne = useCallback(() => zoomStep(1 / zoomMv.get()), [zoomStep, zoomMv]);

  // Ctrl-free wheel zoom, but ONLY over the empty plane (the pan surface):
  // a wheel over a widget keeps scrolling that widget's content. Native
  // listener because a React onWheel is passive — preventDefault would warn.
  useEffect(() => {
    const el = panSurfaceRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * 0.0012));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
    // Deps: the surface only exists while unlocked and nothing is maximized.
  }, [unlocked, maximizedWidgetId, zoomAt]);

  /**
   * Ctrl (or ⌘) + wheel zooms the canvas WHEREVER the pointer is — over a
   * widget, over its scrollable content, anywhere on the plane. The plain wheel
   * keeps belonging to whatever is under it; only the modifier claims it, the
   * convention every design tool and browser already taught.
   *
   * Capture phase, so the widget's own scroll never sees the event, and
   * preventDefault because Chromium reads ctrl+wheel as BROWSER zoom: without
   * it the whole app UI would scale, which is not what "zoom the canvas" means.
   *
   * ⚠️ A cartridge iframe (hub app) receives its own wheel events inside its
   * document, and nothing crosses back out — this listener never fires there.
   * That hole is closed from the OTHER side, by the window-level 'zoom-changed'
   * gesture the main process forwards (see the onZoomGesture effect below).
   */
  useEffect(() => {
    const el = canvasRef.current;
    if (!el || !unlocked || maximizedWidgetId) return;
    const onWheel = (e: WheelEvent) => {
      // An ornament is scenery, not content: it has nothing to scroll, so the
      // plain wheel over a sticker belongs to the plane exactly as it does two
      // pixels to its left. Everything else still needs the modifier.
      if (!e.ctrlKey && !e.metaKey && !isInsideOrnamentNode(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = el.getBoundingClientRect();
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * 0.0012));
    };
    el.addEventListener('wheel', onWheel, { passive: false, capture: true });
    return () => el.removeEventListener('wheel', onWheel, { capture: true });
  }, [unlocked, maximizedWidgetId, zoomAt]);

  /**
   * Start a pan (or a travel) from a press on the plane.
   *
   * `PlanePress` rather than a React event, because three sources feed it: the
   * pan surface, the canvas-wide middle-button claim (a native event), and the
   * ornaments, which hand over every press that is not their own drag — a
   * board covered in stickers had almost no plane left to grab.
   */
  const onPanStart = useCallback((e: PlanePress) => {
    if (e.button !== 0 && e.button !== 1) return;
    e.preventDefault();

    // Second press of a double-click on the empty plane: that is the travel
    // gesture, not a pan. Read off the pointer stream we already own — see
    // isDoubleClick for why not a `dblclick` listener — and it must return
    // here, or the press that just teleported the view would also start
    // dragging it back.
    if (e.button === 0 && notePlanePress(e.clientX, e.clientY)) {
      // On a face the double click is hers (a grimace), never a trip.
      if (planeDoubleClickTravels()) planeDoubleClickRef.current?.(e.clientX, e.clientY);
      return;
    }

    // The capture element is the canvas itself, never the thing the press
    // landed on: a sticker that re-renders mid-pan must not take the pointer
    // capture — and with it the rest of the drag — away with it.
    const captureEl = (panSurfaceRef.current ?? canvasRef.current) as HTMLElement | null;
    if (!captureEl) return;
    const pointerId = e.pointerId;
    try { captureEl.setPointerCapture(pointerId); } catch { /* capture unsupported */ }
    const origin = { mx: e.clientX, my: e.clientY, px: panX.get(), py: panY.get() };
    setPanning(true);
    setBodyInteracting(true); // pause animated backdrops, same as a widget drag

    const onMove = (ev: PointerEvent) => {
      panX.set(origin.px + ev.clientX - origin.mx);
      panY.set(origin.py + ev.clientY - origin.my);
    };
    // Idempotent teardown: onUp runs it, and the unmount cleanup may run it
    // again — the body-interacting flag is ref-counted, so it must fire once.
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setBodyInteracting(false);
      setPanning(false);
    };
    const onUp = () => {
      try { captureEl.releasePointerCapture(pointerId); } catch { /* already released */ }
      finish();
      panCleanup.current = null;
      commitView(panX.get(), panY.get(), zoomMv.get());
      markDirtyRef.current?.();
    };
    panCleanup.current = finish;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    /**
     * 🚨 The browser taking the pointer back emits no `pointerup`, so without
     * this the plane keeps panning on every mouse move for the rest of the
     * session — the same shape as the stranded gestures fixed elsewhere today.
     *
     * ⚖️ And here `onUp` IS the right handler, unlike the widget drag and the
     * sidebar resize where cancel must commit nothing. A pan is not a discrete
     * value the human picks and confirms: the plane is ALREADY where it is on
     * screen. Refusing to persist that would leave the saved camera disagreeing
     * with what they are looking at, and snapping the whole plane back would be
     * a bigger surprise than the cancellation itself.
     */
    window.addEventListener('pointercancel', onUp);
  }, [panX, panY, zoomMv, commitView]);

  /**
   * Publish the press handler for everything that SITS on the plane.
   *
   * Only while the canvas is unlocked and nothing is maximized: with no
   * handler registered, `forwardPlanePress` answers false and the ornaments
   * keep their presses — on the locked canvas there is no view to pan, and a
   * press that did nothing at all would read as a broken sticker.
   */
  useEffect(() => {
    if (!unlocked || maximizedWidgetId) return;
    setPlanePressHandler(onPanStart);
    return () => setPlanePressHandler(null);
  }, [unlocked, maximizedWidgetId, onPanStart]);

  /**
   * The middle button pans from ANYWHERE inside the canvas — over a widget,
   * over its scrollable content, over a sticker.
   *
   * Capture phase on the canvas root, because the pan surface is a SIBLING
   * under the world plane: nothing that happens above it ever bubbles down to
   * it. This is the one gesture that needs no arbitration — no widget claims
   * the middle button — so it is the honest escape hatch when the board is
   * covered and the plane itself is out of reach.
   *
   * ⚠️ A cartridge iframe swallows its own pointer events: this cannot reach
   * inside a hub app, and nothing host-side can (see the ctrl+wheel note).
   */
  useEffect(() => {
    const el = canvasRef.current;
    if (!el || !unlocked || maximizedWidgetId) return;
    const onDown = (e: PointerEvent) => {
      if (e.button !== 1) return;
      e.stopPropagation();
      onPanStart(e);
    };
    el.addEventListener('pointerdown', onDown, true);
    return () => el.removeEventListener('pointerdown', onDown, true);
  }, [unlocked, maximizedWidgetId, onPanStart]);

  /**
   * Space held = the whole canvas becomes the pan surface (the gesture every
   * design tool taught). An overlay is what makes it universal: it covers the
   * widgets too, so a press over a text editor pans instead of moving a caret.
   *
   * Never armed while typing — space is a character first — and always
   * released on blur, or a missed keyup would leave an invisible sheet over
   * the whole app.
   */
  /**
   * Z: the window you are on, alone on an empty plane.
   *
   * ⛔ Never while typing — z is a character first — and never with a modifier,
   * so ctrl+Z stays undo. Escape leaves, because a mode with no way out is a
   * mode you stop trusting.
   *
   * The solo target is the window IN FRONT: on a board of forty, "the one I am
   * working on" is the one that was last brought forward.
   */
  useEffect(() => {
    const typingNow = (t: EventTarget | null) => {
      const el = t instanceof HTMLElement ? t : null;
      if (!el) return false;
      return el.isContentEditable || /^(input|textarea|select)$/i.test(el.tagName);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && soloWidgetId) { setSoloWidgetId(null); return; }
      if (e.key !== 'z' && e.key !== 'Z') return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || typingNow(e.target)) return;
      toggleSoloRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [soloWidgetId]);

  // The plane goes to nothing while one window is soloed.
  useEffect(() => {
    document.body.classList.toggle('mnemo-solo', !!soloWidgetId);
    return () => document.body.classList.remove('mnemo-solo');
  }, [soloWidgetId]);

  useEffect(() => {
    if (!unlocked || maximizedWidgetId) {
      setSpacePan(false);
      return;
    }
    const typing = (t: EventTarget | null) => {
      const el = t instanceof HTMLElement ? t : null;
      if (!el) return false;
      return el.isContentEditable || /^(input|textarea|select)$/i.test(el.tagName);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || typing(e.target)) return;
      setSpacePan(true);
    };
    const onKeyUp = (e: KeyboardEvent) => { if (e.code === 'Space') setSpacePan(false); };
    const release = () => setSpacePan(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', release);
      setSpacePan(false);
    };
  }, [unlocked, maximizedWidgetId]);

  /**
   * Ctrl+wheel inside a cartridge iframe, rescued from the main process.
   *
   * A hub app's document keeps its own wheel events — nothing crosses back
   * out — so the capture listener above simply never fires there, and a widget
   * filling the view used to be a hole the canvas zoom could not reach.
   * Chromium still reports the intent at the WINDOW level ('zoom-changed'),
   * which is where the main process picks it up, pins the shell's own zoom
   * back to 1:1, and hands us the cursor position to zoom around.
   *
   * The step is fixed: the browser reports a direction, never a delta.
   */
  useEffect(() => {
    const el = canvasRef.current;
    if (!el || !unlocked || maximizedWidgetId) return;
    const off = window.mnemo?.canvas?.onZoomGesture?.(({ direction, x, y }) => {
      const rect = el.getBoundingClientRect();
      const cx = x - rect.left;
      const cy = y - rect.top;
      // Outside the canvas box (the cursor sat over the nav rail): zoom around
      // the middle rather than around a point nobody is pointing at.
      const inside = cx >= 0 && cy >= 0 && cx <= rect.width && cy <= rect.height;
      zoomAt(
        inside ? cx : rect.width / 2,
        inside ? cy : rect.height / 2,
        direction === 'in' ? 1.15 : 1 / 1.15,
      );
    });
    return off;
  }, [unlocked, maximizedWidgetId, zoomAt]);

  /**
   * Move the camera: animate the three motion values together and commit the
   * view once. Every trip the canvas takes goes through here — home, frame
   * everything, travel by double-click, follow a window that was just rolled up
   * or unfolded — so they cannot drift apart in easing, duration, or in
   * remembering to commit and mark the layout dirty.
   */
  const glideTo = useCallback((x: number, y: number, z: number, duration = 0.4, remember = true, spring = false) => {
    // Where we were, before we leave it. Only TRIPS are remembered — the wheel
    // and the drag commit continuously and would bury the one view worth
    // returning to under three hundred intermediate ones.
    if (remember) {
      viewHistoryRef.current = rememberView(
        viewHistoryRef.current,
        { x: panX.get(), y: panY.get(), zoom: zoomMv.get() },
        { x, y, zoom: z },
      );
      setCanGoBack(viewHistoryRef.current.length > 0);
    }
    // `spring`: a soft overshoot for a trip that ARRIVES somewhere new (a cartridge's board,
    // field 08/10: a little elastic effect, clean and soft); never under reduced motion.
    const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ease = [0.16, 1, 0.3, 1] as const;
    const how = spring && !still ? { type: 'spring' as const, stiffness: 140, damping: 18 } : { duration: spring && still ? 0 : duration, ease };
    animate(panX, x, how);
    animate(panY, y, how);
    animate(zoomMv, z, how);
    commitView(x, y, z);
    nudgeMovedRef.current = false;
    markDirtyRef.current?.();
  }, [panX, panY, zoomMv, commitView]);

  /**
   * Undo the last trip.
   *
   * Every automatic move this canvas makes — following a window that was
   * unfolded, opened, rolled up or closed — is a move the user did not aim.
   * Aimed or not, there has to be one gesture that gives the previous view
   * back, or the board is somewhere you can only arrive at.
   *
   * Pops rather than toggles: pressing it three times walks three trips back,
   * which is what "back" means everywhere else.
   */
  const viewBack = useCallback(() => {
    const prev = viewHistoryRef.current.pop();
    setCanGoBack(viewHistoryRef.current.length > 0);
    if (!prev) return;
    glideTo(prev.x, prev.y, prev.zoom, 0.4, false);
  }, [glideTo]);

  /** Glide the view back to the world origin, at 1:1 zoom. */
  /**
   * 🚨 The targets are a WHITELIST, not a blacklist: only the canvas box itself
   * and the pan surfaces count as "the plane". A widget, its iframe, a field
   * inside it, an ornament — each keeps its own right-click, and a surface added
   * later keeps it too without having to know this handler exists.
   */
  const onPlaneContextMenu = useCallback((e: React.MouseEvent) => {
    // Solo mode is about ONE window; the plane is not the subject then.
    if (soloWidgetId) return;
    if (!isPlaneTarget(e.target, canvasRef.current)) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    // No box means no world to convert into. A menu that would have to INVENT a
    // position is worse than the gesture doing nothing.
    if (!rect) return;
    e.preventDefault();
    setPlaneMenuAt({
      screen: { x: e.clientX, y: e.clientY },
      world: screenToWorld({ x: e.clientX, y: e.clientY }, rect, getCanvasPan(), getCanvasZoom()),
    });
  }, [soloWidgetId]);

  const recenter = useCallback(() => {
    glideTo(0, 0, 1);
  }, [glideTo]);

  /**
   * Frame EVERYTHING: fit every widget and ornament on the plane into the view.
   * The rects are MEASURED from the DOM (widgets carry data-widget-id,
   * ornaments data-ornament-id) rather than modelled from state — a rotated
   * sticker's real footprint is not its w/h, and no future ornament kind has to
   * be taught to this function. Screen → world is the canvas' own relation,
   * screen = world * zoom + pan, read at the moment of the click.
   */
  const fitAll = useCallback(() => {
    const el = canvasRef.current;
    if (!el) return;
    const view = el.getBoundingClientRect();
    const pan = { x: panX.get(), y: panY.get() };
    const z0 = zoomMv.get();
    const rects: WorldRect[] = [];
    el.querySelectorAll<HTMLElement>('[data-widget-id], [data-ornament-id]').forEach(node => {
      const rect = screenRectToWorld(node.getBoundingClientRect(), view, pan, z0);
      if (rect) rects.push(rect);
    });

    const fit = fitView(rects, el.clientWidth, el.clientHeight);
    // An empty plane has no "everything" to frame — the honest fit is home.
    if (!fit) {
      recenter();
      return;
    }
    glideTo(fit.x, fit.y, fit.zoom);
  }, [panX, panY, zoomMv, glideTo, recenter]);

  /**
   * Bring ONE window to the middle of the screen, at the zoom that frames it.
   *
   * Measured from the DOM like fitAll, and for the same reason: the caller runs
   * this right after a window unfolds, when its height is a motion value React
   * has just committed and no piece of state agrees on yet.
   *
   * fitView never magnifies, so a small window arrives at 1:1 rather than being
   * blown up to fill the screen, and one too big for the viewport is framed
   * whole instead of cropped.
   *
   * `besideOrb` (the orb asked for it): framed in the half of the screen beside
   * her instead of the middle, where she sits (doc 159 §7).
   */
  const focusWidget = useCallback((id: string, selector?: string, besideOrb?: boolean, wake?: boolean) => {
    const el = canvasRef.current;
    if (!el) return;
    const node = el.querySelector<HTMLElement>(selector ?? `[data-widget-id="${CSS.escape(id)}"]`);
    if (!node) return;
    const origin = el.getBoundingClientRect();
    const pan = { x: panX.get(), y: panY.get() };
    const rect = screenRectToWorld(node.getBoundingClientRect(), origin, pan, zoomMv.get());
    if (!rect) return;
    // The orb asked for it: framed in the half beside her, never under her
    // (canvasPan, doc 159 §7). Otherwise, with the brain backdrop on, beside
    // the brain so its swing stays in view (doc 173 §8.2). Neither, or no half
    // wide enough = the usual frame.
    const orb = besideOrb ? getOrbZone() : getBrainZone();
    const beside = orb
      ? besideOrbFit({ x: origin.left, y: origin.top, w: el.clientWidth, h: el.clientHeight }, orb, pan, zoomMv.get(), rect)
      : null;
    // More air than fitAll's: a window brought to the front should sit in the
    // frame, not touch its edges.
    const framed = beside ?? fitView([rect], el.clientWidth, el.clientHeight, FOCUS_PAD);
    if (!framed) return;
    // A window that asked to be come to must arrive awake (canvasPan.wakeFocusFit).
    const fit = wake ? wakeFocusFit(framed, rect, el.clientWidth, el.clientHeight) : framed;
    glideTo(fit.x, fit.y, fit.zoom, 0.5);
  }, [panX, panY, zoomMv, glideTo]);
  focusWidgetRef.current = focusWidget;
  fitAllRef.current = fitAll;

  /**
   * The one trip to a window that is waiting to leave.
   *
   * Field, 2026-11-24: on a far board, an icon of the dock opened its
   * window small and the camera did not come. Two causes, both in the beat
   * between the press and the trip:
   *  - a window opened for the first time is a lazy chunk, so two frames later
   *    the board holds a loader and no `data-widget-id` box: focusWidget found
   *    nothing to measure and the trip was dropped without a word;
   *  - the open path and the « one window appeared » cue each started a glide,
   *    and the cue's plain frame overrode the awake one.
   * Every trip to a window that was ASKED for goes through here: one slot, the
   * requests for the same window merged, the target waited for until it is
   * drawn (canvasPan.queueFocusTrip / stepFocusTrip say when it gives up).
   */
  const focusTripRef = useRef<FocusTrip | null>(null);
  const focusTripFrameRef = useRef<number | null>(null);
  const askFocusTrip = useCallback((ask: FocusTripAsk) => {
    // The same two guards as every camera cue: nothing waits on a canvas that cannot move.
    if (!readCanvasUnlocked() || maximizedWidgetIdRef.current) return;
    focusTripRef.current = queueFocusTrip(
      focusTripRef.current, ask, performance.now(),
      { x: panRef.current.x, y: panRef.current.y, zoom: zoomRef.current },
    );
    if (!focusTripRef.current || focusTripFrameRef.current !== null) return;
    const tick = () => {
      focusTripFrameRef.current = null;
      const trip = focusTripRef.current;
      if (!trip) return;
      let drawn = false;
      try {
        const box = canvasRef.current
          ?.querySelector<HTMLElement>(trip.selector ?? `[data-widget-id="${CSS.escape(trip.id)}"]`)
          ?.getBoundingClientRect();
        drawn = !!box && box.width > 0 && box.height > 0;
      } catch (err) {
        // An invalid selector matches nothing, which querySelector reports by throwing.
        console.warn('[canvas] focus request with an unusable selector:', trip.selector, err);
        focusTripRef.current = null;
        return;
      }
      const now = performance.now();
      // 🚨 A drag of the plane and a hand gesture write the motion values and
      // commit the view only when they END, so the committed view below does
      // not see them: a hand on the plane is read here, or the trip would
      // leave under it.
      const handOnPlane = panCleanup.current !== null || now - lastNudgeAtRef.current < PLANE_HAND_QUIET_MS;
      const step = stepFocusTrip(trip, {
        now,
        view: { x: panRef.current.x, y: panRef.current.y, zoom: zoomRef.current },
        canMove: readCanvasUnlocked() && !maximizedWidgetIdRef.current && !handOnPlane,
        drawn,
      });
      if (step === 'wait') {
        focusTripRef.current = { ...trip, frames: trip.frames + 1 };
        focusTripFrameRef.current = requestAnimationFrame(tick);
        return;
      }
      focusTripRef.current = null;
      if (step === 'go') focusWidgetRef.current?.(trip.id, trip.selector, trip.besideOrb, trip.wake);
    };
    focusTripFrameRef.current = requestAnimationFrame(tick);
  }, []);
  // A trip still waiting when the canvas goes away has nowhere to land.
  useEffect(() => () => {
    if (focusTripFrameRef.current !== null) cancelAnimationFrame(focusTripFrameRef.current);
    focusTripFrameRef.current = null;
    focusTripRef.current = null;
  }, []);

  /**
   * A double-click on a window's EMPTY space frames that window whole.
   *
   * The way out of a window zoomed in past the screen edges when Ctrl+wheel is
   * forgotten: no plane left in view, and the reflex is a double-click where
   * there is no content (windowBlankSpot decides what counts as blank).
   *
   * Bubble phase, so a control that handles its own double-click and stops it
   * keeps it; `defaultPrevented` covers the ones that only prevent. Only on the
   * unlocked plane with nothing maximized: elsewhere there is no camera to move.
   */
  useEffect(() => {
    const el = canvasRef.current;
    if (!el || !unlocked || maximizedWidgetId) return;
    const onDouble = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0) return;
      const id = blankWindowSpotId(e.target);
      if (id) focusWidgetRef.current?.(id);
    };
    el.addEventListener('dblclick', onDouble);
    return () => el.removeEventListener('dblclick', onDouble);
  }, [unlocked, maximizedWidgetId]);

  /**
   * A window asking to be come to (canvasPan's WIDGET_FOCUS_EVENT).
   *
   * Raised from inside a widget's DISTANCE view, where a control can change
   * something that is only legible up close: the press did work, and without
   * the trip it reads as a dead button.
   *
   * The same two guards as every other camera cue — a locked canvas has no
   * camera to move, and while a window is fullscreen the plane is neutralized,
   * so a trip would be invisible now and a surprise later. And the same beat:
   * after the layout, because the widget the trip is aimed at may be the one
   * React has just mounted, and for as long as its chunk is still loading
   * (askFocusTrip).
   */
  useEffect(() => {
    const onFocusRequest = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const id = detail?.id;
      // A selector is a trip to something that is not a window (a cockpit
      // card, canvasPan's requestElementFocus).
      const selector = typeof detail?.selector === 'string' && detail.selector ? detail.selector as string : undefined;
      if (!selector && (typeof id !== 'string' || !id)) return;
      // A window that asked to be come to arrives awake; a card has no far layout to leave.
      askFocusTrip(selector ? { selector } : { id: id as string, besideOrb: detail?.besideOrb === true, wake: true });
    };
    window.addEventListener(WIDGET_FOCUS_EVENT, onFocusRequest);
    return () => window.removeEventListener(WIDGET_FOCUS_EVENT, onFocusRequest);
  }, [askFocusTrip]);

  /**
   * A pointing device that is not a pointer (canvasPan's CANVAS_NUDGE_EVENT).
   *
   * Same two phases as the mouse drag, and for the same reason: `move` writes
   * the motion values and commits nothing, `end` commits once. A commit per
   * frame would write a desktop layout on every painted frame.
   *
   * The same two guards as every other camera cue — a locked canvas has no
   * camera to move, and while a window is fullscreen the plane is neutralized.
   * They gate MOVES only: a gesture whose end arrives after the canvas locked
   * must still commit the pixels it already moved, or `moved` stays true and
   * the next gesture commits travel that belongs to the previous one.
   *
   * 🚨 An interrupted gesture does NOT commit, matching the mouse drag exactly
   * (its `finish` tears down without committing; only `onUp` commits). One
   * behaviour for both, rather than a second one nobody can predict.
   */
  useEffect(() => {
    const onNudge = (e: Event) => {
      const d = (e as CustomEvent).detail as CanvasNudge | undefined;
      if (!d) return;
      if (d.phase === 'move') {
        if (!readCanvasUnlocked() || maximizedWidgetIdRef.current) return;
        if (!Number.isFinite(d.dx) || !Number.isFinite(d.dy)) return;
        panX.set(panX.get() + d.dx);
        panY.set(panY.get() + d.dy);
        nudgeMovedRef.current = true;
        lastNudgeAtRef.current = performance.now();
        return;
      }
      // Nothing actually moved: committing would mark the layout dirty and
      // write a desktop file for a gesture that changed nothing. A trip since
      // the last move has already committed its own destination (glideTo).
      if (!nudgeMovedRef.current) return;
      nudgeMovedRef.current = false;
      commitView(panX.get(), panY.get(), zoomMv.get());
      markDirtyRef.current?.();
    };
    window.addEventListener(CANVAS_NUDGE_EVENT, onNudge);
    return () => window.removeEventListener(CANVAS_NUDGE_EVENT, onNudge);
  }, [panX, panY, zoomMv, commitView]);

  /**
   * Zoom nudged by something that is not a wheel (canvasPan's
   * CANVAS_ZOOM_NUDGE_EVENT — a two-hand pinch-spread, today).
   *
   * Reuses `zoomAt` outright rather than re-deriving its math: same guards
   * (locked canvas, fullscreen window), same clamp, same "did the zoom
   * actually change" no-op, around the viewport CENTRE — a camera gesture has
   * no cursor position for the wheel handler's "keep this screen point fixed"
   * to anchor on, so centre is the only anchor that means anything here.
   */
  useEffect(() => {
    const onZoomNudge = (e: Event) => {
      if (!readCanvasUnlocked() || maximizedWidgetIdRef.current) return;
      const factor = (e as CustomEvent<number>).detail;
      if (!Number.isFinite(factor) || factor <= 0) return;
      zoomStep(factor);
    };
    window.addEventListener(CANVAS_ZOOM_NUDGE_EVENT, onZoomNudge);
    return () => window.removeEventListener(CANVAS_ZOOM_NUDGE_EVENT, onZoomNudge);
  }, [zoomStep]);

  /**
   * Double-click on the empty plane — travel, in one gesture.
   *
   * Zoomed out the board reads as a map: you see where things are, not what
   * they say. Double-clicking a neighbourhood brings it to the middle of the
   * screen at ZOOM_DOUBLE_CLICK, so the wheel is left with the last few percent
   * instead of the whole trip. From up close the same press inverts and frames
   * everything again — which is what turns it into a way to travel BETWEEN two
   * clusters rather than a second zoom button.
   *
   * Only the empty plane: the surface this hangs off sits UNDER the widgets, so
   * a double-click inside one still belongs to the widget (selecting a word in
   * a text field must stay a text gesture).
   */
  const planeDoubleClick = useCallback((clientX: number, clientY: number) => {
    const el = canvasRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const plan = planDoubleClickZoom(
      { x: clientX - rect.left, y: clientY - rect.top },
      { w: el.clientWidth, h: el.clientHeight },
      { x: panX.get(), y: panY.get() },
      zoomMv.get(),
    );
    if (!plan) return;
    if (plan.kind === 'overview') {
      // Content-aware rather than a fixed far number: "all the way out" means
      // "everything in frame", and fitAll already measures that from the DOM.
      fitAll();
      return;
    }
    // Slightly longer than the button steps: this one crosses the board, and a
    // jump the eye cannot follow costs the user the sense of WHERE they landed.
    glideTo(plan.x, plan.y, plan.zoom, 0.5);
  }, [panX, panY, zoomMv, glideTo, fitAll]);
  planeDoubleClickRef.current = planeDoubleClick;

  // ── Layout persistence: auto-save every 60s + restore on mount ──────────
  /**
   * The desktops hook, reachable from the persistence callbacks below.
   *
   * A ref because the two need each other: the saver asks the desktops for the
   * fields they add to the file, and the desktops ask the saver to mark the
   * layout dirty. Both callbacks only ever run after the whole body has, so the
   * ref is always filled by the time either fires.
   */
  const desktopsApiRef = useRef<ReturnType<typeof useDesktops> | null>(null);

  /**
   * The board the active desktop says it has, read one beat before the layout's
   * own `setWidgets` fires. Null when the file carries no desktops.
   *
   * The two callbacks below run back to back inside the loader, and this is how
   * the first tells the second which of the file's two boards to install.
   */
  const bootBoardRef = useRef<WidgetState[] | null>(null);

  /**
   * The boot view is the WHOLE board.
   *
   * The layout file also remembers where the camera was, and that view is
   * restored first (onExtras below): it goes into the trip history, so "back"
   * is one press away from where the last session ended. Then the camera
   * frames every window — read from STATE, never the DOM, because at this
   * moment the windows are still mounting in the cascade (frameWindows says
   * why). Once per life of the canvas: a preset applied later or a desktop
   * switched is not a boot and keeps its own camera rule.
   */
  /**
   * A board landing on a LOCKED canvas has every window pulled within reach
   * (doc 59 §6.13). The lock flip already did this for a board that was
   * there; a board restored at boot, or switched to, with the lock already
   * on kept whatever position the file held — a Settings window at y=-373
   * sat with its title bar 373px above the top edge, 800px of body on screen
   * and no gesture to reach the bar (field 2026-10-26). Untouched on the
   * unlocked plane, which has a camera, and on a canvas not measured yet.
   */
  const pullOntoLockedBoard = useCallback((board: WidgetState[]): WidgetState[] => {
    if (readCanvasUnlocked()) return board;
    const el = canvasRef.current;
    const pulled = clampWindowsToViewport(board, el?.clientWidth ?? 0, el?.clientHeight ?? 0);
    // A position the file did not hold: the next save keeps the reachable one.
    if (pulled !== board) markDirtyRef.current?.();
    return pulled;
  }, []);

  const bootFramedRef = useRef(false);
  const frameBoardAtBoot = useCallback((board: readonly WidgetState[]) => {
    if (bootFramedRef.current) return;
    bootFramedRef.current = true;
    // A locked canvas has no camera; a window restored fullscreen IS the viewport.
    if (!readCanvasUnlocked() || maximizedWidgetIdRef.current) return;
    const el = canvasRef.current;
    if (!el) return;
    const fit = frameWindows(board, el.clientWidth, el.clientHeight);
    // An empty board, or a canvas not laid out yet: nothing to frame, and
    // nothing to fabricate — the restored view stays.
    if (!fit) return;
    // No glide: the splash still covers the board, and a trip nobody watches
    // only ends somewhere surprising.
    glideTo(fit.x, fit.y, fit.zoom, 0);
  }, [glideTo]);

  /**
   * Puts a board read from the layout file onto the canvas: catalogue rows the
   * file predates, compacted z, the staggered mount, and the boot frame.
   *
   * Named because the boot has TWO ways in — the file's top-level widgets, and
   * the active desktop's own record when the top level is missing — and a
   * second copy of these six lines is how one of them ends up without the
   * cascade or without the frame.
   */
  const installBoard = useCallback((board: readonly PersistedWidget[]) => {
    // The board that LANDS owns the sizes. The loader applies them from the
    // file's top level one line before handing us this list, and when the two
    // disagree — the whole reason this function takes a board at all — every
    // window on this desktop would be sized from the other one's record.
    // Sized from `board`, not from `merged`: the catalogue rows added below
    // carry design defaults, and pushing those would resize windows this board
    // says nothing about.
    applyLayoutSizes([...board]);
    // Merge restored widgets with missing initial widgets to ensure they exist
    const restoredIds = new Set(board.map(w => w.id));
    const missing = INITIAL_WIDGETS.filter(w => !restoredIds.has(w.id));
    // Compact the persisted zIndexes (same order) and resync zCounter — old
    // layouts may carry unbounded values that outgrew the shell chrome.
    const merged = pullOntoLockedBoard(compactZ([...board, ...missing] as WidgetState[]));
    // Synchronously as well as through state, for the same reason applyDesktop
    // does it: anything reading the canvas before this render lands — a pager
    // key pressed on the frame the layout arrives, the saver asking what is on
    // screen — would otherwise record the board this one just replaced.
    widgetsRef.current = merged;
    setWidgets(merged);
    // A restored board is not fifteen windows being opened: reseed what the
    // camera considers "already there" before it can read the difference.
    onBoardRef.current = merged.filter(w => w.visible);
    // Stagger the restored widgets' mounts instead of bursting them at once.
    beginMountCascade(merged);
    // After the cascade is queued, from the same list: the frame reads the
    // board the file describes, not the one or two windows mounted so far.
    frameBoardAtBoot(merged);
  }, [beginMountCascade, frameBoardAtBoot, pullOntoLockedBoard]);

  const {
    markDirty,
    savePreset,
    loadPreset,
    listPresets,
    deletePreset,
    saveNow,
  } = useLayoutPersistence({
    widgets,
    // No saved layout (a first run): the default board still opens framed.
    onLoaded: (loaded) => {
      // Cleared here whatever happened, not only on the branch that installed
      // it: this ref is a one-shot for the boot, and a leftover would be handed
      // to the next wholesale board replacement (a preset) as if it were its own.
      const pending = bootBoardRef.current;
      bootBoardRef.current = null;
      if (!loaded) {
        // A file with desktops but no top-level board — truncated, hand-edited,
        // written by something that stopped duplicating it. The active desktop's
        // record IS a board, and opening the catalogue default instead would let
        // the next autosave overwrite that record with it.
        if (pending) installBoard(pending);
        else frameBoardAtBoot(widgetsRef.current);
      }
      // The camera the boot was going to restore is restored, on EVERY branch
      // (file read, file missing, file unreadable): anything placed against
      // the camera store before this line was placed against the defaults.
      // Deferred placements (an agent card that arrived during boot) wait for
      // it — see planeLookable.
      markCanvasBootSettled();
      // « Create your own face » asked during the onboarding, when there was no
      // board: opened once, AFTER the saved board is installed (opened at mount,
      // a layout file installed just after replaced it and the ask was spent).
      if (takeAvatarStudioAfterOnboarding()) window.dispatchEvent(new CustomEvent('mnemo:open-avatar-studio'));
      // The same for the Wallet, asked on the intelligence step (Mnemosyne credits).
      if (takeWalletAfterOnboarding()) window.dispatchEvent(new CustomEvent('mnemo:open-wallet'));
    },
    // The pan/zoom are part of the layout: reopening the app must land you
    // where you were working, widgets AND view. The desktops ride alongside —
    // the top-level widgets/pan/zoom stay the ACTIVE desktop's, so a build that
    // knows nothing about desktops still opens the world the user was in.
    getExtras: () => ({
      pan: { x: panX.get(), y: panY.get() },
      zoom: zoomMv.get(),
      ...(desktopsApiRef.current?.getExtras() ?? {}),
    }),
    onExtras: (saved) => {
      // Before the camera: this installs the other worlds and the active
      // desktop's decor, and the camera restored just below is that desktop's.
      bootBoardRef.current = desktopsApiRef.current?.restoreFromSaved(saved) ?? null;
      const p = (saved as { pan?: { x?: unknown; y?: unknown } }).pan;
      // Strict number guard — Number(null) is 0, and a fabricated 0 would
      // silently recenter a view the user left elsewhere.
      if (!p || typeof p.x !== 'number' || typeof p.y !== 'number') return;
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
      // Locked canvas: never restore a shifted view there is no gesture to
      // undo. The pan will simply be re-saved as 0.
      if (!readCanvasUnlocked()) return;
      const rawZoom = (saved as { zoom?: unknown }).zoom;
      const z = typeof rawZoom === 'number' && Number.isFinite(rawZoom)
        ? Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, rawZoom))
        : 1;
      panX.set(p.x);
      panY.set(p.y);
      zoomMv.set(z);
      commitView(p.x, p.y, z);
    },
    setWidgets: (fromTopLevel) => {
      // The active desktop's own record wins when there is one: the top level is
      // a duplicate kept for builds that know nothing about desktops, and the
      // two can disagree (useDesktops.restoreFromSaved says how). A preset
      // applied later comes through here too, with the ref long since cleared.
      const restored = bootBoardRef.current ?? fromTopLevel;
      bootBoardRef.current = null;
      installBoard(restored);
    },
  });
  markDirtyRef.current = markDirty;

  /**
   * The camera follows windows arriving and leaving.
   *
   * Watched HERE, on the widget list, and not at each place that opens one:
   * there are fifteen reveal paths (the launcher, the quest steps, the chat's
   * "open the notes", every canvas open event) and a rule each of them has to
   * remember is a rule one of them will not. Same lesson as widgetHost.
   *
   * The board being REBUILT — a layout restored, a preset applied — reseeds
   * this without moving anything (see setWidgets above): several windows
   * changing at once is a rearrangement, never one intention.
   */
  useEffect(() => {
    const before = onBoardRef.current;
    const now = widgets.filter(w => w.visible);
    onBoardRef.current = now;
    const beforeIds = new Set(before.map(w => w.id));
    const opened = now.filter(w => !beforeIds.has(w.id));
    // [DOC-173 §8] The brain backdrop hears every arrival, whatever the camera
    // decides below (a locked canvas or a maximized window still opened one).
    announceWindowsOpened(opened.map(w => (w.pluginId ? { id: w.id, pluginId: w.pluginId } : { id: w.id })));
    if (!unlocked || maximizedWidgetIdRef.current) return;

    const nowIds = new Set(now.map(w => w.id));
    const cue = cameraCueForVisibility(
      {
        opened: opened.map(w => w.id),
        closed: before.filter(w => !nowIds.has(w.id)).map(w => ({ x: w.x, y: w.y, w: w.w, h: w.h })),
      },
      getCanvasViewport(),
      zoomMv.get(),
    );
    if (!cue) return;
    // One window appeared on a far board: the same trip the open path asks
    // for, so it joins it instead of gliding over it, and it arrives awake.
    if (cue.kind === 'focus') { askFocusTrip({ id: cue.id, wake: true }); return; }
    // After the layout: the window that left is still in the DOM until React commits.
    requestAnimationFrame(() => requestAnimationFrame(() => fitAllRef.current?.()));
    // zoomMv is a motion value, stable for the component's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widgets, unlocked]);

  // Locking the canvas back: recenter the view and pull every widget onto the
  // screen — a widget parked at x=5000 would otherwise be stranded with no pan
  // gesture left to reach it. Unlocking it: frame the whole board, so a
  // window the lock kept at an edge, or one the file holds out of view, is
  // within reach of the camera that just came back (doc 59 §6.13).
  const prevUnlocked = useRef(unlocked);
  useEffect(() => {
    if (prevUnlocked.current && !unlocked) {
      recenter();
      const cW = canvasRef.current?.clientWidth ?? 0;
      const cH = canvasRef.current?.clientHeight ?? 0;
      if (cW && cH) {
        reclaimOrnaments(cW, cH);
        // Pinned task cards live on the same plane and are stranded the same
        // way — including their own unpin button.
        void reclaimTodoPins(cW, cH);
        setWidgets(prev => clampWindowsToViewport(prev, cW, cH));
        markDirty();
      }
    } else if (!prevUnlocked.current && unlocked) {
      // After the layout, like every other trip: the pan surface and the
      // view controls mount on this same render.
      requestAnimationFrame(() => requestAnimationFrame(() => fitAllRef.current?.()));
    }
    prevUnlocked.current = unlocked;
  }, [unlocked, recenter, markDirty]);

  /**
   * While the board is locked, every measurement of the canvas pulls the
   * windows within reach (doc 59 §6.13). The pull at install time reads the
   * canvas synchronously and does nothing while it is not laid out yet (boot
   * crossfade, mount cascade), so a layout that lands before the first
   * measurement would keep a window out of reach; a window the app shrank
   * under is stranded the same way. Observed only while locked: the endless
   * plane has a camera, and clamping it would move what the human parked.
   */
  useEffect(() => {
    if (unlocked) return;
    const el = canvasRef.current;
    if (!el) return;
    const pull = () => {
      const cW = el.clientWidth;
      const cH = el.clientHeight;
      if (!cW || !cH) return;
      setWidgets(prev => {
        const next = clampWindowsToViewport(prev, cW, cH);
        // A flag, idempotent: raising it from the updater is harmless.
        if (next !== prev) markDirty();
        return next;
      });
    };
    const ro = new ResizeObserver(pull);
    ro.observe(el);
    return () => ro.disconnect();
  }, [unlocked, markDirty]);

  /**
   * Broadcast which cartridges currently have a widget on the canvas.
   *
   * The store needs this to show a cartridge as running and stop offering a
   * launch that would be a no-op. The canvas is the only place that knows —
   * it owns the widget list — and an event keeps that ownership intact rather
   * than lifting the whole list into a shared store for one boolean.
   */
  useEffect(() => {
    const ids = [...new Set(
      widgets.filter(w => w.visible && w.isPlugin && w.pluginId).map(w => w.pluginId as string),
    )];
    window.dispatchEvent(new CustomEvent('mnemo:canvas-cartridges', { detail: { ids } }));
  }, [widgets]);


  // 🚨 Stable identity, by way of `widgetsRef` rather than a `widgets`
  // dependency: this is one of the props that decides whether the memoised
  // widget layer may skip a render. Depending on `widgets` would hand it a new
  // function on every layout change and defeat the memo entirely.
  const bringToFront = useCallback((id: WidgetId) => {
    // No-op when the widget is already on top. This fires on EVERY pointerdown
    // inside a widget (focus capture), so skipping the already-focused case
    // avoids a full canvas re-render + dirty-save on each click — which was
    // delaying the chat input focus/caret when clicking the active widget.
    const live = widgetsRef.current;
    const maxZ = live.reduce((m, w) => Math.max(m, w.zIndex), 0);
    const target = live.find(w => w.id === id);
    if (target && target.zIndex === maxZ) return;
    if (maxZ + 1 > WIDGET_Z_CEILING) {
      // Marathon session: recompact before assigning so widgets never outgrow
      // the shell chrome (nav rail, menus, tooltips).
      setWidgets(prev => {
        const compacted = compactZ(prev);
        const z = nextZ();
        return compacted.map(w => w.id === id ? { ...w, zIndex: z } : w);
      });
    } else {
      // NEVER move the shared counter backwards: `maxZ` comes from this
      // render's closure and can lag a widget just added through the open
      // events — a lowered counter made the next nextZ() spawn BELOW a live
      // widget (the viewer behind the maximized gallery, field 2026-08-24).
      setZCounter(Math.max(currentZ(), maxZ));
      const z = nextZ();
      setWidgets(prev => prev.map(w => w.id === id ? { ...w, zIndex: z } : w));
    }
    markDirty();
  }, [markDirty]);

  const updatePosition = useCallback((id: WidgetId, x: number, y: number) => {
    setWidgets(prev => prev.map(w => w.id === id ? { ...w, x, y } : w));
    setGuides({ x: null, y: null }); // efface les guides au drop
    markDirty();
  }, [markDirty]);

  const updateSize = useCallback((id: WidgetId, w: number, h: number) => {
    setWidgets(prev => prev.map(wt => wt.id === id ? { ...wt, w, h } : wt));
    markDirty();
  }, [markDirty]);

  const showGuides = useCallback((gx: number | null, gy: number | null) => {
    // Called on EVERY pointermove during a drag. Bail when the guide values are
    // unchanged (the common case: both null while dragging freely) so we don't
    // re-render the whole canvas — including a heavy maximized widget — on each
    // mouse move, which made dragging feel sticky/stuttery.
    setGuides(prev => (prev.x === gx && prev.y === gy ? prev : { x: gx, y: gy }));
  }, []);

  /**
   * Read by the memoized callbacks below, which must not be re-created on every
   * widget change (they are handed to the dock and to the shortcut table).
   */
  const widgetsRef = useRef(widgets);
  widgetsRef.current = widgets;
  const bringToFrontRef = useRef(bringToFront);
  bringToFrontRef.current = bringToFront;
  // A press inside a cartridge's frame never reaches the shell's pointerdown.
  useFrameFocusRaise(id => bringToFrontRef.current(id));

  // ── Desktops: several worlds, one canvas ────────────────────────────────
  /** The canvas as it is right now — what leaving a desktop records. */
  const captureCanvas = useCallback(() => ({
    widgets: widgetsRef.current,
    pan: { x: panX.get(), y: panY.get() },
    zoom: zoomMv.get(),
  }), [panX, panY, zoomMv]);

  /**
   * Puts a desktop's world on the canvas.
   *
   * The one moment in the feature where order matters, and every line below is
   * a thing that would otherwise leak from the world being left into the one
   * arriving.
   */
  const applyDesktop = useCallback((desktop: Desktop) => {
    const merged = pullOntoLockedBoard(compactZ(
      mergeCatalogueRows(desktop.widgets, INITIAL_WIDGETS) as WidgetState[],
    ));
    // The record is the authority on sizes, exactly as disk is at boot: a shell
    // already mounted cannot learn a new size from state alone.
    applyLayoutSizes(merged);
    // Synchronously, not just through setWidgets: two switches can fire before
    // a single render lands (the pager keys repeat), and the second one would
    // otherwise capture the world the first one already left.
    widgetsRef.current = merged;
    setWidgets(merged);
    // A board that is REPLACED is not fifteen windows being opened — reseed
    // what the camera considers "already there" before it reads the difference.
    onBoardRef.current = merged.filter(w => w.visible);
    // Fullscreen and solo belong to a window on a board that is no longer here.
    setMaximizedWidgetId(null);
    setSoloWidgetId(null);
    widgetModeRef.current.clear();
    // The remembered trips are in the OTHER world's coordinates: "back" across
    // a switch would fly to a place that is not there any more.
    viewHistoryRef.current = [];
    setCanGoBack(false);
    // Locked canvas: no pan and no zoom to restore, and none to fabricate.
    if (readCanvasUnlocked()) {
      const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, desktop.zoom));
      panX.set(desktop.pan.x);
      panY.set(desktop.pan.y);
      zoomMv.set(z);
      commitView(desktop.pan.x, desktop.pan.y, z);
    }
    // Same stagger as a restored layout: a switch must not mount six windows,
    // six chunks and six IPC bursts in one beat.
    beginMountCascade(merged);
  }, [beginMountCascade, commitView, panX, panY, zoomMv, pullOntoLockedBoard]);

  // Past FREE_DESKTOP_CAP without a license, « new desktop » opens the license wall.
  const licensed = useLicensed();
  const [desktopWall, setDesktopWall] = useState(false);
  const openDesktopWall = useCallback(() => setDesktopWall(true), []);
  const desktops = useDesktops({
    capture: captureCanvas,
    apply: applyDesktop,
    markDirty,
    saveNow,
    initialWidgets: INITIAL_WIDGETS,
    licensed,
    onLicenseWall: openDesktopWall,
  });
  desktopsApiRef.current = desktops;

  const toggleWidget = useCallback((id: WidgetId) => {
    // My Day is a full view above the board, not a window (doc 282 lot 1):
    // the dock, the voice and the empty-desk line all reach it through here.
    if (id === MY_DAY_DOCK_ID) { openMyDay(); return; }
    /*
     * Clicking the dock icon of a window that is ALREADY open is not a request
     * to close it — it is "take me to it" (field 2026-08-28). The board is
     * endless now: the window you are asking for is usually somewhere you are
     * not looking, and closing it was the one outcome that could not be what
     * you meant. Closing stays where it has always been unambiguous: the ✕.
     *
     * `chat` names a FAMILY (`chat`, `chat-<ts>` from the rail's +): the icon
     * of an open conversation takes you to the topmost one, never spawns a
     * second (dockTarget.ts). Spawning lives in the chat's own rail.
     */
    const open = resolveOpenWidget(widgetsRef.current, id);
    if (open) {
      bringToFrontRef.current(open);
      releaseFromCascade(open);
      // Same beat as every other trip, and awake: the icon was pressed to see
      // the window, and a tall one framed whole can land still on its far layout.
      askFocusTrip({ id: open, wake: true });
      return;
    }
    setWidgets(prev => {
      const exists = prev.find(w => w.id === id);
      if (exists) {
        // Only the hidden case reaches here — an open one was answered above.
        // Land in the CURRENT view: on the panned canvas, a widget revealed at
        // world coordinates nobody is looking at reads as "nothing happened".
        return prev.map(w => (w.id === id
          ? { ...w, ...ensureVisiblePosition(w), visible: true, zIndex: nextZ() }
          : w));
      }
      const initial = INITIAL_WIDGETS.find(w => w.id === id);
      const defaultW = initial?.w ?? 340;
      const defaultH = initial?.h ?? 440;
      const pos = ensureVisiblePosition({ x: initial?.x ?? 140, y: initial?.y ?? 80, w: defaultW, h: defaultH });
      return [...prev, { id, x: pos.x, y: pos.y, w: defaultW, h: defaultH, visible: true, zIndex: nextZ() }];
    });
    // A manual toggle is user intent — never keep it waiting in the boot cascade.
    releaseFromCascade(id);
    markDirty();
    // And the camera comes to it, like it does for a window already open.
    // Landing in the current view was not enough (field report 2026-10-01,
    // launching from the gesture pad): from the far view, or zoomed out, the
    // new window sat small somewhere on screen and read as "nothing opened".
    // The focus listener applies the usual guards (locked canvas, fullscreen
    // window) and waits for the layout, so the trip aims at the mounted box.
    requestWidgetFocus(id);
  }, [markDirty, releaseFromCascade, askFocusTrip]);

  /**
   * Open a widget and BRING IT TO YOU — the mirror of what the dock does.
   *
   * `toggleWidget` takes the view to the window, which is right when a human
   * pointed at an icon and knows where they were. This one is for a destination
   * raised from inside the app (a quest step, a settings deep link): the caller
   * cannot know where the window is parked, so the window moves into the
   * current view instead of the view travelling to it. It also never closes:
   * "create a vault" must always land you in the vault widget, including for
   * whoever already had it up.
   */
  const openWidget = useCallback((id: WidgetId, opts?: { besideOrb?: boolean }) => {
    // My Day is a full view, not a window (doc 282 lot 1): see toggleWidget.
    if (id === MY_DAY_DOCK_ID) { openMyDay(); return; }
    setWidgets(prev => {
      const exists = prev.find(w => w.id === id);
      // The orb asked for it (doc 159 §7): a window that lands lands beside
      // her, in the emptier half. One already on screen keeps its place; the
      // camera trip frames it beside her instead.
      const beside = (size: { w: number; h: number }) => (opts?.besideOrb
        ? landBesideOrb(size, prev.filter(o => o.visible && o.id !== id))
        : null);
      if (!exists) {
        const initial = INITIAL_WIDGETS.find(w => w.id === id);
        const w = initial?.w ?? 340, h = initial?.h ?? 440;
        const pos = beside({ w, h }) ?? ensureVisiblePosition({ x: initial?.x ?? 140, y: initial?.y ?? 80, w, h });
        return [...prev, {
          id,
          x: pos.x, y: pos.y,
          w, h,
          visible: true, zIndex: nextZ(),
        }];
      }
      return prev.map(w => w.id === id
        ? { ...w, ...((!w.visible && beside(w)) || ensureVisiblePosition(w)), visible: true, zIndex: nextZ() }
        : w);
    });
    releaseFromCascade(id);
    markDirty();
  }, [markDirty, releaseFromCascade]);

  // Settings deep links (lib/settingsDeepLink) stash a destination and fire this
  // event. SettingsContent only reacts when it is already mounted, so a link
  // raised from anywhere else — the vault signpost, the quest HUD — used to go
  // nowhere whenever Settings happened to be closed. The shell owns visibility;
  // opening the widget here is the missing half of that contract.
  useEffect(() => {
    const open = () => openWidget('settings');
    window.addEventListener(OPEN_SETTINGS_EVENT, open);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, open);
  }, [openWidget]);

  // The same contract for the backlog and the calendar (lib/plannerDeepLink).
  // Today's only sender is the arrival card up in the shell: an agent changed
  // something while you were elsewhere, and "elsewhere" very often means the
  // window is not even open — which is why this uses `openWidget` (reveal and
  // bring it here) rather than `requestWidgetFocus` (fly to a window that must
  // already exist).
  //
  // 🚨 And then the CAMERA, which is not the same thing and was the whole bug.
  // Field report, Tony, 2026-09-11: « open the backlog fonctionne pas ». It
  // worked — his To-do window was already open and already on screen, so
  // `openWidget` set `visible: true` on something visible, raised a z-index
  // nobody was contesting, and `ensureVisiblePosition` deliberately leaves a
  // remembered position alone. Every step succeeded and the screen did not
  // move. Doc 59 §6.7 already carries the rule: a control that acts far from
  // what it acts on must bring the camera, « sinon la fenêtre a l'air de
  // n'avoir rien fait ».
  //
  // The trip is safe right after the open: the focus listener defers two
  // frames precisely because the widget it aims at may be the one React has
  // just mounted, and it keeps its own guards (locked canvas, fullscreen).
  // The founder's answer card opens the Messages window (doc 101 §14): the
  // same reveal-and-bring-here as the planner cards, for the same reason.
  useEffect(() => {
    const openMessages = () => { openWidget(MESSAGES_WIDGET_ID); requestWidgetFocus(MESSAGES_WIDGET_ID); };
    window.addEventListener(OPEN_MESSAGES_EVENT, openMessages);
    return () => window.removeEventListener(OPEN_MESSAGES_EVENT, openMessages);
  }, [openWidget]);

  useEffect(() => {
    const openTodo = () => { openWidget('todo'); requestWidgetFocus('todo'); };
    const openAgenda = () => { openWidget('agenda'); requestWidgetFocus('agenda'); };
    // A meeting card's « Enregistrer » (doc 154): the capture lives in the
    // Recorder window, which reads the card's request once it is mounted.
    const openRecorder = () => { openWidget('recorder'); requestWidgetFocus('recorder'); };
    window.addEventListener(OPEN_TODO_EVENT, openTodo);
    window.addEventListener(OPEN_AGENDA_EVENT, openAgenda);
    window.addEventListener(OPEN_RECORDER_EVENT, openRecorder);
    return () => {
      window.removeEventListener(OPEN_TODO_EVENT, openTodo);
      window.removeEventListener(OPEN_AGENDA_EVENT, openAgenda);
      window.removeEventListener(OPEN_RECORDER_EVENT, openRecorder);
    };
  }, [openWidget]);

  /**
   * The three gesture-driven, one-shot canvas requests that are not pan or
   * zoom (canvasPan.ts's CANVAS_RECENTER_EVENT / CANVAS_DESKTOP_STEP_EVENT).
   * `desktopsApiRef.current?.step(dir)` is what Ctrl+Alt+←/→ already calls,
   * so a gesture asking for it takes the SAME path a human's keyboard
   * already takes, never a new one. (`CANVAS_LAUNCH_EVENT`, the third, is
   * answered by NavBar.tsx — it owns the dock's id→item lookup and its
   * plugin-launch branch, this component does not.)
   *
   * 🪤 The recenter GESTURE calls `fitAll()`, not `recenter()` — the two
   * view-bar buttons are different for a reason (recenter = origin at 1:1,
   * fit = frame whatever is actually there), but a hand held still is a
   * single undifferentiated request with no way to pick between them, and
   * "bring my windows back into view" is what recenter-to-origin fails at
   * whenever the windows are not near the origin: 1:1 at (0,0) can land on
   * empty plane. `fitAll()` always frames the real content (or falls back
   * to `recenter()` itself when the plane is genuinely empty), so it is the
   * one of the two that a camera gesture can never get wrong.
   */
  useEffect(() => {
    // Both ANSWER on the request (canvasPan's CanvasRequestAnswer): the
    // gesture engine only says « done » for what actually moved.
    const onRecenter = (e: Event) => {
      if (!readCanvasUnlocked()) return;
      fitAll();
      const answer = (e as CustomEvent<CanvasRequestAnswer | undefined>).detail;
      if (answer) answer.handled = true;
    };
    const onDesktopStep = (e: Event) => {
      const request = (e as CustomEvent<CanvasDesktopStepRequest | undefined>).detail;
      if (!request || (request.dir !== 1 && request.dir !== -1)) return;
      request.handled = desktopsApiRef.current?.step(request.dir) ?? false;
    };
    window.addEventListener(CANVAS_RECENTER_EVENT, onRecenter);
    window.addEventListener(CANVAS_DESKTOP_STEP_EVENT, onDesktopStep);
    return () => {
      window.removeEventListener(CANVAS_RECENTER_EVENT, onRecenter);
      window.removeEventListener(CANVAS_DESKTOP_STEP_EVENT, onDesktopStep);
    };
  }, [fitAll]);

  const closeWidget = useCallback((id: WidgetId) => {
    setWidgets(prev => prev.map(w => w.id === id ? { ...w, visible: false } : w));
    setMaximizedWidgetId(prev => prev === id ? null : prev);
    markDirty();
  }, [markDirty]);

  /**
   * « Close every window » (plane menu). Each window is CLOSED exactly as its
   * own ✕ closes it — hidden, its row kept — so the dock reopens every one of
   * them where it was. Only this board: the other desktops are other worlds.
   */
  const closeAllWidgets = useCallback(() => {
    setWidgets(prev => (prev.some(w => w.visible) ? prev.map(w => (w.visible ? { ...w, visible: false } : w)) : prev));
    setMaximizedWidgetId(null);
    markDirty();
  }, [markDirty]);

  // An uninstalled cartridge closes on every desktop (useDesktops.ts).
  useCloseUninstalledCartridges(widgetsRef, closeWidget, desktopsApiRef);

  /**
   * The ✕ on a chat's focused-node badge. The node lives in the chat's ROW
   * (`initialFocusedNode`, persisted with the layout) and the widget only reads
   * it at mount — clearing local state alone brought the node back at every
   * remount: close/reopen from the dock, a desktop switch, the next boot
   * (focusedNodeRow.ts). Same-array return = no write for a row without one.
   */
  const clearFocusedNode = useCallback((id: WidgetId) => {
    // Decided on the ref, not inside the updater: React may run an updater
    // later than this call, so a flag set in there is not readable here.
    if (withoutFocusedNode(widgetsRef.current, id) === widgetsRef.current) return;
    setWidgets(prev => withoutFocusedNode(prev, id) as WidgetState[]);
    markDirty();
  }, [markDirty]);

  /** Spawn a new chat widget with a unique ID and offset position */
  const spawnChat = useCallback((focusedNode?: FocusedNode) => {
    const chatCount = widgets.filter(w => w.id.startsWith('chat')).length;
    const newId = `chat-${Date.now()}`;
    const offset = (chatCount % 5) * 30; // stagger position
    // The STORE's pan/zoom, not the live refs: while a widget is maximized the
    // plane renders neutralized and the store says so — the refs would place
    // the chat in a view nobody is looking at (the viewer lesson, same day).
    const spawnPan = getCanvasPan();
    const spawnZ = getCanvasZoom();
    setWidgets(prev => [...prev, {
      id: newId,
      // Screen-relative spawn: on the panned/zoomed canvas the new chat still
      // opens where the user is looking (world = (screen - pan) / zoom).
      x: (120 + offset - spawnPan.x) / spawnZ,
      y: (60 + offset - spawnPan.y) / spawnZ,
      w: 340, h: 440,
      visible: true,
      zIndex: nextZ(),
      initialFocusedNode: focusedNode,
    }]);
    markDirty();
  }, [widgets, markDirty]);

  // Every "open this on the canvas" request that arrives as a DOM event.
  const markLayoutDirty = useCallback(() => markDirtyRef.current?.(), []);
  useCanvasOpenEvents({
    setWidgets, spawnChat, markDirty: markLayoutDirty,
    // A launch lands on the desktop on screen: the app's windows elsewhere close there (desktopModel).
    takeFromOtherDesktops: (pluginId) => desktopsApiRef.current?.takeCartridge(pluginId) ?? [],
  });

  /**
   * « Open the Dev desktop » (doc 131 lot 0): the board named « Dev » if one
   * exists, otherwise a new one born with the dev station, the creator dashboard and the logs.
   * Ariadne (the agents' transcripts, doc 93) opens with it: which session touched
   * what is the first question on a board where agents build. Not installed = the
   * board opens without it, and the log says why.
   * 🚨 Only from a gesture: a board that appears on its own is a movement nobody
   * asked for. The name is matched the way the cockpit matches it (desktopByName),
   * so the cards an agent sends « to Dev » land on this very board.
   */
  const openDevDesktop = useCallback((): DevDesktopOutcome => {
    const api = desktopsApiRef.current;
    if (!api) return 'unheard';
    const found = desktopByName(api.desktops, DEV_DESKTOP_NAME);
    if (!found.ok && found.reason === 'AMBIGUOUS') {
      // The menu item is disabled and says why; a press that still lands here
      // (a stale menu, or the Hub) must not add a third board of that name.
      console.warn('[CANVAS] two desktops are named Dev: none opened, none created');
      return 'ambiguous';
    }
    if (found.ok) {
      api.switchTo(found.desktop.id);
      openWidget('dev-station');
      for (const id of DEV_DESK_WINDOWS) openWidget(id);
      openDevDeskCartridges();
      return 'opened';
    }
    const id = api.createNew(DEV_DESKTOP_NAME);
    if (!id) {
      // createNew raised the license wall on `license`: the sender must not also say « full »
      const refusal = createRefusal(api.addVerdict);
      console.warn(refusal === 'license'
        ? '[CANVAS] the Dev desktop was not created: the free desktop cap needs a license'
        : '[CANVAS] the Dev desktop could not be created: the pager is full');
      return refusal;
    }
    openWidget('dev-station');
    for (const id of DEV_DESK_WINDOWS) openWidget(id);
    openWidget('dev-logs');
    openDevDeskCartridges();
    return 'opened';
  }, [openWidget]);

  // The Hub's Dev section asks for the Dev desktop or one dev window, and reads
  // the outcome back from the event's detail (the Hub has no other way to learn
  // that the board refused). Only the ids in DEV_WINDOW_IDS open: the event
  // carries a string anyone can send.
  useEffect(() => {
    const onDesktop = (e: Event) => {
      const detail = (e as CustomEvent<DevOutcomeDetail<DevDesktopOutcome>>).detail;
      const outcome = openDevDesktop();
      if (detail) detail.outcome = outcome;
    };
    const onWindow = (e: Event) => {
      const detail = (e as CustomEvent<DevOutcomeDetail<'opened' | 'refused'> & { id?: unknown }>).detail;
      const id = detail?.id;
      if (typeof id === 'string' && (DEV_WINDOW_IDS as readonly string[]).includes(id)) {
        openWidget(id);
        if (detail) detail.outcome = 'opened';
      } else {
        console.warn('[CANVAS] refused to open a dev window that is not on the list:', id);
        if (detail) detail.outcome = 'refused';
      }
    };
    window.addEventListener(OPEN_DEV_DESKTOP_EVENT, onDesktop);
    window.addEventListener(OPEN_DEV_WINDOW_EVENT, onWindow);
    return () => {
      window.removeEventListener(OPEN_DEV_DESKTOP_EVENT, onDesktop);
      window.removeEventListener(OPEN_DEV_WINDOW_EVENT, onWindow);
    };
  }, [openDevDesktop, openWidget]);

  /**
   * A cartridge's own board (lib/cartridgeBoard, the exploded view of doc 137):
   * the desktop named after it, found or created EMPTY, its declared windows
   * placed, then the camera framing them. The bridge already checked who asked
   * and what; this only acts, and writes what it did into the event's detail.
   * 🚨 Two boards of that name refuse (`ambiguous`), never pick one — the Dev
   * desktop's rule, and the reason it is a refusal and not a third board.
   */
  /**
   * Closes a cartridge's board on THIS desktop and brings back the window it had closed. True
   * when there was a board here. Every window it touches is read from state, never remembered.
   */
  const closeBoardHere = useCallback((pluginId: string): boolean => {
    const list = widgetsRef.current;
    const board = list.filter(w => w.boardOf === pluginId);
    if (!board.length) return false;
    const open = board.filter(w => w.visible);
    if (open.length) console.info(`[CANVAS] the board of ${pluginId} closes: ${open.map(w => w.id).join(', ')}`);
    for (const w of open) closeWidget(w.id);
    if (list.some(w => w.boardHid === pluginId)) {
      setWidgets(prev => prev.map(w => (w.boardHid === pluginId ? { ...w, visible: true, zIndex: nextZ(), boardHid: undefined } : w)));
    }
    return true;
  }, [closeWidget]);

  /**
   * Per cartridge, the desktop its board was opened from (this session only). A board opened
   * HERE needs no memory: its windows carry `boardOf`, the window it closed carries `boardHid`.
   */
  const boardReturnRef = useRef(new Map<string, string>());
  useEffect(() => {
    const onBoard = (e: Event) => openBoard(e, { desktopsApiRef, widgetsRef, closeWidget, setWidgets, boardReturnRef, maximizedWidgetIdRef, canvasRef, glideTo });
    const onLeave = (e: Event) => {
      const d = (e as CustomEvent<CartridgeLeaveDetail>).detail;
      if (!d) return;
      const api = desktopsApiRef.current;
      if (!api) { d.outcome = 'unheard'; return; }
      const back = boardReturnRef.current.get(d.pluginId);
      if (back && api.desktops.some(x => x.id === back)) { api.switchTo(back); d.outcome = 'returned'; return; }
      // a board opened here: it closes, and what it had closed comes back where it was
      if (closeBoardHere(d.pluginId)) { d.outcome = 'returned'; return; }
      // 🎭 nothing to go back to (a desktop deleted since, a board of an earlier session elsewhere)
      d.outcome = 'nowhere';
    };
    window.addEventListener(CARTRIDGE_BOARD_EVENT, onBoard);
    window.addEventListener(CARTRIDGE_BOARD_LEAVE_EVENT, onLeave);
    return () => {
      window.removeEventListener(CARTRIDGE_BOARD_EVENT, onBoard);
      window.removeEventListener(CARTRIDGE_BOARD_LEAVE_EVENT, onLeave);
    };
  }, [glideTo, closeWidget, closeBoardHere]);

  // Closing one window of a board closes the board (field, 08/10: « if I close one window, the
  // three close »), and the window a board opened HERE had closed comes back, as « Single view ».
  // Read from the marks the windows carry, so it holds across a reload.
  const boardSeenRef = useRef(new Map<string, boolean>());
  useEffect(() => {
    const before = boardSeenRef.current;
    const now = new Map(widgets.map(w => [w.id, w.visible]));
    boardSeenRef.current = now;
    const boards = new Set(widgets.map(w => w.boardOf).filter((p): p is string => !!p));
    for (const pluginId of boards) {
      const ids = widgets.filter(w => w.boardOf === pluginId).map(w => w.id);
      if (boardClosedWith(ids, before, now)) closeBoardHere(pluginId);
    }
  }, [widgets, closeBoardHere]);

  // The Dev desktop's preview door (doc 131 lot 0b): an agent asks main to open or
  // reload a cartridge preview, main asks here, and this board ANSWERS every request
  // (main otherwise waits 15 s and tells the agent the app did not answer). The
  // launcher and the reload are imported on the first request, never at boot.
  useEffect(() => {
    const api = window.mnemo?.devPreview;
    if (!api?.onRequest) return;
    return api.onRequest((raw) => {
      void Promise.all([import('./devPreviewAnswer'), import('../widgets/launchApp'), import('../../lib/cartridgeReload')])
        .then(async ([m, launcher, reloader]) => {
          const req = m.parseDevPreviewRequest(raw);
          if (!req) {
            const id = (raw as { requestId?: unknown } | null)?.requestId;
            if (typeof id === 'string') api.done({ requestId: id, ok: false, error: 'BAD_REQUEST' });
            return;
          }
          const reply = await m.answerDevPreview(req, {
            launch: launcher.launchAppById,
            reload: reloader.requestCartridgeReload,
            isOpen: (pluginId) => widgetsRef.current.some(w => w.visible && w.id.startsWith(`plugin-${pluginId}-`)),
            desktopName: () => {
              const d = desktopsApiRef.current;
              return d?.desktops.find(x => x.id === d.activeId)?.name || null;
            },
          });
          api.done(reply);
        })
        .catch((err: unknown) => {
          console.error('[DEV-PREVIEW] could not answer:', err);
          const id = (raw as { requestId?: unknown } | null)?.requestId;
          if (typeof id === 'string') api.done({ requestId: id, ok: false, error: 'DOOR_FAILED' });
        });
    });
  }, []);

  const organizeGrid = useCallback(() => {
    /**
     * The cockpit cards get their own column, top-right, from the same press
     * (« un bouton tout réorganiser », 2026-09-17) — laid out by their layer,
     * which is the one thing that knows their painted heights. The grid of
     * windows leaves that column free: the widest card on screen, measured
     * in the DOM rather than modelled, because a card is painted at the
     * board's zoom times its own scale and the DOM already did that sum.
     * No cards on this board = nothing measured = the full width, as before.
     */
    const el = canvasRef.current;
    let reservedRight = 0;
    if (el) {
      el.querySelectorAll<HTMLElement>('[data-ornament-id^="cockpit-"]').forEach(node => {
        reservedRight = Math.max(reservedRight, node.getBoundingClientRect().width);
      });
    }
    if (reservedRight > 0) reservedRight += GRID_GAP;
    setWidgets(prev => {
      const visible = prev.filter(w => w.visible);
      const N = visible.length;
      if (N === 0) return prev;

      // Gather around the CURRENT view, not the world origin — organizing from
      // 3000px away must not teleport everything out from under the user.
      //
      // 🚨 ONE view, and the COMMITTED one on both axes (sweep G14). This used
      // to read the pan from panRef (committed) and the zoom from the motion
      // value (the frame in flight): during a camera trip, glideTo has already
      // committed its DESTINATION while the motion values are still on their
      // way, so the two legs described two instants and the grid landed beside
      // where the camera was going. panRef/zoomRef are written together in
      // commitView, so they cannot disagree.
      const g = gridLayout(
        N,
        { x: panRef.current.x, y: panRef.current.y, zoom: zoomRef.current },
        { w: window.innerWidth - reservedRight, h: window.innerHeight },
      );
      if (!g) return prev;
      const { cols, cellW, cellH, startX, startY } = g;

      let index = 0;
      return prev.map(w => {
        if (!w.visible) return w;
        const colIndex = index % cols;
        const rowIndex = Math.floor(index / cols);
        index++;
        return {
          ...w,
          x: startX + colIndex * (cellW + GRID_GAP),
          y: startY + rowIndex * (cellH + GRID_GAP),
          w: cellW,
          h: cellH
        };
      });
    });
    // After the grid, against the same committed camera: the layer answers
    // synchronously, so both halves of the press describe one view. An event
    // rather than a call because the cockpit store stays out of the boot graph.
    window.dispatchEvent(new Event(COCKPIT_ARRANGE_EVENT));
    markDirty();
  }, [markDirty]);

  /**
   * Where each open window sits, published for the distance rule.
   *
   * `widgetAttention` answers "is this the window being looked at" from the
   * STORE rather than from the DOM, because a camera trip commits its
   * destination the moment it starts while the plane is still flying there —
   * a rect measured then belongs to the view being left.
   */
  useEffect(() => {
    setWidgetWorldRects(
      widgets.filter(w => w.visible).map(w => ({ id: w.id, x: w.x, y: w.y, w: w.w, h: w.h })),
    );
  }, [widgets]);

  // Called once per rendered widget, so it is O(n²) allocation per render of
  // the layer — worth a stable identity even before it feeds the memo.
  const getOthers = useCallback(
    (id: WidgetId): WidgetRect[] =>
      widgetsRef.current
        .filter(w => w.id !== id && w.visible)
        .map(w => ({ id: w.id, x: w.x, y: w.y, w: w.w, h: w.h })),
    [],
  );

  // ── Keyboard shortcuts + command palette ────────────────────────────────────
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [bindings, setBindings] = useState<Keybindings>(loadKeybindings);

  // Re-read bindings whenever the Shortcuts settings page saves changes.
  useEffect(() => {
    const reload = () => setBindings(loadKeybindings());
    window.addEventListener(KEYBINDINGS_CHANGED_EVENT, reload);
    return () => window.removeEventListener(KEYBINDINGS_CHANGED_EVENT, reload);
  }, []);

  /** Routes a bound/launched action id to its effect. */
  const dispatchAction = useCallback((actionId: string) => {
    switch (actionId) {
      case 'cmd.palette':    setPaletteOpen(p => !p); return;
      // Build mode. On an empty board the line is already there, so this is a
      // no-op that costs nothing; on a full one it is the way back in.
      // 'mnemo:ask-expand' mirrors ASK_EXPAND_EVENT in EmptyDeskAsk (a literal on
      // purpose: importing it would pull the lazy panel into the boot graph).
      // A line folded into its pill is still "open", so asking for it unfolds it.
      case 'cmd.ask':        setAssistantOpen(false); setOrbSummoned(false); setBuildMode(true); window.dispatchEvent(new CustomEvent('mnemo:ask-expand')); return;
      case 'cmd.voice':      setBuildMode(false); setOrbSummoned(false); setAssistantOpen(o => !o); return;
      // [DOC-159] The rail's button: the orb on the board, the conversation on
      // at once. A second press ends it (on an empty desktop she goes back to rest).
      // Called from the rail she is free: an app's attachment ends here.
      // 'mnemo:orb-detach' mirrors ORB_RELEASE_APP_EVENT in orbAttachStore (a literal on
      // purpose: importing it would pull the store into the boot graph).
      case 'cmd.orb':        window.dispatchEvent(new CustomEvent('mnemo:orb-detach')); setAssistantOpen(false); setBuildMode(false); setOrbSummoned(s => !s); return;
      case 'cmd.newChat':    spawnChat(); return;
      // Ctrl+W: the front-most visible window, the one a spoken « ferme »
      // closes (onWindowOp below). Read through the refs, as the desktop
      // cases are, so the global listener is not re-subscribed per render.
      case 'cmd.closeWindow': {
        const front = listWindows(widgetsRef.current, maximizedWidgetIdRef.current)[0];
        if (front) closeWidget(front.id);
        return;
      }
      case 'cmd.grid':       organizeGrid(); return;
      case 'cmd.governance': toggleWidget('governance'); return;
      // Sentinel (doc 152): loaded on demand, so the boot graph stays the same size.
      case 'cmd.guardArm':
        void import('../../lib/guard/guardState').then(m => m.requestArm(false, t('guard.tg.ceiling')))
          .then(r => { if (!r.ok) console.warn('[guard] arm refused:', r.error); })
          .catch(err => console.error('[guard] arm failed:', err));
        return;
      case 'cmd.guardDisarm':
        // A second display relays to the primary window's engine; its own line
        // is the localized fallback when nobody answers.
        void import('../../lib/guard/guardState').then(m => m.requestDisarm('voice', t('guard.tg.disarmed', {
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          cause: t('guard.cause.voice'),
        })))
          .catch(err => console.error('[guard] disarm failed:', err));
        return;
      case 'cmd.settings':   toggleWidget('settings'); return;
      // Loaded on demand, like Sentinel. freeMemory() never rejects: its outcome,
      // a failure included, is said by FreeMemoryToast.
      case 'cmd.freeMemory':
        void import('../../lib/freeMemory').then(m => m.freeMemory())
          .catch(err => console.error('[free-memory] could not load the action:', err));
        return;
      // View actions: meaningless on the locked canvas (its plane is the
      // viewport), so they are no-ops there rather than silently scaling it.
      case 'cmd.zoomIn':     if (unlocked) zoomStep(1.2); return;
      case 'cmd.zoomOut':    if (unlocked) zoomStep(1 / 1.2); return;
      case 'cmd.viewHome':   if (unlocked) recenter(); return;
      case 'cmd.fitAll':     if (unlocked) fitAll(); return;
      case 'cmd.viewBack':   if (unlocked) viewBack(); return;
      // Desktops. Through the ref rather than the hook's return value: that
      // object is rebuilt every render, and listing it here would re-subscribe
      // the global shortcut listener on each one.
      case 'cmd.desktopNext': desktopsApiRef.current?.step(1); return;
      case 'cmd.desktopPrev': desktopsApiRef.current?.step(-1); return;
      case 'cmd.desktopNew':  desktopsApiRef.current?.createNew(); return;
      // [DOC-247] 'mnemo:tour-start' mirrors TOUR_START_EVENT in lib/tours/tourEvents
      // (a literal on purpose, like 'mnemo:ask-expand'; menuTours.test.ts keeps them equal).
      case 'cmd.tourMenu':      window.dispatchEvent(new CustomEvent('mnemo:tour-start', { detail: { tourId: 'menu-basics' } })); return;
      case 'cmd.tourRightClick': window.dispatchEvent(new CustomEvent('mnemo:tour-start', { detail: { tourId: 'menu-right-click' } })); return;
      // The Création screen (doc 270 §5). 'mnemo:creation-open' mirrors
      // CREATION_OPEN_EVENT in lib/creationOpen (a literal: the boot graph).
      case 'cmd.create':     window.dispatchEvent(new CustomEvent('mnemo:creation-open', { detail: {} })); return;
      default:               toggleWidget(actionId); // widget id
    }
  }, [spawnChat, organizeGrid, toggleWidget, closeWidget, unlocked, zoomStep, recenter, fitAll, viewBack, t]);

  useKeyboardShortcuts(dispatchAction);

  // Spoken commands from a voice session mounted elsewhere (the chat window's
  // orb runs its own, inline, so the canvas stays usable while you talk).
  useEffect(() => {
    const onVoiceAction = (e: Event) => {
      const action = voiceActionFromEvent(e);
      if (!action) return;
      // `open` on a WIDGET id: reveal it and bring the camera, the deep-link
      // path above — never the toggle a shortcut means (typed "ouvre mon
      // agenda" on an open agenda would otherwise close it under a line
      // saying "Opened"). A system command ('cmd.*') has no open/closed state
      // and goes through as before.
      if (action.open && !action.actionId.startsWith('cmd.')) {
        openWidget(action.actionId, { besideOrb: action.besideOrb });
        requestWidgetFocus(action.actionId, { besideOrb: action.besideOrb });
        return;
      }
      dispatchAction(action.actionId);
    };
    window.addEventListener(VOICE_ACTION_EVENT, onVoiceAction);
    return () => window.removeEventListener(VOICE_ACTION_EVENT, onVoiceAction);
  }, [dispatchAction, openWidget]);

  // Front-most visible widget (highest z-index) = the "selected" one. Clicking a
  // widget brings it to front via bringToFront, so it receives the accent tint.
  const activeWidgetId: WidgetId | null = widgets
    .filter(w => w.visible)
    .reduce<WidgetState | null>((top, w) => (top && top.zIndex >= w.zIndex ? top : w), null)
    ?.id ?? null;

  // A command's window operation — close / fullscreen / restore — on a NAMED
  // window or on the one the person used last, which is exactly the front-most
  // visible one above. Answered synchronously in the event's detail, so the
  // sender says "Fermé" only for a window that was there (lib/keybindings).
  // The mode itself lives in the window's own shell: the canvas asks it, as a
  // click on its button would.
  const activeWidgetIdRef = useRef<WidgetId | null>(activeWidgetId);
  activeWidgetIdRef.current = activeWidgetId;
  useEffect(() => {
    const onWindowOp = (e: Event) => {
      const req = windowOpFromEvent(e);
      if (!req) return;
      const visible = widgetsRef.current.filter(w => w.visible);
      let target: WidgetState | undefined;
      if (req.actionId === null) {
        const front = activeWidgetIdRef.current;
        target = visible.find(w => w.id === front);
      } else if (req.actionId.startsWith('cartridge:')) {
        // A catalogue id names an installed cartridge; its canvas windows are
        // prefixed with its app id (useCanvasOpenEvents).
        const prefix = `plugin-${req.actionId.slice('cartridge:'.length)}-`;
        target = visible.find(w => w.id.startsWith(prefix));
      } else {
        target = visible.find(w => w.id === req.actionId);
      }
      if (!target) {
        req.result = { done: false, reason: req.actionId === null ? 'no-target' : 'not-open' };
        return;
      }
      if (req.op === 'close') closeWidget(target.id);
      else requestWidgetMode(target.id, req.op === 'fullscreen' ? 'max' : 'normal');
      req.result = { done: true, label: windowLabel(target) };
    };
    window.addEventListener(WINDOW_OP_EVENT, onWindowOp);
    return () => window.removeEventListener(WINDOW_OP_EVENT, onWindowOp);
  }, [closeWidget]);

  // Palette entries — every action except the palette toggle itself.
  const visibleIds = new Set(widgets.filter(w => w.visible).map(w => w.id));

  /*
   * A desktop with nothing open on it. Derived, never stored: a new world is
   * built with every window closed (desktopModel.createDesktop), and closing
   * the last one is the same state — so the line comes back on its own rather
   * than needing something to remember that it should.
   */
  const deskIsEmpty = visibleIds.size === 0;

  /*
   * Build mode. The blank-desktop line opens a window, which makes the desktop
   * non-empty, which used to take the line away with it — « après le premier
   * widget on fait comment ? » (field, 2026-09-09). Assembling a board is
   * several windows, so opening one keeps the line alive until the human says
   * they are done. Derived state cannot express that: nothing about the board
   * distinguishes "I am still building" from "I opened one thing and left".
   */
  const [buildMode, setBuildMode] = useState(false);
  /*
   * [DOC-159] The orb called by the rail's button: her conversation is on.
   * Stored, not derived, for the same reason as buildMode: nothing on the board
   * says someone is talking to her. Cleared by every other surface that takes
   * the microphone or the middle (the line, the full-screen assistant), or the
   * button would pulse "active" over nothing (the fault the line's button
   * already had, verifier pass of 2026-09-25).
   */
  const [orbSummoned, setOrbSummoned] = useState(false);
  // 🚨 The full-screen session opens by other doors than cmd.voice (an agent's
  // opening, doc 149 §18). It unmounts the called orb without a word to her, so
  // her flag stayed set, and when the full screen closed she came back LISTENING:
  // a microphone opened with no gesture from anyone (verifier pass, 2026-10-15).
  // [DOC-31 §14] The orb's continuous listen is on (or stopped with an error to
  // read): the called orb stays on the board, her icon is how it is turned off.
  // Read from its store in the same render as the call that ends: a flag set by
  // the engine's effect came one render late and unmounted her for a frame.
  const orbListening = useOrbListenActive();
  // [DOC-31 §14.5] Stopping the listen is not putting her away: she stays until
  // her conversation ends or « Ranger l'orbe ». [§14.14] She asks for it herself
  // (ORB_KEEP_EVENT) once she is SHOWN with a listen: a listen run while another
  // orb is pinned never drew her, and must not keep her.
  const [orbKept, setOrbKept] = useState(false);
  // [DOC-31 §14.9] Her ring's « Fermer l'orbe » pressed while she rested on an
  // empty desktop: she stays away until something calls or keeps her again.
  const [orbClosed, setOrbClosed] = useState(false);
  useEffect(() => { if (orbSummoned || orbKept) setOrbClosed(false); }, [orbSummoned, orbKept]);
  useEffect(() => { if (assistantOpen) { setOrbSummoned(false); setOrbKept(false); } }, [assistantOpen]);
  // [DOC-31 §14.9, §14.14] The pinned orb's « ramener », the called orb shown
  // with a listen, or « Rentrer » from the floating orb or the chat's far view
  // (ORB_KEEP_EVENT's four senders): she stays resting on the board.
  useEffect(() => {
    const onKeep = () => setOrbKept(true);
    window.addEventListener(ORB_KEEP_EVENT, onKeep);
    return () => window.removeEventListener(ORB_KEEP_EVENT, onKeep);
  }, []);
  // A cartridge's « talk to the orb » (orb.summon): the rail button's effect,
  // as an OPEN. Answered in the same dispatch so the cartridge knows.
  useEffect(() => {
    const onSummon = (e: Event) => {
      const d = (e as CustomEvent<OrbSummonDetail | null>).detail;
      setAssistantOpen(false); setBuildMode(false); setOrbSummoned(true);
      if (d) d.outcome = 'summoned';
    };
    window.addEventListener(ORB_SUMMON_EVENT, onSummon);
    return () => window.removeEventListener(ORB_SUMMON_EVENT, onSummon);
  }, []);
  // The very first launch keeps the board clear (Tony, 30/10): no orb resting
  // in the middle with its cards. Called from the rail, she still comes.
  const orbMount = summonedOrbMount({
    assistantOpen, summoned: orbSummoned, listening: orbListening, kept: orbKept,
    deskEmpty: deskIsEmpty && !isFirstBoardSession(), buildMode, maximized: !!maximizedWidgetId,
    closed: orbClosed,
  });
  /** Any bindable action's label, the palette itself included (it can hold a combo someone records). */
  const actionLabel = (id: string): string => {
    const a = ALL_ACTIONS.find(x => x.id === id);
    if (!a) return id;
    return a.labelKey ? t(a.labelKey as Parameters<typeof t>[0]) : (a.label ?? a.id);
  };
  const paletteEntries: PaletteEntry[] = ALL_ACTIONS
    .filter(a => a.id !== 'cmd.palette')
    .map(a => {
      const combo = bindings[a.id];
      return {
        id: a.id,
        icon: a.icon,
        label: actionLabel(a.id),
        shortcut: combo ? formatCombo(combo, IS_MAC) : undefined,
        active: a.group === 'widget' ? visibleIds.has(a.id) : undefined,
        bindable: true,
        run: () => dispatchAction(a.id),
      };
    });

  // The worlds themselves, by name — the pager keys only reach the neighbours.
  for (const [i, d] of desktops.desktops.entries()) {
    if (d.id === desktops.activeId) continue;
    paletteEntries.push({
      id: `desktop:${d.id}`,
      icon: '▫',
      label: `${t('desktops.title')} — ${d.name || t('desktops.untitled', { n: i + 1 })}`,
      run: () => desktopsApiRef.current?.switchTo(d.id),
    });
  }

  return (
    // The rail can be docked to any edge; the shell just stacks the two in the
    // matching direction (useNavSide). Nothing else in here knows where it is.
    <div style={{
      flex: 1, display: 'flex', flexDirection: shellDirection(navSide),
      // The theme's ground; its wallpaper is the layer below, which may drift.
      // `isolation` makes this box the stacking context, so the wallpaper at
      // z-index -1 paints over the ground and under everything else, and the
      // particle scene's blend still meets it (globals.css).
      backgroundColor: 'var(--bg-void)', isolation: 'isolate',
      overflow: 'hidden', position: 'relative',
    }}>
      <div className="mnemo-board-wallpaper" aria-hidden="true">
        {/* Glass's four lights, each on its own path (globals.css); hidden in the other themes. */}
        <span className="mnemo-board-blob" />
        <span className="mnemo-board-blob" />
        <span className="mnemo-board-blob" />
        <span className="mnemo-board-blob" />
        {/* Over the lights, still: keeps the avatar's bust clear of them (globals.css). */}
        <span className="mnemo-board-face-veil" />
      </div>
      <NavBar
        activeWidgets={widgets.filter(w => w.visible).map(w => w.id)}
        // The cartridge behind each visible plugin widget. Read off the widget's
        // own field rather than parsed back out of its id: `plugin-foo-bar` is
        // ambiguous between app `foo-bar` and widget `bar` of app `foo`.
        activePluginIds={widgets.filter(w => w.visible && w.isPlugin && w.pluginId).map(w => w.pluginId as string)}
        onToggleWidget={toggleWidget}
        onOpenSettings={() => toggleWidget('settings')}
        onOpenGovernance={() => toggleWidget('governance')}
        onOrganizeGrid={organizeGrid}
        onToggleSolo={toggleSolo}
        soloActive={!!soloWidgetId}
        onSavePreset={savePreset}
        onLoadPreset={loadPreset}
        onListPresets={listPresets}
        onDeletePreset={deletePreset}
        onSaveNow={saveNow}
        desktops={{
          list: desktops.desktops.map(d => ({
            id: d.id,
            name: d.name,
            // The active desktop's record is only refreshed when it is left, so
            // its live count is the canvas', never the stored one.
            openWindows: d.id === desktops.activeId
              ? widgets.filter(w => w.visible).length
              : d.widgets.filter(w => w.visible).length,
            // Resolved HERE, by the same function the plane uses, so the switch
            // in the menu and the cards on the board cannot disagree.
            showsUnrouted: showsUnroutedCards(desktops.desktops, d.id),
          })),
          activeId: desktops.activeId,
          // At the free cap the + stays: its press opens the license wall.
          canAdd: desktops.addVerdict !== 'full',
          addLocked: desktops.addVerdict === 'license',
          onSwitch: desktops.switchTo,
          onCreate: desktops.createNew,
          onRename: desktops.rename,
          onRemove: desktops.remove,
          // Only once this shell has ever held an agent card: the gate is
          // one-way, so the row never disappears on someone who hid cards.
          onToggleUnrouted: cockpitWanted ? desktops.showUnrouted : undefined,
        }}
        // A full-screen chat keeps the rail where it is: the chat's history
        // runs along that same edge, and a rail sliding out over it on every
        // pass of the pointer hides the list you came to read. A rail docked on
        // top or bottom stays too: folded, it slides out over the window's
        // title bar (railFoldsUnderFullscreen).
        forceCollapse={railFoldsUnderFullscreen(navSide, maximizedWidgetId, isChatWidgetId)}
        // [DOC-159] The rail button calls the orb (Tony, 2026-10-15). It opened
        // the empty-desk line until then; the line keeps cmd.ask, in the palette.
        onAskClick={() => dispatchAction('cmd.orb')}
        askActive={orbSummoned && !assistantOpen}
      />

      {/* Spatial canvas */}
      <div
        ref={canvasRef}
        onContextMenu={onPlaneContextMenu}
        style={{
          flex: 1, position: 'relative', overflow: 'hidden',
        }}
      >
        {/* Selectable backdrop (grid / infinity / neural / custom) — behind widgets */}
        {!soloWidgetId && (
          <CanvasLayer name="background"><BackgroundLayer layers={layers} customPath={customPath} modulePath={modulePath} config={config} perfLite={perfLite} /></CanvasLayer>
        )}

        {/* Pan surface — unlocked canvas only. The world layer above is
            pointer-transparent, so a drag on the empty plane lands here and
            pans the view; widgets re-enable their own pointer events. */}
        {unlocked && !maximizedWidgetId && (
          <div
            ref={panSurfaceRef}
            data-canvas-pan-surface=""
            onPointerDown={onPanStart}
            style={{ position: 'absolute', inset: 0, cursor: panning ? 'grabbing' : 'grab' }}
          />
        )}

        {/* Space held: the same surface, but OVER everything — a press on a
            widget (or on a sticker) pans instead of reaching what it landed
            on. It disappears with the key, so it can never trap a click. */}
        {unlocked && !maximizedWidgetId && spacePan && (
          <div
            data-canvas-space-pan=""
            onPointerDown={onPanStart}
            style={{
              position: 'absolute', inset: 0, zIndex: 9400,
              cursor: panning ? 'grabbing' : 'grab',
            }}
          />
        )}

        {/* The world plane: widgets + guides, translated by the pan and scaled
            by the zoom (origin 0,0 — the pan math assumes it). While a widget
            is maximized both are neutralized so its inset:0 fills the actual
            viewport (the plane underneath is hidden anyway). */}
        <motion.div style={{
          position: 'absolute', inset: 0, pointerEvents: 'none',
          transformOrigin: '0 0',
          x: maximizedWidgetId ? 0 : panX,
          y: maximizedWidgetId ? 0 : panY,
          scale: maximizedWidgetId ? 1 : zoomMv,
        }}>
          {/* Ornaments (clock, weather) — pinned to the plane, under the widgets.
              Gone in solo: they are the plane, and the plane is what solo takes
              away. */}
          <CanvasLayer name="ornaments">{!soloWidgetId && <CanvasOrnaments />}</CanvasLayer>

          {/* Pinned tasks, their alarms and the celebration. Mounted whatever
              solo mode is doing, and NOT behind `!soloWidgetId`: the cards are
              of the plane and disappear with it, but the engine that rings is
              not decor — a reminder silenced by "show me one window" would be a
              reminder you cannot trust. The rail and the confetti portal out to
              the body, so they are unaffected either way. */}
          <CanvasLayer name="todo-pins"><TodoCanvasLayer showCards={!soloWidgetId} /></CanvasLayer>

          {/* Cockpit cards laid on the plane (doc 110) — of the plane, like
              the pinned tasks above, and gone with it in solo. Their
              screen-fixed siblings live OUTSIDE this transform, below. */}
          {cockpitWanted && (
            <CanvasLayer name="cockpit-plane">
              <CockpitPlaneLayer
              showCards={!soloWidgetId}
              desktops={desktops.desktops}
              activeDesktopId={desktops.activeId}
              onBindProject={key => { desktops.bindProject(desktops.activeId, key); }}
            />
            </CanvasLayer>
          )}

          {/* The agent door for the calendar (sdk.agenda.add / MCP
              mnemosyne_agenda_add) — mounted canvas-wide like the Todo bridge
              above, so an agent filing an appointment gets an answer whether
              or not the Agenda window happens to be open. Renders nothing. */}
          <CanvasLayer name="agenda-bridge"><AgendaCanvasBridge /></CanvasLayer>

          {/* Magnetic guide lines — world coordinates, like the widgets they align */}
          {guides.x !== null && (
            <div style={{
              position: 'absolute', top: 0, bottom: 0,
              left: guides.x, width: '1px',
              background: 'var(--canvas-guide)',
              pointerEvents: 'none', zIndex: 9999,
              boxShadow: '0 0 4px var(--canvas-guide-glow)',
            }} />
          )}
          {guides.y !== null && (
            <div style={{
              position: 'absolute', left: 0, right: 0,
              top: guides.y, height: '1px',
              background: 'var(--canvas-guide)',
              pointerEvents: 'none', zIndex: 9999,
              boxShadow: '0 0 4px var(--canvas-guide-glow)',
            }} />
          )}

          {/* The voice commands of each open app (the To-do, the Agenda and Notes included), beside its window (doc 149 §19). Of the plane: gone in solo and maximized. */}
          {!soloWidgetId && !maximizedWidgetId && widgets.some(w => w.visible) && (
            <CanvasLayer name="voice-commands">
              <VoiceCommandsLayer
                windows={widgets.filter(w => w.visible).map(w => ({ id: w.id, ...(w.isPlugin && w.pluginId ? { pluginId: w.pluginId } : {}), x: w.x, y: w.y, w: w.w }))}
              />
            </CanvasLayer>
          )}

          <CanvasWidgets
            widgets={widgets}
            worldKey={desktops.activeId}
            deferredMounts={deferredMounts}
            activeWidgetId={activeWidgetId}
            soloWidgetId={soloWidgetId}
            maximizedWidgetId={maximizedWidgetId}
            canvasRef={canvasRef}
            onReset={onReset}
            spawnChat={spawnChat}
            bringToFront={bringToFront}
            closeWidget={closeWidget}
            clearFocusedNode={clearFocusedNode}
            updatePosition={updatePosition}
            updateSize={updateSize}
            showGuides={showGuides}
            onWidgetModeChange={handleWidgetModeChange}
            getOthers={getOthers}
          />
        </motion.div>

        {/* Cockpit cards kept ON SCREEN (doc 110): a sibling of the plane, so
            pan, zoom and desktop switches never move them. A maximized window
            is the viewport, and they go behind it — i.e. away — until it ends. */}
        {cockpitWanted && (
          <CanvasLayer name="cockpit-hud">
            <CockpitHudLayer
              hidden={!!maximizedWidgetId}
              desktops={desktops.desktops}
              activeDesktopId={desktops.activeId}
              onSwitchDesktop={id => { desktops.switchTo(id); }}
            />
          </CanvasLayer>
        )}

        {/* Beta quest — anchored, self-retiring onboarding HUD. Sits in the canvas
            (not the widget layer) precisely so it cannot be closed or lost. */}
        <CanvasLayer name="beta-quest">
          <BetaQuestHud onOpenWidget={openWidget} onOpenChat={() => spawnChat()} />
        </CanvasLayer>

        {/* The line: describe what you want, get windows to place. A sibling of
            the plane, so it is never painted at board zoom. It proposes; the
            click is the commit — nothing opens on its own. */}
        {/* [DOC-159] It no longer mounts by itself on an empty desktop: the orb
            rests there now (Tony, 2026-10-15). It stays reachable by cmd.ask
            (the palette) until Tony has seen the orb replace it, and when it is
            asked for it takes the middle and the resting orb steps aside. */}
        {/* ⛔ Never while the voice assistant is up. It is a full-screen surface
            with its own prompt, and two of those on one screen is what the
            field saw: the orb's greeting reading straight through these cards
            (2026-09-09). One conversation at a time. */}
        {buildMode && !maximizedWidgetId && !assistantOpen && (
          <CanvasLayer name="empty-desk-ask">
            <EmptyDeskAsk
              compact={!deskIsEmpty}
              onOpenBuiltin={openWidget}
              onArrange={organizeGrid}
              onOpened={() => setBuildMode(true)}
              onDone={() => setBuildMode(false)}
            />
          </CanvasLayer>
        )}
        {/* Clicking one spot again and again usually means stuck, zoomed in with no
            plane left to grab: show the way out. Only where Ctrl + wheel works. */}
        {unlocked && !maximizedWidgetId && (
          <CanvasLayer name="zoom-hint"><ZoomHint canvasRef={canvasRef} /></CanvasLayer>
        )}
        {/* [DOC-87] Web capture doors: paste / drop on the empty plane. */}
        <CanvasLayer name="capture-doors"><CanvasCapture canvasRef={canvasRef} /></CanvasLayer>
        {/* Aiming a sticker: armed by a widget, resolved by the next click. */}
        <CanvasLayer name="placement"><PlacementOverlay canvasRef={canvasRef} /></CanvasLayer>

        {/* Right-click on the empty plane. Portalled by ContextMenuShell, so it
            is rendered here only to sit with the other plane-wide surfaces. */}
        {planeMenuAt && (
          <CanvasLayer name="plane-menu">
            <CanvasPlaneMenu
              at={planeMenuAt}
              onClose={() => setPlaneMenuAt(null)}
              onOrganize={organizeGrid}
              onCloseAll={closeAllWidgets}
              onOpenDevDesktop={openDevDesktop}
              // At the free cap the Dev desktop stays offered: its press raises the license wall.
              devDesktop={namedDesktopAction(desktops.desktops, DEV_DESKTOP_NAME, desktops.addVerdict !== 'full')}
            />
          </CanvasLayer>
        )}

        {/* View controls — zoom out / level / zoom in, and recenter once the
            view has left the origin. Unlocked canvas only.

            🚨 Its own component on purpose: the zoom readout is the one thing
            that must follow every wheel tick, and keeping it here made the whole
            board re-render at wheel frequency. See CanvasViewControls. */}
        {unlocked && !maximizedWidgetId && (
          <CanvasViewControls
            zoom={zoomMv}
            panX={panX}
            panY={panY}
            canGoBack={canGoBack}
            onZoomOut={zoomOutStep}
            onZoomReset={zoomResetToOne}
            onZoomIn={zoomInStep}
            onFitAll={fitAll}
            onRecenter={recenter}
            onViewBack={viewBack}
          />
        )}

      </div>

      {desktopWall && (
        <CanvasLayer name="desktop-license-wall"><DesktopLicenseWall onClose={() => setDesktopWall(false)} /></CanvasLayer>
      )}

      {/* The board on the agent door (doc 149 §11): a child, so the canvas gains no hook. */}
      <BoardAgentActions
        widgets={widgets}
        maximizedId={maximizedWidgetId}
        desktops={desktops}
        unlocked={unlocked}
        openWidget={openWidget}
        closeWidget={closeWidget}
        organizeGrid={organizeGrid}
        fitAll={fitAll}
        orbOpen={assistantOpen}
        setOrbOpen={setAssistantOpen}
      />
      {/* The To-do, the Agenda and Notes on the agent door, so the orb drives them by voice (doc 149 §19). */}
      <CanvasLayer name="builtin-apps-agent"><BuiltinAppsAgentActions /></CanvasLayer>
      {/* The Guard mode's microphone (doc 152), whatever window or desktop is shown. */}
      <CanvasLayer name="guard"><GuardEngine /></CanvasLayer>
      {/* Sentinel's face over the board while armed, in every board window (doc 152 §21.2). */}
      <CanvasLayer name="sentinel-screen"><SentinelScreen /></CanvasLayer>
      {/* The floating orb's « ouvre mes notes » lands on this board (doc 156). */}
      <CanvasLayer name="floating-orb-relay"><FloatingOrbRelayReceiver /></CanvasLayer>
      <CanvasLayer name="screen-orb"><ScreenOrb /></CanvasLayer>
      <CanvasLayer name="orb-studio"><OrbStudioHost /></CanvasLayer>
      <CanvasLayer name="orb-model-load"><OrbModelLoadHost /></CanvasLayer>
      {/* E-mails an app asks to send: shown and approved here, never in the app (doc 198 §18.2). */}
      <CanvasLayer name="cartridge-mail"><CartridgeMailDialog /></CanvasLayer>
      <CanvasLayer name="far-view-intro"><FarViewIntro /></CanvasLayer>
      <CanvasLayer name="chubi-swarm"><ChubiSwarmLayer /></CanvasLayer>
      {/* A child, so the canvas gains no hook: the run lives in the host and survives the first window it opens. */}
      <CanvasLayer name="scenario"><ScenarioHost deskIsEmpty={deskIsEmpty} blocked={!!maximizedWidgetId || assistantOpen || buildMode} /></CanvasLayer>
      {/* [DOC-247] Draws nothing until a tour is asked for; the overlay loads then. */}
      <CanvasLayer name="tour"><TourHost /></CanvasLayer>
      {/* Mounted only while the listen is asked for: its chunk stays off the boot path. */}
      {orbListening && <CanvasLayer name="orb-listen"><OrbListenEngine talking={assistantOpen || orbSummoned} /></CanvasLayer>}
      {/* [DOC-159] The orb the rail's button calls, and on an empty desktop the
          orb resting in the middle with the microphone closed. Mounted only
          when one of the two is wanted, so its chunk stays off the boot path
          of a board that has windows. */}
      {orbMount.mounted && (
        <CanvasLayer name="summoned-orb">
          <SummonedOrb
            summoned={orbSummoned}
            atRest={orbMount.atRest}
            centred={deskIsEmpty}
            onSummon={() => { setBuildMode(false); setOrbSummoned(true); }}
            onDismiss={() => { setOrbSummoned(false); setOrbKept(false); }}
            onPutAway={orbMount.canPutAway ? () => setOrbKept(false) : undefined}
            onClose={orbMount.canClose ? () => { stopOrbListen('person'); setOrbSummoned(false); setOrbKept(false); setOrbClosed(true); } : undefined}
          />
        </CanvasLayer>
      )}
      <CanvasLayer name="widget-on-top"><WidgetOnTopBridge widgets={widgets} setWidgets={setWidgets} markDirty={markDirty} /></CanvasLayer>

      {/* Command palette (Ctrl+K) */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        entries={paletteEntries}
        placeholder={t('shortcuts.palettePlaceholder')}
        emptyText={t('shortcuts.paletteEmpty')}
        bindings={bindings}
        actionLabel={actionLabel}
      />

      {/* Voice assistant (infinity logo) — its chunk is fetched on the first open. */}
      {assistantMounted && (
        <CanvasLayer name="voice-assistant">
          <VoiceAssistant
            open={assistantOpen}
            onClose={() => setAssistantOpen(false)}
            lang={lang}
            widgets={ALL_ACTIONS.filter(a => a.group === 'widget').map(a => ({ id: a.id, label: a.label ?? a.id }))}
            onAction={requestVoiceAction}
          />
        </CanvasLayer>
      )}
    </div>
  );
}
