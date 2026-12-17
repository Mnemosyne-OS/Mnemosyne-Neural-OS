// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * gestureEngine — the camera loop, wired end to end: getUserMedia → MediaPipe
 * HandLandmarker → {@link observationFromResult} → up to eight gesture state
 * machines → canvasPan's nudge/request channels, smoothed through
 * gestureSmoothing.ts.
 *
 * Everything this file calls was written and tested before it existed
 * (gestureIntent.ts, twoHandZoom.ts, twoHandSwipe.ts, oneHandSwipe.ts,
 * holdToConfirm.ts, stillnessHold.ts, dockHitTest.ts, panArming.ts,
 * canvasPan.ts's events, doc 106 §3-4, §11, §18, §22). This is the wiring
 * and the arbitration between gestures that could all, in principle, read
 * the same frame — the judgment calls made here are the camera/model
 * lifecycle, the delegate choice, and which gesture a given frame belongs
 * to.
 *
 * ═══ The gestures, and how a frame is assigned to exactly one ═══
 *
 *  1. pan       — ONE hand pinched.
 *  2. zoom      — TWO hands pinched, spreading/closing. No alternative pose.
 *  3. recenter  — held still. TWO open hands by default, or ONE (doc 106 §18
 *     remap, `assignments.recenter`).
 *  4. desktop-switch — moved decisively. TWO open hands by default, or ONE
 *     (`assignments.desktopSwitch`).
 *  5. dock-select — hold on a dock icon. A PINCH that started over the icon
 *     by default, or an OPEN hand hovering it (`assignments.select`) — pan's
 *     own gesture reinterpreted by where it began, or the cursor's passive
 *     hover promoted to a confirm, never a sixth hand pose invented for it.
 *
 * 🚨 WHO OWNS A FRAME LIVES IN `frameOwner.ts`, NOT HERE. It used to be a
 * single inline test — "are two confident hands visible" — and that test is
 * the reported bug: a hand wandering into frame ended a pan, and if it also
 * read as pinched the plane started scaling instead. The arbiter now reads
 * the POSE, makes it hold, and charges four times as much to interrupt a pan
 * that is already moving as to take a frame nobody is using. Being a
 * decision, it is pure and exercised with no camera, like everything else in
 * this channel.
 *
 * Two consequences the engine has to honour, both easy to lose in a
 * refactor:
 *
 *  • The two-hand machines are RESET on every frame the single hand wins.
 *    Stepping them in the background would let a zoom engage while a pan was
 *    running and claim the very next frame as "already in flight", walking
 *    straight past both commit windows the arbiter exists to enforce.
 *  • A FRESH grab is suppressed while an actionable two-hand pose is
 *    forming. Pinching both hands at the same instant would otherwise start
 *    a pan for the length of the commit window before becoming the zoom it
 *    was always meant to be.
 *
 * Within the two-hand cluster, zoom/recenter/swipe stay mutually exclusive by
 * CONSTRUCTION: zoom needs both hands PINCHED, recenter/swipe both need both
 * OPEN and are told apart by MOTION (near-zero sustained vs. decisive within
 * a window) — stepped in parallel, never both confirming for the same motion.
 * The one-hand alternatives live in the single-hand branch instead, alongside
 * pan, and are gated on `assignments` so switching a remap choice cannot
 * leave two variants of the same gesture half-armed at once.
 *
 * @module components/canvas/gesture/gestureEngine
 */
import {
  getCanvasViewport, nudgeCanvasBy, endCanvasNudge, nudgeCanvasZoomBy,
  requestCanvasRecenter, requestCanvasDesktopStep, requestCanvasLaunch,
} from '../canvasPan';
import {
  stepGesture,
  initialGestureState,
  DEFAULT_GESTURE_CONFIG,
  type GestureState,
  type GestureConfig,
  type HandObservation,
} from './gestureIntent';
import { stepTwoHandZoom, initialTwoHandZoomState, type TwoHandZoomState } from './twoHandZoom';
import { stepTwoHandSwipe, initialTwoHandSwipeState, chooseTwoOpenHands, type TwoHandSwipeState } from './twoHandSwipe';
import { stepOneHandSwipe, initialOneHandSwipeState, type OneHandSwipeState } from './oneHandSwipe';
import {
  stepHold, initialHoldState, stepLatchedHold, initialLatchedHoldState,
  type HoldState, type LatchedHoldState,
} from './holdToConfirm';
import { stepStillness, initialStillnessState, type StillnessState } from './stillnessHold';
import { stepArming, initialArmingState, type ArmingState } from './panArming';
import { observationFromResult, type FaceBox } from './handObservation';
import { feedMouthFrame } from './mouthWatch';
import {
  stepFrameOwner, initialFrameOwnerState, pinchStateOf, pairPoseOf,
  type FrameOwnerState, type HandPairPose,
} from './frameOwner';
import { handToScreenPoint, hitTestDockItem, PRACTICE_TARGET_ID } from './dockHitTest';
import { stepTwoFinger, initialTwoFingerState, scrollClutched, type TwoFingerState } from './twoFingerGesture';
import {
  stepThreeFinger, initialThreeFingerState, threeFingerActive, type ThreeFingerState,
} from './threeFingerGesture';
import {
  isGesturePadOpen, setGesturePadOpen, padPointFromHand, hitTestPadItem, PAD_CLOSE_ID, PAD_SELECT_MS,
} from './gesturePadStatus';
import { scrollFrontContent } from './contentScroll';
import { sendGesture, sendDrag, frontTakes, frontGestureClient } from './gestureClients';
import { PHYSICS_PLAY_NAV_ITEM, togglePhysicsPlaying } from '../physics/physicsPlay';
import { matchLearned } from './learnedPose';
import { stepHandDepth, initialHandDepthState, type HandDepthState } from './handDepth';
import { withDeadline } from '../../../../../shared/lib/withDeadline';
import { requestWindowOp } from '../../../lib/keybindings';
import { stepFist, initialFistState, fistActive, type FistState } from './fistGesture';
import { stepSpread, initialSpreadState, type SpreadState } from './spreadGesture';
import { frontWidget } from './contentScroll';
import { isGestureStudioOpen, GESTURE_BUTTON_ATTR, sendToStudioPlane } from './gestureStudioStatus';
import { drainLinear, drainLog, PAN_SETTLE_PX, ZOOM_SETTLE_LOG, SMOOTH_RATE } from './gestureSmoothing';
import { GESTURE_WASM_FILESET, handLandmarkerModelUrl, faceDetectorModelUrl } from './mediapipeAssets';
import { cameraErrorKey } from './cameraErrors';
import { setGestureEngineStatus, announceGestureAction, setGestureHandsInView } from './gestureEngineStatus';
import { setGestureCursor, hideGestureCursor } from './gestureCursorStatus';
import {
  publishGestureDebugStream, publishGestureDebugFrame, gestureLandmarksWanted,
} from './gestureDebugStatus';
// ⚠️ Import-free model, bundled by the renderer exactly like GestureSettings.tsx
// already does — see gestureSettingsModel.ts's own header on why.
import {
  DEFAULT_GESTURE_ASSIGNMENTS, appActionKey, parseAppActionKey,
  type GestureAssignments, type GesturePinchCalibration, type LearnedGestures,
} from '../../../../../shared/gesture/gestureSettingsModel';
import { mostConfidentHand } from './poseHand';

/** What GestureSettings.tsx saved. Mirrors the main-side shape exactly —
 *  imported from the model, never redeclared (see gestureSettingsModel.ts's
 *  own warning about that duplication). */
export interface EngineSettings {
  cameraId: string | null;
  sensitivity: number;
  /** This human's own measured pinch, or null to use gestureIntent.ts's
   *  built-in defaults (doc 106 §18 — the "apprentissage" calibration half). */
  calibration: GesturePinchCalibration | null;
  assignments: GestureAssignments;
  /** Rest time on a pad tile, in ms. Absent = PAD_SELECT_MS. */
  padHoldMs?: number;
}

/** How long a held-still pose must last before recenter fires (either the
 *  two-hand or the one-hand variant — one constant, one meaning).
 *  🎭 Not tuned against a real camera — see doc 106 §9's own admission about
 *  SMOOTH_RATE; the same honesty applies to every constant below. */
const RECENTER_HOLD_MS = 800;
/** How long a taught pose is held before the front app's action fires. */
const APP_ACTION_HOLD_MS = 600;
/** A pinch held this long on a point of the app is a select. */
const APP_SELECT_HOLD_MS = 500;
/** Moving the pinch farther than this (screen px) first makes it a drag. */
const APP_SELECT_TRAVEL_PX = 12;
/** Frame-to-frame travel (normalised units) below which a pose counts as
 *  "still" for recenter. Deliberately tighter than twoHandSwipe's own
 *  distanceThreshold/maxMs — this is a PER-FRAME jitter floor, that one is a
 *  total-travel-within-a-window budget; the two answer different questions
 *  and were never meant to share a constant. */
const RECENTER_STILL_FLOOR = 0.008;
/** How long a pinch (or, in the open-hand remap, an open hover) must stay
 *  parked on the SAME dock icon before it opens. */
const DOCK_SELECT_HOLD_MS = 650;

/** Rule 9 ceilings on the three waits of start(). Each failure ends as a
 *  named error status, never as "loading" for the rest of the session. The
 *  tracker gets twice the default: 12 MB of WASM compiled on this machine. */
const CAMERA_OPEN_MS = 15_000;
const FIRST_FRAME_MS = 15_000;
const TRACKER_LOAD_MS = 30_000;

/**
 * 🚨 THE HEAD READ AS A HAND (field report 2026-10-02: « ya pas mes mains et
 * le système détecte mes mains mais c'est ma tête qui bouge »).
 *
 * In VIDEO mode MediaPipe stops running the palm detector once it has a hand
 * and only re-fits landmarks inside the previous frame's box. When the hand
 * leaves and the head moves into that box, the fit goes on finding a « hand »
 * as long as the presence score stays above its floor — 0.5 by default, lax
 * enough for a face. The app's own `minConfidence` cannot catch it: it reads
 * the HANDEDNESS score (left vs right), which stays high on a face.
 *
 * So the three tracker floors go up. Presence is the one that ends a track on
 * a face; detection keeps a new track from starting on one; tracking forces a
 * fresh palm detection sooner when the fit degrades.
 *
 * 🎭 Reasoned, not measured, like every constant of this channel (doc 106
 * §9).
 *
 * 🚨 BACK TO MEDIAPIPE'S DEFAULTS (field report 2026-10-03: « la deuxième main
 * décroche, disparaît, n'apparaît pas, met du temps »). The raised floors
 * (0.7 / 0.75 / 0.7) did NOT stop the head being read as a hand — the face
 * filter in handObservation.ts did (FACE_OVERLAP_DROP). What they did do is
 * price the second hand out: it is the one further away, at an angle, at the
 * edge of the frame, so it scores lower than the first, takes longer to pass
 * detection, and any motion blur drops its track below the presence floor.
 * ⚖️ The price, bounded: until the face detector has loaded (a few seconds
 * after the camera starts), a head can again be read as a hand.
 */
export const TRACKER_CONFIDENCE = {
  minHandDetectionConfidence: 0.5,
  minHandPresenceConfidence: 0.5,
  minTrackingConfidence: 0.5,
} as const;

/**
 * Tracks the tracker may hold at once. THREE for a two-hand channel, on
 * purpose: in VIDEO mode MediaPipe stops looking for new palms once it holds
 * `numHands` tracks. A head read as a hand still OCCUPIES a track even though
 * the face filter hides it from the app, so with two slots the real second
 * hand could not be picked up until the phantom died. The third slot is the
 * phantom's; observationFromResult keeps the two most confident real hands.
 */
export const TRACKER_MAX_HANDS = 3;

/** Screen heights scrolled per frame-height of hand travel, before the
 *  sensitivity slider. 1.5: the hand's comfortable vertical range (about two
 *  thirds of the frame) scrolls about one screen. Reasoned, not measured. */
const SCROLL_GAIN = 1.5;

/**
 * One camera + one tracker + up to seven gesture state machines + two RAF
 * loops. `start`/`stop` are idempotent and safe to call from a settings
 * toggle that fires faster than a camera opens — a generation counter (see
 * `startToken`) is how a stop that lands mid-`start` wins, matching the
 * Settings page's own "camera must not outlive the page" rule (doc 106 §6)
 * at the level that actually drives the canvas.
 */
/**
 * Pan and zoom go to the plane, or to the neural map while it is the
 * fullscreen window (gestureTargets, doc 106 §29.5). Decided per emission: a
 * window going fullscreen mid-gesture sends the rest of the gesture to it.
 */
/**
 * The window a pinch took by its corner (windowGrip.ts), or null. While set,
 * the pan deltas move that window and the board stays put. Module-level like
 * emitPan itself: the smoothing loop drains through emitPan after the frame
 * that produced the delta.
 */
let windowGrabId: string | null = null;

function emitPan(dx: number, dy: number): void {
  // The gesture studio is open: its practice plane moves, the board does not.
  if (isGestureStudioOpen()) { sendToStudioPlane({ kind: 'pan', dx, dy }); return; }
  if (windowGrabId !== null) {
    requestWindowMove({ id: windowGrabId, phase: 'move', dx, dy });
    // The held ring travels with the window's corner.
    const g = getWindowGrip();
    if (g.id === windowGrabId) setWindowGrip({ ...g, x: g.x + dx, y: g.y + dy });
    return;
  }
  // The app in front, if it takes a drag (gestureClients.ts); else the board.
  if (sendDrag(dx, dy) === null) nudgeCanvasBy(dx, dy);
}

/**
 * In the studio, a desktop step goes to its practice plane and reports
 * `false` (the board did not switch). Outside it, `undefined`: the caller
 * asks the board.
 */
function studioDesktopStep(direction: 1 | -1): false | undefined {
  if (!isGestureStudioOpen()) return undefined;
  sendToStudioPlane({ kind: 'desktop', direction });
  return false;
}

/**
 * A swipe: the studio's practice plane, else the app in front if it takes
 * `next` / `prev` (doc 106 §32.3: they replace the desktop switch while the
 * app takes them), else the board's desktops.
 */
function swipeStep(direction: 1 | -1): void {
  const studio = studioDesktopStep(direction);
  if (studio !== undefined) {
    announceGestureAction({ kind: 'desktop-step', direction, applied: studio });
    return;
  }
  if (sendGesture({ kind: direction === 1 ? 'next' : 'prev' }) !== null) return;
  announceGestureAction({ kind: 'desktop-step', direction, applied: requestCanvasDesktopStep(direction) });
}

function emitZoom(factor: number): void {
  if (isGestureStudioOpen()) { sendToStudioPlane({ kind: 'zoom', factor }); return; }
  if (sendGesture({ kind: 'zoom', factor }) === null) nudgeCanvasZoomBy(factor);
}

/**
 * A select hold reached its end. A dock icon is launched; the tutorial's
 * practice target is acknowledged and launches NOTHING — that is the whole
 * point of practising the full gesture inside a walkthrough.
 */
function confirmSelect(id: string): void {
  if (id === PRACTICE_TARGET_ID) {
    announceGestureAction({ kind: 'practice' });
    return;
  }
  // The studio covers the dock; a launch from there would open an app behind
  // the black-out. Nothing is sent.
  if (isGestureStudioOpen()) return;
  // The physics play button (EXPERIMENTAL) is a switch, not an app to launch.
  if (id === PHYSICS_PLAY_NAV_ITEM) { togglePhysicsPlaying(); return; }
  requestCanvasLaunch(id);
  announceGestureAction({ kind: 'launch', id });
}

/** Hands the tracker can actually read this frame, capped at the two the
 *  channel uses — the same floor every detector steps against. */
function readableHands(obs: HandObservation, cfg: GestureConfig): 0 | 1 | 2 {
  const n = obs.hands.filter(h => Number.isFinite(h.x) && Number.isFinite(h.y) && h.confidence >= cfg.minConfidence).length;
  return n >= 2 ? 2 : n === 1 ? 1 : 0;
}

/** The most confident hand the tracker can read this frame, or null. */
function mostConfidentReadableHand(obs: HandObservation, cfg: GestureConfig): HandObservation['hands'][number] | null {
  let hand: HandObservation['hands'][number] | null = null;
  for (const h of obs.hands) {
    if (!Number.isFinite(h.x) || !Number.isFinite(h.y) || h.confidence < cfg.minConfidence) continue;
    if (!hand || h.confidence > hand.confidence) hand = h;
  }
  return hand;
}

/** A studio hold reached its end: the practice target is acknowledged, an enabled button aimed by a pointing hand is clicked. */
function pressStudioTarget(confirmed: string, pointing: boolean, button: HTMLElement | null): void {
  if (confirmed === PRACTICE_TARGET_ID) announceGestureAction({ kind: 'practice' });
  else if (pointing && button && !(button as HTMLButtonElement).disabled) button.click();
}

import { isPointingShape } from './learnedPose';
import {
  stepGripOffer, windowCorners, setWindowGrip, clearWindowGrip, getWindowGrip, requestWindowMove, GRIP_GRACE_MS, type GripOffer,
} from './windowGrip';

/**
 * After a window action (fist close, spread full screen or back), the next
 * one waits this long: the hand coming back from one reads as the other.
 */
export const WINDOW_ACTION_QUIET_MS = 2000;

/** MediaPipe's index fingertip: what the studio aims with. */
const INDEX_TIP = 8;

/** A studio button's dwell, against the pad's: 35 % shorter (Tony, 2026-10-01). */
export const STUDIO_BUTTON_HOLD_FACTOR = 0.65;

export class GestureEngine {
  private video: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  // `any` — the landmarker's type only exists behind the dynamic import, and
  // giving this field that type would force a type-only import of the same
  // package this file exists to keep out of the eager graph. See the module
  // header on why the import is deferred.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private landmarker: any = null;
  /** Face detector whose boxes veto hands (handObservation `faces`). Null
   *  while loading or when it failed to load: gestures then run unfiltered. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private faceDetector: any = null;
  private rvfcId: number | null = null;
  private smoothRafId: number | null = null;
  private startToken = 0;
  private live = false;
  private sensitivity = 1;
  private assignments: GestureAssignments = DEFAULT_GESTURE_ASSIGNMENTS;
  private calibration: GesturePinchCalibration | null = null;

  private gestureState: GestureState = initialGestureState();
  /** Guards pan's grab-start against a pinch carried over from the two-hand
   *  cluster (doc 106 §22) — see panArming.ts's own header for the bug. */
  private armingState: ArmingState = initialArmingState();
  /** Who gets this frame, and how long the current two-hand pose has held —
   *  see frameOwner.ts for the field report it answers. */
  private ownerState: FrameOwnerState = initialFrameOwnerState();
  private zoomState: TwoHandZoomState = initialTwoHandZoomState();
  private twoHandSwipeState: TwoHandSwipeState = initialTwoHandSwipeState();
  private twoHandRecenterStillness: StillnessState = initialStillnessState();
  // Latched (holdToConfirm.ts): recenter and the open-hand select fire ONCE
  // per uninterrupted pose. The pinch select below keeps the plain hold —
  // its "once" is enforced by disarming the grab instead (see the launch).
  private twoHandRecenterHold: LatchedHoldState = initialLatchedHoldState();
  private oneHandSwipeState: OneHandSwipeState = initialOneHandSwipeState();
  private oneHandRecenterStillness: StillnessState = initialStillnessState();
  private oneHandRecenterHold: LatchedHoldState = initialLatchedHoldState();
  private dockSelectHold: HoldState = initialHoldState();
  private openHandSelectHold: LatchedHoldState = initialLatchedHoldState();
  /** Whether the CURRENT single-hand pinch started over a dock icon — set
   *  once at grab-start, decides what the rest of that pinch's life means.
   *  Only meaningful while `assignments.select === 'pinch'`. */
  private dockSelectActive = false;

  private wasGrabbing = false;
  private wasZooming = false;
  private wasSelecting = false;
  private wasScrolling = false;
  /** The « two fingers » pose: pad toggle when held, scroll when moved (§29). */
  private twoFingerState: TwoFingerState = initialTwoFingerState();
  private threeFingerState: ThreeFingerState = initialThreeFingerState();
  private fistState: FistState = initialFistState();
  private spreadState: SpreadState = initialSpreadState();
  /** No window action (close, full screen, back) before this time. */
  private windowQuietUntil = 0;
  /** The holding hand's distance to the camera, while it holds the neural map. */
  private handDepth: HandDepthState = initialHandDepthState();
  /** The window corner on offer, kept through the pinch closing (windowGrip.ts). */
  private gripHover: GripOffer | null = null;
  /** The dwell on a pad tile. */
  private padHold: HoldState = initialHoldState();
  /** The studio button the hand rests on (latched: one click per rest). */
  private studioHold: LatchedHoldState = initialLatchedHoldState();
  /** What the last scroll of this pose answered, so the acknowledgment is
   *  announced when it changes and not every frame. null = no answer yet. */
  private scrollAnswer: boolean | null = null;

  /** Screen px still owed to `nudgeCanvasBy`, drained a bit every display
   *  frame — see gestureSmoothing.ts for why detection and display cadence
   *  are decoupled this way. */
  private pendingDx = 0;
  private pendingDy = 0;
  /** Natural log of the zoom factor still owed, for the same reason —
   *  pooled in log-space because zoom is multiplicative, not additive. */
  private pendingLogZoom = 0;

  get isLive(): boolean {
    return this.live;
  }

  /** Applied to the NEXT frame — no restart, no camera flicker for a slider drag. */
  setSensitivity(v: number): void {
    this.sensitivity = v;
  }

  /**
   * Applied to the NEXT frame too — no camera restart for a remap choice.
   * Any pose whose assignment just changed AWAY from it is reset to idle the
   * same frame (see `handleResult`'s `else` branches), so a hold that was
   * accumulating under the OLD assignment can never silently carry over and
   * fire under the new one.
   */
  setAssignments(a: GestureAssignments): void {
    this.assignments = a;
  }

  /** Applied to the NEXT frame too. `null` reverts to gestureIntent.ts's own
   *  built-in pinch thresholds — the ABSENT state, not a copy of them, so a
   *  future change to the defaults is never silently overridden. */
  setCalibration(c: GesturePinchCalibration | null): void {
    this.calibration = c;
  }

  /** Rest time on a pad tile, applied to the NEXT frame. */
  setPadHoldMs(ms: number): void {
    this.padHoldMs = ms;
  }

  /** The poses the person taught (« Mes gestes »), applied to the NEXT frame. */
  setLearned(learned: LearnedGestures): void {
    this.learned = learned;
  }
  private learned: LearnedGestures = {};
  /** The hold on a taught pose for the front app's own action. */
  private appActionHold: LatchedHoldState = initialLatchedHoldState();
  /** Where the fingertip aimed, on screen, the last frame the hand pointed:
   *  a pinch moves the tip toward the thumb, so a select reads THIS point. */
  private lastAim: { x: number; y: number } | null = null;
  /** The point last sent to the app, so it is sent on change only, and a
   *  « left » is sent once. */
  private appPointSent: { x: number; y: number } | null = null;
  /** A pinch that may become a select in the app: where it started, when,
   *  how far it travelled, and whether it already fired. */
  private appSelect: { x: number; y: number; t: number; travel: number; fired: boolean } | null = null;

  /** The aim in the app in front, sent as `point` on change (doc 106 §32). */
  private stepAppPoint(aim: { x: number; y: number } | null): void {
    const client = isGestureStudioOpen() ? null : frontGestureClient();
    const inside = aim && client?.takes.includes('point') && client.locate ? client.locate(aim.x, aim.y) : null;
    if (inside) {
      const last = this.appPointSent;
      if (!last || Math.abs(last.x - inside.x) >= 1 || Math.abs(last.y - inside.y) >= 1) {
        this.appPointSent = inside;
        sendGesture({ kind: 'point', x: inside.x, y: inside.y });
      }
    } else if (this.appPointSent) {
      this.appPointSent = null;
      // Said once, and only to an app that takes `point`.
      if (client?.takes.includes('point')) sendGesture({ kind: 'point', x: null, y: null });
    }
  }

  /**
   * A pinch held still on a point of the app in front: `select` at the
   * point the fingertip aimed just before the pinch closed. Moving the hand
   * past {@link APP_SELECT_TRAVEL_PX} first makes it a drag, never a select.
   */
  private stepAppSelect(t: number, dx: number, dy: number, ending: boolean): boolean {
    const s = this.appSelect;
    if (!s) return false;
    // Reports whether the pinch that ends had fired a select: the app that
    // holds something on it (the physics background) lets go then.
    if (ending) { this.appSelect = null; return s.fired; }
    s.travel += Math.hypot(dx, dy);
    if (s.fired || s.travel > APP_SELECT_TRAVEL_PX || t - s.t < APP_SELECT_HOLD_MS) return false;
    s.fired = true;
    sendGesture({ kind: 'select', x: s.x, y: s.y });
    return false;
  }

  /**
   * A pose the person taught for one of the front app's own actions, held
   * {@link APP_ACTION_HOLD_MS}: the app receives `{ kind: 'action', id }`
   * (doc 106 §32, lot 2). Only the app in front, only ITS actions, and only
   * the poses taught for them: an app can never fire another app's action.
   * Latched: the hand has to leave the pose before it fires again.
   */
  private stepAppAction(obs: HandObservation, cfg: GestureConfig, t: number): void {
    const client = isGestureStudioOpen() ? null : frontGestureClient();
    const appId = client?.appId;
    const actions = client?.actions;
    if (!appId || !actions || actions.length === 0) {
      if (this.appActionHold.hold.targetId !== null || this.appActionHold.firedFor !== null) {
        this.appActionHold = initialLatchedHoldState();
      }
      return;
    }
    const keys = actions.map(id => appActionKey(appId, id));
    const key = matchLearned(mostConfidentHand(obs, cfg.minConfidence)?.shape, this.learned, keys);
    const h = stepLatchedHold(this.appActionHold, key, t, APP_ACTION_HOLD_MS);
    this.appActionHold = h.state;
    const fired = h.confirmed ? parseAppActionKey(h.confirmed) : null;
    if (fired && sendGesture({ kind: 'action', id: fired.actionId })) {
      announceGestureAction({ kind: 'app-action', id: fired.actionId });
    }
  }

  /**
   * How much bigger than the camera the hands are drawn over the board
   * (Settings › hands on screen, size), 1 when they are not drawn. The window
   * grip aims where the DRAWN fingertip is: grown around the wrist like the
   * drawing (handDraw.scaleAroundWrist).
   */
  setAimScale(scale: number): void {
    this.aimScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  }
  private aimScale = 1;

  /** Rest time on a pad tile — the settings' value, PAD_SELECT_MS until read. */
  private padHoldMs = PAD_SELECT_MS;

  async start(settings: EngineSettings): Promise<void> {
    const token = ++this.startToken;
    this.live = true;
    this.sensitivity = settings.sensitivity;
    this.assignments = settings.assignments;
    this.calibration = settings.calibration;
    this.padHoldMs = settings.padHoldMs ?? PAD_SELECT_MS;
    setGestureEngineStatus({ kind: 'loading' });

    let stream: MediaStream;
    try {
      // Rule 9: an open that never answers (a virtual camera, a driver that
      // hangs) would leave "loading" on screen for the whole session.
      const opening = navigator.mediaDevices.getUserMedia({
        video: settings.cameraId ? { deviceId: { exact: settings.cameraId } } : true,
      });
      // A stream that arrives AFTER we gave up belongs to nobody: stop it, or
      // the camera light stays on under an error message.
      opening.catch(() => undefined);
      stream = await withDeadline('camera open', CAMERA_OPEN_MS, opening).catch((err: unknown) => {
        void opening.then(late => late.getTracks().forEach(tr => tr.stop()), () => undefined);
        throw err;
      });
    } catch (err) {
      if (token !== this.startToken) return;
      console.error('[GESTURE ENGINE] camera could not be opened:', err);
      this.failCurrent(token, { kind: 'camera-error', message: cameraErrorKey(err) });
      return;
    }
    // A stop() (or a second start(), e.g. the device picker changing) landed
    // while getUserMedia was still resolving — this stream belongs to nobody.
    if (token !== this.startToken) {
      stream.getTracks().forEach(tr => tr.stop());
      return;
    }

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    this.stream = stream;
    this.video = video;
    // Shared, never a second getUserMedia call — see gestureDebugStatus.ts.
    publishGestureDebugStream(stream);
    // A camera unplugged (or taken by the OS) ends its track without any
    // getUserMedia error — without this the status would say "tracking" over
    // a loop that never receives another frame. Only THIS generation's own
    // track may end this generation: a later start() owns the token by then.
    for (const tr of stream.getTracks()) {
      tr.addEventListener('ended', () => {
        if (token !== this.startToken) return;
        console.warn('[GESTURE ENGINE] camera track ended (device unplugged or taken)');
        this.stop();
        // 🎭 A track ends for reasons the browser does not give (unplugged,
        // taken back by the OS, sleep): the sentence names those possibilities
        // and never picks "unplugged" for all of them.
        this.failCurrent(this.startToken, { kind: 'camera-error', message: 'gestures.camera.errEnded' });
      });
    }

    try {
      // A camera that opens and never sends a frame would otherwise wait here
      // forever. Each listener removes the other, so a late event finds none.
      await withDeadline('first camera frame', FIRST_FRAME_MS, (async () => {
        await video.play();
        await new Promise<void>((resolve, reject) => {
          if (video.readyState >= 2) { resolve(); return; }
          const onData = () => { video.removeEventListener('error', onError); resolve(); };
          const onError = () => { video.removeEventListener('loadeddata', onData); reject(new Error('video failed to load')); };
          video.addEventListener('loadeddata', onData, { once: true });
          video.addEventListener('error', onError, { once: true });
        });
      })());
    } catch (err) {
      if (token === this.startToken) {
        console.error('[GESTURE ENGINE] camera stream would not play:', err);
        this.failCurrent(token, { kind: 'camera-error', message: cameraErrorKey(err) });
      }
      this.releaseMedia(stream, video);
      return;
    }

    try {
      // Loaded only now — the moment a human turned the camera on, never at
      // module load. See mediapipeAssets.ts and the boot-import test this
      // keeps green.
      const loading = import('@mediapipe/tasks-vision').then(({ HandLandmarker }) => HandLandmarker.createFromOptions(GESTURE_WASM_FILESET, {
        baseOptions: {
          modelAssetPath: handLandmarkerModelUrl,
          // CPU, not GPU: this tracker runs at two hands, 30fps, on one core
          // by design (doc 106 §1) — there is no latency case here worth
          // trading for a WebGL delegate, and this codebase has already paid
          // once for a vision model wedging a GPU driver (doc 86 §17,
          // BiRefNet/DirectML). Boring and correct over clever.
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        numHands: TRACKER_MAX_HANDS,
        ...TRACKER_CONFIDENCE,
      }));
      // Its rejection is reported by withDeadline below; this only keeps the
      // promise from being flagged unhandled when the deadline wins.
      loading.catch(() => undefined);
      // 12 MB of WASM plus the model, compiled on this machine: a hang here
      // must end as a named load error, and a tracker that finishes after we
      // gave up is closed rather than left running.
      const landmarker = await withDeadline('hand tracker load', TRACKER_LOAD_MS, loading).catch((err: unknown) => {
        void loading.then(late => late.close(), () => undefined);
        throw err;
      });
      if (token !== this.startToken) {
        landmarker.close();
        this.releaseMedia(stream, video);
        return;
      }
      this.landmarker = landmarker;
      this.loadFaceDetector(token);
    } catch (err) {
      if (token === this.startToken) {
        console.error('[GESTURE ENGINE] hand tracker could not load:', err);
        this.failCurrent(token, { kind: 'load-error', message: String(err instanceof Error ? err.message : err) });
      }
      this.releaseMedia(stream, video);
      return;
    }

    this.resetGestureState();
    setGestureEngineStatus({ kind: 'tracking' });
    this.scheduleFrame(token);
    this.scheduleSmoothing(token);
  }

  stop(): void {
    this.startToken++; // orphans any start()/loop still in flight
    this.live = false;
    setGestureHandsInView(null);
    // The pad belongs to a running camera: nobody could close it otherwise.
    setGesturePadOpen(false);
    // Commit whatever was already moved — an interrupted gesture does not
    // keep moving after the switch that drives it turns off (canvasPan's own
    // "an interrupted gesture does NOT commit" rule is about NOTHING having
    // moved; here something has, and it must land exactly where it was).
    if (this.gestureState.grabbing) {
      this.flushPan();
      this.releaseWindowGrab();
      endCanvasNudge();
    }
    if (this.zoomState.engaged) this.flushZoom();
    this.resetGestureState();
    if (this.rvfcId !== null && this.video) {
      // `cancelVideoFrameCallback` when available; requestAnimationFrame's
      // cancel otherwise. Both take the same numeric id shape.
      const v = this.video as HTMLVideoElement & { cancelVideoFrameCallback?: (id: number) => void };
      if (v.cancelVideoFrameCallback) v.cancelVideoFrameCallback(this.rvfcId);
      else cancelAnimationFrame(this.rvfcId);
    }
    this.rvfcId = null;
    if (this.smoothRafId !== null) cancelAnimationFrame(this.smoothRafId);
    this.smoothRafId = null;
    this.landmarker?.close();
    this.landmarker = null;
    this.faceDetector?.close();
    this.faceDetector = null;
    this.teardownMedia();
    hideGestureCursor();
    setGestureEngineStatus({ kind: 'idle' });
  }

  /** Every gesture's state, back to idle — shared by `start()` (a fresh
   *  session must not inherit a previous one's half-finished hold) and
   *  `stop()` (nothing may keep accumulating once the camera is closed). */
  private resetGestureState(): void {
    this.gestureState = initialGestureState();
    this.armingState = initialArmingState();
    this.ownerState = initialFrameOwnerState();
    this.resetTwoHandCluster();
    this.resetSingleHandStates();
    this.wasGrabbing = false;
    this.wasZooming = false;
    this.wasSelecting = false;
    this.wasScrolling = false;
    this.pendingDx = 0;
    this.pendingDy = 0;
    this.pendingLogZoom = 0;
  }

  /**
   * Every two-hand machine back to idle.
   *
   * 🚨 Called on EVERY frame the single hand owns, not only on teardown. A
   * zoom left stepping in the background while a pan runs would report itself
   * "already in flight" the moment the pan ends and take the next frame
   * without ever paying a commit window — the exact bug `frameOwner.ts`
   * exists to prevent, reintroduced from the other side.
   */
  private resetTwoHandCluster(): void {
    this.zoomState = initialTwoHandZoomState();
    this.twoHandSwipeState = initialTwoHandSwipeState();
    this.twoHandRecenterStillness = initialStillnessState();
    this.twoHandRecenterHold = initialLatchedHoldState();
  }

  /** Every single-hand machine back to idle — the mirror image, applied on
   *  frames the two-hand cluster owns. */
  private resetSingleHandStates(): void {
    this.oneHandSwipeState = initialOneHandSwipeState();
    this.oneHandRecenterStillness = initialStillnessState();
    this.oneHandRecenterHold = initialLatchedHoldState();
    this.dockSelectHold = initialHoldState();
    this.openHandSelectHold = initialLatchedHoldState();
    this.dockSelectActive = false;
    this.twoFingerState = initialTwoFingerState();
    this.threeFingerState = initialThreeFingerState();
    this.fistState = initialFistState();
    this.spreadState = initialSpreadState();
    this.padHold = initialHoldState();
  }

  /** Whether any two-hand gesture is mid-flight. Read by the arbiter as
   *  "keep this frame", which is what gives a gesture its own disengage
   *  frame instead of handing it to whatever the other hand is doing. */
  private twoHandClusterLive(): boolean {
    return this.zoomState.engaged
      || this.twoHandSwipeState.tracking
      || this.twoHandRecenterHold.hold.targetId !== null;
  }

  /** Put a window carried by hand down where it is, and saved. */
  private releaseWindowGrab(): void {
    if (windowGrabId === null) return;
    requestWindowMove({ id: windowGrabId, phase: 'end', dx: 0, dy: 0 });
    windowGrabId = null;
    this.gripHover = null;
    clearWindowGrip();
  }

  private flushPan(): void {
    if (this.pendingDx === 0 && this.pendingDy === 0) return;
    emitPan(this.pendingDx, this.pendingDy);
    this.pendingDx = 0;
    this.pendingDy = 0;
  }

  private flushZoom(): void {
    if (this.pendingLogZoom === 0) return;
    emitZoom(Math.exp(this.pendingLogZoom));
    this.pendingLogZoom = 0;
  }

  private teardownMedia(): void {
    this.stream?.getTracks().forEach(tr => tr.stop());
    this.stream = null;
    publishGestureDebugStream(null);
    if (this.video) this.video.srcObject = null;
    this.video = null;
  }

  /**
   * Release the media ONE `start()` invocation opened — its own, captured in
   * that call, never `this.stream`/`this.video`.
   *
   * 🚨 The orphan branches used to call `teardownMedia()`. By the time a slow
   * tracker load came back to a generation that had already lost the token,
   * the NEWER `start()` had written its stream into the instance fields — so
   * the stale generation stopped the new camera's tracks and nulled the video
   * the winner was about to schedule frames on: camera light off, status
   * "tracking", nothing tracked until the switch was toggled off and on.
   * The instance fields are cleared only while they still point at THIS
   * generation's media.
   */
  private releaseMedia(stream: MediaStream, video: HTMLVideoElement): void {
    if (this.stream === stream) {
      this.teardownMedia();
      return;
    }
    stream.getTracks().forEach(tr => tr.stop());
    video.srcObject = null;
  }

  /**
   * The failure exit of `start()`: the engine is NOT live. `live` was set at
   * the top of `start()` and used to stay true after a camera error, so the
   * host (GestureEngineHost.tsx) read a dead engine as running and applied
   * later same-camera setting changes "live" instead of retrying. Guarded on
   * the token — a newer start()/stop() owns the flag by then.
   */
  private failCurrent(token: number, status: { kind: 'camera-error' | 'load-error'; message: string }): void {
    if (token !== this.startToken) return;
    this.live = false;
    setGestureHandsInView(null);
    setGestureEngineStatus(status);
  }

  private scheduleFrame(token: number): void {
    const video = this.video as (HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
    }) | null;
    if (!video) return;
    const onFrame = () => this.detectFrame(token);
    this.rvfcId = video.requestVideoFrameCallback
      ? video.requestVideoFrameCallback(onFrame)
      : requestAnimationFrame(onFrame);
  }

  /**
   * Loads the face detector beside the hand tracker, without holding up
   * tracking: hands work unfiltered until it arrives. 🎭 A detector that will
   * not load is NOT a gesture failure — the channel keeps running as it did
   * before the detector existed, and the console says why.
   */
  private loadFaceDetector(token: number): void {
    const loading = import('@mediapipe/tasks-vision').then(({ FaceDetector }) => FaceDetector.createFromOptions(GESTURE_WASM_FILESET, {
      baseOptions: { modelAssetPath: faceDetectorModelUrl, delegate: 'CPU' },
      runningMode: 'VIDEO',
    }));
    loading.catch(() => undefined);
    void withDeadline('face detector load', TRACKER_LOAD_MS, loading).then(
      detector => {
        if (token !== this.startToken) { detector.close(); return; }
        this.faceDetector = detector;
      },
      (err: unknown) => {
        void loading.then(late => late.close(), () => undefined);
        if (token === this.startToken) console.warn('[GESTURE ENGINE] face detector unavailable, hands are not filtered against faces:', err);
      },
    );
  }

  /** This frame's faces in normalised image coordinates, or `undefined` when
   *  no detector ran (the filter then keeps every hand). */
  private detectFaces(video: HTMLVideoElement, t: number): FaceBox[] | undefined {
    if (!this.faceDetector) return undefined;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!(vw > 0 && vh > 0)) return undefined;
    try {
      const res = this.faceDetector.detectForVideo(video, t);
      const out: FaceBox[] = [];
      for (const d of res?.detections ?? []) {
        const b = d?.boundingBox;
        if (!b) continue;
        const face: FaceBox = { x: b.originX / vw, y: b.originY / vh, w: b.width / vw, h: b.height / vh };
        // Keypoint 3 is the mouth centre (BlazeFace order: eyes, nose, mouth,
        // ears), already normalised. Only mouthWatch reads it.
        const m = d?.keypoints?.[3];
        if (m && Number.isFinite(m.x) && Number.isFinite(m.y)) face.mouth = { x: m.x, y: m.y };
        out.push(face);
      }
      return out;
    } catch (err) {
      console.warn('[GESTURE ENGINE] face detection skipped a frame:', err);
      return undefined;
    }
  }

  private detectFrame(token: number): void {
    if (token !== this.startToken || !this.video || !this.landmarker) return;
    const t = performance.now();
    // detectForVideo throws if fed a timestamp that does not strictly
    // increase — a paused/seeked video is the only realistic cause here, and
    // skipping the frame is cheap insurance against a wedged loop.
    try {
      const result = this.landmarker.detectForVideo(this.video, t);
      const faces = this.detectFaces(this.video, t);
      // Before the face filter in handleResult: the hand at the mouth is the
      // one that filter drops (mouthWatch.ts). Free while nobody listens.
      feedMouthFrame(t, result?.landmarks, faces);
      this.handleResult(result, t, faces);
    } catch (err) {
      console.warn('[GESTURE ENGINE] detectForVideo skipped a frame:', err);
    }
    this.scheduleFrame(token);
  }

  /**
   * The DISPLAY-rate loop (gestureSmoothing.ts): independent of the camera's
   * own, typically slower, frame rate. Every painted frame it releases a
   * fraction of whatever pan/zoom is still owed, so the view keeps gliding
   * between two camera detections instead of jumping once per detection.
   *
   * Tied to `token`, exactly like `scheduleFrame` — a generation that lost a
   * race with `stop()`/a fresh `start()` must not keep re-scheduling itself
   * forever (two loops draining the same pending pool would double-apply it).
   */
  private scheduleSmoothing(token: number): void {
    const tick = () => {
      if (token !== this.startToken) return;
      if (Math.abs(this.pendingDx) > PAN_SETTLE_PX || Math.abs(this.pendingDy) > PAN_SETTLE_PX) {
        const dx = drainLinear(this.pendingDx, SMOOTH_RATE);
        const dy = drainLinear(this.pendingDy, SMOOTH_RATE);
        this.pendingDx = dx.remaining;
        this.pendingDy = dy.remaining;
        if (dx.emit !== 0 || dy.emit !== 0) emitPan(dx.emit, dy.emit);
      }
      if (Math.abs(this.pendingLogZoom) > ZOOM_SETTLE_LOG) {
        const z = drainLog(this.pendingLogZoom, SMOOTH_RATE);
        this.pendingLogZoom = z.remainingLog;
        if (z.emitFactor !== 1) emitZoom(z.emitFactor);
      }
      this.smoothRafId = requestAnimationFrame(tick);
    };
    this.smoothRafId = requestAnimationFrame(tick);
  }

  private handleResult(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    result: any,
    t: number,
    faces?: FaceBox[],
  ): void {
    // The full skeleton is built only while something is drawing hands —
    // the gesture machines read four landmarks and would pay for the other
    // seventeen, twice per frame, at camera rate, for nobody.
    const obs = observationFromResult(result, t, { withLandmarks: gestureLandmarksWanted(), faces });
    const view = getCanvasViewport();
    // Personal calibration overrides ONLY the pinch thresholds — every other
    // constant (confidence floor, hold durations, jitter floors) still comes
    // from the built-in defaults; §18's calibration flow measures a pinch,
    // not a hold, and applying it to numbers it never sampled would be
    // exactly the fabricated-value trap this codebase's own culture refuses.
    const cfg = {
      ...DEFAULT_GESTURE_CONFIG,
      // An unmeasured canvas (0 × 0: boot, or no plane mounted) would turn every
      // delta into zero — the window is the view the hand moves across then.
      viewportW: view.w > 0 ? view.w : window.innerWidth,
      viewportH: view.h > 0 ? view.h : window.innerHeight,
      gain: this.sensitivity,
      ...(this.calibration ? { pinchClose: this.calibration.pinchClose, pinchOpen: this.calibration.pinchOpen } : {}),
    };
    // The thresholds travel with the frame so a screen explaining the engine
    // is reading the engine, calibration included — see GestureDebugFrame.
    publishGestureDebugFrame({
      t, hands: obs.hands, pinchClose: cfg.pinchClose, pinchOpen: cfg.pinchOpen,
      ...(obs.droppedByFace !== undefined ? { droppedByFace: obs.droppedByFace } : {}),
    });
    setGestureHandsInView(readableHands(obs, cfg));

    // ═══ The open pad takes the frame whole ═══ Two pinched hands behind the
    // veil would otherwise zoom a plane nobody can see (§29.8).
    if (isGesturePadOpen()) {
      if (this.zoomState.engaged) this.flushZoom();
      this.resetTwoHandCluster();
      this.ownerState = initialFrameOwnerState();
      this.stepSingleHand(obs, cfg, t, false);
      this.publishStatus();
      return;
    }

    // ═══ Who gets this frame ═══ The whole rule set lives in frameOwner.ts;
    // what the engine contributes is the three facts only it can know.
    const decision = stepFrameOwner(this.ownerState, {
      panLive: this.gestureState.grabbing,
      twoHandLive: this.twoHandClusterLive(),
      pair: this.pairPose(obs, cfg),
      // Two open hands are decoration once BOTH actions they could trigger
      // have been remapped to one hand — claiming the frame for them would
      // starve exactly the gestures the human asked for.
      twoHandOpenUseful:
        this.assignments.recenter === 'twoHand' || this.assignments.desktopSwitch === 'twoHand',
    });
    this.ownerState = decision.state;

    if (decision.owner === 'twoHand') {
      this.stepTwoHandCluster(obs, cfg, t);
    } else {
      // Reachable only when a reset landed mid-zoom: the arbiter gives an
      // engaged zoom its own frames. Committing what it already moved is the
      // same rule stop() follows — something HAS moved, and it must land
      // where it was rather than snap back.
      if (this.zoomState.engaged) this.flushZoom();
      this.resetTwoHandCluster();
      this.stepSingleHand(obs, cfg, t, decision.pairActionable);
    }

    if (isGestureStudioOpen()) this.stepStudioAim(obs, cfg, t);
    else this.studioHold = initialLatchedHoldState();

    this.publishStatus();
  }

  /**
   * The gesture studio's own buttons, aimed by hand (Tony, 2026-10-01: « cliquer
   * sur un bouton avec la souris, c'est pas pratique »). Same reading as the
   * pad: the hand through the comfort zone, a rest of `padHoldMs` on an
   * element carrying `data-gesture-button`, then that element's click().
   *
   * 🚨 Only elements that carry the attribute, and only while the studio is
   * open: a camera may press the studio's own controls, never anything else
   * in the app (the reason pointer events are never synthesised, §11).
   * Latched: resting on after a click does not click again.
   *
   * The tutorial's practice target is aimed here too (the dock path is off
   * while the studio is up), and acknowledged as a practice, never clicked.
   * A pinch in progress aims the practice target and nothing else.
   *
   * Aimed with the INDEX FINGERTIP when the skeleton is read (2026-10-01,
   * Tony: « le pointage un doigt l'active »), the wrist otherwise. The stage
   * draws the hands through the same comfort zone, so the drawn fingertip is
   * the cursor.
   */
  private stepStudioAim(obs: HandObservation, cfg: GestureConfig, t: number): void {
    const hand = mostConfidentReadableHand(obs, cfg);
    if (!hand || this.zoomState.engaged) {
      this.studioHold = initialLatchedHoldState();
      hideGestureCursor();
      return;
    }
    const { pointing, p, button, id } = this.studioTargetOf(hand);
    // A button presses faster than the practice target (field report
    // 2026-10-01: « le Suivant, 35 % plus rapide »): the target trains the
    // dwell the board asks for, a button only has to be sure it was aimed.
    const holdMs = id === PRACTICE_TARGET_ID ? this.padHoldMs : this.padHoldMs * STUDIO_BUTTON_HOLD_FACTOR;
    const hold = stepLatchedHold(this.studioHold, id, t, holdMs);
    this.studioHold = hold.state;
    if (hold.confirmed) pressStudioTarget(hold.confirmed, pointing, button);
    const since = hold.state.hold.since;
    const progress = id !== null && since !== null ? Math.min(1, (t - since) / holdMs) : 0;
    setGestureCursor({ visible: true, screenX: p.x, screenY: p.y, hoverTargetId: id, holdProgress: progress });
  }

  /** What the studio hand aims at: the point on screen, the button under it, and the id a hold would take. */
  private studioTargetOf(hand: HandObservation['hands'][number]): {
    pointing: boolean; p: { x: number; y: number }; button: HTMLElement | null; id: string | null;
  } {
    // The practice target takes the select gesture the human was taught: a
    // pinch, or an open hand when select is remapped (field report
    // 2026-10-01, « marche pas la cible »; an open hand ticked a step that
    // asked for a pinch). A button takes the POINTING hand only: an open hand
    // at rest, a V or a pinch crossing it presses nothing.
    const pinching = this.gestureState.grabbing;
    const pointing = isPointingShape(hand.shape) && !pinching;
    const selecting = this.assignments.select === 'pinch' ? pinching : !pinching;
    const tip = hand.landmarks?.[INDEX_TIP];
    const aim = tip && Number.isFinite(tip.x) && Number.isFinite(tip.y) ? tip : hand;
    const p = padPointFromHand(aim.x, aim.y, window.innerWidth, window.innerHeight);
    const el = document.elementFromPoint(p.x, p.y);
    const practice = selecting && el?.closest('[data-gesture-practice]') ? PRACTICE_TARGET_ID : null;
    const button = el?.closest(`[${GESTURE_BUTTON_ATTR}]`) as HTMLElement | null;
    const id = practice ?? (pointing ? button?.getAttribute(GESTURE_BUTTON_ATTR) || null : null);
    return { pointing, p, button, id };
  }

  /**
   * The joint pose of the two most confident measurable hands, or null when
   * there are not two of them.
   *
   * 🪤 Sorted by confidence, never "the first two in the array" — the
   * tracker's ordering is not stable between frames (gestureIntent's
   * `chooseHand` and twoHandZoom's `chooseTwoHands` make the same choice, on
   * the same two hands, which is why they cannot disagree about who the pair
   * is).
   */
  private pairPose(obs: HandObservation, cfg: GestureConfig): HandPairPose | null {
    const eligible = obs.hands
      .filter(h => Number.isFinite(h.x) && Number.isFinite(h.y) && h.confidence >= cfg.minConfidence)
      .sort((a, b) => b.confidence - a.confidence);
    const a = eligible[0];
    const b = eligible[1];
    if (!a || !b) return null;
    // 🚨 A V or three fingers also read as an open hand. With the other hand
    // resting open in frame, the pair claimed the frame: the V never
    // scrolled, three fingers recentred instead of opening the pad
    // (verifier pass, 2026-10-01, T5). A hand making a one-hand pose is not
    // half of a two-hand gesture.
    if (a.twoFingers === true || a.threeFingers === true || b.twoFingers === true || b.threeFingers === true) {
      return null;
    }
    return pairPoseOf(
      pinchStateOf(a.pinch, cfg.pinchClose, cfg.pinchOpen),
      pinchStateOf(b.pinch, cfg.pinchClose, cfg.pinchOpen),
    );
  }

  /**
   * Zoom, and recenter/swipe IF that is their current assignment. Every
   * machine here is stepped only on a frame this cluster owns — see
   * `resetTwoHandCluster` for why stepping them in the background is the bug
   * and not the safety net it looks like.
   */
  private stepTwoHandCluster(obs: HandObservation, cfg: GestureConfig, t: number): void {
    const zoom = stepTwoHandZoom(this.zoomState, obs, cfg);
    this.zoomState = zoom.state;
    if (zoom.intent.kind === 'zoom-move') {
      this.pendingLogZoom += Math.log(zoom.intent.factor);
    } else if (zoom.intent.kind === 'zoom-end') {
      this.flushZoom();
    }

    if (this.assignments.desktopSwitch === 'twoHand') {
      const r = stepTwoHandSwipe(this.twoHandSwipeState, obs, cfg);
      this.twoHandSwipeState = r.state;
      // The studio's plane, the app in front, or the board (swipeStep).
      if (r.intent.kind === 'swipe') swipeStep(r.intent.direction);
    } else {
      this.twoHandSwipeState = initialTwoHandSwipeState();
    }

    if (this.assignments.recenter === 'twoHand') {
      const openPair = chooseTwoOpenHands(obs.hands, cfg);
      const mid = openPair
        ? { x: (openPair[0].x + openPair[1].x) / 2, y: (openPair[0].y + openPair[1].y) / 2 }
        : null;
      const r = this.stepRecenterPose(this.twoHandRecenterStillness, this.twoHandRecenterHold, mid, t);
      this.twoHandRecenterStillness = r.stillness;
      this.twoHandRecenterHold = r.hold;
    } else {
      this.twoHandRecenterStillness = initialStillnessState();
      this.twoHandRecenterHold = initialLatchedHoldState();
    }

    // A pan that was live when the cluster took the frame ends cleanly rather
    // than running alongside — and lands where it had already reached.
    if (this.gestureState.grabbing) {
      this.flushPan();
      this.releaseWindowGrab();
      endCanvasNudge();
      this.gestureState = initialGestureState();
    }
    this.resetSingleHandStates();
    this.armingState = stepArming(
      this.armingState, { twoHandOwnsFrame: true, handPresent: false, pinch: null }, cfg.pinchOpen,
    );
    hideGestureCursor();
  }

  /**
   * Pan, dock-select (either pose), the one-hand recenter/swipe remaps, and
   * the cursor — everything that only makes sense with ONE hand, run only on
   * a frame the two-hand cluster did not claim.
   */
  private stepSingleHand(
    obs: HandObservation, cfg: GestureConfig, t: number, pairActionable: boolean,
  ): void {
    // ═══ Three fingers held still toggle the pad (§29, 2026-10-01) ═══ Its
    // own pose since the V lost every scroll to the pad's timer.
    const three = stepThreeFinger(this.threeFingerState, obs, cfg.minConfidence);
    this.threeFingerState = three.state;
    this.stepThreeFingerPad(three, obs, cfg);

    // ═══ The « two fingers » pose (the V) scrolls ═══ While it lasts,
    // nothing else reads this hand.
    const two = stepTwoFinger(this.twoFingerState, obs, cfg.minConfidence);
    this.twoFingerState = two.state;

    // ═══ The pad, while open, owns the hand ═══ Checked BEFORE the poses:
    // the three fingers that just opened the pad are usually still up, and
    // the hint says « point at a tile ». Any pose aims here; a V moving does
    // not scroll the window hidden under the veil (§29.8).
    if (isGesturePadOpen()) {
      this.yieldSingleHand();
      this.stepPad(obs, cfg, t);
      return;
    }
    this.padHold = initialHoldState();

    // Three fingers up and the pad closed: the pose is on its way to the
    // toggle. Nothing else reads the hand meanwhile — three extended fingers
    // also read as an open hand, which would otherwise start a recentre.
    if (threeFingerActive(three.state)) {
      this.yieldSingleHand();
      hideGestureCursor();
      return;
    }

    // ═══ The scroll's clutch ═══ (checked before the fist, which it guards) Fingers folded between two strokes of a
    // long scroll: the hand comes back to raise the V again. Nothing else
    // reads it meanwhile — folded fingers read as a fist (close) and bring
    // the thumb to the index (pan).
    if (scrollClutched(two.state, t)) {
      this.yieldSingleHand();
      if (!isGestureStudioOpen()) hideGestureCursor();
      return;
    }

    this.stepSpreadPose(obs, cfg, t);
    if (this.stepFistPose(obs, cfg, t)) return;

    // ═══ A taught pose for the front app's own action ═══ The pose was
    // checked against every reserved pose when it was taught, so it never
    // reads as a pinch, a V, three fingers, an open hand or a fist.
    if (!this.gestureState.grabbing) this.stepAppAction(obs, cfg, t);

    if (two.state.anchorY !== null) {
      this.stepTwoFingerScroll(two, cfg);
      return;
    }
    this.scrollAnswer = null;

    const { intent, activeHand } = this.stepPinch(obs, cfg, t, pairActionable);

    if (this.dockSelectActive) {
      this.stepDockSelect(activeHand, t);
      return;
    }

    this.stepPan(intent, t);
    this.stepDepth(activeHand);

    const { openHand, hoverId } = this.openHandHover(activeHand, cfg);
    this.stepOpenHandSelect(openHand, hoverId, t);
    this.stepOneHandRecenter(openHand, hoverId, t);
    this.stepOneHandSwipeRemap(obs, cfg);
    this.stepPointingCursor(activeHand, t);
  }

  /** Three fingers held still: the pad opens or closes (the studio's own pad in the studio). */
  private stepThreeFingerPad(three: ReturnType<typeof stepThreeFinger>, obs: HandObservation, cfg: GestureConfig): void {
    if (three.intent.kind === 'pad' && isGestureStudioOpen()) {
      sendToStudioPlane({ kind: 'pad' });
    } else if (three.intent.kind === 'pad') {
      // 🚨 With the pad open, three fingers held still ON A TILE are aiming
      // at it, not asking to close. The pose toggles in 600 ms and a tile
      // opens in `padHoldMs` (1.4 s by default), so a pose broken and raised
      // again over a tile closed the pad before the tile could open
      // (verifier pass, 2026-10-01, T1). Off the tiles it still closes, and
      // the « Close » tile closes from anywhere.
      if (!isGesturePadOpen()) setGesturePadOpen(true);
      else if (!this.padHandOnTile(obs, cfg)) setGesturePadOpen(false);
    }
  }

  /**
   * ═══ Fingers together, then spread: the front window full screen ═══
   * (2026-10-01, « en écartant les doigts de la main »). The same move on a
   * window already full screen puts it back. Read on the open hand's shape,
   * so it never meets the fist or the pinch.
   */
  private stepSpreadPose(obs: HandObservation, cfg: GestureConfig, t: number): void {
    const spread = stepSpread(this.spreadState, obs, cfg.minConfidence);
    this.spreadState = spread.state;
    // 🚨 One window action, then a safety delay before the next (field
    // report 2026-10-01: « fermé, ouvrir, fermé, ouvrir »): the hand that
    // just closed a fist or spread its fingers reads, on its way back, as
    // the other gesture.
    const spreadFires = spread.intent.kind === 'spread' && t >= this.windowQuietUntil;
    if (spreadFires) this.windowQuietUntil = t + WINDOW_ACTION_QUIET_MS;
    if (spreadFires && isGestureStudioOpen()) {
      sendToStudioPlane({ kind: 'fullscreen' });
    } else if (spreadFires) {
      const restored = frontWidget()?.getAttribute('data-widget-mode') === 'max';
      const res = requestWindowOp(restored ? 'restore' : 'fullscreen');
      announceGestureAction({ kind: 'fullscreen', applied: res.done, restored, ...(res.label ? { label: res.label } : {}) });
    }
  }

  /**
   * ═══ A closed fist held still closes the window in front ═══ It replaced
   * the finger snap the camera never saw (2026-10-01). Through the same
   * window op as the « close » command: the board answers at once whether
   * something was there. A pan in progress never turns into a close: a
   * grab that tightens reads as a fist.
   *
   * @returns true while the fist is followed: nothing else reads the hand.
   */
  private stepFistPose(obs: HandObservation, cfg: GestureConfig, t: number): boolean {
    // 🚨 Nor while a window corner is on offer (field report 2026-10-01,
    // « ça pince pas », the ring up and nothing moving): a pointing hand that
    // closes a pinch folds its index on the way, and reads as a fist for a
    // frame or two. Followed as a fist, it took the hand and disarmed the
    // pan, so the pinch that came next was refused.
    const gripOffered = this.gripHover !== null && t - this.gripHover.seenT <= GRIP_GRACE_MS;
    if (this.gestureState.grabbing || gripOffered) {
      this.fistState = initialFistState();
    } else {
      const fist = stepFist(this.fistState, obs, cfg.minConfidence, cfg.pinchClose);
      this.fistState = fist.state;
      const fistFires = fist.intent.kind === 'close' && t >= this.windowQuietUntil;
      if (fistFires) this.windowQuietUntil = t + WINDOW_ACTION_QUIET_MS;
      if (fistFires && isGestureStudioOpen()) {
        sendToStudioPlane({ kind: 'close' });
      } else if (fistFires) {
        const res = requestWindowOp('close');
        announceGestureAction({ kind: 'close', applied: res.done, ...(res.label ? { label: res.label } : {}) });
      }
      // While the fist is followed nothing else reads the hand: a fist also
      // brings the thumb near the index, which would start a pan.
      if (fistActive(fist.state)) {
        this.yieldSingleHand();
        hideGestureCursor();
        return true;
      }
    }
    return false;
  }

  /** The V is up: it owns the hand, and a move scrolls. */
  private stepTwoFingerScroll(two: ReturnType<typeof stepTwoFinger>, cfg: GestureConfig): void {
    this.yieldSingleHand();
    // The pose is not pointing: no cursor left standing where a dock hold was.
    // 🚨 Except in the studio: its practice board scrolls the note the aim
    // is on, and reads the cursor at the moment the scroll arrives — hidden
    // here, every scroll was dropped (verifier pass 2026-10-01).
    if (!isGestureStudioOpen()) hideGestureCursor();
    if (two.intent.kind === 'scroll') {
      const px = two.intent.dy * cfg.viewportH * SCROLL_GAIN * this.sensitivity;
      if (Number.isFinite(px) && px !== 0) {
        if (isGestureStudioOpen()) sendToStudioPlane({ kind: 'scroll', dy: px });
        else this.scrollTo(px);
      }
    }
  }

  /** One frame of the pinch machine, its grab-start gates, and the arming. */
  private stepPinch(
    obs: HandObservation, cfg: GestureConfig, t: number, pairActionable: boolean,
  ): { intent: ReturnType<typeof stepGesture>['intent']; activeHand: HandObservation['hands'][number] | null } {
    const wasArmed = this.armingState.armed;
    const wasGrabbing = this.gestureState.grabbing;
    // 🚨 The hand THE STATE MACHINE CHOSE, not "the only hand in frame". This
    // used to be `obs.hands.length === 1 ? obs.hands[0] : null`, which was
    // fine while a two-hand frame never reached here — since frameOwner.ts
    // lets a live pan keep its frames whatever the other hand is doing, that
    // test would blank the cursor and re-arm the grab gate the moment a
    // second hand appeared, exactly as if no hand were visible at all.
    const { state, intent, hand: activeHand } = stepGesture(this.gestureState, obs, cfg);

    // 🚨 Two reasons a `grab-start` is not the fresh grab it looks like, and
    // both suppress it the same way — by forcing `grabbing` back to false.
    // `stepGesture` sees the same "not grabbing" state next frame and, if the
    // pinch is still closed, emits `grab-start` again, suppressed again, for
    // as long as the reason holds. No extra bookkeeping needed here.
    //
    //  • Not armed: a pinch carried over from a two-hand zoom that just
    //    ended, never consciously released — panArming.ts's header has the
    //    full story (doc 106 §22).
    //  • An actionable two-hand pose is FORMING: pinching both hands at the
    //    same instant would otherwise pan for the length of frameOwner's
    //    commit window before becoming the zoom it always was, which reads on
    //    screen as the plane lurching before it scales.
    const suppressedStart =
      (!wasArmed || pairActionable) && !wasGrabbing && intent.kind === 'grab-start';
    this.gestureState = suppressedStart ? { ...state, grabbing: false } : state;
    this.armingState = stepArming(
      this.armingState,
      { twoHandOwnsFrame: false, handPresent: activeHand !== null, pinch: activeHand?.pinch ?? null },
      cfg.pinchOpen,
    );

    // 🚨 Decided ONCE, at the exact moment the pinch closes: where a grab
    // STARTS is what it means for its whole life. A finger that drifts onto
    // a dock icon mid-pan must not suddenly start a hold — that would make
    // panning near the dock feel like it randomly stops responding. Only
    // meaningful while pinch IS the select pose; the open-hand remap has no
    // "started" moment; see below.
    if (!wasGrabbing && intent.kind === 'grab-start' && !suppressedStart) {
      this.startGrab(intent, t);
    }
    return { intent, activeHand };
  }

  /** A fresh grab: what it means (a dock hold, a select in the app, a window carried) is decided here. */
  private startGrab(intent: { x: number; y: number }, t: number): void {
    if (this.assignments.select === 'pinch') {
      const p = handToScreenPoint(intent.x, intent.y);
      this.dockSelectActive = hitTestDockItem(p.x, p.y) !== null;
    } else {
      this.dockSelectActive = false;
    }
    this.dockSelectHold = initialHoldState();
    // A pinch that starts on a window's corner takes that window: the pan
    // moves it, the board stays put (windowGrip.ts). Never in the studio,
    // whose practice board does the same on its own cards.
    // A pinch on a point of the app in front may be a select.
    this.appSelect = null;
    if (!isGestureStudioOpen() && this.lastAim && windowGrabId === null) {
      const client = frontGestureClient();
      const at = client?.takes.includes('select') && client.locate ? client.locate(this.lastAim.x, this.lastAim.y) : null;
      // A client that takes hold of things (the physics background) is
      // asked at once: a pinch landing on a body grabs it now, the drag
      // moves it, and the hand opening lets go (onSelectEnd). Counted as a
      // select already fired, so no second select comes 500 ms later.
      const grabbed = at !== null && !this.dockSelectActive && client?.grabStart?.(at.x, at.y) === true;
      if (at) this.appSelect = { x: at.x, y: at.y, t, travel: 0, fired: grabbed };
    }
    if (!this.dockSelectActive && this.gripHover && t - this.gripHover.seenT <= GRIP_GRACE_MS && !isGestureStudioOpen()) {
      windowGrabId = this.gripHover.corner.id;
      requestWindowMove({ id: windowGrabId, phase: 'start', dx: 0, dy: 0 });
      setWindowGrip({ ...this.gripHover.corner, locked: true });
    }
  }

  /** A pinch that started on a dock icon: held to the launch, or let go with nothing launched. */
  private stepDockSelect(activeHand: HandObservation['hands'][number] | null, t: number): void {
    if (this.gestureState.grabbing && activeHand) {
      const p = handToScreenPoint(activeHand.x, activeHand.y);
      const hoverId = hitTestDockItem(p.x, p.y);
      const hold = stepHold(this.dockSelectHold, hoverId, t, DOCK_SELECT_HOLD_MS);
      this.dockSelectHold = hold.state;
      if (hold.confirmed) {
        confirmSelect(hold.confirmed);
        // This pinch already did its one job — end it now so the rest of
        // its life (however long the hand stays closed) does nothing.
        this.gestureState = initialGestureState();
        this.dockSelectActive = false;
        this.dockSelectHold = initialHoldState();
        // 🚨 And DISARM: with the state reset and the pinch still closed,
        // stepGesture emits `grab-start` again next frame, which re-read
        // the icon under the finger and launched it again every 650 ms.
        // panArming's rule is the right one here too — a fresh grab may
        // only start from a pinch that has been seen OPEN since.
        this.armingState = { armed: false };
      } else {
        const since = this.dockSelectHold.since;
        const progress = since !== null ? Math.min(1, (t - since) / DOCK_SELECT_HOLD_MS) : 0;
        setGestureCursor({
          visible: true, screenX: p.x, screenY: p.y,
          hoverTargetId: hoverId, holdProgress: progress,
        });
      }
    } else {
      // The pinch ended (released/lost/stale) before confirming — no
      // partial launch, no fallback to panning with what is left of it.
      this.dockSelectActive = false;
      this.dockSelectHold = initialHoldState();
    }
  }

  /** Normal pan — unaffected by any of the above. */
  private stepPan(intent: ReturnType<typeof stepGesture>['intent'], t: number): void {
    if (intent.kind === 'grab-move') {
      this.pendingDx += intent.dx;
      this.pendingDy += intent.dy;
      this.stepAppSelect(t, intent.dx, intent.dy, false);
    } else if (this.gestureState.grabbing) {
      // Held still: the select may come due without any move.
      this.stepAppSelect(t, 0, 0, false);
    }
    if (intent.kind === 'grab-end') {
      const releasedSelect = this.stepAppSelect(t, 0, 0, true);
      this.flushPan();
      // After the last drag step, so what was held follows the hand to the end.
      if (releasedSelect) frontGestureClient()?.onSelectEnd?.();
      this.releaseWindowGrab();
      endCanvasNudge();
    }
    // 'grab-start' carries no delta by design (gestureIntent.ts rule 5) —
    // nothing to accumulate until the first 'grab-move'.
  }

  /**
   * The hand's depth, while a pinch holds an app that takes it (Tony,
   * 2026-10-01: « ajoute la profondeur, pour l'axe z »): coming closer to
   * the camera brings its view closer. The board never takes depth.
   */
  private stepDepth(activeHand: HandObservation['hands'][number] | null): void {
    if (this.gestureState.grabbing && activeHand && windowGrabId === null
      && !isGestureStudioOpen() && frontTakes('depth')) {
      const depth = stepHandDepth(this.handDepth, activeHand.handScale);
      this.handDepth = depth.state;
      if (depth.factor !== null) sendGesture({ kind: 'depth', factor: depth.factor });
    } else if (this.handDepth.anchor !== null) {
      this.handDepth = initialHandDepthState();
    }
  }

  /**
   * ═══ Open-hand territory: the select/recenter/swipe remaps ═══
   * Meaningful only when the single hand is OPEN (known, not merely
   * "not pinched" — an unmeasurable pinch is neither). Returns that hand,
   * and the dock icon it hovers.
   */
  private openHandHover(
    activeHand: HandObservation['hands'][number] | null, cfg: GestureConfig,
  ): { openHand: HandObservation['hands'][number] | null; hoverId: string | null } {
    const openHand = activeHand && activeHand.pinch !== null && Number.isFinite(activeHand.pinch)
      && activeHand.pinch >= cfg.pinchOpen ? activeHand : null;

    let hoverId: string | null = null;
    if (openHand) {
      const p = handToScreenPoint(openHand.x, openHand.y);
      hoverId = hitTestDockItem(p.x, p.y);
    }
    return { openHand, hoverId };
  }

  /** Select on an open hand, when that is the remap; any hold dropped when it is not. */
  private stepOpenHandSelect(openHand: HandObservation['hands'][number] | null, hoverId: string | null, t: number): void {
    if (this.assignments.select === 'openHand') {
      // Latched: a hand that stays parked on the icon after the launch does
      // not launch it again — it has to leave the icon first.
      const hold = stepLatchedHold(this.openHandSelectHold, openHand ? hoverId : null, t, DOCK_SELECT_HOLD_MS);
      this.openHandSelectHold = hold.state;
      if (hold.confirmed) confirmSelect(hold.confirmed);
    } else if (this.openHandSelectHold.hold.targetId !== null || this.openHandSelectHold.firedFor !== null) {
      this.openHandSelectHold = initialLatchedHoldState();
    }
  }

  /** Recenter on one open hand held still, when that is the remap; reset when it is not. */
  private stepOneHandRecenter(openHand: HandObservation['hands'][number] | null, hoverId: string | null, t: number): void {
    if (this.assignments.recenter === 'oneHand') {
      // Hovering a dock icon takes priority over the generic "held still"
      // reading — a human parked on an icon is doing THAT, not asking to
      // recentre, even though both are "an open hand not moving".
      const point = openHand && hoverId === null ? { x: openHand.x, y: openHand.y } : null;
      const r = this.stepRecenterPose(this.oneHandRecenterStillness, this.oneHandRecenterHold, point, t);
      this.oneHandRecenterStillness = r.stillness;
      this.oneHandRecenterHold = r.hold;
    } else if (this.oneHandRecenterHold.hold.targetId !== null || this.oneHandRecenterHold.firedFor !== null
      || this.oneHandRecenterStillness.last !== null) {
      this.oneHandRecenterStillness = initialStillnessState();
      this.oneHandRecenterHold = initialLatchedHoldState();
    }
  }

  /** The one-hand swipe, when that is the remap; reset when it is not. */
  private stepOneHandSwipeRemap(obs: HandObservation, cfg: GestureConfig): void {
    if (this.assignments.desktopSwitch === 'oneHand') {
      const r = stepOneHandSwipe(this.oneHandSwipeState, obs, cfg);
      this.oneHandSwipeState = r.state;
      // The studio's plane, the app in front, or the board (swipeStep).
      if (r.intent.kind === 'swipe') swipeStep(r.intent.direction);
    } else if (this.oneHandSwipeState.tracking) {
      this.oneHandSwipeState = initialOneHandSwipeState();
    }
  }

  /** The cursor, the aim in the app and the window grip on offer, from the hand that points. */
  private stepPointingCursor(activeHand: HandObservation['hands'][number] | null, t: number): void {
    if (activeHand && !this.gestureState.grabbing) {
      // Pointing, not grabbing: show the cursor so a hover highlight exists
      // BEFORE a human commits to a pinch, same reason a mouse cursor
      // highlights a button before it is clicked. Hold progress shown here
      // only for the open-hand select remap — the pinch-hold branch above
      // publishes its own (and returns before reaching this line).
      const p = handToScreenPoint(activeHand.x, activeHand.y);
      const openSince = this.openHandSelectHold.hold.since;
      const progress = this.assignments.select === 'openHand' && openSince !== null
        ? Math.min(1, (t - openSince) / DOCK_SELECT_HOLD_MS)
        : 0;
      // A window corner under the FINGERTIP offers its grip: a ring appears
      // there. The tip as drawn: grown around the wrist by the drawing's size.
      const tip = activeHand.tip ? handToScreenPoint(activeHand.tip.x, activeHand.tip.y) : p;
      const aimX = p.x + (tip.x - p.x) * this.aimScale;
      const aimY = p.y + (tip.y - p.y) * this.aimScale;
      // The aim travels with the cursor: the tutorial's cards grip on it too.
      setGestureCursor({ visible: true, screenX: p.x, screenY: p.y, hoverTargetId: hitTestDockItem(p.x, p.y), holdProgress: progress, aimX, aimY });
      this.lastAim = { x: aimX, y: aimY };
      this.stepAppPoint(this.lastAim);
      this.gripHover = isGestureStudioOpen() ? null : stepGripOffer(this.gripHover, aimX, aimY, windowCorners(), t);
      if (this.gripHover) setWindowGrip({ ...this.gripHover.corner, locked: false });
      else clearWindowGrip();
    } else if (!activeHand) {
      hideGestureCursor();
      this.lastAim = null;
      this.stepAppPoint(null);
      // A hand lost for a blink keeps its offer; a longer loss drops it.
      if (windowGrabId === null && (!this.gripHover || t - this.gripHover.seenT > GRIP_GRACE_MS)) {
        this.gripHover = null;
        clearWindowGrip();
      }
    }
    // else: grabbing and panning — the cursor stays at wherever it last was
    // published (grab-move only carries a delta, not an absolute position,
    // and re-publishing a stale point would be worse than leaving it be).
  }

  /**
   * The "held still → fires recenter" shape, shared by the two-hand default
   * and the one-hand remap (doc 106 §12/§18) — they differ only in HOW the
   * tracked point is computed (a two-hand midpoint vs. a single open hand
   * not already hovering the dock), never in what holding it still MEANS.
   * Pulled out once the second variant needed the identical stillness→hold→
   * confirm sequence, the same reason `swipeTracking.ts` exists.
   */
  private stepRecenterPose(
    stillness: StillnessState, hold: LatchedHoldState, point: { x: number; y: number } | null, t: number,
  ): { stillness: StillnessState; hold: LatchedHoldState } {
    const st = stepStillness(stillness, point, RECENTER_STILL_FLOOR);
    // Latched: hands that stay still after a recenter do not recentre again
    // every 800 ms — the stillness has to break before a new hold may start.
    const h = stepLatchedHold(hold, st.still ? 'recenter' : null, t, RECENTER_HOLD_MS);
    if (h.confirmed) {
      // In the studio: its practice plane recentres, the board does not.
      const applied = isGestureStudioOpen() ? (sendToStudioPlane({ kind: 'recenter' }), false)
        : sendGesture({ kind: 'recenter' }) ?? requestCanvasRecenter();
      announceGestureAction({ kind: 'recenter', applied });
    }
    return { stillness: st.state, hold: h.state };
  }

  /**
   * One scroll step. The answer (did anything scroll?) is read, not thrown
   * away: a scroll recognised over a cartridge or an empty window must SAY
   * nothing moved (§28.7's rule, §29.8). Announced on its first answer and
   * whenever it changes, never every frame.
   */
  private scrollTo(px: number): void {
    const token = this.startToken;
    void scrollFrontContent(px).then(target => {
      if (token !== this.startToken) return;
      const applied = target !== null;
      if (applied === this.scrollAnswer) return;
      this.scrollAnswer = applied;
      announceGestureAction({ kind: 'scroll', applied });
    });
  }

  /**
   * The single hand is taken by the two-fingers pose or the pad: a grab in
   * flight lands where it was (the stop() rule), and every hold that was
   * accumulating is dropped, so nothing fires under a pose that meant
   * something else. Disarmed, like after a launch: a pan may only start again
   * from a hand seen open.
   */
  private yieldSingleHand(): void {
    if (this.gestureState.grabbing) {
      this.flushPan();
      this.releaseWindowGrab();
      endCanvasNudge();
    }
    this.gestureState = initialGestureState();
    this.dockSelectActive = false;
    this.dockSelectHold = initialHoldState();
    this.openHandSelectHold = initialLatchedHoldState();
    this.oneHandRecenterStillness = initialStillnessState();
    this.oneHandRecenterHold = initialLatchedHoldState();
    this.oneHandSwipeState = initialOneHandSwipeState();
    this.armingState = { armed: false };
  }

  /** Whether the hand the pad reads is over one of its tiles right now. */
  private padHandOnTile(obs: HandObservation, cfg: GestureConfig): boolean {
    let hand: HandObservation['hands'][number] | null = null;
    for (const h of obs.hands) {
      if (!Number.isFinite(h.x) || !Number.isFinite(h.y) || h.confidence < cfg.minConfidence) continue;
      if (!hand || h.confidence > hand.confidence) hand = h;
    }
    if (!hand) return false;
    const p = padPointFromHand(hand.x, hand.y, window.innerWidth, window.innerHeight);
    return hitTestPadItem(p.x, p.y) !== null;
  }

  /**
   * One frame of the open pad: the hand, read through the comfort zone,
   * rests on a tile for `padHoldMs` to open it. Any pose rests: the pad is
   * the one surface where aiming is all there is to do.
   */
  private stepPad(obs: HandObservation, cfg: GestureConfig, t: number): void {
    let hand: HandObservation['hands'][number] | null = null;
    for (const h of obs.hands) {
      if (!Number.isFinite(h.x) || !Number.isFinite(h.y) || h.confidence < cfg.minConfidence) continue;
      if (!hand || h.confidence > hand.confidence) hand = h;
    }
    if (!hand) {
      this.padHold = initialHoldState();
      hideGestureCursor();
      return;
    }
    const p = padPointFromHand(hand.x, hand.y, window.innerWidth, window.innerHeight);
    const id = hitTestPadItem(p.x, p.y);
    const hold = stepHold(this.padHold, id, t, this.padHoldMs);
    this.padHold = hold.state;
    if (hold.confirmed) {
      this.padHold = initialHoldState();
      setGesturePadOpen(false);
      hideGestureCursor();
      if (hold.confirmed !== PAD_CLOSE_ID) confirmSelect(hold.confirmed);
      return;
    }
    const since = this.padHold.since;
    const progress = since !== null ? Math.min(1, (t - since) / this.padHoldMs) : 0;
    setGestureCursor({ visible: true, screenX: p.x, screenY: p.y, hoverTargetId: id, holdProgress: progress });
  }

  private publishStatus(): void {
    const nowGrabbing = this.gestureState.grabbing;
    const nowZooming = this.zoomState.engaged;
    const nowSelecting = this.dockSelectActive || this.openHandSelectHold.hold.targetId !== null;
    const nowScrolling = this.twoFingerState.mode === 'scrolling';
    if (nowGrabbing !== this.wasGrabbing || nowZooming !== this.wasZooming
      || nowSelecting !== this.wasSelecting || nowScrolling !== this.wasScrolling) {
      this.wasGrabbing = nowGrabbing;
      this.wasZooming = nowZooming;
      this.wasSelecting = nowSelecting;
      this.wasScrolling = nowScrolling;
      setGestureEngineStatus({
        kind: nowSelecting ? 'selecting' : nowZooming ? 'zooming' : nowScrolling ? 'scrolling' : nowGrabbing ? 'grabbing' : 'tracking',
      });
    }
  }
}
