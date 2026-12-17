// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureEngine.stepSingleHand, pinned before it is split (CONVENTIONS §4.3).
 *
 * The engine is a stateful class driven frame by frame; this pins its
 * single-hand arbitration, not the pose detectors it consults. So every
 * detector (three fingers, the V, the spread, the fist, the pinch machine,
 * the one-hand swipe, the taught-pose match) and every outside door (the
 * pad, the studio, the dock, the app in front, the window ops, the board,
 * the cursor, the window grip) is a scripted fake that answers what the
 * scenario says for that frame and writes every call, with its arguments,
 * into one ordered journal. The pure helpers (holds, stillness, arming,
 * depth) stay real.
 *
 * Recorded after every step: the journal of that step, the engine fields it
 * changed with their new values (every field on the first step), whether
 * the pad is open and the grip on offer. The module is re-imported per
 * play: the window it carries by hand lives at module level and must start
 * empty.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi } from 'vitest';
import { join } from 'node:path';
import { DEFAULT_GESTURE_CONFIG, initialGestureState, type GestureConfig, type HandSample, type GestureState, type GestureIntent, type HandObservation } from './gestureIntent';
import type { GripOffer } from './windowGrip';
import { PRACTICE_TARGET_ID } from './dockHitTest';
import { PAD_CLOSE_ID } from './gesturePadStatus';
import { PHYSICS_PLAY_NAV_ITEM } from '../physics/physicsPlay';
import type { GestureEngine } from './gestureEngine';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';

interface GestureResult { state: GestureState; intent: GestureIntent; hand: HandSample | null }
interface ClientScript { takes: string[]; appId?: string; actions?: string[]; inside?: boolean; grab?: boolean }
/** What the fakes answer this frame. */
interface Env {
  three?: { pad?: boolean; active?: boolean };
  two?: { anchorY: number | null; mode?: string; dy?: number };
  clutched?: boolean;
  spread?: boolean;
  fist?: { close?: boolean; active?: boolean };
  gesture?: GestureResult;
  swipe?: { dir?: 1 | -1; tracking?: boolean };
  learned?: string | null;
  dock?: string | null;
  padTile?: string | null;
  studio?: boolean;
  maxed?: boolean;
  scrolled?: boolean;
  taken?: boolean | null;
  drag?: boolean | null;
  client?: ClientScript | null;
  op?: { done: boolean; label?: string };
  /** The offer stepGripOffer answers; absent = it keeps the previous one. */
  grip?: GripOffer | null;
  recentered?: boolean;
  stepped?: boolean;
}

const H = vi.hoisted(() => {
  const round = (_k: string, v: unknown): unknown => {
    if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : String(v);
    return typeof v === 'function' ? '[fn]' : v;
  };
  const journal: unknown[] = [];
  return {
    journal,
    env: {} as Env,
    padOpen: false,
    grip: null as unknown,
    rec(name: string, ...args: unknown[]): void {
      journal.push(JSON.parse(JSON.stringify([name, ...args.map(a => (a === undefined ? null : a))], round)));
    },
    clone<T>(v: T): T { return JSON.parse(JSON.stringify(v)) as T; },
  };
});

