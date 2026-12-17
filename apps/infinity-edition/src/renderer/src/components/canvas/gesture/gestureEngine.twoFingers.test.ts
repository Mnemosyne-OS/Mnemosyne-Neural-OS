// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * gestureEngine.twoFingers.test.ts — doc 106 §29: the two-fingers pose opens
 * the pad and scrolls, the open pad owns the hand, and the fullscreen neural
 * map takes pan, zoom and recentre. Same fake camera and tracker as
 * gestureEngine.test.ts.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { HandLandmarkerResult, NormalizedLandmark, Category } from '@mediapipe/tasks-vision';
import { REFERENCE_HAND_SCALE } from './handObservation';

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

import { GestureEngine, type EngineSettings } from './gestureEngine';
import { getGestureEngineStatus, setGestureEngineStatus, GESTURE_ACTION_EVENT, type GestureAction } from './gestureEngineStatus';
import { publishGestureDebugStream } from './gestureDebugStatus';
import { CANVAS_LAUNCH_EVENT, CANVAS_NUDGE_EVENT, CANVAS_ZOOM_NUDGE_EVENT, CANVAS_RECENTER_EVENT, CANVAS_DESKTOP_STEP_EVENT, setCanvasNeutralized } from '../canvasPan';
import { getGestureCursor } from './gestureCursorStatus';
import { setGesturePadOpen, isGesturePadOpen, PAD_CLOSE_ID } from './gesturePadStatus';
import { NEURAL_WIDGET_ID } from './gestureTargets';
import { registerGestureClient, type GestureMessage, type StandardGesture } from './gestureClients';

/** A map on the neural window, declaring what the 3D view declares. */
function fakeMap(receive: (m: GestureMessage) => boolean, takes: StandardGesture[] = ['orbit', 'depth', 'zoom', 'recenter']): () => void {
  return registerGestureClient(NEURAL_WIDGET_ID, { takes, receive });
}
import { WINDOW_OP_EVENT, windowOpFromEvent } from '../../../lib/keybindings';
import { acquireGestureStudio, releaseGestureStudio, STUDIO_PLANE_EVENT } from './gestureStudioStatus';
import { WINDOW_GRIP_EVENT, GESTURE_WINDOW_MOVE_EVENT } from './windowGrip';

// ── Fakes ────────────────────────────────────────────────────────────────────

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
/** One hand at the frame centre; `pinch` is the raw thumb–index distance
 *  (the palm is at the reference scale, so it reads back unchanged). */
function handAt(pinch: number, cx = 0.5): NormalizedLandmark[] {
  const lm = Array.from({ length: 21 }, () => LM(cx, 0.5));
  lm[4] = LM(cx, 0.5);
  lm[8] = LM(cx + pinch, 0.5);
  lm[9] = LM(cx, 0.5 + REFERENCE_HAND_SCALE);
  return lm;
}
const handedness = (): Category[] => [{ score: 0.95, index: 0, categoryName: 'Right', displayName: 'Right' }];
function showHand(pinch: number | null): void {
  currentResult = pinch === null
    ? { landmarks: [], worldLandmarks: [], handedness: [], handednesses: [] }
    : { landmarks: [handAt(pinch)], worldLandmarks: [], handedness: [handedness()], handednesses: [handedness()] };
}
const CLOSED = 0.01;   // < pinchClose 0.045
const OPEN = 0.12;     // > pinchOpen 0.075

const SETTINGS = (cameraId: string, patch: Partial<EngineSettings> = {}): EngineSettings => ({
  cameraId, sensitivity: 1, calibration: null,
  assignments: { recenter: 'twoHand', desktopSwitch: 'twoHand', select: 'pinch' },
  ...patch,
});

// ── Environment ──────────────────────────────────────────────────────────────

let now = 0;
let rafCallbacks: FrameRequestCallback[] = [];
let getUserMedia: ReturnType<typeof vi.fn>;
let dockEl: HTMLElement | null = null;

/** One camera frame at time `t`: every scheduled callback runs once. */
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
  // jsdom's <video> never loads: pretend the first frame is already there.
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
});

// ── doc 106 §29: two fingers, the pad, the fullscreen map ────────────────────

/** One hand at (x, y) in the mirrored frame, as the engine reads it. */
function showPose(opts: { x?: number; y?: number; pinch?: number; twoFingers?: boolean; threeFingers?: boolean }): void {
  const x = opts.x ?? 0.5;
  const y = opts.y ?? 0.5;
  const lm = handAt(opts.pinch ?? OPEN, 1 - x);
  for (const p of lm) p.y = y;
  lm[9] = LM(1 - x, y + REFERENCE_HAND_SCALE);
  if (opts.twoFingers) {
    // index and middle out, ring and pinky curled, measured from the wrist (0)
    lm[0] = LM(1 - x, y + 0.2);
    lm[6] = LM(1 - x, y + 0.05); lm[8] = LM(1 - x, y - 0.1);
    lm[10] = LM(1 - x, y + 0.05); lm[12] = LM(1 - x, y - 0.1);
    lm[14] = LM(1 - x, y + 0.05); lm[16] = LM(1 - x, y + 0.08);
    lm[18] = LM(1 - x, y + 0.05); lm[20] = LM(1 - x, y + 0.08);
  }
  if (opts.threeFingers) {
    // index, middle and ring out, pinky curled
    lm[0] = LM(1 - x, y + 0.2);
    lm[6] = LM(1 - x, y + 0.05); lm[8] = LM(1 - x, y - 0.1);
    lm[10] = LM(1 - x, y + 0.05); lm[12] = LM(1 - x, y - 0.1);
    lm[14] = LM(1 - x, y + 0.05); lm[16] = LM(1 - x, y - 0.1);
    lm[18] = LM(1 - x, y + 0.05); lm[20] = LM(1 - x, y + 0.08);
  }
  currentResult = { landmarks: [lm], worldLandmarks: [], handedness: [handedness()], handednesses: [handedness()] };
}

describe('three fingers held still open the pad, and close it (split from the V, 2026-10-01)', () => {
  afterEach(() => setGesturePadOpen(false));

  it('opens once per pose, and a second pose closes it', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    showPose({ threeFingers: true });
    for (let t = 0; t <= 1500; t += 50) tick(t);
    expect(isGesturePadOpen()).toBe(true);
    showPose({});
    for (let t = 1550; t <= 1700; t += 50) tick(t);
    expect(isGesturePadOpen()).toBe(true);
    showPose({ threeFingers: true });
    for (let t = 1750; t <= 3000; t += 50) tick(t);
    expect(isGesturePadOpen()).toBe(false);
  });

  it('a V held still opens nothing', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    showPose({ twoFingers: true });
    for (let t = 0; t <= 3000; t += 50) tick(t);
    expect(isGesturePadOpen()).toBe(false);
  });

  it('a V raised, held a second, then moved scrolls (the lost scroll of 2026-10-01)', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    showPose({ twoFingers: true, y: 0.6 });
    for (let t = 0; t <= 1000; t += 50) tick(t);
    showPose({ twoFingers: true, y: 0.55 });
    tick(1050);
    showPose({ twoFingers: true, y: 0.5 });
    tick(1100);
    expect(scrollFrontContent).toHaveBeenCalled();
    expect(isGesturePadOpen()).toBe(false);
  });

  it('the pad closes with the camera', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    setGesturePadOpen(true);
    engine.stop();
    expect(isGesturePadOpen()).toBe(false);
  });
});

