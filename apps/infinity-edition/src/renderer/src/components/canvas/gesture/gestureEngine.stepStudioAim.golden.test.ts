// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureEngine.stepStudioAim, pinned before it is split (CONVENTIONS §4.3).
 *
 * The studio's buttons and practice target, aimed by hand. Each scenario
 * scripts the hands, what lies under the aimed point (a practice target, a
 * button, a disabled one, one with an empty id, nothing) and the engine's
 * own state (a pinch live, a zoom engaged, the select remap). The pointing
 * test is a fake that reads the shape's first number. Recorded per step: the
 * ordered journal (the point asked of the page, every button click, every
 * announcement, every cursor publish or hide), and the studio hold after it.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi } from 'vitest';
import { join } from 'node:path';
import { DEFAULT_GESTURE_CONFIG, initialGestureState, type GestureConfig, type HandSample, type HandObservation } from './gestureIntent';
import { GestureEngine } from './gestureEngine';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';

const H = vi.hoisted(() => ({
  journal: [] as unknown[],
  rec(name: string, ...args: unknown[]): void {
    this.journal.push(JSON.parse(JSON.stringify([name, ...args.map(a => (a === undefined ? null : a))])));
  },
}));

// The tracker's assets are `?url` imports the test transform refuses; never loaded here.
vi.mock('./mediapipeAssets', () => ({
  GESTURE_WASM_FILESET: { wasmLoaderPath: 'x.js', wasmBinaryPath: 'x.wasm' },
  handLandmarkerModelUrl: 'hand.task',
  faceDetectorModelUrl: 'face.tflite',
}));
vi.mock('./learnedPose', async (orig) => ({
  ...(await orig<typeof import('./learnedPose')>()),
  isPointingShape: (shape: readonly number[] | null | undefined) => shape?.[0] === 1,
}));
vi.mock('./gestureEngineStatus', async (orig) => ({
  ...(await orig<typeof import('./gestureEngineStatus')>()),
  announceGestureAction: (a: unknown) => H.rec('announceGestureAction', a),
}));
vi.mock('./gestureCursorStatus', async (orig) => ({
  ...(await orig<typeof import('./gestureCursorStatus')>()),
  setGestureCursor: (c: unknown) => H.rec('setGestureCursor', c),
  hideGestureCursor: () => H.rec('hideGestureCursor'),
}));

/** The page under the aim: a practice target, buttons, plain text. */
function page(): Record<string, Element> {
  document.body.innerHTML = `
    <div data-gesture-practice><span id="practice">target</span></div>
    <button data-gesture-button="next" id="next">Next</button>
    <button data-gesture-button="dis" id="dis" disabled>Off</button>
    <div data-gesture-button="" id="blank"><span id="blankInner">x</span></div>
    <p id="text">text</p>`;
  const els: Record<string, Element> = {};
  for (const id of ['practice', 'next', 'dis', 'blankInner', 'text']) {
    const el = document.getElementById(id) as HTMLElement;
    el.click = () => H.rec('click', id);
    els[id] = el;
  }
  return els;
}

const CFG: GestureConfig = { ...DEFAULT_GESTURE_CONFIG, viewportW: 1000, viewportH: 800 };
const POINT = [1, 0, 0], FLAT = [0, 0, 0];
const hand = (x: number, y: number, extra: Partial<HandSample> = {}): HandSample =>
  ({ x, y, pinch: 0.1, confidence: 0.9, shape: POINT, ...extra });
const tipAt = (x: number, y: number) => Array.from({ length: 21 }, (_, i) => (i === 8 ? { x, y } : { x: 0, y: 0 }));

interface Step { t: number; hands: HandSample[]; under: string | null; grabbing?: boolean; zoom?: boolean; select?: 'pinch' | 'openHand' }
interface Scenario { name: string; padHoldMs?: number; steps: Step[] }