// The tracker's assets are `?url` imports the test transform refuses; never loaded here.
vi.mock('./mediapipeAssets', () => ({
  GESTURE_WASM_FILESET: { wasmLoaderPath: 'x.js', wasmBinaryPath: 'x.wasm' },
  handLandmarkerModelUrl: 'hand.task',
  faceDetectorModelUrl: 'face.tflite',
}));
vi.mock('../canvasPan', async (orig) => ({
  ...(await orig<typeof import('../canvasPan')>()),
  nudgeCanvasBy: (dx: number, dy: number) => H.rec('nudgeCanvasBy', dx, dy),
  endCanvasNudge: () => H.rec('endCanvasNudge'),
  nudgeCanvasZoomBy: (f: number) => H.rec('nudgeCanvasZoomBy', f),
  requestCanvasRecenter: () => { H.rec('requestCanvasRecenter'); return H.env.recentered ?? true; },
  requestCanvasDesktopStep: (d: number) => { H.rec('requestCanvasDesktopStep', d); return H.env.stepped ?? true; },
  requestCanvasLaunch: (id: string) => H.rec('requestCanvasLaunch', id),
}));
vi.mock('./threeFingerGesture', async (orig) => ({
  ...(await orig<typeof import('./threeFingerGesture')>()),
  stepThreeFinger: (state: unknown) => {
    H.rec('stepThreeFinger', state);
    return { state: { three: H.env.three?.active ?? false }, intent: { kind: H.env.three?.pad ? 'pad' : 'none' } };
  },
  threeFingerActive: (state: { three?: boolean }) => { H.rec('threeFingerActive', state); return state.three === true; },
}));
vi.mock('./twoFingerGesture', async (orig) => ({
  ...(await orig<typeof import('./twoFingerGesture')>()),
  stepTwoFinger: (state: unknown) => {
    H.rec('stepTwoFinger', state);
    const two = H.env.two;
    return {
      state: { anchorY: two?.anchorY ?? null, mode: two?.mode ?? 'idle' },
      intent: two?.dy !== undefined ? { kind: 'scroll', dy: two.dy } : { kind: 'none' },
    };
  },
  scrollClutched: (state: unknown, t: number) => { H.rec('scrollClutched', state, t); return H.env.clutched ?? false; },
}));
vi.mock('./spreadGesture', async (orig) => ({
  ...(await orig<typeof import('./spreadGesture')>()),
  stepSpread: (state: unknown) => {
    H.rec('stepSpread', state);
    return { state: { spread: H.env.spread ?? false }, intent: { kind: H.env.spread ? 'spread' : 'none' } };
  },
}));
vi.mock('./fistGesture', async (orig) => ({
  ...(await orig<typeof import('./fistGesture')>()),
  stepFist: (state: unknown, _obs: unknown, minConfidence: number, pinchClose: number) => {
    H.rec('stepFist', state, minConfidence, pinchClose);
    return { state: { fist: H.env.fist?.active ?? false }, intent: { kind: H.env.fist?.close ? 'close' : 'none' } };
  },
  fistActive: (state: { fist?: boolean }) => { H.rec('fistActive', state); return state.fist === true; },
}));
vi.mock('./gestureIntent', async (orig) => {
  const real = await orig<typeof import('./gestureIntent')>();
  return {
    ...real,
    stepGesture: (state: unknown, obs: { t: number; hands: unknown[] }) => {
      H.rec('stepGesture', state, obs.t, obs.hands.length);
      return H.clone(H.env.gesture ?? { state: real.initialGestureState(), intent: { kind: 'idle' }, hand: null });
    },
  };
});
vi.mock('./oneHandSwipe', async (orig) => ({
  ...(await orig<typeof import('./oneHandSwipe')>()),
  stepOneHandSwipe: (state: unknown) => {
    H.rec('stepOneHandSwipe', state);
    const s = H.env.swipe;
    return { state: { tracking: s?.tracking ?? false }, intent: s?.dir ? { kind: 'swipe', direction: s.dir } : { kind: 'none' } };
  },
}));
vi.mock('./learnedPose', async (orig) => ({
  ...(await orig<typeof import('./learnedPose')>()),
  matchLearned: (shape: unknown, learned: unknown, keys: unknown) => {
    H.rec('matchLearned', shape, learned, keys);
    return H.env.learned ?? null;
  },
}));
vi.mock('./dockHitTest', async (orig) => ({
  ...(await orig<typeof import('./dockHitTest')>()),
  handToScreenPoint: (x: number, y: number) => ({ x: x * 1000, y: y * 800 }),
  hitTestDockItem: (x: number, y: number) => { H.rec('hitTestDockItem', x, y); return H.env.dock ?? null; },
}));
vi.mock('./gesturePadStatus', async (orig) => ({
  ...(await orig<typeof import('./gesturePadStatus')>()),
  isGesturePadOpen: () => H.padOpen,
  setGesturePadOpen: (v: boolean) => { H.rec('setGesturePadOpen', v); H.padOpen = v; },
  hitTestPadItem: (x: number, y: number) => { H.rec('hitTestPadItem', x, y); return H.env.padTile ?? null; },
}));
vi.mock('./gestureStudioStatus', async (orig) => ({
  ...(await orig<typeof import('./gestureStudioStatus')>()),
  isGestureStudioOpen: () => H.env.studio ?? false,
  sendToStudioPlane: (op: unknown) => H.rec('sendToStudioPlane', op),
}));
vi.mock('./contentScroll', async (orig) => ({
  ...(await orig<typeof import('./contentScroll')>()),
  frontWidget: () => {
    H.rec('frontWidget');
    const maxed = H.env.maxed;
    return maxed === undefined ? null : { getAttribute: (a: string) => (a === 'data-widget-mode' && maxed ? 'max' : 'normal') };
  },
  scrollFrontContent: (px: number) => { H.rec('scrollFrontContent', px); return Promise.resolve(H.env.scrolled === false ? null : 'window'); },
}));
vi.mock('./gestureClients', async (orig) => ({
  ...(await orig<typeof import('./gestureClients')>()),
  sendGesture: (msg: unknown) => { H.rec('sendGesture', msg); return H.env.taken === undefined ? null : H.env.taken; },
  sendDrag: (dx: number, dy: number) => { H.rec('sendDrag', dx, dy); return H.env.drag ?? null; },
  frontTakes: (kind: string) => { H.rec('frontTakes', kind); return (H.env.client?.takes ?? []).includes(kind); },
  frontGestureClient: () => {
    H.rec('frontGestureClient');
    const c = H.env.client;
    if (!c) return null;
    return {
      takes: c.takes, appId: c.appId, actions: c.actions,
      receive: () => true,
      locate: (x: number, y: number) => { H.rec('locate', x, y); return c.inside === false ? null : { x: x - 100, y: y - 50 }; },
      grabStart: (x: number, y: number) => { H.rec('grabStart', x, y); return c.grab ?? false; },
      onSelectEnd: () => H.rec('onSelectEnd'),
    };
  },
}));
vi.mock('../../../lib/keybindings', async (orig) => ({
  ...(await orig<typeof import('../../../lib/keybindings')>()),
  requestWindowOp: (op: string) => { H.rec('requestWindowOp', op); return H.env.op ?? { done: true }; },
}));
vi.mock('../physics/physicsPlay', async (orig) => ({
  ...(await orig<typeof import('../physics/physicsPlay')>()),
  togglePhysicsPlaying: () => { H.rec('togglePhysicsPlaying'); return true; },
}));
vi.mock('./gestureEngineStatus', async (orig) => ({
  ...(await orig<typeof import('./gestureEngineStatus')>()),
  announceGestureAction: (a: unknown) => H.rec('announceGestureAction', a),
  setGestureEngineStatus: (s: unknown) => H.rec('setGestureEngineStatus', s),
  setGestureHandsInView: (n: unknown) => H.rec('setGestureHandsInView', n),
}));
vi.mock('./gestureCursorStatus', async (orig) => ({
  ...(await orig<typeof import('./gestureCursorStatus')>()),
  setGestureCursor: (c: unknown) => H.rec('setGestureCursor', c),
  hideGestureCursor: () => H.rec('hideGestureCursor'),
}));
vi.mock('./windowGrip', async (orig) => ({
  ...(await orig<typeof import('./windowGrip')>()),
  stepGripOffer: (prev: unknown, x: number, y: number, corners: unknown, t: number) => {
    H.rec('stepGripOffer', prev, x, y, corners, t);
    return H.env.grip === undefined ? prev : H.clone(H.env.grip);
  },
  windowCorners: () => { H.rec('windowCorners'); return []; },
  setWindowGrip: (g: unknown) => { H.rec('setWindowGrip', g); H.grip = g; },
  clearWindowGrip: () => { H.rec('clearWindowGrip'); H.grip = null; },
  getWindowGrip: () => { H.rec('getWindowGrip'); return H.grip ?? { id: null, x: 0, y: 0, locked: false }; },
  requestWindowMove: (m: unknown) => H.rec('requestWindowMove', m),
}));