describe('two fingers moving scroll the front content', () => {
  it('scrolls by the hand travel, downward for a hand going up', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    showPose({ twoFingers: true, y: 0.6 });
    tick(0);
    showPose({ twoFingers: true, y: 0.5 });
    tick(50);
    showPose({ twoFingers: true, y: 0.45 });
    tick(100);
    expect(scrollFrontContent).toHaveBeenCalled();
    const total = scrollFrontContent.mock.calls.reduce((s, c) => s + (c[0] as number), 0);
    expect(total).toBeGreaterThan(0);
    expect(getGestureEngineStatus().kind).toBe('scrolling');
    expect(isGesturePadOpen()).toBe(false);
  });

  it('a two-finger hand never pans the plane', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const nudges: unknown[] = [];
    const on = (e: Event) => nudges.push((e as CustomEvent).detail);
    window.addEventListener(CANVAS_NUDGE_EVENT, on);
    try {
      showPose({ twoFingers: true, pinch: CLOSED, y: 0.6 });
      for (let t = 0; t <= 400; t += 50) { showPose({ twoFingers: true, pinch: CLOSED, y: 0.6 - t / 4000 }); tick(t); }
    } finally {
      window.removeEventListener(CANVAS_NUDGE_EVENT, on);
    }
    expect(nudges).toEqual([]);
    expect(getGestureEngineStatus().kind).not.toBe('grabbing');
  });
});

describe('a two-finger hand belongs to the pose only', () => {
  afterEach(() => setGesturePadOpen(false));

  it('held still, it never counts as the open hand that recentres', async () => {
    const engine = new GestureEngine();
    await startTracking(engine, SETTINGS('cam', {
      assignments: { recenter: 'oneHand', desktopSwitch: 'twoHand', select: 'pinch' },
    }));
    const recenters: unknown[] = [];
    const on = () => recenters.push(1);
    window.addEventListener(CANVAS_RECENTER_EVENT, on);
    try {
      showPose({ twoFingers: true });
      for (let t = 0; t <= 2500; t += 50) tick(t);
    } finally {
      window.removeEventListener(CANVAS_RECENTER_EVENT, on);
    }
    expect(recenters).toEqual([]);
  });

  it('three fingers held still open the pad and never count as the open hand that recentres', async () => {
    // Three extended fingers also read as an open hand: the pose must claim
    // the hand, or the one-hand recentre would fire first.
    const engine = new GestureEngine();
    await startTracking(engine, SETTINGS('cam', {
      assignments: { recenter: 'oneHand', desktopSwitch: 'twoHand', select: 'pinch' },
    }));
    const recenters: unknown[] = [];
    const on = () => recenters.push(1);
    window.addEventListener(CANVAS_RECENTER_EVENT, on);
    try {
      showPose({ threeFingers: true });
      for (let t = 0; t <= 2500; t += 50) tick(t);
    } finally {
      window.removeEventListener(CANVAS_RECENTER_EVENT, on);
    }
    expect(recenters).toEqual([]);
    expect(isGesturePadOpen()).toBe(true);
  });
});

describe('three fingers swiped sideways', () => {
  afterEach(() => setGesturePadOpen(false));

  it('never switch desktop, even with the one-hand swipe assigned', async () => {
    // A moving three-finger hand never holds still long enough for the pad,
    // and it also reads as an open hand: the pose must claim it anyway.
    const engine = new GestureEngine();
    await startTracking(engine, SETTINGS('cam', {
      assignments: { recenter: 'twoHand', desktopSwitch: 'oneHand', select: 'pinch' },
    }));
    const steps: unknown[] = [];
    const on = (e: Event) => steps.push((e as CustomEvent).detail);
    window.addEventListener(CANVAS_DESKTOP_STEP_EVENT, on);
    try {
      for (let i = 0; i <= 8; i++) {
        showPose({ threeFingers: true, x: 0.25 + i * 0.07 });
        tick(i * 40);
      }
    } finally {
      window.removeEventListener(CANVAS_DESKTOP_STEP_EVENT, on);
    }
    expect(steps).toEqual([]);
    expect(isGesturePadOpen()).toBe(false);
  });
});

describe('the scroll clutch: fold the fingers to bring the hand back (2026-10-01)', () => {
  it('folding the fingers neither pans nor closes, and the V picks the scroll up again at once', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    scrollFrontContent.mockClear();
    const nudges: unknown[] = [];
    const ops: unknown[] = [];
    const onNudge = (e: Event) => nudges.push((e as CustomEvent).detail);
    const onOp = (e: Event) => { if (windowOpFromEvent(e)) ops.push(1); };
    window.addEventListener(CANVAS_NUDGE_EVENT, onNudge);
    window.addEventListener(WINDOW_OP_EVENT, onOp);
    try {
      // Stroke 1: the V goes up.
      for (let i = 0; i <= 8; i++) { showPose({ twoFingers: true, y: 0.6 - i * 0.02 }); tick(i * 50); }
      const afterStroke = scrollFrontContent.mock.calls.length;
      expect(afterStroke).toBeGreaterThan(0);
      // Folded into a fist, held a moment while the human decides: a fist
      // held still is the close gesture, and must not close anything here.
      for (let i = 0; i <= 14; i++) {
        currentResult = { landmarks: [fistHand(0.5)], worldLandmarks: [], handedness: [handedness()], handednesses: [handedness()] };
        tick(450 + i * 50);
      }
      expect(scrollFrontContent.mock.calls.length).toBe(afterStroke);
      // Stroke 2: the V again, its first small move already scrolls.
      showPose({ twoFingers: true, y: 0.6 }); tick(1200);
      showPose({ twoFingers: true, y: 0.59 }); tick(1250);
      expect(scrollFrontContent.mock.calls.length).toBeGreaterThan(afterStroke);
    } finally {
      window.removeEventListener(CANVAS_NUDGE_EVENT, onNudge);
      window.removeEventListener(WINDOW_OP_EVENT, onOp);
    }
    expect(nudges).toEqual([]);
    expect(ops).toEqual([]);
  });
});

describe('a two-finger hand swiped sideways', () => {
  afterEach(() => setGesturePadOpen(false));

  it('never switches desktop, even with the one-hand swipe assigned', async () => {
    // Sideways travel neither scrolls nor breaks the pad hold; if the other
    // gestures read this hand, the one-hand swipe would take it.
    const engine = new GestureEngine();
    await startTracking(engine, SETTINGS('cam', {
      assignments: { recenter: 'twoHand', desktopSwitch: 'oneHand', select: 'pinch' },
    }));
    const steps: unknown[] = [];
    const on = (e: Event) => steps.push((e as CustomEvent).detail);
    window.addEventListener(CANVAS_DESKTOP_STEP_EVENT, on);
    try {
      for (let i = 0; i <= 8; i++) {
        showPose({ twoFingers: true, x: 0.25 + i * 0.07 });
        tick(i * 40);
      }
    } finally {
      window.removeEventListener(CANVAS_DESKTOP_STEP_EVENT, on);
    }
    expect(steps).toEqual([]);
  });
});

