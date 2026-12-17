// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * gestureSettingsModel — the shape and the range, shared by main and renderer.
 *
 * ⚠️ THIS FILE MUST STAY IMPORT-FREE. The renderer bundles it directly (the
 * Settings page needs the slider's real bounds), exactly like
 * models/cloud/selfHostedUrl.ts. One `node:fs` in here and the renderer build
 * breaks — which is why the file reading lives next door in gestureSettings.ts.
 *
 * The duplication this exists to kill: the page had its own copy of the min and
 * max. Main clamps to ITS pair, so the day the two disagree the slider offers a
 * value main silently rewrites, and the handle jumps back under the finger.
 *
 * @module gesture/gestureSettingsModel
 */

/**
 * Which physical pose triggers recenter / desktop-switch / a dock launch —
 * doc 106 §18's remap. Three independent choices, not one enum: a human
 * might want a one-handed swipe but keep the two-handed recentre, and a
 * single "profile" field would force them to take both or neither.
 */
export interface GestureAssignments {
  /** 'twoHand' = two open hands held still. 'oneHand' = one open hand held still. */
  recenter: 'twoHand' | 'oneHand';
  /** 'twoHand' = two open hands swiped together. 'oneHand' = one open hand swiped. */
  desktopSwitch: 'twoHand' | 'oneHand';
  /** 'pinch' = pinch-and-hold on a dock icon (today's only gesture). 'openHand' =
   *  hover an open hand over the icon and hold — no pinch needed to select. */
  select: 'pinch' | 'openHand';
}

export const DEFAULT_GESTURE_ASSIGNMENTS: GestureAssignments = {
  recenter: 'twoHand',
  desktopSwitch: 'twoHand',
  select: 'pinch',
};

/**
 * A human's OWN pinch measured, once (doc 106 §18 apprentissage — the
 * calibration half). `null` means "no calibration has been done, use
 * gestureIntent.ts's built-in defaults" — the ABSENT state, never a copy of
 * the defaults written out, so a future change to the built-in defaults is
 * not silently overridden by every gestures.json that predates it.
 */
export interface GesturePinchCalibration {
  pinchClose: number;
  pinchOpen: number;
  /**
   * WHICH measurement these two numbers describe.
   *
   * 🚨 `'palm'` is the depth-invariant pinch: thumb-to-index divided by the
   * palm span and rescaled to a reference hand (doc 106 §24.1). Before that
   * existed, a calibration was taken against the RAW thumb-to-index distance,
   * whose value depends on how far the person was sitting from the camera at
   * the moment they measured it.
   *
   * 🎭 A calibration WITHOUT this marker is therefore two numbers in a unit
   * the engine no longer speaks, and `normaliseCalibration` drops it back to
   * `null` — the built-in defaults, which is a guess about a typical hand
   * rather than a measurement of the wrong quantity. The panel already says
   * plainly whether it is using your own measurement or the built-in one, so
   * the screen keeps telling the truth; re-running the two captures takes
   * about twenty seconds and is better than either number silently meaning
   * something else.
   */
  space: 'palm';
}

/**
 * The one-shot actions a human can teach a pose for (doc 106 §31.2). Pan and
 * zoom follow the hand every frame and stay on the pinch; movements (swipe,
 * snap) are lot 4.
 */
export const LEARNABLE_ACTIONS = ['pad', 'close', 'recenter', 'desktopNext', 'desktopPrev'] as const;
export type LearnableAction = typeof LEARNABLE_ACTIONS[number];

/**
 * The shape space a learned pose is stored in. Mirrors `SHAPE_SPACE` and
 * `SHAPE_LENGTH` of the renderer's shapeVector.ts (this file stays
 * import-free); a test pins the two together.
 */
export const LEARNED_SHAPE_SPACE = 'shape-v1';
export const LEARNED_SHAPE_LENGTH = 12;
/** Repetitions one learned pose is made of (§31.4). */
export const LEARNED_REPETITIONS = 3;

/**
 * One pose a human taught for one action (§31.8).
 *
 * `center` and `radius` are DERIVED from `samples` (mean, then the farthest
 * sample from it). The normaliser recomputes them on every read, so a
 * hand-edited centre can never disagree with the repetitions it claims to
 * summarise.
 */
export interface LearnedGesture {
  space: 'shape-v1';
  samples: number[][];
  center: number[];
  radius: number;
  /** ISO date of the validation, or null when the file's date was unreadable. */
  createdAt: string | null;
}

/**
 * An action declared by a cartridge in its manifest (doc 106 §32, lot 2),
 * keyed « app:<pluginId>#<actionId> ». The cartridge names the action; the
 * person teaches the pose.
 */
export type AppActionKey = `app:${string}`;
/** What a learned pose is for: one of the OS actions, or an app's action. */
export type LearnedKey = LearnableAction | AppActionKey;

export type LearnedGestures = Partial<Record<LearnedKey, LearnedGesture>>;

/** An app action's id, as the manifest check accepts it. */
const APP_ACTION_ID = /^[a-z0-9-]{1,32}$/;
/** At most this many app poses are kept: the file is read on every boot. */
export const MAX_APP_LEARNED = 64;

/** The key of an app's action. */
export function appActionKey(pluginId: string, actionId: string): AppActionKey {
  return `app:${pluginId}#${actionId}`;
}

/** The app and action an app key names, or null when it is not one. */
export function parseAppActionKey(key: string): { pluginId: string; actionId: string } | null {
  if (!key.startsWith('app:')) return null;
  const hash = key.lastIndexOf('#');
  if (hash <= 4) return null;
  const pluginId = key.slice(4, hash);
  const actionId = key.slice(hash + 1);
  if (!pluginId || pluginId.length > 214 || /\s/.test(pluginId) || !APP_ACTION_ID.test(actionId)) return null;
  return { pluginId, actionId };
}

/** True for a key a learned pose may be stored under. */
export function isLearnedKey(key: string): key is LearnedKey {
  return (LEARNABLE_ACTIONS as readonly string[]).includes(key) || parseAppActionKey(key) !== null;
}

/** A full shape: the right length, every number finite. */
function isShape(v: unknown): v is number[] {
  return Array.isArray(v) && v.length === LEARNED_SHAPE_LENGTH
    && v.every(n => typeof n === 'number' && Number.isFinite(n));
}

/**
 * A learned gesture from its repetitions, or null unless there are exactly
 * {@link LEARNED_REPETITIONS} full shapes.
 */
export function learnedFromSamples(samples: readonly (readonly number[])[], createdAt: string | null): LearnedGesture | null {
  if (samples.length !== LEARNED_REPETITIONS || !samples.every(isShape)) return null;
  const center: number[] = [];
  for (let i = 0; i < LEARNED_SHAPE_LENGTH; i++) {
    let sum = 0;
    for (const s of samples) sum += s[i] ?? 0;
    center.push(sum / samples.length);
  }
  let radius = 0;
  for (const s of samples) {
    let d2 = 0;
    for (let i = 0; i < LEARNED_SHAPE_LENGTH; i++) d2 += ((s[i] ?? 0) - (center[i] ?? 0)) ** 2;
    radius = Math.max(radius, Math.sqrt(d2));
  }
  return { space: 'shape-v1', samples: samples.map(s => [...s]), center, radius, createdAt };
}

/**
 * 🎭 An entry of another space, of the wrong length or under an unknown
 * action is REMOVED, never guessed (§31.8). A pose in the wrong units
 * compared against a live hand would trigger on the wrong hand.
 */
function normaliseLearned(raw: unknown): LearnedGestures {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const o = raw as Record<string, unknown>;
  const out: LearnedGestures = {};
  let apps = 0;
  for (const action of Object.keys(o)) {
    if (!isLearnedKey(action)) continue;
    const isApp = action.startsWith('app:');
    if (isApp && apps >= MAX_APP_LEARNED) continue;
    const g = o[action];
    if (typeof g !== 'object' || g === null) continue;
    const e = g as Record<string, unknown>;
    if (e.space !== LEARNED_SHAPE_SPACE || !Array.isArray(e.samples)) continue;
    const createdAt = typeof e.createdAt === 'string' && !Number.isNaN(Date.parse(e.createdAt)) ? e.createdAt : null;
    const learned = learnedFromSamples(e.samples as unknown[] as number[][], createdAt);
    if (!learned) continue;
    out[action] = learned;
    if (isApp) apps++;
  }
  return out;
}

export interface GestureSettings {
  /**
   * Master switch. When false the camera cannot be opened at all — not by the
   * gesture engine, not by anything else in the app.
   */
  enabled: boolean;
  /**
   * `deviceId` of the chosen camera, or null for the system default.
   *
   * 🎭 null is "no preference expressed", not "no camera". A machine with no
   * camera is a fact the page measures at display time; it is never stored.
   */
  cameraId: string | null;
  /**
   * How far the plane travels for a given hand movement, in viewports across
   * the full camera frame. 1 = hand across the whole frame pans one screen.
   */
  sensitivity: number;
  /** Which pose triggers which of the three remappable actions. */
  assignments: GestureAssignments;
  /** This human's own pinch, measured — null until they calibrate, or after
   *  they reset. */
  calibration: GesturePinchCalibration | null;
  /**
   * Show a big on/off button on the canvas, so the camera can be switched
   * without a trip to Settings. It only SHOWS the button: the button writes
   * `enabled` through the same `gesture:set` as the Settings selector, so the
   * permission keeps exactly one source.
   */
  quickButton: boolean;
  /**
   * Show the gesture cheat-sheet on the canvas while the engine runs. Its
   * close cross sets this to false; Settings › Gestures sets it back.
   */
  hud: boolean;
  /**
   * How long the hand rests on a pad tile before it opens, in ms.
   * Field report 2026-10-01: the first 700 ms opened apps the hand was only
   * passing over, so the default doubled.
   */
  padHoldMs: number;
  /**
   * Dock ids NOT shown on the gesture pad. A deny list on purpose: an app
   * added to the dock later appears on the pad without a trip here.
   */
  padHidden: string[];
  /**
   * Draw the tracked hands over the board, as a pointer (2026-10-01: « ça aide
   * vraiment à contrôler »). Off by default.
   */
  handOverlay: boolean;
  /** How visible that drawing is, 0.1 (faint) to 1 (as in the studio). */
  handOverlayOpacity: number;
  /**
   * How big that drawing is, around the wrist (the point the engine aims
   * with, so a bigger hand stays where the aim is). 1 = the camera's size.
   */
  handOverlayScale: number;
  /** Poses the human taught, by action (§31). Empty until one is taught. */
  learned: LearnedGestures;
}

export const SENSITIVITY_MIN = 0.4;
export const SENSITIVITY_MAX = 2.5;

export const PAD_HOLD_MIN_MS = 600;
export const PAD_HOLD_MAX_MS = 3000;
export const HAND_OVERLAY_OPACITY_MIN = 0.1;
export const HAND_OVERLAY_OPACITY_MAX = 1;
export const HAND_OVERLAY_SCALE_MIN = 0.5;
export const HAND_OVERLAY_SCALE_MAX = 3;

/** More than any dock holds; a longer list is a broken file, not a choice. */
export const PAD_HIDDEN_MAX = 500;

export const DEFAULT_GESTURE_SETTINGS: GestureSettings = {
  enabled: false,
  cameraId: null,
  sensitivity: 1,
  assignments: DEFAULT_GESTURE_ASSIGNMENTS,
  calibration: null,
  quickButton: false,
  hud: true,
  padHoldMs: 1400,
  padHidden: [],
  handOverlay: false,
  handOverlayOpacity: 0.35,
  handOverlayScale: 1,
  learned: {},
};

/**
 * Coerce anything read off disk (or sent by a renderer) into settings.
 *
 * ⚖️ Out-of-range numbers are CLAMPED, not rejected: a value slightly past the
 * slider's end is a stale file or an older build, and refusing the whole object
 * over it would silently reset a switch the human had set. A value that is not
 * a number at all has no clamp — it takes the default.
 */
/** One field of `GestureAssignments`, normalised against its own two valid
 *  values — an unrecognised string (a future build's value read by an older
 *  one, a hand-edited file) falls back to the default rather than being
 *  trusted as a third, unhandled option the engine has no case for. */
function normaliseChoice<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return typeof value === 'string' && (options as readonly string[]).includes(value) ? (value as T) : fallback;
}