const SCENARIOS: Scenario[] = [
  {
    name: 'no hand the camera can use, then a zoom engaged',
    steps: [
      { t: 0, hands: [], under: 'next' },
      { t: 30, hands: [hand(0.5, 0.5, { confidence: 0.1 }), hand(Number.NaN, 0.5), hand(0.5, Number.POSITIVE_INFINITY)], under: 'next' },
      { t: 60, hands: [hand(0.5, 0.5)], under: 'next' },
      { t: 90, hands: [hand(0.5, 0.5)], under: 'next', zoom: true },
    ],
  },
  {
    name: 'a pointing hand rests on a button: pressed once, latched, then the most confident hand leaves it',
    padHoldMs: 1000,
    steps: [
      { t: 0, hands: [hand(0.3, 0.4)], under: 'next' },
      { t: 300, hands: [hand(0.3, 0.4)], under: 'next' },
      { t: 650, hands: [hand(0.3, 0.4)], under: 'next' },
      { t: 700, hands: [hand(0.3, 0.4)], under: 'next' },
      { t: 730, hands: [hand(0.3, 0.4, { confidence: 0.6 }), hand(0.6, 0.6, { confidence: 0.95 })], under: 'text' },
      { t: 760, hands: [hand(0.6, 0.6, { confidence: 0.95 }), hand(0.3, 0.4, { confidence: 0.6 })], under: null },
    ],
  },
  {
    name: 'a disabled button, an empty id, a flat hand, a pinch crossing a button',
    padHoldMs: 200,
    steps: [
      { t: 0, hands: [hand(0.5, 0.5)], under: 'dis' },
      { t: 200, hands: [hand(0.5, 0.5)], under: 'dis' },
      { t: 230, hands: [hand(0.5, 0.5)], under: 'blankInner' },
      { t: 260, hands: [hand(0.5, 0.5, { shape: FLAT })], under: 'next' },
      { t: 290, hands: [hand(0.5, 0.5)], under: 'next', grabbing: true },
    ],
  },
  {
    name: 'the practice target: a pinch when select is the pinch, an open hand when remapped',
    padHoldMs: 400,
    steps: [
      { t: 0, hands: [hand(0.4, 0.4, { shape: FLAT })], under: 'practice' },
      { t: 30, hands: [hand(0.4, 0.4)], under: 'practice', grabbing: true },
      { t: 300, hands: [hand(0.4, 0.4)], under: 'practice', grabbing: true },
      { t: 430, hands: [hand(0.4, 0.4)], under: 'practice', grabbing: true },
      { t: 460, hands: [hand(0.4, 0.4)], under: 'practice', grabbing: true },
      { t: 475, hands: [hand(0.4, 0.4, { shape: FLAT })], under: 'text', select: 'openHand' },
      { t: 490, hands: [hand(0.4, 0.4, { shape: FLAT })], under: 'practice', select: 'openHand' },
      { t: 900, hands: [hand(0.4, 0.4, { shape: FLAT })], under: 'practice', select: 'openHand' },
      { t: 930, hands: [hand(0.4, 0.4)], under: 'practice', select: 'openHand', grabbing: true },
    ],
  },
  {
    name: 'aimed with the index fingertip when the skeleton is read, the wrist otherwise',
    steps: [
      { t: 0, hands: [hand(0.3, 0.7, { landmarks: tipAt(0.35, 0.45) })], under: 'next' },
      { t: 30, hands: [hand(0.3, 0.7, { landmarks: tipAt(Number.NaN, 0.45) })], under: 'next' },
      { t: 60, hands: [hand(0.3, 0.7, { landmarks: tipAt(0.35, Number.NaN) })], under: 'next' },
      { t: 90, hands: [hand(0.9, 0.95, { landmarks: [] })], under: 'next' },
    ],
  },
];

interface Priv {
  stepStudioAim(obs: HandObservation, cfg: GestureConfig, t: number): void;
  gestureState: ReturnType<typeof initialGestureState>;
  zoomState: { engaged: boolean };
  studioHold: unknown;
}

function play(s: Scenario): unknown {
  const els = page();
  const engine = new GestureEngine();
  if (s.padHoldMs !== undefined) engine.setPadHoldMs(s.padHoldMs);
  const priv = engine as unknown as Priv;
  return s.steps.map((step) => {
    engine.setAssignments({ recenter: 'twoHand', desktopSwitch: 'twoHand', select: step.select ?? 'pinch' });
    priv.gestureState = { ...initialGestureState(), grabbing: step.grabbing ?? false };
    priv.zoomState = { ...priv.zoomState, engaged: step.zoom ?? false };
    document.elementFromPoint = (x: number, y: number) => {
      H.rec('elementFromPoint', x, y);
      return step.under === null ? null : (els[step.under] ?? null);
    };
    H.journal.length = 0;
    priv.stepStudioAim({ t: step.t, hands: step.hands }, CFG, step.t);
    return { t: step.t, calls: [...H.journal], hold: plain(priv.studioHold) };
  });
}

describe('GestureEngine.stepStudioAim (golden)', () => {
  it('replays the reference', async () => {
    const record = await playTwice(SCENARIOS, play);
    checkGolden(join(__dirname, 'gestureEngine.stepStudioAim.golden.json'), record);
  });
});
