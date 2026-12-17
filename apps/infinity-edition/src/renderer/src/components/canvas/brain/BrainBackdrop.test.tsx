// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BrainBackdrop.test.tsx — the cable between the scene and the page.
 *
 * Each piece has its own test; what nobody tests otherwise is whether the
 * loop stops, whether the GPU objects are given back, and whether a low frame
 * rate really rebuilds a lighter brain (doc 96 §11). The scene is replaced by
 * a recorder: jsdom has no WebGL.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import type { BrainFrame, BrainScene, BrainSceneOptions } from '@mnemosyne_os/avatar/brainScene';

interface FakeScene extends BrainScene {
  renders: number;
  disposed: boolean;
  options: BrainSceneOptions;
  frames: BrainFrame[];
  /** The shader clock passed with each frame. */
  times: number[];
}

const scenes: FakeScene[] = [];
/** What the host React committed paints at the moment the scene is BUILT (before any effect answered). */
const hostAtBuild: Array<{ background: string; marked: boolean }> = [];
let webgl = true;
// What the fake scene says about its ground; each region on screen at its own x.
let sceneMode: 'night' | 'day' = 'night';
const regionX = (region: number) => 100 + region * 50;
let gpuName: string | null = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4050 Laptop GPU)';

vi.mock('@mnemosyne_os/avatar/brainScene', () => ({
  createBrainScene: (_canvas: HTMLCanvasElement, options: BrainSceneOptions) => {
    const host = _canvas.parentElement as HTMLElement;
    hostAtBuild.push({ background: host.style.background, marked: host.hasAttribute('data-through-wallpaper') });
    if (!webgl) return null;
    const tier = options.pickTier(gpuName);
    const s: FakeScene = {
      tier, gpu: gpuName, options, renders: 0, disposed: false, frames: [], times: [],
      render(f, time) { s.renders++; s.frames.push(f); s.times.push(time); },
      resize() {},
      setColors() {},
      setMotion() {},
      project: (region: number) => ({ x: regionX(region), y: 200 }),
      projectEyes: () => null,
      get mode() { return sceneMode; },
      dispose() { s.disposed = true; },
    };
    scenes.push(s);
    return s;
  },
}));

// Her voice's loudness, as the TTS analyser would give it.
let voiceLevel = 0;
vi.mock('../../widgets/chat/ttsAudio', () => ({ getTtsLevel: () => voiceLevel, getTtsSpectrum: () => false, getSpokenSentence: () => null }));

const plane = { neutralized: false, listeners: new Set<() => void>() };
// The real module but the plane's state: the cues are sent with the real
// senders, so a renamed event breaks here and not in the field.
vi.mock('../canvasPan', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../canvasPan')>()),
  isCanvasNeutralized: () => plane.neutralized,
  // BrainBackdrop stops on isPlaneOnScreen(), not isCanvasNeutralized alone.
  isPlaneOnScreen: () => !plane.neutralized,
  subscribePlaneLookable: (cb: () => void) => { plane.listeners.add(cb); return () => plane.listeners.delete(cb); },
}));

import BrainBackdrop from './BrainBackdrop';
import { BOARD_IMAGE_ATTR } from './brainColors';
import { getBrainBackdropStatus, subscribeBrainBackdropStatus } from './brainBackdropStatus';
import { FORM_SECONDS, FPS_WINDOW_S, STEP_DOWN_WINDOWS, tourView } from '@mnemosyne_os/avatar/brainBackdropModel';
import { TURN_S, STILL_CUE_S, FRONT, COMETS_AFTER_TURN } from './brainCues';
import { REGION_VIEWS } from '@mnemosyne_os/avatar/brainCloud';
import { FS } from '@mnemosyne_os/avatar/faceShapes';
import { announceWindowsOpened, announceMemoryServed } from '../canvasPan';
import { noteUserWords, __resetUserVoiceForTests } from '../../../lib/userVoice';

// The comet layer's 2D context, recorded: how many strokes it was asked for,
// every point a trail was drawn to or started from, the halos, the blending.
let strokes = 0;
let points: Array<{ x: number; y: number }> = [];
let starts: Array<{ x: number; y: number }> = [];
let halos: number[][] = [];
let blends: string[] = [];
function fake2d() {
  const noop = () => {};
  return {
    setTransform: noop, clearRect: noop, beginPath: noop, arc: noop, fill: noop, rect: noop,
    stroke: () => { strokes++; },
    lineTo: (x: number, y: number) => { points.push({ x, y }); },
    moveTo: (x: number, y: number) => { starts.push({ x, y }); },
    roundRect: (...a: number[]) => { halos.push(a); },
    set globalCompositeOperation(v: string) { blends.push(v); },
    get globalCompositeOperation() { return blends.at(-1) ?? 'source-over'; },
  };
}

