// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * gestureEngine.poseConflicts.test.ts — promoted from the verifier probes of
 * 2026-10-01 (findings T1 and T5): cases the other suites
 * never fed the engine, each one a defect found then fixed. Same fake camera and tracker as gestureEngine.twoFingers.test.ts.
 *
 *  A. The pad is open; the three-finger pose that opened it BROKE (hand moved
 *     fast, tracker blinked > 3 frames) and is raised again on a tile. The
 *     three-finger hold (600 ms) fires before the tile dwell (1 400 ms): does
 *     the pad close under the hand that was aiming?
 *  B. Two hands in frame: one makes three fingers, the other rests open. Does
 *     the pad open at all, or does the two-hand arbiter take the frame?
 *  C. Same with the V: does the resting second hand kill the scroll?
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { HandLandmarkerResult, NormalizedLandmark, Category } from '@mediapipe/tasks-vision';
import { REFERENCE_HAND_SCALE, observationFromResult } from './handObservation';
import { registerGestureClient, type GestureMessage } from './gestureClients';
import { learnedFromSamples, type LearnedGestures } from '../../../../../shared/gesture/gestureSettingsModel';

vi.mock('./mediapipeAssets', () => ({
  GESTURE_WASM_FILESET: { wasmLoaderPath: 'x.js', wasmBinaryPath: 'x.wasm' },
  handLandmarkerModelUrl: 'hand.task',
  faceDetectorModelUrl: 'face.tflite',
}));

const createFromOptions = vi.fn();
const scrollFrontContent = vi.fn(async (_dy: number) => 'window' as const);
// Only the scroll is stubbed: the engine also reads the front window
// (frontWidget) for the full-screen spread.
vi.mock('./contentScroll', async (orig) => ({
  ...(await orig<typeof import('./contentScroll')>()),
  scrollFrontContent: (dy: number) => scrollFrontContent(dy),
}));

vi.mock('@mediapipe/tasks-vision', () => ({
  HandLandmarker: { createFromOptions: (...args: unknown[]) => createFromOptions(...args) },
}));

import { GestureEngine, STUDIO_BUTTON_HOLD_FACTOR, type EngineSettings } from './gestureEngine';
import { getGestureEngineStatus, setGestureEngineStatus, GESTURE_ACTION_EVENT } from './gestureEngineStatus';
import { publishGestureDebugStream, acquireGestureLandmarks, releaseGestureLandmarks } from './gestureDebugStatus';
import { CANVAS_LAUNCH_EVENT, CANVAS_RECENTER_EVENT, CANVAS_NUDGE_EVENT, setCanvasNeutralized } from '../canvasPan';
import { setGesturePadOpen, isGesturePadOpen, PAD_SELECT_MS } from './gesturePadStatus';
import { acquireGestureStudio, releaseGestureStudio, STUDIO_PLANE_EVENT } from './gestureStudioStatus';
import { getGestureCursor } from './gestureCursorStatus';

class FakeTrack extends EventTarget {
  kind = 'video';
  stop = vi.fn();
}
interface FakeStream { tracks: FakeTrack[]; getTracks(): FakeTrack[]; getVideoTracks(): FakeTrack[] }
function fakeStream(): FakeStream {
  const tracks = [new FakeTrack()];
  return { tracks, getTracks: () => tracks, getVideoTracks: () => tracks };
}

let currentResult: HandLandmarkerResult = { landmarks: [], worldLandmarks: [], handedness: [], handednesses: [] };
function fakeLandmarker() {
  return { detectForVideo: vi.fn(() => currentResult), close: vi.fn() };
}

const LM = (x: number, y: number): NormalizedLandmark => ({ x, y, z: 0, visibility: 1 });
function handAt(pinch: number, cx = 0.5, cy = 0.5): NormalizedLandmark[] {
  const lm = Array.from({ length: 21 }, () => LM(cx, cy));
  lm[4] = LM(cx, cy);
  lm[8] = LM(cx + pinch, cy);
  lm[9] = LM(cx, cy + REFERENCE_HAND_SCALE);
  return lm;
}
const handedness = (name: string): Category[] => [{ score: 0.95, index: 0, categoryName: name, displayName: name }];
const OPEN = 0.12;

