// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * gestureEngine.test.ts — the camera/tracker LIFECYCLE and the "fires once"
 * rule, exercised against a fake camera and a fake MediaPipe tracker.
 *
 * No WASM, no camera: `getUserMedia` and `HandLandmarker.createFromOptions`
 * are deferred promises the test resolves by hand, in whatever order the
 * field produced (a slow tracker load finishing AFTER the human switched
 * camera). Frames are driven by calling the captured rAF callbacks with a
 * clock the test owns.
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
const createFaceDetector = vi.fn();
vi.mock('@mediapipe/tasks-vision', () => ({
  HandLandmarker: { createFromOptions: (...args: unknown[]) => createFromOptions(...args) },
  FaceDetector: { createFromOptions: (...args: unknown[]) => createFaceDetector(...args) },
}));

import { GestureEngine, type EngineSettings } from './gestureEngine';
import { getGestureEngineStatus, setGestureEngineStatus, getGestureHandsInView, GESTURE_ACTION_EVENT, type GestureAction } from './gestureEngineStatus';
import { getGestureDebugStream, publishGestureDebugStream } from './gestureDebugStatus';
import { CANVAS_LAUNCH_EVENT, CANVAS_RECENTER_EVENT } from '../canvasPan';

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

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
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

const flush = () => new Promise<void>(r => setTimeout(r, 0));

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
  createFaceDetector.mockReset();
  createFaceDetector.mockRejectedValue(new Error('no face detector in this test'));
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
  // The face detector loads AFTER the tracker, so its import often lands once
  // the test is over. Restored, the mock would hand it `undefined` and the
  // engine's `detector.close()` would throw as an unhandled rejection.
  createFaceDetector.mockRejectedValue(new Error('no face detector after this test'));
});

// ── F1: a stale start() must not tear down the winner's camera ───────────────

describe('a slow tracker load finishing after a camera switch', () => {
  it('leaves the NEW camera running and its frames scheduled', async () => {
    const engine = new GestureEngine();
    const streamA = fakeStream();
    const streamB = fakeStream();
    getUserMedia.mockResolvedValueOnce(streamA).mockResolvedValueOnce(streamB);
    const trackerA = deferred<ReturnType<typeof fakeLandmarker>>();
    const trackerB = deferred<ReturnType<typeof fakeLandmarker>>();
    createFromOptions.mockReturnValueOnce(trackerA.promise).mockReturnValueOnce(trackerB.promise);

    const startA = engine.start(SETTINGS('cam-a'));
    await vi.waitFor(() => expect(createFromOptions).toHaveBeenCalledTimes(1));

    // The human picked another camera while A's tracker was still loading —
    // exactly what GestureEngineHost does on a cameraId change.
    engine.stop();
    expect(streamA.tracks[0]!.stop).toHaveBeenCalled();
    const startB = engine.start(SETTINGS('cam-b'));
    await vi.waitFor(() => expect(createFromOptions).toHaveBeenCalledTimes(2));
    expect(getGestureDebugStream()).toBe(streamB);

    // A's tracker arrives late, to a generation that lost the token…
    const lmA = fakeLandmarker();
    trackerA.resolve(lmA);
    await startA;
    expect(lmA.close).toHaveBeenCalled();
    // …and must not have touched B's media.
    expect(streamB.tracks[0]!.stop).not.toHaveBeenCalled();
    expect(getGestureDebugStream()).toBe(streamB);

    trackerB.resolve(fakeLandmarker());
    await startB;
    expect(getGestureEngineStatus().kind).toBe('tracking');
    expect(engine.isLive).toBe(true);
    // The frame loop was scheduled on a video that still exists.
    expect(rafCallbacks.length).toBeGreaterThan(0);
    expect(streamB.tracks[0]!.stop).not.toHaveBeenCalled();
  });

  it('a stale generation whose video refused to play does not close the winner either', async () => {
    const engine = new GestureEngine();
    const streamA = fakeStream();
    const streamB = fakeStream();
    getUserMedia.mockResolvedValueOnce(streamA).mockResolvedValueOnce(streamB);
    const playA = deferred<void>();
    (HTMLMediaElement.prototype.play as ReturnType<typeof vi.fn>)
      .mockImplementationOnce(() => playA.promise)
      .mockImplementation(() => Promise.resolve());
    createFromOptions.mockResolvedValue(fakeLandmarker());

    const startA = engine.start(SETTINGS('cam-a'));
    await flush();
    engine.stop();
    await startTracking(engine, SETTINGS('cam-b'));
    // Overwrite: startTracking queued its own stream, but B is the one in use now.
    const inUse = getGestureDebugStream();
    expect(inUse).not.toBeNull();

    playA.reject(new Error('refused'));
    await startA;
    expect(getGestureDebugStream()).toBe(inUse);
    expect(getGestureEngineStatus().kind).toBe('tracking');
  });
});