describe('the open pad owns the hand', () => {
  afterEach(() => setGesturePadOpen(false));

  function tileAt(id: string): void {
    const tile = document.createElement('button');
    tile.setAttribute('data-gesture-pad-item', id);
    dockEl = tile;
  }

  it('resting on a tile launches it and closes the pad', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const launches: unknown[] = [];
    const on = (e: Event) => launches.push((e as CustomEvent).detail);
    window.addEventListener(CANVAS_LAUNCH_EVENT, on);
    try {
      setGesturePadOpen(true);
      tileAt('notes');
      showPose({ pinch: CLOSED });
      for (let t = 0; t <= 1600; t += 50) tick(t);
    } finally {
      window.removeEventListener(CANVAS_LAUNCH_EVENT, on);
    }
    expect(launches).toEqual(['notes']);
    expect(isGesturePadOpen()).toBe(false);
  });

  it('waits the hold time the settings give, not a fixed one', async () => {
    const launches: unknown[] = [];
    const on = (e: Event) => launches.push((e as CustomEvent).detail);
    window.addEventListener(CANVAS_LAUNCH_EVENT, on);
    try {
      // Default (1.4 s): still resting at 1.2 s, nothing opened.
      const engine = new GestureEngine();
      await startTracking(engine);
      setGesturePadOpen(true);
      tileAt('notes');
      showPose({ pinch: CLOSED });
      for (let t = 0; t <= 1200; t += 50) tick(t);
      expect(launches).toEqual([]);
      expect(isGesturePadOpen()).toBe(true);

      // A shorter setting, applied live. The hand moves to another tile and
      // back first, so this rest starts at 2.0 s: 0.8 s on the tile, under
      // the default 1.4 s and over the 0.6 s now set.
      engine.setPadHoldMs(600);
      tileAt('elsewhere');
      tick(1900);
      tileAt('notes');
      for (let t = 2000; t <= 2800; t += 50) tick(t);
      expect(launches).toEqual(['notes']);
    } finally {
      window.removeEventListener(CANVAS_LAUNCH_EVENT, on);
    }
  });

  it('the close tile closes without launching', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const launches: unknown[] = [];
    const on = (e: Event) => launches.push((e as CustomEvent).detail);
    window.addEventListener(CANVAS_LAUNCH_EVENT, on);
    try {
      setGesturePadOpen(true);
      tileAt(PAD_CLOSE_ID);
      showPose({});
      for (let t = 0; t <= 1600; t += 50) tick(t);
    } finally {
      window.removeEventListener(CANVAS_LAUNCH_EVENT, on);
    }
    expect(launches).toEqual([]);
    expect(isGesturePadOpen()).toBe(false);
  });

  it('a pinch on the open pad does not pan the plane', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const nudges: unknown[] = [];
    const on = (e: Event) => nudges.push((e as CustomEvent).detail);
    window.addEventListener(CANVAS_NUDGE_EVENT, on);
    try {
      setGesturePadOpen(true);
      showPose({});
      for (let t = 0; t <= 200; t += 50) tick(t);
      for (let t = 250; t <= 600; t += 50) { showPose({ pinch: CLOSED, x: 0.3 + t / 2000 }); tick(t); }
    } finally {
      window.removeEventListener(CANVAS_NUDGE_EVENT, on);
    }
    expect(nudges).toEqual([]);
  });

  it('aims through the comfort zone: the middle of the frame reaches the screen corner', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    setGesturePadOpen(true);
    const seen: Array<{ x: number; y: number }> = [];
    document.elementFromPoint = (x: number, y: number) => { seen.push({ x, y }); return null; };
    showPose({ x: 0.2, y: 0.2 });
    tick(0);
    expect(seen.at(-1)).toEqual({ x: 0, y: 0 });
  });
});

describe('the fullscreen neural map takes pan, zoom and recentre', () => {
  afterEach(() => setCanvasNeutralized(false));

  it('a pan goes to the map, not the plane', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    setCanvasNeutralized(true, 'neural');
    const nudges: unknown[] = [];
    const map: GestureMessage[] = [];
    const onNudge = (e: Event) => { if ((e as CustomEvent).detail?.phase === 'move') nudges.push(1); };
    const onMap = (r: GestureMessage) => { map.push(r); return true; };
    window.addEventListener(CANVAS_NUDGE_EVENT, onNudge);
    const offMap = fakeMap(onMap);
    try {
      showHand(OPEN);
      for (let t = 0; t <= 200; t += 50) tick(t);
      for (let t = 250; t <= 800; t += 50) { currentResult = { landmarks: [handAt(CLOSED, 0.3 + t / 4000)], worldLandmarks: [], handedness: [handedness()], handednesses: [handedness()] }; tick(t); }
      engine.stop();
    } finally {
      window.removeEventListener(CANVAS_NUDGE_EVENT, onNudge);
      offMap();
    }
    // The 3D view takes the drag as a turn (doc 106 §31.28).
    expect(map.some(r => r.kind === 'orbit')).toBe(true);
    expect(map.some(r => r.kind === 'pan')).toBe(false);
    expect(nudges).toEqual([]);
  });

  it('a view that declares « pan » gets the drag as a move, by its declaration (doc 106 §32.5 rule 6)', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    setCanvasNeutralized(true, 'neural');
    const map: GestureMessage[] = [];
    const offMap = fakeMap(r => { map.push(r); return true; }, ['pan', 'zoom', 'recenter']);
    try {
      showHand(OPEN);
      for (let t = 0; t <= 200; t += 50) tick(t);
      for (let t = 250; t <= 800; t += 50) { currentResult = { landmarks: [handAt(CLOSED, 0.3 + t / 4000)], worldLandmarks: [], handedness: [handedness()], handednesses: [handedness()] }; tick(t); }
      engine.stop();
    } finally {
      offMap();
    }
    expect(map.some(r => r.kind === 'pan')).toBe(true);
    expect(map.some(r => r.kind === 'orbit' || r.kind === 'depth')).toBe(false);
  });

  it('a fullscreen window with no gesture client leaves the drag to the board', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    setCanvasNeutralized(true, 'notes');
    const nudges: unknown[] = [];
    const onNudge = (e: Event) => { if ((e as CustomEvent).detail?.phase === 'move') nudges.push(1); };
    const map: GestureMessage[] = [];
    const offMap = fakeMap(r => { map.push(r); return true; });
    window.addEventListener(CANVAS_NUDGE_EVENT, onNudge);
    try {
      showHand(OPEN);
      for (let t = 0; t <= 200; t += 50) tick(t);
      for (let t = 250; t <= 800; t += 50) { currentResult = { landmarks: [handAt(CLOSED, 0.3 + t / 4000)], worldLandmarks: [], handedness: [handedness()], handednesses: [handedness()] }; tick(t); }
      engine.stop();
    } finally {
      offMap();
      window.removeEventListener(CANVAS_NUDGE_EVENT, onNudge);
    }
    expect(map).toEqual([]);
    expect(nudges.length).toBeGreaterThan(0);
  });

  it('a holding hand that comes closer to the camera brings the 3D view closer (« l\'axe z »)', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    setCanvasNeutralized(true, 'neural');
    const map: GestureMessage[] = [];
    const onMap = (r: GestureMessage) => { map.push(r); return true; };
    const offMap = fakeMap(onMap);
    /** A closed pinch whose palm reads `k` times the reference: k > 1 = closer. */
    const closer = (k: number) => {
      const lm = handAt(CLOSED * k);
      lm[9] = { x: 0.5, y: 0.5 + REFERENCE_HAND_SCALE * k, z: 0, visibility: 1 };
      return lm;
    };
    try {
      showHand(OPEN);
      for (let t = 0; t <= 200; t += 50) tick(t);
      for (let t = 250; t <= 1000; t += 50) {
        const k = 1 + Math.max(0, t - 400) / 2000;
        currentResult = { landmarks: [closer(k)], worldLandmarks: [], handedness: [handedness()], handednesses: [handedness()] };
        tick(t);
      }
      engine.stop();
    } finally {
      offMap();
    }
    const depth = map.filter((r): r is Extract<GestureMessage, { kind: 'depth' }> => r.kind === 'depth');
    expect(depth.length).toBeGreaterThan(0);
    expect(depth.every(r => r.factor > 1)).toBe(true);
  });

  it('on the plane, the hand\'s depth moves nothing', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const map: GestureMessage[] = [];
    const onMap = (r: GestureMessage) => { map.push(r); return true; };
    const offMap = fakeMap(onMap);
    try {
      showHand(OPEN);
      for (let t = 0; t <= 200; t += 50) tick(t);
      for (let t = 250; t <= 1000; t += 50) {
        const lm = handAt(CLOSED);
        lm[9] = { x: 0.5, y: 0.5 + REFERENCE_HAND_SCALE * (1 + t / 2000), z: 0, visibility: 1 };
        currentResult = { landmarks: [lm], worldLandmarks: [], handedness: [handedness()], handednesses: [handedness()] };
        tick(t);
      }
      engine.stop();
    } finally {
      offMap();
    }
    expect(map.filter(r => r.kind === 'depth')).toEqual([]);
  });

  it('a recentre is the map framing itself, applied when the map answered', async () => {
    const engine = new GestureEngine();
    await startTracking(engine, SETTINGS('cam', {
      assignments: { recenter: 'oneHand', desktopSwitch: 'twoHand', select: 'pinch' },
    }));
    setCanvasNeutralized(true, 'neural');
    const actions: GestureAction[] = [];
    const onAction = (e: Event) => actions.push((e as CustomEvent<GestureAction>).detail);
    const onMap = (r: GestureMessage) => r.kind === 'recenter';
    window.addEventListener(GESTURE_ACTION_EVENT, onAction);
    const offMap = fakeMap(onMap);
    try {
      showHand(OPEN);
      for (let t = 0; t <= 2000; t += 50) tick(t);
    } finally {
      window.removeEventListener(GESTURE_ACTION_EVENT, onAction);
      offMap();
    }
    expect(actions).toContainEqual({ kind: 'recenter', applied: true });
  });
});