// A hand-driven animation clock: frames run only when the test says so.
let queue = new Map<number, FrameRequestCallback>();
let nextId = 1;
let now = 0;
function runFrames(count: number, msPerFrame: number) {
  for (let i = 0; i < count; i++) {
    now += msPerFrame;
    const pending = queue;
    queue = new Map();
    pending.forEach(cb => cb(now));
  }
}
/** Frames that form the brain, then `windows` full measured windows, at `fps`. */
const framesFor = (windows: number, fps: number) => Math.ceil((FORM_SECONDS + windows * FPS_WINDOW_S + 1) * fps);
const notifyPlane = () => act(() => { plane.listeners.forEach(cb => cb()); });

let reduceMotion = false;

beforeEach(() => {
  scenes.length = 0;
  hostAtBuild.length = 0;
  webgl = true;
  gpuName = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4050 Laptop GPU)';
  plane.neutralized = false;
  plane.listeners.clear();
  queue = new Map();
  now = 0;
  reduceMotion = false;
  voiceLevel = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { const id = nextId++; queue.set(id, cb); return id; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { queue.delete(id); });
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: q.includes('reduce') ? reduceMotion : false,
    addEventListener: () => {}, removeEventListener: () => {},
  }));
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
  document.documentElement.removeAttribute('data-theme');
  strokes = 0;
  points = [];
  starts = [];
  halos = [];
  blends = [];
  sceneMode = 'night';
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => fake2d()) as never);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.classList.remove('mnemo-widget-interacting');
  document.querySelectorAll('[data-widget-id]').forEach(el => el.remove());
});

describe('BrainBackdrop — the loop and the GPU', () => {
  it('draws on every frame and gives the GPU back on unmount', () => {
    const { unmount } = render(<BrainBackdrop />);
    expect(scenes).toHaveLength(1);
    runFrames(10, 16);
    expect(scenes[0]!.renders).toBe(10);
    unmount();
    expect(scenes[0]!.disposed).toBe(true);
    expect(queue.size).toBe(0);
    expect(getBrainBackdropStatus()).toEqual({ state: 'off' });
  });

  it('stops while the window is hidden and starts again when it comes back', () => {
    let hidden = false;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    render(<BrainBackdrop />);
    runFrames(3, 16);
    hidden = true;
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(queue.size).toBe(0);
    const before = scenes[0]!.renders;
    runFrames(5, 16);
    expect(scenes[0]!.renders).toBe(before);
    hidden = false;
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    runFrames(2, 16);
    expect(scenes[0]!.renders).toBe(before + 2);
  });

  it('stops while a window is fullscreen over the plane', () => {
    render(<BrainBackdrop />);
    plane.neutralized = true;
    notifyPlane();
    expect(queue.size).toBe(0);
    const s = getBrainBackdropStatus();
    expect(s.state === 'running' && s.paused).toBe(true);
  });

  it('a pan republishes nothing while the brain runs', () => {
    render(<BrainBackdrop />);
    let writes = 0;
    const off = subscribeBrainBackdropStatus(() => { writes++; });
    for (let i = 0; i < 60; i++) notifyPlane();
    off();
    expect(writes).toBe(0);
  });

  it('the speed setting runs the shader clock (breathing, pulses) faster or slower', () => {
    render(<BrainBackdrop speed={2} />);
    runFrames(240, 1000 / 60);
    // Four seconds at 60 fps, at speed 2: the clock is at 8 s.
    expect(scenes[0]!.times.at(-1)!).toBeCloseTo(8, 3);
  });

  it('at rest the brain faces the person, nothing lit', () => {
    render(<BrainBackdrop />);
    runFrames(300, 1000 / 60);
    const last = scenes[0]!.frames.at(-1)!;
    expect(last.ry).toBeCloseTo(FRONT.ry, 6);
    expect(last.rx).toBeCloseTo(FRONT.rx, 6);
    expect(last.act.every(a => a === 0)).toBe(true);
  });
});

describe('BrainBackdrop — reduced motion', () => {
  it('draws one still picture and no loop', () => {
    reduceMotion = true;
    render(<BrainBackdrop />);
    expect(scenes[0]!.options.motion).toBe(false);
    expect(scenes[0]!.renders).toBe(1);
    expect(queue.size).toBe(0);
    const s = getBrainBackdropStatus();
    expect(s.state === 'running' && s.still).toBe(true);
  });

  it('a pan of the plane redraws nothing and republishes nothing', () => {
    reduceMotion = true;
    render(<BrainBackdrop />);
    let writes = 0;
    const off = subscribeBrainBackdropStatus(() => { writes++; });
    for (let i = 0; i < 60; i++) notifyPlane();
    off();
    expect(scenes[0]!.renders).toBe(1);
    expect(writes).toBe(0);
  });

  // ⚠️ The redraw on a theme change is not tested here: test/setup.ts replaces
  // MutationObserver (and ResizeObserver) with mocks that never call back.
});