const CFG: GestureConfig = { ...DEFAULT_GESTURE_CONFIG, viewportW: 1000, viewportH: 800 };
const OPEN = 0.1, SHUT = 0.02;

const hand = (x = 0.5, y = 0.5, pinch: number | null = OPEN, extra: Partial<HandSample> = {}): HandSample =>
  ({ x, y, pinch, confidence: 0.9, ...extra });
const st = (grabbing: boolean, hd: HandSample | null): GestureState =>
  ({ ...initialGestureState(), grabbing, lastX: hd?.x ?? null, lastY: hd?.y ?? null });
/** The pinch machine's answers, scripted. */
const G = {
  none: (): GestureResult => ({ state: initialGestureState(), intent: { kind: 'idle' }, hand: null }),
  track: (hd: HandSample): GestureResult => ({ state: st(false, hd), intent: { kind: 'tracking', x: hd.x, y: hd.y }, hand: hd }),
  start: (hd: HandSample): GestureResult => ({ state: st(true, hd), intent: { kind: 'grab-start', x: hd.x, y: hd.y }, hand: hd }),
  move: (hd: HandSample, dx: number, dy: number): GestureResult => ({ state: st(true, hd), intent: { kind: 'grab-move', dx, dy }, hand: hd }),
  hold: (hd: HandSample | null): GestureResult => ({ state: st(true, hd), intent: { kind: 'idle' }, hand: hd }),
  end: (hd: HandSample | null): GestureResult => ({ state: initialGestureState(), intent: { kind: 'grab-end', reason: 'released' }, hand: hd }),
};
const P = hand(0.5, 0.5, SHUT);
const O = hand(0.5, 0.5, OPEN);
const offer = (t: number, id = 'w1'): GripOffer => ({ corner: { id, x: 300, y: 200 } as GripOffer['corner'], seenT: t });