/** The pointing hand: index out, the three other fingers curled, thumb clear. */
function pointingHand(x = 0.5, y = 0.5): NormalizedLandmark[] {
  const lm = handAt(OPEN, 1 - x, y);
  lm[0] = LM(1 - x, y + 0.2);
  lm[6] = LM(1 - x, y + 0.05); lm[8] = LM(1 - x, y - 0.1);
  lm[10] = LM(1 - x, y + 0.05); lm[12] = LM(1 - x, y + 0.08);
  lm[14] = LM(1 - x, y + 0.05); lm[16] = LM(1 - x, y + 0.08);
  lm[18] = LM(1 - x, y + 0.05); lm[20] = LM(1 - x, y + 0.08);
  lm[4] = LM(1 - x + 0.1, y + 0.1);
  return lm;
}

/** One hand with a pose, at (x, y) in the mirrored frame. */
function poseHand(opts: { x?: number; y?: number; twoFingers?: boolean; threeFingers?: boolean }): NormalizedLandmark[] {
  const x = opts.x ?? 0.5;
  const y = opts.y ?? 0.5;
  const lm = handAt(OPEN, 1 - x, y);
  if (opts.twoFingers) {
    lm[0] = LM(1 - x, y + 0.2);
    lm[6] = LM(1 - x, y + 0.05); lm[8] = LM(1 - x, y - 0.1);
    lm[10] = LM(1 - x, y + 0.05); lm[12] = LM(1 - x, y - 0.1);
    lm[14] = LM(1 - x, y + 0.05); lm[16] = LM(1 - x, y + 0.08);
    lm[18] = LM(1 - x, y + 0.05); lm[20] = LM(1 - x, y + 0.08);
  }
  if (opts.threeFingers) {
    lm[0] = LM(1 - x, y + 0.2);
    lm[6] = LM(1 - x, y + 0.05); lm[8] = LM(1 - x, y - 0.1);
    lm[10] = LM(1 - x, y + 0.05); lm[12] = LM(1 - x, y - 0.1);
    lm[14] = LM(1 - x, y + 0.05); lm[16] = LM(1 - x, y - 0.1);
    lm[18] = LM(1 - x, y + 0.05); lm[20] = LM(1 - x, y + 0.08);
  }
  return lm;
}
function show(hands: NormalizedLandmark[][]): void {
  currentResult = {
    landmarks: hands, worldLandmarks: [],
    handedness: hands.map((_, i) => handedness(i === 0 ? 'Right' : 'Left')),
    handednesses: hands.map((_, i) => handedness(i === 0 ? 'Right' : 'Left')),
  };
}

const SETTINGS = (cameraId: string, patch: Partial<EngineSettings> = {}): EngineSettings => ({
  cameraId, sensitivity: 1, calibration: null,
  assignments: { recenter: 'twoHand', desktopSwitch: 'twoHand', select: 'pinch' },
  ...patch,
});

let now = 0;
let rafCallbacks: FrameRequestCallback[] = [];
let getUserMedia: ReturnType<typeof vi.fn>;
let dockEl: HTMLElement | null = null;

function tick(t: number): void {
  now = t;
  const cbs = rafCallbacks;
  rafCallbacks = [];
  for (const cb of cbs) cb(t);
}

async function startTracking(engine: GestureEngine, settings = SETTINGS('cam')): Promise<FakeStream> {
  const stream = fakeStream();
  getUserMedia.mockResolvedValueOnce(stream);
  createFromOptions.mockResolvedValueOnce(fakeLandmarker());
  await engine.start(settings);
  expect(getGestureEngineStatus().kind).toBe('tracking');
  return stream;
}

function padTileAt(id: string): void {
  const tile = document.createElement('button');
  tile.setAttribute('data-gesture-pad-item', id);
  dockEl = tile;
}

beforeEach(() => {
  now = 0;
  rafCallbacks = [];
  currentResult = { landmarks: [], worldLandmarks: [], handedness: [], handednesses: [] };
  createFromOptions.mockReset();
  getUserMedia = vi.fn();
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { rafCallbacks.push(cb); return rafCallbacks.length; });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
  Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { configurable: true, get: () => 2 });
  dockEl = null;
  document.elementFromPoint = () => dockEl;
  setGestureEngineStatus({ kind: 'idle' });
  publishGestureDebugStream(null);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  scrollFrontContent.mockClear();
  setGesturePadOpen(false);
});