// ── The head read as a hand (field report 2026-10-02) ────────────────────────

describe('tracker confidence floors (2026-10-03: the second hand)', () => {
  it("keeps MediaPipe's 0.5 floors — the face filter, not the floors, keeps the head out", async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const opts = createFromOptions.mock.calls[0]![1] as Record<string, number>;
    // Raised to 0.7/0.75/0.7 on 2026-10-02, they priced the second hand out.
    expect(opts.minHandDetectionConfidence).toBeLessThanOrEqual(0.5);
    expect(opts.minHandPresenceConfidence).toBeLessThanOrEqual(0.5);
    expect(opts.minTrackingConfidence).toBeLessThanOrEqual(0.5);
    engine.stop();
  });

  it('gives the tracker a third slot so a phantom face track cannot hold the second hand out', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const opts = createFromOptions.mock.calls[0]![1] as Record<string, number>;
    expect(opts.numHands).toBe(3);
    engine.stop();
  });
});

// ── F5: the engine is not live after a failure, and an unplugged camera is told ──

describe('failure exits', () => {
  it('a refused camera leaves the engine NOT live, so the host retries on the next change', async () => {
    const engine = new GestureEngine();
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error('no'), { name: 'NotReadableError' }));
    await engine.start(SETTINGS('cam'));
    expect(getGestureEngineStatus()).toEqual({ kind: 'camera-error', message: 'gestures.camera.errBusy' });
    expect(engine.isLive).toBe(false);
  });

  it('a tracker that will not load leaves the engine NOT live', async () => {
    const engine = new GestureEngine();
    getUserMedia.mockResolvedValueOnce(fakeStream());
    createFromOptions.mockRejectedValueOnce(new Error('wasm missing'));
    await engine.start(SETTINGS('cam'));
    expect(getGestureEngineStatus().kind).toBe('load-error');
    expect(engine.isLive).toBe(false);
  });

  it('a camera unplugged mid-session is reported, not left "tracking" forever', async () => {
    const engine = new GestureEngine();
    const stream = await startTracking(engine);
    stream.tracks[0]!.dispatchEvent(new Event('ended'));
    expect(getGestureEngineStatus().kind).toBe('camera-error');
    expect(engine.isLive).toBe(false);
    expect(getGestureDebugStream()).toBeNull();
  });

  it('a track ending on a generation that already lost the token is ignored', async () => {
    const engine = new GestureEngine();
    const stream = await startTracking(engine);
    engine.stop();
    await startTracking(engine);
    stream.tracks[0]!.dispatchEvent(new Event('ended'));
    expect(getGestureEngineStatus().kind).toBe('tracking');
    expect(engine.isLive).toBe(true);
  });
});

// ── F2: a held pose fires ONCE ────────────────────────────────────────────────