interface Step { t: number; env?: Env; pair?: boolean; hands?: HandSample[]; do?: (e: GestureEngine) => void }
interface Scenario { name: string; env?: Env; setup?: (e: GestureEngine) => void; steps: Step[] }

const PINCH_ONE_HAND = { recenter: 'oneHand', desktopSwitch: 'oneHand', select: 'pinch' } as const;
const OPEN_SELECT = { recenter: 'twoHand', desktopSwitch: 'twoHand', select: 'openHand' } as const;

const SCENARIOS: Scenario[] = [
  { name: 'nothing in view', steps: [{ t: 0 }, { t: 30 }] },
  {
    name: 'three fingers open the pad, a tile held until it opens',
    setup: (e) => e.setPadHoldMs(100),
    steps: [
      { t: 0, env: { three: { pad: true }, padTile: 'notes', gesture: G.track(O) } },
      { t: 50, env: { padTile: 'notes' }, hands: [O] },
      { t: 120, env: { padTile: 'notes' }, hands: [O] },
      { t: 150, env: { three: { pad: true }, padTile: null }, hands: [O] },
      { t: 180, env: { three: { pad: true }, padTile: 'x' }, hands: [O] },
      { t: 200, env: { three: { pad: true }, padTile: null }, hands: [O] },
      { t: 220, env: { three: { pad: true }, padTile: PAD_CLOSE_ID }, hands: [O] },
      { t: 330, env: { padTile: PAD_CLOSE_ID }, hands: [O] },
      { t: 340, env: { three: { pad: true } }, hands: [hand(0.5, 0.5, OPEN, { confidence: 0.1 })] },
      { t: 360, hands: [] },
      { t: 380, env: { three: { pad: true } }, hands: [hand(0.5, 0.5, OPEN, { confidence: 0.1 })] },
    ],
  },
  {
    name: 'pad tiles that are not apps: practice, physics, from the studio',
    setup: (e) => e.setPadHoldMs(50),
    steps: [
      { t: 0, env: { three: { pad: true }, padTile: PRACTICE_TARGET_ID }, hands: [O] },
      { t: 60, env: { padTile: PRACTICE_TARGET_ID }, hands: [O] },
      { t: 70, env: { three: { pad: true }, padTile: PHYSICS_PLAY_NAV_ITEM }, hands: [O] },
      { t: 130, env: { padTile: PHYSICS_PLAY_NAV_ITEM }, hands: [O] },
      { t: 140, env: { three: { pad: true }, padTile: 'notes', studio: true }, hands: [O] },
      { t: 150, env: { three: { pad: true }, padTile: 'notes' }, hands: [O] },
      { t: 210, env: { padTile: 'notes', studio: true }, hands: [O] },
    ],
  },
  {
    name: 'three fingers in the studio, then held with the pad closed while a pan runs',
    steps: [
      { t: 0, env: { three: { pad: true }, studio: true, gesture: G.track(O) } },
      { t: 30, env: { gesture: G.start(P) } },
      { t: 60, env: { gesture: G.move(P, 12, -7) } },
      { t: 90, env: { three: { active: true }, gesture: G.hold(P) } },
      { t: 120, env: { three: { active: true }, gesture: G.start(P) } },
    ],
  },
  {
    name: 'the scroll clutch, outside and inside the studio',
    steps: [
      { t: 0, env: { clutched: true, gesture: G.track(O) } },
      { t: 30, env: { clutched: true, studio: true, gesture: G.track(O) } },
    ],
  },
  {
    name: 'the spread: full screen, too soon, restore without a label, in the studio',
    steps: [
      { t: 0, env: { spread: true, maxed: false, op: { done: true, label: 'Notes' }, gesture: G.track(O) } },
      { t: 100, env: { spread: true, maxed: false, gesture: G.track(O) } },
      { t: 2100, env: { spread: true, maxed: true, op: { done: false }, gesture: G.track(O) } },
      { t: 4200, env: { spread: true, gesture: G.track(O) } },
      { t: 6300, env: { spread: true, studio: true, gesture: G.track(O) } },
    ],
  },
  {
    name: 'the fist: closes, followed, too soon, in the studio, ignored while grabbing or on a grip',
    steps: [
      { t: 0, env: { fist: { close: true }, op: { done: true, label: 'Notes' }, gesture: G.track(O) } },
      { t: 30, env: { fist: { active: true }, gesture: G.track(O) } },
      { t: 60, env: { fist: { close: true }, gesture: G.track(O) } },
      { t: 2100, env: { fist: { close: true }, op: { done: false }, gesture: G.track(O) } },
      { t: 4200, env: { fist: { close: true }, studio: true, gesture: G.track(O) } },
      { t: 4230, env: { gesture: G.start(P) } },
      { t: 4260, env: { fist: { close: true, active: true }, gesture: G.hold(P) } },
      { t: 4290, env: { gesture: G.end(O) } },
      { t: 4320, env: { grip: offer(4320), gesture: G.track(O) } },
      { t: 6400, env: { fist: { close: true, active: true }, gesture: G.track(O) } },
      { t: 6500, env: { grip: null, fist: { close: true, active: true }, gesture: G.track(O) } },
    ],
  },
  {
    name: 'a taught pose fires the app action, then the app leaves',
    env: { client: { takes: [], appId: 'app', actions: ['next', 'prev'] } },
    setup: (e) => e.setLearned({}),
    steps: [
      { t: 0, env: { learned: 'app:app#next', gesture: G.track(O) } },
      { t: 300, env: { learned: 'app:app#next', gesture: G.track(O) } },
      { t: 650, env: { learned: 'app:app#next', taken: true, gesture: G.track(O) } },
      { t: 700, env: { learned: 'app:app#next', gesture: G.track(O) } },
      { t: 730, env: { client: null, gesture: G.track(O) } },
      { t: 760, env: { client: null, gesture: G.track(O) } },
      { t: 790, env: { learned: 'app:app#prev', gesture: G.track(O) } },
      { t: 1400, env: { learned: 'app:app#prev', taken: null, gesture: G.track(O) } },
      { t: 1430, env: { client: { takes: [], appId: 'app', actions: [] }, gesture: G.track(O) } },
      { t: 1460, env: { learned: 'app:app#prev', studio: true, gesture: G.track(O) } },
    ],
  },
  {
    name: 'the V scrolls: answered, same answer, nothing scrolled, in the studio, no move, then gone',
    steps: [
      { t: 0, env: { two: { anchorY: 0.5, mode: 'scrolling', dy: 0.1 }, gesture: G.track(O) } },
      { t: 30, env: { two: { anchorY: 0.5, mode: 'scrolling', dy: 0.05 }, gesture: G.track(O) } },
      { t: 60, env: { two: { anchorY: 0.5, mode: 'scrolling', dy: -0.05 }, scrolled: false, gesture: G.track(O) } },
      { t: 90, env: { two: { anchorY: 0.5, mode: 'scrolling', dy: 0.05 }, studio: true, gesture: G.track(O) } },
      { t: 120, env: { two: { anchorY: 0.5, mode: 'waiting', dy: 0 }, gesture: G.track(O) } },
      { t: 150, env: { two: { anchorY: 0.5, mode: 'waiting' }, gesture: G.track(O) } },
      { t: 180, env: { gesture: G.track(O) } },
    ],
  },
  {
    name: 'a grab refused: not armed, then a two-hand pose forming',
    steps: [
      { t: 0, env: { three: { active: true }, gesture: G.track(O) } },
      { t: 30, env: { gesture: G.start(P) } },
      { t: 60, env: { gesture: G.start(P) } },
      { t: 90, env: { gesture: G.track(O) } },
      { t: 120, env: { gesture: G.start(P) }, pair: true },
      { t: 150, env: { gesture: G.start(P) } },
    ],
  },
  {
    name: 'a pinch on a dock icon: held to the launch, then one let go early, then one with no hand',
    steps: [
      { t: 0, env: { dock: 'notes', gesture: G.start(P) } },
      { t: 300, env: { dock: 'notes', gesture: G.hold(P) } },
      { t: 400, env: { dock: 'mail', gesture: G.hold(P) } },
      { t: 1100, env: { dock: 'mail', gesture: G.hold(P) } },
      { t: 1130, env: { dock: 'mail', gesture: G.start(P) } },
      { t: 1160, env: { gesture: G.track(O) } },
      { t: 1190, env: { dock: 'notes', gesture: G.start(P) } },
      { t: 1220, env: { gesture: G.end(O) } },
      { t: 1250, env: { dock: 'notes', gesture: G.start(P) } },
      { t: 1280, env: { gesture: G.hold(null) }, hands: [] },
    ],
  },
  {
    name: 'select on an open hand: the pinch never selects, a hover launches once, then the remap changes',
    env: { dock: 'notes' },
    setup: (e) => e.setAssignments(OPEN_SELECT),
    steps: [
      { t: 0, env: { gesture: G.start(P) } },
      { t: 30, env: { gesture: G.end(P) } },
      { t: 60, env: { gesture: G.track(O) } },
      { t: 400, env: { gesture: G.track(O) } },
      { t: 720, env: { gesture: G.track(O) } },
      { t: 750, env: { gesture: G.track(O) } },
      { t: 780, env: { dock: null, gesture: G.track(hand(0.5, 0.5, null)) } },
      { t: 810, env: { gesture: G.track(O) } },
      { t: 840, env: { gesture: G.track(O) }, do: (e) => e.setAssignments({ ...OPEN_SELECT, select: 'pinch' }) },
      { t: 870, env: { gesture: G.track(O) } },
    ],
  },
  {
    name: 'a pinch in the app: aimed, held into a select, let go; a quick grab; a drag too far; a drag the app takes',
    env: { client: { takes: ['select', 'point'] } },
    steps: [
      { t: 0, env: { gesture: G.track(O) } },
      { t: 30, env: { gesture: G.track(hand(0.5004, 0.5, OPEN)) } },
      { t: 60, env: { gesture: G.track(hand(0.51, 0.5, OPEN)) } },
      { t: 90, env: { gesture: G.start(P) } },
      { t: 120, env: { gesture: G.move(P, 3, 4) } },
      { t: 400, env: { gesture: G.hold(P) } },
      { t: 620, env: { gesture: G.hold(P) } },
      { t: 650, env: { gesture: G.hold(P) } },
      { t: 680, env: { gesture: G.end(O) } },
      { t: 710, env: { gesture: G.track(O), client: { takes: ['select', 'point'], grab: true } } },
      { t: 740, env: { gesture: G.start(P), client: { takes: ['select', 'point'], grab: true } } },
      { t: 770, env: { gesture: G.end(O) } },
      { t: 800, env: { gesture: G.track(O) } },
      { t: 830, env: { gesture: G.start(P) } },
      { t: 860, env: { gesture: G.move(P, 30, 0) } },
      { t: 1500, env: { gesture: G.hold(P) } },
      { t: 1530, env: { gesture: G.move(P, 5, 5), drag: true } },
      { t: 1560, env: { gesture: G.end(O), drag: true } },
      { t: 1590, env: { gesture: G.track(O), client: { takes: ['select'], inside: false } } },
      { t: 1620, env: { gesture: G.start(P), client: { takes: ['select'], inside: false } } },
      { t: 1650, env: { gesture: G.end(O), client: { takes: ['point'] } } },
      { t: 1680, env: { gesture: G.track(O), client: { takes: ['point'], inside: false } } },
      { t: 1710, env: { gesture: G.track(O), client: { takes: ['point'], inside: false } } },
      { t: 1740, env: { gesture: G.track(O), client: { takes: ['point'] } } },
      { t: 1770, env: { gesture: G.track(O), client: null } },
      { t: 1800, env: { gesture: G.start(P), client: null } },
      { t: 1830, env: { gesture: G.end(O), client: null } },
    ],
  },
  {
    name: 'a window taken by its corner: offered, carried, put down; offers kept and lost with the hand',
    steps: [
      { t: 0, env: { grip: offer(0), gesture: G.track(O) } },
      { t: 30, env: { gesture: G.start(P) } },
      { t: 60, env: { gesture: G.move(P, 10, 5) } },
      { t: 90, env: { gesture: G.move(P, -4, 2) } },
      { t: 120, env: { gesture: G.hold(null) }, hands: [] },
      { t: 150, env: { gesture: G.end(O) } },
      { t: 180, env: { grip: offer(180), gesture: G.track(O) } },
      { t: 210, env: { gesture: G.none() } },
      { t: 900, env: { gesture: G.none() } },
      { t: 930, env: { grip: offer(930, 'w2'), gesture: G.track(O) } },
      { t: 1500, env: { gesture: G.start(P) } },
      { t: 1530, env: { gesture: G.end(O) } },
      { t: 1560, env: { grip: offer(1560), studio: true, gesture: G.track(O) } },
      { t: 1590, env: { grip: offer(1590), gesture: G.track(O) } },
      { t: 1620, env: { studio: true, gesture: G.start(P) } },
      { t: 1650, env: { studio: true, gesture: G.move(P, 3, 3) } },
      { t: 1680, env: { gesture: G.end(O) } },
      { t: 1710, env: { grip: offer(1710), dock: 'notes', gesture: G.track(O) } },
      { t: 1740, env: { dock: 'notes', gesture: G.start(P) } },
      { t: 1770, env: { gesture: G.end(O) } },
      { t: 1800, env: { grip: offer(1800), gesture: G.track(O) } },
      { t: 1830, env: { gesture: G.start(P) } },
      { t: 1860, env: { gesture: G.move(P, 1, 1) }, do: () => { H.grip = { id: 'other', x: 0, y: 0, locked: true }; } },
      { t: 1890, env: { gesture: G.none() } },
      { t: 1920, env: { gesture: G.end(null) }, hands: [] },
    ],
  },
  {
    name: 'depth while a pinch holds an app that takes it',
    env: { client: { takes: ['depth'] } },
    steps: [
      { t: 0, env: { gesture: G.start(hand(0.5, 0.5, SHUT, { handScale: 0.2 })) } },
      { t: 30, env: { gesture: G.hold(hand(0.5, 0.5, SHUT, { handScale: 0.2 })) } },
      { t: 60, env: { gesture: G.hold(hand(0.5, 0.5, SHUT, { handScale: 0.3 })) } },
      { t: 90, env: { gesture: G.hold(hand(0.5, 0.5, SHUT, { handScale: 0.3 })), studio: true } },
      { t: 120, env: { gesture: G.hold(hand(0.5, 0.5, SHUT, { handScale: 0.3 })) } },
      { t: 150, env: { gesture: G.hold(hand(0.5, 0.5, SHUT, { handScale: 0.31 })), client: null } },
      { t: 180, env: { gesture: G.hold(hand(0.5, 0.5, SHUT, { handScale: 0.31 })) } },
      { t: 210, env: { gesture: G.end(O) } },
    ],
  },
  {
    name: 'one-hand recenter and swipe: fired on the board, taken by the app, in the studio, then remapped away',
    setup: (e) => e.setAssignments(PINCH_ONE_HAND),
    steps: [
      { t: 0, env: { gesture: G.track(O) } },
      { t: 30, env: { gesture: G.track(O) } },
      { t: 900, env: { gesture: G.track(O) } },
      { t: 930, env: { gesture: G.track(O) } },
      { t: 960, env: { gesture: G.track(hand(0.6, 0.5)) } },
      { t: 990, env: { gesture: G.track(hand(0.6, 0.5)) } },
      { t: 1900, env: { gesture: G.track(hand(0.6, 0.5)), taken: false } },
      { t: 1930, env: { gesture: G.track(hand(0.7, 0.5)) } },
      { t: 1960, env: { gesture: G.track(hand(0.7, 0.5)) } },
      { t: 2900, env: { gesture: G.track(hand(0.7, 0.5)), studio: true } },
      { t: 2930, env: { dock: 'notes', gesture: G.track(hand(0.7, 0.5)) } },
      { t: 2960, env: { swipe: { dir: 1, tracking: true }, gesture: G.track(O) } },
      { t: 2990, env: { swipe: { dir: -1, tracking: true }, taken: true, gesture: G.track(O) } },
      { t: 3020, env: { swipe: { dir: 1, tracking: true }, stepped: false, gesture: G.track(O) } },
      { t: 3050, env: { swipe: { dir: -1, tracking: true }, studio: true, gesture: G.track(O) } },
      { t: 3080, env: { swipe: { tracking: true }, gesture: G.track(O) } },
      { t: 3110, env: { gesture: G.track(O) }, do: (e) => e.setAssignments({ recenter: 'twoHand', desktopSwitch: 'twoHand', select: 'pinch' }) },
      { t: 3140, env: { gesture: G.track(O) } },
    ],
  },
  {
    name: 'the one-hand swipe remapped away while it tracks',
    setup: (e) => e.setAssignments(PINCH_ONE_HAND),
    steps: [
      { t: 0, env: { swipe: { tracking: true }, gesture: G.track(O) } },
      { t: 30, env: { gesture: G.track(O) }, do: (e) => e.setAssignments({ ...PINCH_ONE_HAND, desktopSwitch: 'twoHand' }) },
    ],
  },
  {
    name: 'the cursor: a fingertip aimed at a drawn size, and the studio dropping the grip',
    setup: (e) => e.setAimScale(2),
    steps: [
      { t: 0, env: { gesture: G.track(hand(0.4, 0.6, OPEN, { tip: { x: 0.45, y: 0.5 } })) } },
      { t: 30, env: { gesture: G.track(hand(0.4, 0.6, OPEN, { tip: null })) } },
      { t: 60, env: { studio: true, gesture: G.track(hand(0.4, 0.6, OPEN, { tip: { x: 0.45, y: 0.5 } })) }, do: (e) => e.setAimScale(Number.NaN) },
    ],
  },
];