function normaliseAssignments(raw: unknown): GestureAssignments {
  const o = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    recenter: normaliseChoice(o.recenter, ['twoHand', 'oneHand'], DEFAULT_GESTURE_ASSIGNMENTS.recenter),
    desktopSwitch: normaliseChoice(o.desktopSwitch, ['twoHand', 'oneHand'], DEFAULT_GESTURE_ASSIGNMENTS.desktopSwitch),
    select: normaliseChoice(o.select, ['pinch', 'openHand'], DEFAULT_GESTURE_ASSIGNMENTS.select),
  };
}

/** 🎭 An invalid pair (not both finite numbers, not `close < open`) lands on
 *  `null` — "no calibration" — rather than on a fabricated pair of numbers a
 *  hand-edited file or a future format change happened to almost provide.
 *  Silently keeping a broken calibration would make every gesture in the app
 *  worse than falling back to the built-in defaults. */
function normaliseCalibration(raw: unknown): GesturePinchCalibration | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  // 🚨 Units first. A file written before the pinch became depth-invariant
  // carries no `space`, and its two numbers describe a different quantity —
  // see the field's own docstring. Absent is dropped, not assumed.
  if (o.space !== 'palm') return null;
  const pinchClose = o.pinchClose;
  const pinchOpen = o.pinchOpen;
  if (typeof pinchClose !== 'number' || !Number.isFinite(pinchClose) || pinchClose < 0) return null;
  if (typeof pinchOpen !== 'number' || !Number.isFinite(pinchOpen) || pinchOpen < 0) return null;
  if (!(pinchClose < pinchOpen)) return null;
  return { pinchClose, pinchOpen, space: 'palm' };
}