describe('a hold fires once per pose', () => {
  function collect(eventName: string): string[] {
    const seen: string[] = [];
    // A launch carries its id; a recenter carries only the canvas's answer slot.
    window.addEventListener(eventName, e => { const d = (e as CustomEvent).detail; seen.push(typeof d === 'string' ? d : 'recenter'); });
    return seen;
  }

  it('a pinch parked on a dock icon launches it once, not every 650 ms', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const launches = collect(CANVAS_LAUNCH_EVENT);
    dockEl = document.createElement('button');
    dockEl.setAttribute('data-nav-item', 'notes');

    // Pinch closed over the icon and held for three seconds.
    showHand(CLOSED);
    for (let t = 0; t <= 3000; t += 50) tick(t);
    expect(launches).toEqual(['notes']);

    // Open the hand, close it again: a NEW pinch, one more launch.
    showHand(OPEN);
    for (let t = 3050; t <= 3300; t += 50) tick(t);
    showHand(CLOSED);
    for (let t = 3350; t <= 4500; t += 50) tick(t);
    expect(launches).toEqual(['notes', 'notes']);
  });

  it('an open hand hovering a dock icon launches it once, and again only after leaving it', async () => {
    const engine = new GestureEngine();
    await startTracking(engine, SETTINGS('cam', {
      assignments: { recenter: 'twoHand', desktopSwitch: 'twoHand', select: 'openHand' },
    }));
    const launches = collect(CANVAS_LAUNCH_EVENT);
    dockEl = document.createElement('button');
    dockEl.setAttribute('data-nav-item', 'chat');

    showHand(OPEN);
    for (let t = 0; t <= 3000; t += 50) tick(t);
    expect(launches).toEqual(['chat']);

    // Leave the icon, come back: one more.
    dockEl = null;
    for (let t = 3050; t <= 3200; t += 50) tick(t);
    dockEl = document.createElement('button');
    dockEl.setAttribute('data-nav-item', 'chat');
    for (let t = 3250; t <= 4500; t += 50) tick(t);
    expect(launches).toEqual(['chat', 'chat']);
  });

  it('one open hand held still recentres once, not every 800 ms', async () => {
    const engine = new GestureEngine();
    await startTracking(engine, SETTINGS('cam', {
      assignments: { recenter: 'oneHand', desktopSwitch: 'twoHand', select: 'pinch' },
    }));
    const recenters = collect(CANVAS_RECENTER_EVENT);

    showHand(OPEN);
    for (let t = 0; t <= 4000; t += 50) tick(t);
    expect(recenters).toEqual(['recenter']);

    // The hand goes away and comes back still: a new hold, one more recenter.
    showHand(null);
    for (let t = 4050; t <= 4200; t += 50) tick(t);
    showHand(OPEN);
    for (let t = 4250; t <= 5500; t += 50) tick(t);
    expect(recenters).toEqual(['recenter', 'recenter']);
  });
});

// ── Verifier pass 2026-09-30: the waits of start() have a ceiling ─────────────