describe('pad open, the three-finger pose broke and is raised again on a tile (T1)', () => {
  it('the tile opens; the pose over a tile does not close the pad', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    // The pad was opened by a pose that is now gone (hand lowered, fingers blurred).
    setGesturePadOpen(true);
    show([]); tick(0); tick(50); tick(100);
    expect(isGesturePadOpen()).toBe(true);

    const launches: unknown[] = [];
    const on = (e: Event) => launches.push((e as CustomEvent).detail);
    window.addEventListener(CANVAS_LAUNCH_EVENT, on);
    let closedAt: number | null = null;
    try {
      padTileAt('notes');
      // Three fingers raised again, still, on the tile.
      show([poseHand({ threeFingers: true, x: 0.45, y: 0.45 })]);
      for (let t = 150; t <= 2000; t += 50) {
        tick(t);
        if (closedAt === null && !isGesturePadOpen()) closedAt = t;
      }
    } finally {
      window.removeEventListener(CANVAS_LAUNCH_EVENT, on);
    }
    // What the hint « point at a tile » promises: the tile opens.
    expect(launches).toEqual(['notes']);
    // The pad closed only when the tile opened (a launch closes it), never
    // before the tile's own 1.4 s.
    expect(closedAt).not.toBeNull();
    expect(closedAt as number).toBeGreaterThanOrEqual(150 + 1400);
  });
});

describe('three fingers with a second hand resting open in frame (T5)', () => {
  it('the pad opens and nothing recentres', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const recenters: unknown[] = [];
    const on = () => recenters.push(1);
    window.addEventListener(CANVAS_RECENTER_EVENT, on);
    try {
      show([poseHand({ threeFingers: true, x: 0.4 }), handAt(OPEN, 0.3, 0.7)]);
      for (let t = 0; t <= 2500; t += 50) tick(t);
    } finally {
      window.removeEventListener(CANVAS_RECENTER_EVENT, on);
    }
    expect(isGesturePadOpen()).toBe(true);
    expect(recenters).toEqual([]);
  });
});

describe('the V with a second hand resting open in frame (T5)', () => {
  it('still scrolls', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    for (let i = 0; i <= 20; i++) {
      show([poseHand({ twoFingers: true, x: 0.4, y: 0.6 - i * 0.01 }), handAt(OPEN, 0.3, 0.7)]);
      tick(i * 50);
    }
    expect(scrollFrontContent).toHaveBeenCalled();
  });
});

describe('the pose is read on the hand that makes it (T5)', () => {
  it('the V still scrolls when the resting hand is reported FIRST', async () => {
    // The tracker's order is not stable, and at equal confidence the first
    // hand used to win: the resting one, which makes no pose.
    const engine = new GestureEngine();
    await startTracking(engine);
    for (let i = 0; i <= 20; i++) {
      show([handAt(OPEN, 0.3, 0.7), poseHand({ twoFingers: true, x: 0.4, y: 0.6 - i * 0.01 })]);
      tick(i * 50);
    }
    expect(scrollFrontContent).toHaveBeenCalled();
  });
});


// ── 2026-10-01: the gesture studio cuts everything behind it ─────────────────