// ── doc 106 §29.8: the cold review of §29 ────────────────────────────────────

function padTileAt(id: string): void {
  const tile = document.createElement('button');
  tile.setAttribute('data-gesture-pad-item', id);
  dockEl = tile;
}

describe('the pad opened by three fingers, with the fingers kept up (verifier probe, promoted)', () => {
  afterEach(() => setGesturePadOpen(false));

  it('aims and launches with the three fingers still up', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    showPose({ threeFingers: true });
    for (let t = 0; t <= 700; t += 50) tick(t);
    expect(isGesturePadOpen()).toBe(true);
    const launches: unknown[] = [];
    const on = (e: Event) => launches.push((e as CustomEvent).detail);
    window.addEventListener(CANVAS_LAUNCH_EVENT, on);
    try {
      padTileAt('notes');
      showPose({ threeFingers: true, x: 0.45, y: 0.45 });
      tick(750);
      expect(getGestureCursor().visible).toBe(true);
      for (let t = 800; t <= 2300; t += 50) tick(t);
    } finally {
      window.removeEventListener(CANVAS_LAUNCH_EVENT, on);
    }
    expect(launches).toEqual(['notes']);
  });

  it('a V that moves over the open pad scrolls nothing behind it', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    setGesturePadOpen(true);
    for (let i = 0; i <= 10; i++) { showPose({ twoFingers: true, y: 0.6 - i * 0.03 }); tick(i * 50); }
    expect(scrollFrontContent).not.toHaveBeenCalled();
  });

  it('two pinched hands over the open pad zoom nothing behind it', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    setGesturePadOpen(true);
    const zooms: unknown[] = [];
    const on = (e: Event) => zooms.push((e as CustomEvent).detail);
    window.addEventListener(CANVAS_ZOOM_NUDGE_EVENT, on);
    try {
      for (let i = 0; i <= 12; i++) {
        const spread = 0.1 + i * 0.02;
        currentResult = {
          landmarks: [handAt(CLOSED, 0.5 - spread), handAt(CLOSED, 0.5 + spread)], worldLandmarks: [],
          handedness: [handedness(), handedness()], handednesses: [handedness(), handedness()],
        };
        tick(i * 50);
      }
      engine.stop();
    } finally {
      window.removeEventListener(CANVAS_ZOOM_NUDGE_EVENT, on);
    }
    expect(zooms).toEqual([]);
  });

  it('a hand lost over the pad starts the tile hold over', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    setGesturePadOpen(true);
    const launches: unknown[] = [];
    const on = (e: Event) => launches.push((e as CustomEvent).detail);
    window.addEventListener(CANVAS_LAUNCH_EVENT, on);
    try {
      padTileAt('notes');
      showPose({});
      for (let t = 0; t <= 500; t += 50) tick(t);   // 500 ms on the tile
      showHand(null);
      for (let t = 550; t <= 2500; t += 50) tick(t); // gone two seconds
      showPose({});
      tick(2550);                                    // back on the same tile
      tick(2600);
    } finally {
      window.removeEventListener(CANVAS_LAUNCH_EVENT, on);
    }
    expect(launches).toEqual([]);
  });
});

describe('a dock aim interrupted by a V (verifier probe, promoted)', () => {
  it('hides the aiming cursor once the V takes the hand', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    dockEl = document.createElement('button');
    dockEl.setAttribute('data-nav-item', 'notes');
    showPose({});
    for (let t = 0; t <= 100; t += 50) tick(t);
    showPose({ pinch: CLOSED });
    for (let t = 150; t <= 400; t += 50) tick(t);
    expect(getGestureCursor().visible).toBe(true);
    dockEl = null;
    showPose({ twoFingers: true });
    for (let t = 450; t <= 900; t += 50) tick(t);
    expect(getGestureCursor().visible).toBe(false);
  });

  it('a pan in flight is committed where it was, the nudge closed', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const phases: string[] = [];
    const on = (e: Event) => phases.push(String((e as CustomEvent).detail?.phase));
    window.addEventListener(CANVAS_NUDGE_EVENT, on);
    try {
      showHand(OPEN);
      for (let t = 0; t <= 200; t += 50) tick(t);
      for (let t = 250; t <= 600; t += 50) {
        currentResult = { landmarks: [handAt(CLOSED, 0.3 + t / 4000)], worldLandmarks: [], handedness: [handedness()], handednesses: [handedness()] };
        tick(t);
      }
      showPose({ twoFingers: true });
      tick(650);
    } finally {
      window.removeEventListener(CANVAS_NUDGE_EVENT, on);
    }
    expect(phases).toContain('move');
    expect(phases.at(-1)).toBe('end');
  });
});