describe('a start() that never answers ends as a named error', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('a camera that never opens is a timeout, and its late stream is stopped', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const engine = new GestureEngine();
    const opening = deferred<FakeStream>();
    getUserMedia.mockReturnValueOnce(opening.promise);
    const started = engine.start(SETTINGS('cam'));
    await vi.advanceTimersByTimeAsync(15_000);
    await started;
    expect(getGestureEngineStatus()).toEqual({ kind: 'camera-error', message: 'gestures.camera.errTimeout' });
    expect(engine.isLive).toBe(false);

    const late = fakeStream();
    opening.resolve(late);
    await vi.advanceTimersByTimeAsync(0);
    expect(late.tracks[0]!.stop).toHaveBeenCalled();
  });

  it('a tracker that never loads is a load error, and a late one is closed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const engine = new GestureEngine();
    const stream = fakeStream();
    getUserMedia.mockResolvedValueOnce(stream);
    const loading = deferred<ReturnType<typeof fakeLandmarker>>();
    createFromOptions.mockReturnValueOnce(loading.promise);
    const started = engine.start(SETTINGS('cam'));
    await vi.advanceTimersByTimeAsync(30_000);
    await started;
    expect(getGestureEngineStatus().kind).toBe('load-error');
    expect(engine.isLive).toBe(false);
    expect(stream.tracks[0]!.stop).toHaveBeenCalled();

    const late = fakeLandmarker();
    loading.resolve(late);
    await vi.advanceTimersByTimeAsync(0);
    expect(late.close).toHaveBeenCalled();
  });

  it('a camera that opens and never sends a frame is a timeout', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { configurable: true, get: () => 0 });
    const engine = new GestureEngine();
    const stream = fakeStream();
    getUserMedia.mockResolvedValueOnce(stream);
    const started = engine.start(SETTINGS('cam'));
    await vi.advanceTimersByTimeAsync(15_000);
    await started;
    expect(getGestureEngineStatus()).toEqual({ kind: 'camera-error', message: 'gestures.camera.errTimeout' });
    expect(stream.tracks[0]!.stop).toHaveBeenCalled();
  });

  it('a camera that ends mid-session is told as ended, not as unplugged', async () => {
    const engine = new GestureEngine();
    const stream = await startTracking(engine);
    stream.tracks[0]!.dispatchEvent(new Event('ended'));
    expect(getGestureEngineStatus()).toEqual({ kind: 'camera-error', message: 'gestures.camera.errEnded' });
  });
});

describe('a stop() while the camera is still being handed over', () => {
  it('closes the stream that arrives afterwards (the light must go off)', async () => {
    const engine = new GestureEngine();
    const opening = deferred<FakeStream>();
    getUserMedia.mockReturnValueOnce(opening.promise);
    const started = engine.start(SETTINGS('cam'));
    engine.stop();
    const late = fakeStream();
    opening.resolve(late);
    await started;
    expect(late.tracks[0]!.stop).toHaveBeenCalled();
    expect(getGestureDebugStream()).toBeNull();
  });
});

// ── Verifier pass 2026-09-30: the engine's own wiring of the shared rules ─────

function showTwoHands(pinchA: number, pinchB: number): void {
  currentResult = {
    landmarks: [handAt(pinchA, 0.3), handAt(pinchB, 0.7)], worldLandmarks: [],
    handedness: [handedness(), handedness()], handednesses: [handedness(), handedness()],
  };
}

describe('the personal calibration reaches the detectors', () => {
  it('a pinch the defaults call half-open grabs once the calibration says closed', async () => {
    const engine = new GestureEngine();
    await startTracking(engine, SETTINGS('cam', {
      calibration: { pinchClose: 0.07, pinchOpen: 0.1, space: 'palm' },
    }));
    showHand(OPEN);
    for (let t = 0; t <= 300; t += 50) tick(t);
    showHand(0.06);  // between the default 0.045 and 0.075: neither, by default
    for (let t = 350; t <= 700; t += 50) tick(t);
    expect(getGestureEngineStatus().kind).toBe('grabbing');
  });

  it('the same pinch does not grab on the defaults', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    showHand(OPEN);
    for (let t = 0; t <= 300; t += 50) tick(t);
    showHand(0.06);
    for (let t = 350; t <= 700; t += 50) tick(t);
    expect(getGestureEngineStatus().kind).not.toBe('grabbing');
  });
});