interface Priv { stepSingleHand(obs: HandObservation, cfg: GestureConfig, t: number, pairActionable: boolean): void }

/** The engine fields a step changed (all of them on the first step), with their new values. */
function changedFields(before: Record<string, unknown>, now: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(now)) if (JSON.stringify(v) !== JSON.stringify(before[k])) out[k] = v;
  return out;
}

const flush = (): Promise<void> => new Promise(r => setTimeout(r, 0));

async function play(s: Scenario): Promise<unknown> {
  vi.resetModules();
  H.journal.length = 0;
  H.padOpen = false;
  H.grip = null;
  H.env = {};
  const { GestureEngine } = await import('./gestureEngine');
  const engine = new GestureEngine();
  s.setup?.(engine);
  const out: unknown[] = [];
  let before: Record<string, unknown> = {};
  for (const step of s.steps) {
    H.env = { ...s.env, ...step.env };
    step.do?.(engine);
    H.journal.length = 0;
    const g = H.env.gesture;
    const hands = step.hands ?? (g?.hand ? [g.hand] : []);
    (engine as unknown as Priv).stepSingleHand({ t: step.t, hands }, CFG, step.t, step.pair ?? false);
    await flush();
    const now = plain(engine) as Record<string, unknown>;
    out.push({ t: step.t, calls: [...H.journal], changed: changedFields(before, now), padOpen: H.padOpen, grip: plain(H.grip) });
    before = now;
  }
  return out;
}

describe('GestureEngine.stepSingleHand (golden)', () => {
  it('replays the reference', async () => {
    const record = await playTwice(SCENARIOS, play);
    checkGolden(join(__dirname, 'gestureEngine.stepSingleHand.golden.json'), record);
  });
});