describe('a scroll says when nothing could scroll', () => {
  it('announces « not applied » once per pose, not every frame', async () => {
    scrollFrontContent.mockResolvedValue(null as never);
    const engine = new GestureEngine();
    await startTracking(engine);
    const seen: GestureAction[] = [];
    const on = (e: Event) => seen.push((e as CustomEvent<GestureAction>).detail);
    window.addEventListener(GESTURE_ACTION_EVENT, on);
    try {
      for (let i = 0; i <= 8; i++) {
        showPose({ twoFingers: true, y: 0.7 - i * 0.03 });
        tick(i * 50);
        await Promise.resolve();
        await Promise.resolve();
      }
    } finally {
      window.removeEventListener(GESTURE_ACTION_EVENT, on);
      scrollFrontContent.mockResolvedValue('window');
    }
    expect(seen.filter(a => a.kind === 'scroll')).toEqual([{ kind: 'scroll', applied: false }]);
  });

  it('a scroll that moves the content announces it once too', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const seen: GestureAction[] = [];
    const on = (e: Event) => seen.push((e as CustomEvent<GestureAction>).detail);
    window.addEventListener(GESTURE_ACTION_EVENT, on);
    try {
      for (let i = 0; i <= 8; i++) {
        showPose({ twoFingers: true, y: 0.7 - i * 0.03 });
        tick(i * 50);
        await Promise.resolve();
        await Promise.resolve();
      }
    } finally {
      window.removeEventListener(GESTURE_ACTION_EVENT, on);
    }
    expect(seen.filter(a => a.kind === 'scroll')).toEqual([{ kind: 'scroll', applied: true }]);
  });
});

describe('the fullscreen neural map takes the zoom too', () => {
  afterEach(() => setCanvasNeutralized(false));

  it('two pinched hands zoom the map, not the plane', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    setCanvasNeutralized(true, 'neural');
    const plane: unknown[] = [];
    const map: GestureMessage[] = [];
    const onPlane = (e: Event) => plane.push((e as CustomEvent).detail);
    const onMap = (r: GestureMessage) => { map.push(r); return true; };
    window.addEventListener(CANVAS_ZOOM_NUDGE_EVENT, onPlane);
    const offMap = fakeMap(onMap);
    try {
      for (let i = 0; i <= 12; i++) {
        const spread = 0.1 + i * 0.02;
        currentResult = {
          landmarks: [handAt(CLOSED, 0.5 - spread), handAt(CLOSED, 0.5 + spread)], worldLandmarks: [],
          handedness: [handedness(), handedness()], handednesses: [handedness(), handedness()],
        };
        tick(i * 50);
      }
      engine.stop();
    } finally {
      window.removeEventListener(CANVAS_ZOOM_NUDGE_EVENT, onPlane);
      offMap();
    }
    expect(map.some(r => r.kind === 'zoom')).toBe(true);
    expect(plane).toEqual([]);
  });
});

// ── 2026-10-01: a closed fist held still closes the window in front ──────────
// (it replaced the finger snap the camera never saw)

/** A fist: all four fingers folded toward the wrist, thumb clear of the index. */
function fistHand(x = 0.5): NormalizedLandmark[] {
  const lm = handAt(OPEN, 1 - x);
  lm[0] = LM(1 - x, 0.7);
  for (const [pip, tip] of [[6, 8], [10, 12], [14, 16], [18, 20]] as const) {
    lm[pip] = LM(1 - x, 0.55);
    lm[tip] = LM(1 - x, 0.58);
  }
  lm[4] = LM(1 - x + 0.12, 0.55);
  return lm;
}

describe('a closed fist closes the window in front', () => {
  async function fistAgainst(answer: { done: boolean; label?: string; reason?: 'no-target' }, frames: (t: number) => NormalizedLandmark[], until = 1500) {
    const ops: unknown[] = [];
    const onOp = (e: Event) => {
      const req = windowOpFromEvent(e);
      if (!req) return;
      ops.push(req.op);
      req.result = answer;
    };
    const actions: GestureAction[] = [];
    const onAction = (e: Event) => actions.push((e as CustomEvent<GestureAction>).detail);
    window.addEventListener(WINDOW_OP_EVENT, onOp);
    window.addEventListener(GESTURE_ACTION_EVENT, onAction);
    try {
      const engine = new GestureEngine();
      await startTracking(engine);
      for (let t = 0; t <= until; t += 50) {
        currentResult = { landmarks: [frames(t)], worldLandmarks: [], handedness: [handedness()], handednesses: [handedness()] };
        tick(t);
      }
    } finally {
      window.removeEventListener(WINDOW_OP_EVENT, onOp);
      window.removeEventListener(GESTURE_ACTION_EVENT, onAction);
    }
    return { ops, actions };
  }

  it('held still: asks the board to close the window in front, once, and says which one', async () => {
    const { ops, actions } = await fistAgainst({ done: true, label: 'Notes' }, () => fistHand());
    expect(ops).toEqual(['close']);
    expect(actions).toContainEqual({ kind: 'close', applied: true, label: 'Notes' });
  });

  it('says so when nothing was open', async () => {
    const { actions } = await fistAgainst({ done: false, reason: 'no-target' }, () => fistHand());
    expect(actions).toContainEqual({ kind: 'close', applied: false });
  });

  it('a fist on the move closes nothing', async () => {
    const { ops } = await fistAgainst({ done: true }, t => fistHand(0.2 + t / 2500));
    expect(ops).toEqual([]);
  });

  it('a pan whose grip tightens into a fist never closes a window', async () => {
    // Pinch and move: the pan holds the plane. Then the other fingers fold
    // too, the thumb still on the index: still a pan, never a close.
    const { ops } = await fistAgainst({ done: true }, t => {
      if (t < 500) return handAt(CLOSED, 0.4 + t / 2000);
      const lm = fistHand(0.35);
      lm[4] = lm[8]!;
      return lm;
    }, 2500);
    expect(ops).toEqual([]);
  });

  it('a pinch with the other fingers curled is a pinch: it pans, it closes nothing (« sélection marche plus »)', async () => {
    const nudges: unknown[] = [];
    const on = (e: Event) => nudges.push((e as CustomEvent).detail);
    window.addEventListener(CANVAS_NUDGE_EVENT, on);
    let ops: unknown[] = [];
    try {
      ({ ops } = await fistAgainst({ done: true }, t => {
        const lm = fistHand(0.4 + t / 3000);
        lm[4] = lm[8]!;   // thumb on the index tip
        return lm;
      }, 2000));
    } finally {
      window.removeEventListener(CANVAS_NUDGE_EVENT, on);
    }
    expect(ops).toEqual([]);
    expect(nudges.length).toBeGreaterThan(0);
  });

  it('an open hand closes nothing', async () => {
    const { ops } = await fistAgainst({ done: true }, () => handAt(OPEN));
    expect(ops).toEqual([]);
  });
});