describe('two open hands and the remap', () => {
  function collect(eventName: string): string[] {
    const seen: string[] = [];
    window.addEventListener(eventName, () => seen.push('x'));
    return seen;
  }

  it('do not claim the frame once recentre and desktop are both one-hand gestures', async () => {
    // Claiming it would reset every one-hand machine each frame: the one-hand
    // recentre the human asked for would never fire with both hands up.
    const engine = new GestureEngine();
    await startTracking(engine, SETTINGS('cam', {
      assignments: { recenter: 'oneHand', desktopSwitch: 'oneHand', select: 'pinch' },
    }));
    const recenters = collect(CANVAS_RECENTER_EVENT);
    showTwoHands(OPEN, OPEN);
    for (let t = 0; t <= 2000; t += 50) tick(t);
    expect(recenters.length).toBe(1);
  });

  it('a pose broken by a lone hand starts its hold from zero when it comes back', async () => {
    // The two-hand machines are reset on every frame the single hand owns: a
    // stillness anchor left over from before the break would let the hold
    // start one frame early, at a position measured before the interruption.
    // Desktop on one hand: the two-hand swipe would otherwise keep the frame
    // (it tracks from the first frame) and reset the stillness itself.
    const engine = new GestureEngine();
    await startTracking(engine, SETTINGS('cam', {
      assignments: { recenter: 'twoHand', desktopSwitch: 'oneHand', select: 'pinch' },
    }));
    const recenters = collect(CANVAS_RECENTER_EVENT);
    showTwoHands(OPEN, OPEN);
    for (let t = 0; t <= 100; t += 50) tick(t);   // streak 1..3: the 3rd frame is the cluster's, anchor set
    showHand(OPEN);                                // a lone hand: the single side owns the frame
    tick(150);
    showTwoHands(OPEN, OPEN);
    for (let t = 200; t <= 300; t += 50) tick(t); // streak 1..3 again; t=300 is the cluster's first frame
    // Correct: t=300 sets a fresh anchor, the hold starts at 350 and fires at 1150.
    for (let t = 350; t <= 1100; t += 50) tick(t);
    expect(recenters.length).toBe(0);
    for (let t = 1150; t <= 1200; t += 50) tick(t);
    expect(recenters.length).toBe(1);
  });
});

// ── doc 106 §28: the practice target and the hand count ──────────────────────

describe('the practice target runs the whole select and launches nothing', () => {
  function actions(): GestureAction[] {
    const seen: GestureAction[] = [];
    window.addEventListener(GESTURE_ACTION_EVENT, e => seen.push((e as CustomEvent<GestureAction>).detail));
    return seen;
  }
  function practiceEl(): HTMLElement {
    const el = document.createElement('div');
    el.setAttribute('data-gesture-practice', '');
    return el;
  }

  it('a pinch held on the target is a practice, not a launch', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const seen = actions();
    const launches: unknown[] = [];
    window.addEventListener(CANVAS_LAUNCH_EVENT, e => launches.push((e as CustomEvent).detail));
    dockEl = practiceEl();
    showHand(CLOSED);
    for (let t = 0; t <= 1500; t += 50) tick(t);
    expect(seen.filter(a => a.kind === 'practice')).toHaveLength(1);
    expect(launches).toEqual([]);
  });

  it('an open hand held on the target is a practice too, under the open-hand remap', async () => {
    const engine = new GestureEngine();
    await startTracking(engine, SETTINGS('cam', {
      assignments: { recenter: 'twoHand', desktopSwitch: 'twoHand', select: 'openHand' },
    }));
    const seen = actions();
    const launches: unknown[] = [];
    window.addEventListener(CANVAS_LAUNCH_EVENT, e => launches.push((e as CustomEvent).detail));
    dockEl = practiceEl();
    showHand(OPEN);
    for (let t = 0; t <= 1500; t += 50) tick(t);
    expect(seen.filter(a => a.kind === 'practice')).toHaveLength(1);
    expect(launches).toEqual([]);
  });
});