describe('BrainBackdrop — WebGL', () => {
  it('says so when WebGL is missing, and leaves no black rectangle behind', () => {
    webgl = false;
    const { container } = render(<BrainBackdrop />);
    expect(getBrainBackdropStatus()).toEqual({ state: 'no-webgl' });
    expect(queue.size).toBe(0);
    expect((container.firstChild as HTMLElement).style.background).toBe('transparent');
  });

  it('paints its night ground while the scene runs', () => {
    const { container } = render(<BrainBackdrop />);
    expect((container.firstChild as HTMLElement).style.background).toBe('var(--brain-ground)');
  });

  it('a lost context stops the loop and says so; its return builds the brain again', () => {
    const { container } = render(<BrainBackdrop />);
    const canvas = container.querySelector('canvas')!;
    const lost = new Event('webglcontextlost', { cancelable: true });
    act(() => { canvas.dispatchEvent(lost); });
    expect(lost.defaultPrevented).toBe(true);
    expect(queue.size).toBe(0);
    expect(getBrainBackdropStatus()).toEqual({ state: 'no-webgl' });
    expect((container.firstChild as HTMLElement).style.background).toBe('transparent');
    act(() => { canvas.dispatchEvent(new Event('webglcontextrestored')); });
    expect(scenes).toHaveLength(2);
    expect(scenes[0]!.disposed).toBe(true);
    expect(getBrainBackdropStatus().state).toBe('running');
  });
});

describe('BrainBackdrop — the tier and the measured step-down', () => {
  it('starts lite on an integrated GPU, and says why', () => {
    gpuName = 'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11)';
    render(<BrainBackdrop />);
    expect(scenes[0]!.tier).toBe('lite');
    const s = getBrainBackdropStatus();
    expect(s.state === 'running' && s.reason).toBe('integrated');
  });

  it('rebuilds a lighter brain, already formed, after slow windows in a row', () => {
    render(<BrainBackdrop />);
    expect(scenes[0]!.tier).toBe('full');
    act(() => { runFrames(framesFor(STEP_DOWN_WINDOWS, 25), 40); });
    expect(scenes).toHaveLength(2);
    expect(scenes[0]!.disposed).toBe(true);
    expect(scenes[1]!.tier).toBe('lite');
    const s = getBrainBackdropStatus();
    expect(s.state === 'running' && s.reason).toBe('measured');
    // The rebuilt brain does not scatter again.
    runFrames(1, 40);
    expect(scenes[1]!.frames[0]!.form).toBe(1);
  });

  it('a single freeze does not step down', () => {
    render(<BrainBackdrop />);
    act(() => { runFrames(framesFor(2, 60), 1000 / 60); });
    // One frame of 1.3 s (clamped to 0.1 s of tour), then a fine rate again.
    act(() => { runFrames(1, 1300); runFrames(Math.ceil(3 * FPS_WINDOW_S * 60), 1000 / 60); });
    expect(scenes).toHaveLength(1);
  });

  it('keeps full at a good rate, and publishes the measured number', () => {
    render(<BrainBackdrop />);
    act(() => { runFrames(framesFor(2, 60), 1000 / 60); });
    expect(scenes).toHaveLength(1);
    const s = getBrainBackdropStatus();
    expect(s.state === 'running' && Math.round(s.fps ?? 0)).toBe(60);
  });

  it('never measures the forming frames (shader compile, buffer upload)', () => {
    render(<BrainBackdrop />);
    // Formation at 10 fps: life advances 0.1 s per frame, so 24 frames form it.
    act(() => { runFrames(Math.ceil(FORM_SECONDS / 0.1), 100); });
    act(() => { runFrames(Math.ceil((FPS_WINDOW_S + 0.5) * 60), 1000 / 60); });
    const s = getBrainBackdropStatus();
    expect(s.state === 'running' && Math.round(s.fps ?? 0)).toBe(60);
  });

  it('does not count a frame skipped for a dragged window as a slow one', () => {
    render(<BrainBackdrop />);
    act(() => { runFrames(framesFor(1, 60), 1000 / 60); });
    document.body.classList.add('mnemo-widget-interacting');
    // A long drag at a low rate: those frames belong to the window.
    act(() => { runFrames(600, 40); });
    document.body.classList.remove('mnemo-widget-interacting');
    // Half a second after the drag: no window can have closed yet, so the rate
    // shown is still the one measured before it, never one diluted by the drag.
    act(() => { runFrames(30, 1000 / 60); });
    const s = getBrainBackdropStatus();
    expect(s.state === 'running' && Math.round(s.fps ?? 0)).toBe(60);
    act(() => { runFrames(Math.ceil((2 * FPS_WINDOW_S + 1) * 60), 1000 / 60); });
    expect(scenes).toHaveLength(1);
  });

  it('an explicit full quality is never stepped down', () => {
    render(<BrainBackdrop quality="full" />);
    act(() => { runFrames(framesFor(STEP_DOWN_WINDOWS + 1, 25), 40); });
    expect(scenes).toHaveLength(1);
  });

  it('a new choice of quality forgets the step-down: back to Auto starts from the GPU name', () => {
    const { rerender } = render(<BrainBackdrop quality="auto" />);
    act(() => { runFrames(framesFor(STEP_DOWN_WINDOWS, 25), 40); });
    expect(scenes.at(-1)!.tier).toBe('lite');
    rerender(<BrainBackdrop quality="full" />);
    expect(scenes.at(-1)!.tier).toBe('full');
    const builds = scenes.length;
    rerender(<BrainBackdrop quality="auto" />);
    // One build, not two, and from the GPU's name (a discrete card: full).
    expect(scenes.length).toBe(builds + 1);
    expect(scenes.at(-1)!.tier).toBe('full');
    const s = getBrainBackdropStatus();
    expect(s.state === 'running' && s.reason).toBe('discrete');
  });
});