// ── 2026-10-01 verifier pass: the studio sends NOTHING to the real board ────
// Only the pan was tested; each of these was a surviving mutant (Z13-Z17).

describe('while the gesture studio is open, the real board never moves', () => {
  beforeEach(() => acquireGestureStudio());
  afterEach(() => releaseGestureStudio());

  /** Events of `name` dispatched while `run` runs. */
  async function during(names: string[], run: () => Promise<void> | void): Promise<Record<string, unknown[]>> {
    const got: Record<string, unknown[]> = Object.fromEntries(names.map(n => [n, []]));
    const handlers = names.map(n => [n, (e: Event) => got[n]?.push((e as CustomEvent).detail)] as const);
    for (const [n, h] of handlers) window.addEventListener(n, h);
    try { await run(); } finally { for (const [n, h] of handlers) window.removeEventListener(n, h); }
    return got;
  }
  const kinds = (ops: unknown[]) => ops.map(o => (o as { kind: string }).kind);

  it('two pinched hands spreading zoom the practice board, not the board', async () => {
    const got = await during([CANVAS_ZOOM_NUDGE_EVENT, STUDIO_PLANE_EVENT], async () => {
      const engine = new GestureEngine();
      await startTracking(engine);
      for (let i = 0; i <= 12; i++) {
        const spread = 0.1 + i * 0.02;
        currentResult = {
          landmarks: [handAt(CLOSED, 0.5 - spread), handAt(CLOSED, 0.5 + spread)], worldLandmarks: [],
          handedness: [handedness(), handedness()], handednesses: [handedness(), handedness()],
        };
        tick(i * 50);
      }
      engine.stop();
    });
    expect(got[CANVAS_ZOOM_NUDGE_EVENT]).toEqual([]);
    expect(kinds(got[STUDIO_PLANE_EVENT] ?? [])).toContain('zoom');
  });

  it('a held open hand recentres the practice board, not the board', async () => {
    const got = await during([CANVAS_RECENTER_EVENT, STUDIO_PLANE_EVENT], async () => {
      const engine = new GestureEngine();
      await startTracking(engine, SETTINGS('cam', { assignments: { recenter: 'oneHand', desktopSwitch: 'twoHand', select: 'pinch' } }));
      showHand(OPEN);
      for (let t = 0; t <= 4000; t += 50) tick(t);
    });
    expect(got[CANVAS_RECENTER_EVENT]).toEqual([]);
    expect(kinds(got[STUDIO_PLANE_EVENT] ?? [])).toContain('recenter');
  });

  it('a one-hand swipe switches the practice board, not the board', async () => {
    const got = await during([CANVAS_DESKTOP_STEP_EVENT, STUDIO_PLANE_EVENT], async () => {
      const engine = new GestureEngine();
      await startTracking(engine, SETTINGS('cam', { assignments: { recenter: 'twoHand', desktopSwitch: 'oneHand', select: 'pinch' } }));
      for (let i = 0; i <= 8; i++) { showPose({ x: 0.25 + i * 0.07 }); tick(i * 40); }
    });
    expect(got[CANVAS_DESKTOP_STEP_EVENT]).toEqual([]);
    expect(kinds(got[STUDIO_PLANE_EVENT] ?? [])).toContain('desktop');
  });

  it('a fist closes a window of the practice board, never a real one', async () => {
    const got = await during([WINDOW_OP_EVENT, STUDIO_PLANE_EVENT], async () => {
      const engine = new GestureEngine();
      await startTracking(engine);
      for (let t = 0; t <= 1500; t += 50) {
        currentResult = { landmarks: [fistHand()], worldLandmarks: [], handedness: [handedness()], handednesses: [handedness()] };
        tick(t);
      }
    });
    expect(got[WINDOW_OP_EVENT]).toEqual([]);
    expect(kinds(got[STUDIO_PLANE_EVENT] ?? [])).toContain('close');
  });

  it('a pinch held on a dock icon launches nothing behind the stage', async () => {
    const got = await during([CANVAS_LAUNCH_EVENT], async () => {
      const engine = new GestureEngine();
      await startTracking(engine);
      dockEl = document.createElement('button');
      dockEl.setAttribute('data-nav-item', 'chat');
      showHand(CLOSED);
      for (let t = 0; t <= 4000; t += 50) tick(t);
    });
    expect(got[CANVAS_LAUNCH_EVENT]).toEqual([]);
  });

  it('the V keeps the aim on screen, so the board knows which note it scrolls', async () => {
    const visibleAtScroll: boolean[] = [];
    const on = (e: Event) => {
      if ((e as CustomEvent<{ kind: string }>).detail.kind === 'scroll') visibleAtScroll.push(getGestureCursor().visible);
    };
    window.addEventListener(STUDIO_PLANE_EVENT, on);
    try {
      const engine = new GestureEngine();
      await startTracking(engine);
      for (let i = 0; i <= 30; i++) { showPose({ twoFingers: true, y: 0.6 - i * 0.008 }); tick(i * 50); }
    } finally {
      window.removeEventListener(STUDIO_PLANE_EVENT, on);
    }
    expect(visibleAtScroll.length).toBeGreaterThan(0);
    expect(visibleAtScroll.every(Boolean)).toBe(true);
  });
});

// ── 2026-10-01: a window carried by its corner ───────────────────────────────