describe('while the gesture studio is open, nothing reaches the app (Tony: « couper tout en arrière-plan »)', () => {
  beforeEach(() => acquireGestureStudio());
  afterEach(() => releaseGestureStudio());

  it('a pinch that moves pans nothing', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const nudges: unknown[] = [];
    const on = (e: Event) => nudges.push((e as CustomEvent).detail);
    window.addEventListener(CANVAS_NUDGE_EVENT, on);
    try {
      for (let i = 0; i <= 20; i++) { show([handAt(0.01, 0.5 - i * 0.01)]); tick(i * 50); }
    } finally {
      window.removeEventListener(CANVAS_NUDGE_EVENT, on);
    }
    expect(nudges).toEqual([]);
  });

  it('the pan goes to the studio practice board instead', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const sent: Array<{ kind: string }> = [];
    const on = (e: Event) => sent.push((e as CustomEvent<{ kind: string }>).detail);
    window.addEventListener(STUDIO_PLANE_EVENT, on);
    try {
      for (let i = 0; i <= 20; i++) { show([handAt(0.01, 0.5 - i * 0.01)]); tick(i * 50); }
    } finally {
      window.removeEventListener(STUDIO_PLANE_EVENT, on);
    }
    expect(sent.some(op => op.kind === 'pan')).toBe(true);
  });

  it('the V scrolls the practice board, never the window behind', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    scrollFrontContent.mockClear();
    const sent: Array<{ kind: string }> = [];
    const on = (e: Event) => sent.push((e as CustomEvent<{ kind: string }>).detail);
    window.addEventListener(STUDIO_PLANE_EVENT, on);
    try {
      for (let i = 0; i <= 20; i++) { show([poseHand({ twoFingers: true, x: 0.4, y: 0.6 - i * 0.01 })]); tick(i * 50); }
    } finally {
      window.removeEventListener(STUDIO_PLANE_EVENT, on);
    }
    expect(sent.some(op => op.kind === 'scroll')).toBe(true);
    expect(scrollFrontContent).not.toHaveBeenCalled();
  });

  it('three fingers held still reach the practice board as the pad', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const sent: Array<{ kind: string }> = [];
    const on = (e: Event) => sent.push((e as CustomEvent<{ kind: string }>).detail);
    window.addEventListener(STUDIO_PLANE_EVENT, on);
    try {
      show([poseHand({ threeFingers: true })]);
      for (let t = 0; t <= 2000; t += 50) tick(t);
    } finally {
      window.removeEventListener(STUDIO_PLANE_EVENT, on);
    }
    expect(sent.filter(op => op.kind === 'pad')).toHaveLength(1);
  });

  it('three fingers held still open no pad', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    show([poseHand({ threeFingers: true })]);
    for (let t = 0; t <= 2000; t += 50) tick(t);
    expect(isGesturePadOpen()).toBe(false);
  });

  it('a POINTING hand resting on a studio button presses it, once', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const button = document.createElement('button');
    button.setAttribute('data-gesture-button', 'next');
    let clicks = 0;
    button.addEventListener('click', () => { clicks++; });
    dockEl = button;
    show([pointingHand()]);
    for (let t = 0; t <= 4000; t += 50) tick(t);
    expect(clicks).toBe(1);
  });

  it('a studio button presses 35 % faster than the pad dwell (« le Suivant plus rapide »)', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const button = document.createElement('button');
    button.setAttribute('data-gesture-button', 'next');
    const at: number[] = [];
    let now = 0;
    button.addEventListener('click', () => { at.push(now); });
    dockEl = button;
    show([pointingHand()]);
    for (now = 0; now <= 2000; now += 50) tick(now);
    expect(at).toHaveLength(1);
    expect(at[0]).toBeLessThanOrEqual(PAD_SELECT_MS * STUDIO_BUTTON_HOLD_FACTOR + 50);
    expect(at[0]).toBeGreaterThanOrEqual(PAD_SELECT_MS * STUDIO_BUTTON_HOLD_FACTOR);
  });

  it('aims with the index fingertip, not the wrist (2026-10-01: « le pointage un doigt »)', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    // The stage asks for the skeleton while it is up.
    acquireGestureLandmarks();
    const asked: Array<[number, number]> = [];
    document.elementFromPoint = (x: number, y: number) => { asked.push([x, y]); return null; };
    // Wrist in the middle, fingertip well up and to the side (raw frame, unmirrored).
    const lm = handAt(OPEN, 0.5, 0.5);
    lm[8] = LM(0.35, 0.3);
    show([lm]);
    tick(0);
    const last = asked.at(-1);
    // Mirrored tip x = 0.65, y = 0.3, through the 0.2..0.8 comfort zone.
    expect(last?.[0]).toBeCloseTo(((0.65 - 0.2) / 0.6) * window.innerWidth, 3);
    expect(last?.[1]).toBeCloseTo(((0.3 - 0.2) / 0.6) * window.innerHeight, 3);
    releaseGestureLandmarks();
  });

  it('a pinch held on the practice target confirms it (the select step)', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const target = document.createElement('div');
    target.setAttribute('data-gesture-practice', '');
    dockEl = target;
    const actions: Array<{ kind: string }> = [];
    const on = (e: Event) => actions.push((e as CustomEvent<{ kind: string }>).detail);
    window.addEventListener(GESTURE_ACTION_EVENT, on);
    try {
      show([handAt(0.01, 0.5)]);
      for (let t = 0; t <= 4000; t += 50) tick(t);
    } finally {
      window.removeEventListener(GESTURE_ACTION_EVENT, on);
    }
    expect(actions.filter(a => a.kind === 'practice')).toHaveLength(1);
  });

  it('a pinch held on a studio button does not press it', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const button = document.createElement('button');
    button.setAttribute('data-gesture-button', 'next');
    let clicks = 0;
    button.addEventListener('click', () => { clicks++; });
    dockEl = button;
    show([handAt(0.01, 0.5)]);
    for (let t = 0; t <= 4000; t += 50) tick(t);
    expect(clicks).toBe(0);
    // Nor fills: a button lit under a pinch would promise a press.
    expect(getGestureCursor().hoverTargetId).toBeNull();
  });

  it('a pointing hand whose index the camera sees end-on (reads folded) still presses', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const button = document.createElement('button');
    button.setAttribute('data-gesture-button', 'next');
    let clicks = 0;
    button.addEventListener('click', () => { clicks++; });
    dockEl = button;
    const lm = pointingHand();
    lm[8] = LM(0.5, 0.5 + 0.08);   // the index tip foreshortened onto its knuckle
    show([lm]);
    for (let t = 0; t <= 4000; t += 50) tick(t);
    expect(clicks).toBe(1);
  });

  it('an open hand at rest on a studio button presses nothing (verifier pass, 2026-10-01)', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const button = document.createElement('button');
    button.setAttribute('data-gesture-button', 'next');
    let clicks = 0;
    button.addEventListener('click', () => { clicks++; });
    dockEl = button;
    show([handAt(OPEN, 0.5)]);
    for (let t = 0; t <= 4000; t += 50) tick(t);
    expect(clicks).toBe(0);
    // Nor lights it: a filling button under a resting hand promises a press.
    expect(getGestureCursor().hoverTargetId).toBeNull();
  });

  it('an open hand on the practice target does not tick a step that asks for a pinch', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const target = document.createElement('div');
    target.setAttribute('data-gesture-practice', '');
    dockEl = target;
    const actions: Array<{ kind: string }> = [];
    const on = (e: Event) => actions.push((e as CustomEvent<{ kind: string }>).detail);
    window.addEventListener(GESTURE_ACTION_EVENT, on);
    try {
      show([handAt(OPEN, 0.5)]);
      for (let t = 0; t <= 4000; t += 50) tick(t);
    } finally {
      window.removeEventListener(GESTURE_ACTION_EVENT, on);
    }
    expect(actions.filter(a => a.kind === 'practice')).toHaveLength(0);
  });

  it('a button WITHOUT the studio attribute is never pressed', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const button = document.createElement('button');
    let clicks = 0;
    button.addEventListener('click', () => { clicks++; });
    dockEl = button;
    show([handAt(OPEN, 0.5)]);
    for (let t = 0; t <= 4000; t += 50) tick(t);
    expect(clicks).toBe(0);
  });
});