/** A window on the board where the comets can land; `box.left` moves it. */
function putWindow(id: string) {
  const box = { left: 300 };
  const el = document.createElement('div');
  el.setAttribute('data-widget-id', id);
  el.getBoundingClientRect = () => ({ left: box.left, top: 100, width: 300, height: 200, right: box.left + 300, bottom: 300, x: box.left, y: 100, toJSON: () => ({}) });
  document.body.appendChild(el);
  return box;
}
const FRAME = 1000 / 60;
const turnFrames = Math.ceil(TURN_S * 60) + 2;
// Frames before the comets of a swing leave: turn, light, then comets.
const LEAVE = Math.ceil(TURN_S * COMETS_AFTER_TURN * 60) + 1;

describe('BrainBackdrop — what the person just did (doc 173 §8)', () => {
  it('a window opened swings the brain to its region, and the tour carries on from there', () => {
    render(<BrainBackdrop />);
    runFrames(60, FRAME);
    act(() => { announceWindowsOpened([{ id: 'explorer' }]); });
    runFrames(turnFrames, FRAME);
    const landed = scenes[0]!.frames.at(-1)!;
    expect(landed.rx).toBeCloseTo(REGION_VIEWS[1]!.rx, 6);
    expect(landed.act[1]).toBeGreaterThanOrEqual(1);
    // Where the tour alone would be now: region 0, lit. The cue took it away.
    expect(tourView((60 + turnFrames) / 60).act[0]).toBeGreaterThan(0.9);
    expect(landed.act[0]).toBeLessThan(0.01);
    // Two seconds on, the tour holds the region it landed on, still lit.
    runFrames(120, FRAME);
    const later = scenes[0]!.frames.at(-1)!;
    expect(later.rx).toBeCloseTo(REGION_VIEWS[1]!.rx, 6);
    expect(later.act[1]).toBeCloseTo(1, 6);
  });

  it('even in the first seconds, a swing takes the short way (never more than half a turn)', () => {
    render(<BrainBackdrop />);
    runFrames(30, FRAME);
    const start = scenes[0]!.frames.at(-1)!.ry;
    // The agents region: the one furthest along the tour from where it starts.
    act(() => { announceWindowsOpened([{ id: 'chantier' }]); });
    runFrames(turnFrames, FRAME);
    // As an angle: at the hand-over the tour may hold the same stop whole turns
    // away (the same picture), so a raw difference would count a full turn.
    const angle = (d: number) => { const m = ((d % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI); return Math.min(m, 2 * Math.PI - m); };
    const swing = scenes[0]!.frames.slice(-turnFrames).map(f => angle(f.ry - start));
    expect(Math.max(...swing)).toBeLessThanOrEqual(Math.PI + 0.01);
    // And the turn itself, frame by frame, never went the long way round.
    const during = scenes[0]!.frames.slice(-turnFrames, -2).map(f => Math.abs(f.ry - start));
    expect(Math.max(...during)).toBeLessThanOrEqual(Math.PI + 0.01);
    expect(scenes[0]!.frames.at(-1)!.rx).toBeCloseTo(REGION_VIEWS[4]!.rx, 6);
  });

  it('the swing starts from the picture on screen: no jump on the frame it begins', () => {
    render(<BrainBackdrop />);
    runFrames(200, FRAME);
    const before = scenes[0]!.frames.at(-1)!;
    act(() => { announceWindowsOpened([{ id: 'recorder' }]); });
    runFrames(1, FRAME);
    const first = scenes[0]!.frames.at(-1)!;
    expect(Math.abs(first.ry - before.ry)).toBeLessThan(0.01);
  });

  it('a window with no declared engine changes nothing', () => {
    render(<BrainBackdrop />);
    runFrames(60, FRAME);
    act(() => { announceWindowsOpened([{ id: 'settings' }]); });
    runFrames(100, FRAME);
    const last = scenes[0]!.frames.at(-1)!;
    expect(last.ry).toBeCloseTo(FRONT.ry, 6);
    expect(last.act.every(a => a === 0)).toBe(true);
  });

  it('several apps at once: no swing, each region flashes', () => {
    render(<BrainBackdrop />);
    runFrames(60, FRAME);
    act(() => { announceWindowsOpened([{ id: 'notes' }, { id: 'explorer' }]); });
    runFrames(10, FRAME);
    const last = scenes[0]!.frames.at(-1)!;
    expect(last.ry).toBeCloseTo(FRONT.ry, 6);
    expect(last.act[1]!).toBeGreaterThan(0.3);
    expect(last.act[0]!).toBeGreaterThan(0.3);
  });

  it('an answer given memory flashes the memory region and does not swing', () => {
    render(<BrainBackdrop />);
    runFrames(300, FRAME);
    act(() => { announceMemoryServed({ widgetId: 'chat', memory: 4, images: 0 }); });
    runFrames(10, FRAME);
    const last = scenes[0]!.frames.at(-1)!;
    expect(last.ry).toBeCloseTo(FRONT.ry, 6);
    expect(last.act[0]!).toBeGreaterThan(0.3);
  });

  it('nobody hears a cue while the loop is stopped', () => {
    let hidden = false;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    render(<BrainBackdrop />);
    runFrames(60, FRAME);
    hidden = true;
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    act(() => { announceWindowsOpened([{ id: 'explorer' }]); });
    hidden = false;
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    runFrames(turnFrames, FRAME);
    const last = scenes[0]!.frames.at(-1)!;
    expect(last.ry).toBeCloseTo(FRONT.ry, 6);
    expect(last.act.every(a => a === 0)).toBe(true);
  });

  it('flies comets to the window that opened, when it is on the board', () => {
    putWindow('explorer');
    render(<BrainBackdrop />);
    runFrames(30, FRAME);
    act(() => { announceWindowsOpened([{ id: 'explorer' }]); });
    runFrames(LEAVE + 30, FRAME);
    expect(strokes).toBeGreaterThan(0);
  });

  it('a comet leaves from the region of the window that opened', () => {
    putWindow('recorder'); // voice: region 2
    render(<BrainBackdrop />);
    runFrames(30, FRAME);
    act(() => { announceWindowsOpened([{ id: 'recorder' }]); });
    runFrames(LEAVE + 6, FRAME);
    // A trail's first segment starts at the region while its tail has not left.
    expect(starts.some(p => Math.abs(p.x - regionX(2)) < 1e-6 && Math.abs(p.y - 200) < 1e-6)).toBe(true);
    expect(starts.some(p => Math.abs(p.x - regionX(0)) < 1e-6 && Math.abs(p.y - 200) < 1e-6)).toBe(false);
  });

  it('by day the comets are ink: the layer is told the ground is light', () => {
    sceneMode = 'day';
    putWindow('explorer');
    render(<BrainBackdrop />);
    runFrames(30, FRAME);
    act(() => { announceWindowsOpened([{ id: 'explorer' }]); });
    runFrames(LEAVE + 20, FRAME);
    expect(blends.length).toBeGreaterThan(0);
    expect(blends).not.toContain('lighter');
  });

  it('the window is placed in the layer pixels: the layer may not start at the screen edge', () => {
    putWindow('explorer'); // left 300 on screen
    const { container } = render(<BrainBackdrop />);
    // The plane starts after a rail of 64 px on the left.
    (container.firstChild as HTMLElement).getBoundingClientRect = () => ({ left: 64, top: 0, width: 1200, height: 700, right: 1264, bottom: 700, x: 64, y: 0, toJSON: () => ({}) });
    runFrames(30, FRAME);
    act(() => { announceWindowsOpened([{ id: 'explorer' }]); });
    runFrames(LEAVE + 70, FRAME);
    expect(halos.length).toBeGreaterThan(0);
    // The halo stands just outside the window, which starts at 300 - 64 = 236 in the layer.
    for (const [x] of halos) {
      expect(x!).toBeLessThan(236);
      expect(x!).toBeGreaterThan(236 - 20);
    }
  });

  it('flies none to a window that is not there, and gives the volley up', () => {
    render(<BrainBackdrop />);
    runFrames(30, FRAME);
    act(() => { announceWindowsOpened([{ id: 'explorer' }]); });
    runFrames(200, FRAME);
    expect(strokes).toBe(0);
    // Found too late: the volley was given up, nothing flies to it.
    putWindow('explorer');
    runFrames(60, FRAME);
    expect(strokes).toBe(0);
  });

  it('hears nothing once unmounted', () => {
    // Still mode answers a cue by drawing at once: a listener left behind would show.
    reduceMotion = true;
    const { unmount } = render(<BrainBackdrop />);
    unmount();
    const renders = scenes[0]!.renders;
    act(() => { announceWindowsOpened([{ id: 'explorer' }]); });
    act(() => { announceMemoryServed({ widgetId: 'chat', memory: 2, images: 0 }); });
    runFrames(10, FRAME);
    expect(scenes[0]!.renders).toBe(renders);
  });

  it('a second window during a swing turns from where the brain is, not from where it was', () => {
    render(<BrainBackdrop />);
    runFrames(60, FRAME);
    act(() => { announceWindowsOpened([{ id: 'explorer' }]); });
    runFrames(40, FRAME);
    const mid = scenes[0]!.frames.at(-1)!;
    act(() => { announceWindowsOpened([{ id: 'recorder' }]); });
    runFrames(1, FRAME);
    const next = scenes[0]!.frames.at(-1)!;
    expect(Math.abs(next.ry - mid.ry)).toBeLessThan(0.01);
    runFrames(turnFrames, FRAME);
    expect(scenes[0]!.frames.at(-1)!.rx).toBeCloseTo(REGION_VIEWS[2]!.rx, 6);
  });

  it('the comets follow a window that moves while they fly (the camera flies to it)', () => {
    const box = putWindow('explorer');
    render(<BrainBackdrop />);
    runFrames(30, FRAME);
    act(() => { announceWindowsOpened([{ id: 'explorer' }]); });
    runFrames(LEAVE + 15, FRAME);
    box.left = 3000;
    points = [];
    runFrames(30, FRAME);
    expect(points.some(p => p.x > 2500)).toBe(true);
  });

  it('comets in flight are dropped when the loop stops, not resumed later', () => {
    let hidden = false;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    putWindow('explorer');
    render(<BrainBackdrop />);
    runFrames(30, FRAME);
    act(() => { announceWindowsOpened([{ id: 'explorer' }]); });
    runFrames(LEAVE + 10, FRAME);
    hidden = true;
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    hidden = false;
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    strokes = 0;
    runFrames(30, FRAME);
    expect(strokes).toBe(0);
  });
});

describe('BrainBackdrop — a cue with reduced motion', () => {
  it('lights the region on the still picture, then puts it out: no swing, no comet', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      reduceMotion = true;
      putWindow('explorer');
      render(<BrainBackdrop />);
      expect(scenes[0]!.renders).toBe(1);
      act(() => { announceWindowsOpened([{ id: 'explorer' }]); });
      expect(scenes[0]!.renders).toBe(2);
      expect(scenes[0]!.frames.at(-1)!.act[1]).toBe(1);
      expect(queue.size).toBe(0);
      act(() => { vi.advanceTimersByTime(STILL_CUE_S * 1000); });
      expect(scenes[0]!.renders).toBe(3);
      expect(scenes[0]!.frames.at(-1)!.act.every(a => a === 0)).toBe(true);
      expect(strokes).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('BrainBackdrop — a face speaks only with her voice', () => {
  it('the mouth stays shut in silence, opens with the voice, and shuts again after it', () => {
    render(<BrainBackdrop shape="woman" />);
    runFrames(30, 16);
    expect(scenes[0]!.frames.at(-1)!.face!.weights[FS.jawOpen]).toBeLessThan(0.01);
    voiceLevel = 0.8;
    runFrames(20, 16);
    expect(scenes[0]!.frames.at(-1)!.face!.weights[FS.jawOpen]).toBeGreaterThan(0.7);
    voiceLevel = 0;
    runFrames(40, 16);
    expect(scenes[0]!.frames.at(-1)!.face!.weights[FS.jawOpen]).toBeLessThan(0.05);
  });

  it('a window that arrives draws her eyes to where it is, a moment later (doc 180 §47)', () => {
    // Her own gestures off: nothing of hers moves her eyes, only the window does (her gaze is on).
    const life = { expressions: false, gaze: true, voice: true, arcs: true };
    const watch = (announce: boolean) => {
      cleanup();
      scenes.length = 0;
      const { container } = render(<BrainBackdrop shape="woman" formed life={life} />);
      (container.firstChild as HTMLElement).getBoundingClientRect = () => ({ left: 0, top: 0, width: 1200, height: 700, right: 1200, bottom: 700, x: 0, y: 0, toJSON: () => ({}) });
      document.querySelectorAll('[data-widget-id]').forEach(el => el.remove());
      const el = document.createElement('div');
      el.setAttribute('data-widget-id', 'app-right');
      // On the right of the layer: its middle at 1050 of 1200 px across.
      el.getBoundingClientRect = () => ({ left: 900, top: 250, width: 300, height: 200, right: 1200, bottom: 450, x: 900, y: 250, toJSON: () => ({}) });
      document.body.appendChild(el);
      runFrames(60, 16);
      if (announce) act(() => { announceWindowsOpened([{ id: 'app-right' }]); });
      const xs: number[] = [];
      for (let i = 0; i < 75; i++) { runFrames(1, 16); xs.push(scenes[0]!.frames.at(-1)!.face!.look.x); }
      return xs;
    };
    const seen = watch(true);
    // Not at once (the window is read once laid out, then her eyes need a moment), then well to the right.
    expect(Math.max(...seen.slice(0, 7))).toBeLessThan(0.2);
    expect(Math.max(...seen)).toBeGreaterThan(0.45);
    // No window, no glance.
    expect(Math.max(...watch(false))).toBeLessThan(0.2);
  });

  it('what the person wrote or said reaches her face: a faint smile at glad words, a moment later (doc 180 §46)', () => {
    // Her own life draws on Math.random: pinned here, so a smile of her own cannot pass for the mirror.
    const smileAfter = (words: boolean) => {
      cleanup();
      scenes.length = 0;
      __resetUserVoiceForTests();
      let s = 7;
      const spy = vi.spyOn(Math, 'random').mockImplementation(() => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; });
      try {
        render(<BrainBackdrop shape="woman" formed life={{ expressions: true, gaze: true, voice: true, arcs: true }} />);
        // Past her waking (she listens and mirrors once awake).
        runFrames(300, 16);
        if (words) act(() => { noteUserWords('Merci, c’est génial'); });
        let smile = 0;
        for (let i = 0; i < 60; i++) { runFrames(1, 16); smile = Math.max(smile, scenes[0]!.frames.at(-1)!.face!.weights[FS.smileL] ?? 0); }
        return smile;
      } finally {
        spy.mockRestore();
        __resetUserVoiceForTests();
      }
    };
    expect(smileAfter(false)).toBeLessThan(0.1);
    expect(smileAfter(true)).toBeGreaterThan(0.2);
  });

  it('words written while she was not drawn (the window hidden) bring no late smile when she comes back', () => {
    let hidden = false;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    __resetUserVoiceForTests();
    let s = 7;
    const spy = vi.spyOn(Math, 'random').mockImplementation(() => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; });
    try {
      render(<BrainBackdrop shape="woman" formed life={{ expressions: true, gaze: true, voice: true, arcs: true }} />);
      runFrames(300, 16);
      hidden = true;
      act(() => { document.dispatchEvent(new Event('visibilitychange')); });
      act(() => { noteUserWords('Merci, c’est génial'); });
      hidden = false;
      act(() => { document.dispatchEvent(new Event('visibilitychange')); });
      let smile = 0;
      for (let i = 0; i < 60; i++) { runFrames(1, 16); smile = Math.max(smile, scenes[0]!.frames.at(-1)!.face!.weights[FS.smileL] ?? 0); }
      expect(smile).toBeLessThan(0.1);
    } finally {
      spy.mockRestore();
      hidden = false;
      __resetUserVoiceForTests();
    }
  });

  it('a figure without a face never reads the voice', () => {
    voiceLevel = 1;
    render(<BrainBackdrop shape="skull" />);
    runFrames(20, 16);
    expect(scenes[0]!.frames.at(-1)!.face).toBeUndefined();
  });
});

describe('BrainBackdrop — over the board’s wallpaper (doc 173 §10)', () => {
  const root = document.documentElement;
  const hostOf = (container: HTMLElement) => container.firstChild as HTMLElement;
  const marked = (container: HTMLElement) => hostOf(container).hasAttribute('data-through-wallpaper');
  /**
   * The theme observer, played by hand: test/setup.ts replaces MutationObserver
   * with a mock that never calls back. This one keeps the callbacks.
   */
  const keepObservers = (): Array<() => void> => {
    const observers: Array<() => void> = [];
    vi.stubGlobal('MutationObserver', class {
      constructor(cb: () => void) { observers.push(cb); }
      observe() {}
      disconnect() {}
    });
    return observers;
  };
  afterEach(() => root.removeAttribute('style'));

  it('a theme with a wallpaper: the scene clears to black, paints no ground, and marks its host', () => {
    root.style.setProperty('--board-particles-blend', 'screen');
    const { container } = render(<BrainBackdrop overWallpaper />);
    expect(scenes[0]!.options.colors.ground).toBe('#000000');
    expect(hostOf(container).style.background).toBe('transparent');
    expect(marked(container)).toBe(true);
  });

  it('says so in its FIRST commit: no frame of the opaque ground while the scene is built', () => {
    // The build takes tens of milliseconds. A mark that waited for it left the
    // opaque ground on screen for a frame, each time the scene was mounted.
    root.style.setProperty('--board-particles-blend', 'screen');
    render(<BrainBackdrop overWallpaper />);
    expect(hostAtBuild).toEqual([{ background: 'transparent', marked: true }]);
  });

  it('a theme without one keeps the opaque ground, on the board too', () => {
    const { container } = render(<BrainBackdrop overWallpaper />);
    expect(scenes[0]!.options.colors.ground).not.toBe('#000000');
    expect(hostOf(container).style.background).toBe('var(--brain-ground)');
    expect(marked(container)).toBe(false);
    expect(hostAtBuild).toEqual([{ background: 'var(--brain-ground)', marked: false }]);
  });

  it('a scene on its own stage keeps its ground even in a theme with a wallpaper', () => {
    // The onboarding's stage, the avatar studio: nothing is behind them to show.
    root.style.setProperty('--board-particles-blend', 'screen');
    const { container } = render(<BrainBackdrop />);
    expect(scenes[0]!.options.colors.ground).not.toBe('#000000');
    expect(hostOf(container).style.background).toBe('var(--brain-ground)');
    expect(marked(container)).toBe(false);
  });

  it('a light ground chosen by the person stays opaque: ink is not blended as light', () => {
    root.style.setProperty('--board-particles-blend', 'screen');
    root.style.setProperty('--brain-ground', '#e9ebf1');
    const { container } = render(<BrainBackdrop overWallpaper />);
    expect(scenes[0]!.options.colors.ground).toBe('#e9ebf1');
    expect(hostOf(container).style.background).toBe('var(--brain-ground)');
    expect(marked(container)).toBe(false);
  });

  it('without WebGL nothing is marked: there is no picture to blend', () => {
    webgl = false;
    root.style.setProperty('--board-particles-blend', 'screen');
    const { container } = render(<BrainBackdrop overWallpaper />);
    expect(marked(container)).toBe(false);
    expect(hostOf(container).style.background).toBe('transparent');
  });

  it('switching to a theme with a wallpaper while it runs lets it through, without a rebuild', () => {
    const observers = keepObservers();
    const setColors = vi.fn();
    const { container } = render(<BrainBackdrop overWallpaper />);
    scenes[0]!.setColors = setColors;
    expect(observers.length).toBeGreaterThan(0);
    act(() => {
      root.style.setProperty('--board-particles-blend', 'screen');
      observers.forEach(cb => cb());
    });
    expect(scenes).toHaveLength(1);
    expect(setColors).toHaveBeenLastCalledWith(expect.objectContaining({ ground: '#000000' }));
    expect(hostOf(container).style.background).toBe('transparent');
    expect(marked(container)).toBe(true);
  });

  it('the person’s picture arriving under a flat theme lets it through, without a rebuild (field 2026-11-17)', () => {
    // The picture is read after the scene is built: the switch rides the observer.
    const observers: Array<() => void> = [];
    const watched: string[][] = [];
    vi.stubGlobal('MutationObserver', class {
      constructor(cb: () => void) { observers.push(cb); }
      observe(_t: Node, o?: MutationObserverInit) { if (o?.attributeFilter) watched.push(o.attributeFilter); }
      disconnect() {}
    });
    const setColors = vi.fn();
    const { container } = render(<BrainBackdrop overWallpaper />);
    scenes[0]!.setColors = setColors;
    expect(marked(container)).toBe(false);
    expect(watched.some(f => f.includes(BOARD_IMAGE_ATTR))).toBe(true);
    try {
      act(() => {
        root.setAttribute(BOARD_IMAGE_ATTR, '');
        observers.forEach(cb => cb());
      });
      expect(scenes).toHaveLength(1);
      expect(setColors).toHaveBeenLastCalledWith(expect.objectContaining({ ground: '#000000' }));
      expect(hostOf(container).style.background).toBe('transparent');
      expect(marked(container)).toBe(true);
    } finally {
      root.removeAttribute(BOARD_IMAGE_ATTR);
    }
  });

  it('leaving a theme with a wallpaper gives the scene its opaque ground back', () => {
    const observers = keepObservers();
    root.style.setProperty('--board-particles-blend', 'screen');
    const setColors = vi.fn();
    const { container } = render(<BrainBackdrop overWallpaper />);
    scenes[0]!.setColors = setColors;
    expect(marked(container)).toBe(true);
    act(() => {
      root.style.setProperty('--board-particles-blend', 'normal');
      observers.forEach(cb => cb());
    });
    expect(scenes).toHaveLength(1);
    expect(setColors.mock.calls.at(-1)![0].ground).not.toBe('#000000');
    expect(hostOf(container).style.background).toBe('var(--brain-ground)');
    expect(marked(container)).toBe(false);
  });

  it('a board colour that is already black: the wallpaper still starts to show', () => {
    // Appearance › Colours, board colour #000000, in a theme without a wallpaper.
    // The same black under Glass: no colour changes, only the blend does.
    const observers = keepObservers();
    root.style.setProperty('--brain-ground', '#000000');
    const { container } = render(<BrainBackdrop overWallpaper />);
    expect(marked(container)).toBe(false);
    act(() => {
      root.style.setProperty('--board-particles-blend', 'screen');
      observers.forEach(cb => cb());
    });
    expect(hostOf(container).style.background).toBe('transparent');
    expect(marked(container)).toBe(true);
  });

  it('a scene built again reads the theme again', () => {
    // The first-commit reading is taken once; a rebuild (another figure here) is what corrects it.
    const { container, rerender } = render(<BrainBackdrop overWallpaper />);
    expect(marked(container)).toBe(false);
    root.style.setProperty('--board-particles-blend', 'screen');
    rerender(<BrainBackdrop overWallpaper shape="butterfly" />);
    expect(scenes).toHaveLength(2);
    expect(scenes[1]!.options.colors.ground).toBe('#000000');
    expect(marked(container)).toBe(true);
  });
});