describe('a pinch on a window corner moves that window, not the board', () => {
  afterEach(() => { document.body.innerHTML = ''; });

  /**
   * A window whose top-left corner is under the FINGERTIP of the open hand
   * whose wrist is at (hx, hy): showPose's index tip sits OPEN (0.12) to the
   * wrist's left once mirrored.
   */
  function windowAt(id: string, hx: number, hy: number): void {
    const el = document.createElement('div');
    el.setAttribute('data-widget-id', id);
    const left = (hx - OPEN) * window.innerWidth;
    const top = hy * window.innerHeight;
    el.getBoundingClientRect = () => ({ left, top, width: 300, height: 200, right: left + 300, bottom: top + 200, x: left, y: top, toJSON: () => ({}) });
    document.body.appendChild(el);
  }

  async function carry(open: { x: number; y: number }, aimScale = 1, closing: NormalizedLandmark[][] = []) {
    const moves: Array<{ id: string; phase: string; dx: number; dy: number }> = [];
    const nudges: unknown[] = [];
    const grips: Array<{ id: string | null; locked: boolean }> = [];
    const onMove = (e: Event) => moves.push((e as CustomEvent).detail);
    // Board MOVES only: the « end » that closes a nudge moves nothing.
    const onNudge = (e: Event) => { const d = (e as CustomEvent<{ phase: string }>).detail; if (d.phase === 'move') nudges.push(d); };
    const onGrip = (e: Event) => grips.push((e as CustomEvent).detail);
    window.addEventListener(GESTURE_WINDOW_MOVE_EVENT, onMove);
    window.addEventListener(CANVAS_NUDGE_EVENT, onNudge);
    window.addEventListener(WINDOW_GRIP_EVENT, onGrip);
    try {
      const engine = new GestureEngine();
      engine.setAimScale(aimScale);
      await startTracking(engine);
      // Pointing: the aim reaches the corner, the ring is offered.
      showPose({ x: open.x, y: open.y }); tick(0);
      showPose({ x: open.x, y: open.y }); tick(50);
      // The pinch closing, when given: the frames in between.
      closing.forEach((lm, i) => {
        currentResult = { landmarks: [lm], worldLandmarks: [], handedness: [handedness()], handednesses: [handedness()] };
        tick(60 + i * 10);
      });
      // Pinch, move, release.
      for (let i = 0; i <= 10; i++) { showPose({ x: open.x + i * 0.02, y: open.y, pinch: CLOSED }); tick(100 + i * 50); }
      showPose({ x: open.x + 0.2, y: open.y }); tick(700);
      for (let t = 750; t <= 1200; t += 50) tick(t);
    } finally {
      window.removeEventListener(GESTURE_WINDOW_MOVE_EVENT, onMove);
      window.removeEventListener(CANVAS_NUDGE_EVENT, onNudge);
      window.removeEventListener(WINDOW_GRIP_EVENT, onGrip);
    }
    return { moves, nudges, grips };
  }

  it('the ring is offered, then held; the window takes every delta; the board none', async () => {
    windowAt('notes', 0.5, 0.5);
    const { moves, nudges, grips } = await carry({ x: 0.5, y: 0.5 });
    expect(grips.some(g => g.id === 'notes' && !g.locked)).toBe(true);
    expect(grips.some(g => g.id === 'notes' && g.locked)).toBe(true);
    expect(moves[0]).toMatchObject({ id: 'notes', phase: 'start' });
    expect(moves.filter(m => m.phase === 'move').length).toBeGreaterThan(0);
    expect(moves.at(-1)).toMatchObject({ id: 'notes', phase: 'end' });
    expect(nudges).toEqual([]);
    expect(grips.at(-1)?.id).toBeNull();
  });

  it('a pinch that folds the index on its way (a fist for two frames) still takes the window (field report: « ça pince pas »)', async () => {
    windowAt('notes', 0.5, 0.5);
    const { moves, nudges } = await carry({ x: 0.5, y: 0.5 }, 1, [fistHand(0.5), fistHand(0.5)]);
    expect(moves[0]).toMatchObject({ id: 'notes', phase: 'start' });
    expect(nudges).toEqual([]);
  });

  it('hands drawn twice as big: the grip is where the DRAWN fingertip is', async () => {
    // Tip OPEN to the wrist's left, drawn at twice that distance.
    windowAt('notes', 0.5 - OPEN, 0.5);
    const { moves } = await carry({ x: 0.5, y: 0.5 }, 2);
    expect(moves[0]).toMatchObject({ id: 'notes', phase: 'start' });
  });

  it('the corner under the WRIST offers nothing: the finger aims', async () => {
    const el = document.createElement('div');
    el.setAttribute('data-widget-id', 'notes');
    const left = 0.5 * window.innerWidth;
    const top = 0.5 * window.innerHeight;
    el.getBoundingClientRect = () => ({ left, top, width: 300, height: 200, right: left + 300, bottom: top + 200, x: left, y: top, toJSON: () => ({}) });
    document.body.appendChild(el);
    const { moves } = await carry({ x: 0.5, y: 0.5 });
    expect(moves).toEqual([]);
  });

  it('a pinch away from any corner pans the board as before', async () => {
    windowAt('notes', 0.1, 0.1);
    const { moves, nudges } = await carry({ x: 0.5, y: 0.5 });
    expect(moves).toEqual([]);
    expect(nudges.length).toBeGreaterThan(0);
  });
});

// ── 2026-10-01: fingers spread, the front window full screen ────────────────

describe('fingers together then spread put the front window full screen, or back', () => {
  afterEach(() => { document.body.innerHTML = ''; });

  /** An open hand, fingers out, tips `gap` palms apart, at the centre. */
  function flatHand(gap: number): NormalizedLandmark[] {
    const lm = handAt(OPEN, 0.5);
    lm[0] = LM(0.5, 0.75);
    lm[9] = LM(0.5, 0.75 - REFERENCE_HAND_SCALE);
    ([[6, 8], [10, 12], [14, 16], [18, 20]] as const).forEach(([pip, tip], i) => {
      const x = 0.5 + (i - 1.5) * gap * REFERENCE_HAND_SCALE;
      lm[pip] = LM(x, 0.6);
      lm[tip] = LM(x, 0.45);
    });
    return lm;
  }

  async function spreadOnce(mode: string) {
    const front = document.createElement('div');
    front.setAttribute('data-widget-id', 'notes');
    front.setAttribute('data-widget-mode', mode);
    front.style.zIndex = '5';
    document.body.appendChild(front);
    const ops: string[] = [];
    const actions: GestureAction[] = [];
    const onOp = (e: Event) => { const r = windowOpFromEvent(e); if (r) { ops.push(r.op); r.result = { done: true, label: 'Notes' }; } };
    const onAction = (e: Event) => actions.push((e as CustomEvent<GestureAction>).detail);
    window.addEventListener(WINDOW_OP_EVENT, onOp);
    window.addEventListener(GESTURE_ACTION_EVENT, onAction);
    try {
      const engine = new GestureEngine();
      await startTracking(engine);
      for (const [gap, t] of [[0.15, 0], [0.15, 33], [0.15, 66], [0.6, 120]] as const) {
        currentResult = { landmarks: [flatHand(gap)], worldLandmarks: [], handedness: [handedness()], handednesses: [handedness()] };
        tick(t);
      }
    } finally {
      window.removeEventListener(WINDOW_OP_EVENT, onOp);
      window.removeEventListener(GESTURE_ACTION_EVENT, onAction);
    }
    return { ops, actions };
  }

  it('a window in its frame goes full screen, and the cheat-sheet says which', async () => {
    const { ops, actions } = await spreadOnce('normal');
    expect(ops).toEqual(['fullscreen']);
    expect(actions).toContainEqual({ kind: 'fullscreen', applied: true, restored: false, label: 'Notes' });
  });

  it('a window already full screen goes back to its frame', async () => {
    const { ops, actions } = await spreadOnce('max');
    expect(ops).toEqual(['restore']);
    expect(actions).toContainEqual({ kind: 'fullscreen', applied: true, restored: true, label: 'Notes' });
  });
});

describe('a safety delay between window actions (« fermé, ouvrir, fermé, ouvrir »)', () => {
  afterEach(() => { document.body.innerHTML = ''; });

  function flat(gap: number): NormalizedLandmark[] {
    const lm = handAt(OPEN, 0.5);
    lm[0] = LM(0.5, 0.75);
    lm[9] = LM(0.5, 0.75 - REFERENCE_HAND_SCALE);
    ([[6, 8], [10, 12], [14, 16], [18, 20]] as const).forEach(([pip, tip], i) => {
      const x = 0.5 + (i - 1.5) * gap * REFERENCE_HAND_SCALE;
      lm[pip] = LM(x, 0.6);
      lm[tip] = LM(x, 0.45);
    });
    return lm;
  }

  it('a fist that closed a window, then a spread right after, does nothing more; later it does', async () => {
    const front = document.createElement('div');
    front.setAttribute('data-widget-id', 'notes');
    front.setAttribute('data-widget-mode', 'normal');
    document.body.appendChild(front);
    const ops: string[] = [];
    const onOp = (e: Event) => { const r = windowOpFromEvent(e); if (r) { ops.push(r.op); r.result = { done: true, label: 'Notes' }; } };
    window.addEventListener(WINDOW_OP_EVENT, onOp);
    const show1 = (lm: NormalizedLandmark[], t: number) => {
      currentResult = { landmarks: [lm], worldLandmarks: [], handedness: [handedness()], handednesses: [handedness()] };
      tick(t);
    };
    try {
      const engine = new GestureEngine();
      await startTracking(engine);
      for (let t = 0; t <= 700; t += 50) show1(fistHand(), t);          // closes once
      show1(flat(0.15), 750); show1(flat(0.15), 800); show1(flat(0.6), 850);   // too soon
      for (let t = 900; t <= 2900; t += 100) show1(flat(0.6), t);
      show1(flat(0.15), 3000); show1(flat(0.15), 3050); show1(flat(0.6), 3100); // later: fires
    } finally {
      window.removeEventListener(WINDOW_OP_EVENT, onOp);
    }
    expect(ops).toEqual(['close', 'fullscreen']);
  });
});