/** Non-empty strings only, each once, in their first order. */
function normalisePadHidden(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const v of raw) {
    if (typeof v !== 'string' || v === '' || out.includes(v)) continue;
    out.push(v);
    if (out.length >= PAD_HIDDEN_MAX) break;
  }
  return out;
}

export function normaliseGestureSettings(raw: unknown): GestureSettings {
  if (typeof raw !== 'object' || raw === null) return { ...DEFAULT_GESTURE_SETTINGS };
  const o = raw as Record<string, unknown>;

  const sensitivity =
    typeof o.sensitivity === 'number' && Number.isFinite(o.sensitivity)
      ? Math.min(SENSITIVITY_MAX, Math.max(SENSITIVITY_MIN, o.sensitivity))
      : DEFAULT_GESTURE_SETTINGS.sensitivity;

  return {
    // 🚨 A truthy non-boolean is not a human having flipped the switch. This
    // field is the camera permission; `!!o.enabled` would let `"no"` open it.
    enabled: typeof o.enabled === 'boolean' ? o.enabled : DEFAULT_GESTURE_SETTINGS.enabled,
    // An empty string is how a <select> spells "no choice" — it must land on
    // null, or the engine would look for a camera whose id is "".
    cameraId: typeof o.cameraId === 'string' && o.cameraId !== '' ? o.cameraId : null,
    sensitivity,
    assignments: normaliseAssignments(o.assignments),
    calibration: normaliseCalibration(o.calibration),
    // Same rule as `enabled`: only a real boolean counts as a choice.
    quickButton: typeof o.quickButton === 'boolean' ? o.quickButton : DEFAULT_GESTURE_SETTINGS.quickButton,
    // 🎭 Absent = shown: a file written before this field existed belongs to
    // someone who never closed the panel.
    hud: typeof o.hud === 'boolean' ? o.hud : DEFAULT_GESTURE_SETTINGS.hud,
    // Clamped, like the sensitivity: a value past the slider's end is a stale
    // file, never a reason to drop the rest.
    padHoldMs:
      typeof o.padHoldMs === 'number' && Number.isFinite(o.padHoldMs)
        ? Math.min(PAD_HOLD_MAX_MS, Math.max(PAD_HOLD_MIN_MS, Math.round(o.padHoldMs)))
        : DEFAULT_GESTURE_SETTINGS.padHoldMs,
    padHidden: normalisePadHidden(o.padHidden),
    handOverlay: typeof o.handOverlay === 'boolean' ? o.handOverlay : DEFAULT_GESTURE_SETTINGS.handOverlay,
    handOverlayOpacity:
      typeof o.handOverlayOpacity === 'number' && Number.isFinite(o.handOverlayOpacity)
        ? Math.min(HAND_OVERLAY_OPACITY_MAX, Math.max(HAND_OVERLAY_OPACITY_MIN, o.handOverlayOpacity))
        : DEFAULT_GESTURE_SETTINGS.handOverlayOpacity,
    handOverlayScale:
      typeof o.handOverlayScale === 'number' && Number.isFinite(o.handOverlayScale)
        ? Math.min(HAND_OVERLAY_SCALE_MAX, Math.max(HAND_OVERLAY_SCALE_MIN, o.handOverlayScale))
        : DEFAULT_GESTURE_SETTINGS.handOverlayScale,
    learned: normaliseLearned(o.learned),
  };
}