describe('a hand inside a face box (field report 2026-10-02)', () => {
  it('is not counted once the face detector is running, and is again when the face is gone', async () => {
    Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { configurable: true, get: () => 640 });
    Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', { configurable: true, get: () => 480 });
    // handAt() spans x 0.5..0.62, y 0.5..0.66 of the frame: a face box over it, in pixels.
    let detections = [{ boundingBox: { originX: 0.4 * 640, originY: 0.4 * 480, width: 0.35 * 640, height: 0.35 * 480 } }];
    const face = { detectForVideo: vi.fn(() => ({ detections })), close: vi.fn() };
    createFaceDetector.mockReset();
    createFaceDetector.mockResolvedValueOnce(face);
    const engine = new GestureEngine();
    await startTracking(engine);
    await vi.waitFor(() => expect(createFaceDetector).toHaveBeenCalled());
    await flush(); await flush();
    showHand(OPEN);
    tick(50);
    expect(face.detectForVideo).toHaveBeenCalled();
    expect(getGestureHandsInView()).toBe(0);
    detections = [];
    tick(100);
    expect(getGestureHandsInView()).toBe(1);
    engine.stop();
    expect(face.close).toHaveBeenCalled();
  });

  it('a face detector that will not load leaves hands tracked as before', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    await flush();
    showHand(OPEN);
    tick(50);
    expect(getGestureHandsInView()).toBe(1);
    engine.stop();
  });
});

describe('the readable hand count', () => {
  it('follows what the tracker can read, and is unknown once stopped', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    showHand(null);
    tick(0);
    expect(getGestureHandsInView()).toBe(0);
    showHand(OPEN);
    tick(50);
    expect(getGestureHandsInView()).toBe(1);
    showTwoHands(OPEN, OPEN);
    tick(100);
    expect(getGestureHandsInView()).toBe(2);
    engine.stop();
    expect(getGestureHandsInView()).toBeNull();
  });

  it('does not count a hand below the confidence floor', async () => {
    const engine = new GestureEngine();
    await startTracking(engine);
    const weak: Category[] = [{ score: 0.1, index: 0, categoryName: 'Right', displayName: 'Right' }];
    currentResult = { landmarks: [handAt(OPEN)], worldLandmarks: [], handedness: [weak], handednesses: [weak] };
    tick(0);
    expect(getGestureHandsInView()).toBe(0);
  });

  it('is unknown after a camera failure, never a stale count', async () => {
    const engine = new GestureEngine();
    const stream = await startTracking(engine);
    showHand(OPEN);
    tick(0);
    stream.tracks[0]!.dispatchEvent(new Event('ended'));
    expect(getGestureHandsInView()).toBeNull();
  });
});

describe('the acknowledgment carries what the canvas answered (doc 106 §28.7)', () => {
  function lastAction(): { current: GestureAction | null } {
    const box: { current: GestureAction | null } = { current: null };
    window.addEventListener(GESTURE_ACTION_EVENT, e => { box.current = (e as CustomEvent<GestureAction>).detail; });
    return box;
  }

  it('a recentre nobody acted on is announced as not applied', async () => {
    const engine = new GestureEngine();
    await startTracking(engine, SETTINGS('cam', {
      assignments: { recenter: 'oneHand', desktopSwitch: 'twoHand', select: 'pinch' },
    }));
    const last = lastAction();
    showHand(OPEN);
    for (let t = 0; t <= 2000; t += 50) tick(t);
    expect(last.current).toEqual({ kind: 'recenter', applied: false });
  });

  it('a recentre the canvas framed is announced as applied', async () => {
    const engine = new GestureEngine();
    await startTracking(engine, SETTINGS('cam', {
      assignments: { recenter: 'oneHand', desktopSwitch: 'twoHand', select: 'pinch' },
    }));
    const answer = (e: Event) => { (e as CustomEvent<{ handled: boolean }>).detail.handled = true; };
    window.addEventListener(CANVAS_RECENTER_EVENT, answer);
    const last = lastAction();
    try {
      showHand(OPEN);
      for (let t = 0; t <= 2000; t += 50) tick(t);
    } finally {
      window.removeEventListener(CANVAS_RECENTER_EVENT, answer);
    }
    expect(last.current).toEqual({ kind: 'recenter', applied: true });
  });
});