// ── doc 106 §32: aim, select, next and previous inside an app ────────────────

describe('point, select, next and previous go to the app in front', () => {
  const offs: Array<() => void> = [];
  afterEach(() => { while (offs.length) offs.pop()?.(); setCanvasNeutralized(false); });

  /** An app filling the screen: a screen point is the same point in it. */
  function app(takes: StandardGesture[]) {
    const seen: GestureMessage[] = [];
    offs.push(registerGestureClient('atlas-win', {
      takes, appId: 'body-atlas', receive: m => { seen.push(m); return true; },
      locate: (x, y) => ({ x: Math.round(x), y: Math.round(y) }),
    }));
    setCanvasNeutralized(true, 'atlas-win');
    return seen;
  }

  it('the aim arrives as point, on change only, and once as « left » when the hand goes', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const seen = app(['point']);
    for (let t = 0; t <= 200; t += 50) { showPose({ x: 0.5 }); tick(t); }
    const points = seen.filter(m => m.kind === 'point');
    expect(points.length).toBe(1);
    expect(points[0]).toMatchObject({ kind: 'point', x: expect.any(Number), y: expect.any(Number) });
    showHand(null);
    tick(250); tick(300);
    expect(seen.filter(m => m.kind === 'point' && m.x === null)).toHaveLength(1);
  });

  it('a pinch held still on a point is one select, at the point aimed before the pinch', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const seen = app(['select']);
    for (let t = 0; t <= 200; t += 50) { showPose({ x: 0.5 }); tick(t); }
    for (let t = 250; t <= 1500; t += 50) { showHand(CLOSED); tick(t); }
    const selects = seen.filter(m => m.kind === 'select');
    expect(selects).toHaveLength(1);
  });

  it('a pinch that moves first is a drag, never a select', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const seen = app(['select', 'orbit']);
    for (let t = 0; t <= 200; t += 50) { showPose({ x: 0.5 }); tick(t); }
    for (let t = 250; t <= 1500; t += 50) {
      currentResult = { landmarks: [handAt(CLOSED, 0.3 + t / 4000)], worldLandmarks: [], handedness: [handedness()], handednesses: [handedness()] };
      tick(t);
    }
    expect(seen.filter(m => m.kind === 'select')).toEqual([]);
    expect(seen.some(m => m.kind === 'orbit')).toBe(true);
  });

  it('🚨 a client that takes hold is asked at the pinch, the drag moves what it holds, the open hand lets go', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const seen: GestureMessage[] = [];
    const grabs: Array<{ x: number; y: number }> = [];
    let released = 0;
    offs.push(registerGestureClient('physics-bg', {
      takes: ['select', 'orbit'], receive: m => { seen.push(m); return true; },
      locate: (x, y) => ({ x: Math.round(x), y: Math.round(y) }),
      grabStart: (x, y) => { grabs.push({ x, y }); return true; },
      onSelectEnd: () => { released += 1; },
    }));
    setCanvasNeutralized(true, 'physics-bg');
    for (let t = 0; t <= 200; t += 50) { showPose({ x: 0.5 }); tick(t); }
    // The pinch closes and the hand moves at once: no still hold first.
    for (let t = 250; t <= 1500; t += 50) {
      currentResult = { landmarks: [handAt(CLOSED, 0.3 + t / 4000)], worldLandmarks: [], handedness: [handedness()], handednesses: [handedness()] };
      tick(t);
    }
    expect(grabs).toHaveLength(1);
    expect(seen.some(m => m.kind === 'orbit')).toBe(true);
    // Taken at the pinch: no second select arrives later.
    expect(seen.filter(m => m.kind === 'select')).toEqual([]);
    expect(released).toBe(0);
    showHand(null);
    for (let t = 1550; t <= 1900; t += 50) tick(t);
    expect(released).toBe(1);
  });

  it('a client that declines the grab keeps the ordinary select', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const seen: GestureMessage[] = [];
    offs.push(registerGestureClient('physics-bg', {
      takes: ['select'], receive: m => { seen.push(m); return true; },
      locate: (x, y) => ({ x: Math.round(x), y: Math.round(y) }),
      grabStart: () => false,
    }));
    setCanvasNeutralized(true, 'physics-bg');
    for (let t = 0; t <= 200; t += 50) { showPose({ x: 0.5 }); tick(t); }
    for (let t = 250; t <= 1500; t += 50) { showHand(CLOSED); tick(t); }
    expect(seen.filter(m => m.kind === 'select')).toHaveLength(1);
  });

  it('a swipe is next or previous in an app that takes them, and the desktop never switches', async () => {
    const engine = new GestureEngine();
    await startTracking(engine, SETTINGS('cam', { assignments: { recenter: 'twoHand', desktopSwitch: 'oneHand', select: 'pinch' } }));
    const seen = app(['next', 'prev']);
    const steps: unknown[] = [];
    const on = (e: Event) => steps.push((e as CustomEvent).detail);
    window.addEventListener(CANVAS_DESKTOP_STEP_EVENT, on);
    try {
      for (let i = 0; i <= 8; i++) { showPose({ x: 0.25 + i * 0.07 }); tick(i * 40); }
    } finally {
      window.removeEventListener(CANVAS_DESKTOP_STEP_EVENT, on);
    }
    expect(seen.some(m => m.kind === 'next' || m.kind === 'prev')).toBe(true);
    expect(steps).toEqual([]);
  });

  it('an app that does not take them leaves the swipe to the desktops', async () => {
    const engine = new GestureEngine();
    await startTracking(engine, SETTINGS('cam', { assignments: { recenter: 'twoHand', desktopSwitch: 'oneHand', select: 'pinch' } }));
    const seen = app(['orbit']);
    const steps: unknown[] = [];
    const on = (e: Event) => steps.push((e as CustomEvent).detail);
    window.addEventListener(CANVAS_DESKTOP_STEP_EVENT, on);
    try {
      for (let i = 0; i <= 8; i++) { showPose({ x: 0.25 + i * 0.07 }); tick(i * 40); }
    } finally {
      window.removeEventListener(CANVAS_DESKTOP_STEP_EVENT, on);
    }
    expect(seen.filter(m => m.kind === 'next' || m.kind === 'prev')).toEqual([]);
    expect(steps.length).toBeGreaterThan(0);
  });
});