describe('opening the studio', () => {
  it('closes a real app pad left open: it would own every frame, unseen', () => {
    setGesturePadOpen(true);
    acquireGestureStudio();
    try {
      expect(isGesturePadOpen()).toBe(false);
    } finally {
      releaseGestureStudio();
    }
  });
});

describe('with the studio closed, its buttons are not aimed', () => {
  it('a studio button under the hand is not pressed', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const button = document.createElement('button');
    button.setAttribute('data-gesture-button', 'next');
    let clicks = 0;
    button.addEventListener('click', () => { clicks++; });
    dockEl = button;
    show([handAt(OPEN, 0.5)]);
    for (let t = 0; t <= 4000; t += 50) tick(t);
    expect(clicks).toBe(0);
  });
});

// ── doc 106 §32, lot 2: a taught pose fires the front app's own action ───────

describe("a pose taught for an app's action fires it, in that app only", () => {
  const offs: Array<() => void> = [];
  afterEach(() => { while (offs.length) offs.pop()?.(); setCanvasNeutralized(false); });

  /** The pointing hand's shape, as the engine reads it, taught for `key`. */
  function taughtPointing(key: string): LearnedGestures {
    const shape = observationFromResult({
      landmarks: [pointingHand()], worldLandmarks: [], handedness: [handedness('Right')], handednesses: [handedness('Right')],
    }, 0).hands[0]?.shape;
    const g = shape ? learnedFromSamples([shape, shape, shape], null) : null;
    if (!g) throw new Error('fixture');
    return { [key]: g } as LearnedGestures;
  }

  function atlas(appId = 'body-atlas') {
    const seen: GestureMessage[] = [];
    offs.push(registerGestureClient('atlas-win', { takes: [], appId, actions: ['explode'], receive: m => { seen.push(m); return true; } }));
    return seen;
  }

  it('held in front of the app: the action, once, while the pose stays', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    engine.setLearned(taughtPointing('app:body-atlas#explode'));
    const seen = atlas();
    setCanvasNeutralized(true, 'atlas-win');
    show([pointingHand()]);
    for (let t = 0; t <= 2000; t += 50) tick(t);
    expect(seen).toEqual([{ kind: 'action', id: 'explode' }]);
  });

  it('nothing when the app is not in front, or when the pose was taught for another app', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    engine.setLearned(taughtPointing('app:someone-else#explode'));
    const seen = atlas();
    setCanvasNeutralized(true, 'atlas-win');
    show([pointingHand()]);
    for (let t = 0; t <= 2000; t += 50) tick(t);
    expect(seen).toEqual([]);

    engine.setLearned(taughtPointing('app:body-atlas#explode'));
    setCanvasNeutralized(false);
    for (let t = 2050; t <= 4000; t += 50) tick(t);
    expect(seen).toEqual([]);
  });
});
