// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BrainBackdrop's `frame`, pinned before it is split (CONVENTIONS §4.3).
 *
 * The scene is the recorder BrainBackdrop.test.tsx uses (jsdom has no WebGL),
 * the frames run by hand (requestAnimationFrame queued, the clock stepped),
 * `Math.random` seeded before the mount (a face's animator draws from it).
 * Each scenario drives one stretch of life: forming, a window dragged and a
 * freeze, a cue that turns and lights the brain, comets, a face speaking with
 * the pointer near it, a face whose gaze is off when a window arrives, a spinning skull.
 * Recorded: every frame the scene was given, with its shader clock, the main
 * log's lines, and how many frames were left asked for.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi } from 'vitest';
import { join } from 'node:path';
import { render, act, cleanup } from '@testing-library/react';
import type { BrainFrame, BrainScene, BrainSceneOptions } from '@mnemosyne_os/avatar/brainScene';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

interface FakeScene extends BrainScene { frames: BrainFrame[]; times: number[] }

const scenes: FakeScene[] = [];

vi.mock('@mnemosyne_os/avatar/brainScene', () => ({
  createBrainScene: (_canvas: HTMLCanvasElement, options: BrainSceneOptions) => {
    const tier = options.pickTier('ANGLE (NVIDIA, NVIDIA GeForce RTX 4050 Laptop GPU)');
    const s: FakeScene = {
      tier, gpu: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4050 Laptop GPU)', frames: [], times: [],
      // Copied when given: a face object reused from frame to frame would otherwise show only its last state.
      render(f, time) { s.frames.push(JSON.parse(JSON.stringify(f)) as BrainFrame); s.times.push(time); },
      resize() {},
      setColors() {},
      setMotion() {},
      project: (region: number) => ({ x: 100 + region * 50, y: 200 }),
      projectEyes: () => ({ x: 600, y: 300, left: { x: 580, y: 300 }, right: { x: 620, y: 300 } }) as unknown as ReturnType<BrainScene['projectEyes']>,
      get mode() { return 'night' as const; },
      dispose() {},
    };
    scenes.push(s);
    return s;
  },
}));

let voiceLevel = 0;
vi.mock('../../widgets/chat/ttsAudio', () => ({ getTtsLevel: () => voiceLevel, getTtsSpectrum: () => false, getSpokenSentence: () => null }));

vi.mock('../canvasPan', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../canvasPan')>()),
  isCanvasNeutralized: () => false,
  isPlaneOnScreen: () => true,
  subscribePlaneLookable: () => () => {},
}));

import BrainBackdrop from './BrainBackdrop';
import { announceWindowsOpened, announceMemoryServed } from '../canvasPan';

type Props = Parameters<typeof BrainBackdrop>[0];

interface Harness {
  frames: (count: number, ms: number) => void;
  host: HTMLElement;
}

interface Scenario { name: string; props: Props; drive: (h: Harness) => void }

const box = (left: number, top: number, width: number, height: number) =>
  () => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

/** A window on the board, at a place of its own. */
function boardWindow(id: string, left: number, top: number): void {
  const el = document.createElement('div');
  el.setAttribute('data-widget-id', id);
  el.getBoundingClientRect = box(left, top, 300, 200);
  document.body.appendChild(el);
}

const pointer = (x: number, y: number) => act(() => {
  const e = new MouseEvent('pointermove', { clientX: x, clientY: y });
  window.dispatchEvent(e);
});

const SCENARIOS: Scenario[] = [
  {
    name: 'the brain forms, then rests',
    props: {},
    drive: (h) => { h.frames(70, 40); },
  },
  {
    name: 'a window dragged, released, then a freeze',
    props: { formed: true },
    drive: (h) => {
      h.frames(5, 16);
      document.body.classList.add('mnemo-widget-interacting');
      h.frames(3, 16);
      document.body.classList.remove('mnemo-widget-interacting');
      h.frames(2, 16);
      h.frames(1, 600);
      h.frames(3, 16);
    },
  },
  {
    name: 'a cue turns and lights it, windows on the board, then back to the front',
    props: { formed: true, intensity: 0.6, speed: 1.5 },
    drive: (h) => {
      boardWindow('explorer', 900, 100);
      boardWindow('notes', 100, 400);
      h.frames(5, 40);
      act(() => { announceWindowsOpened([{ id: 'explorer' }]); });
      h.frames(40, 60);
      h.frames(30, 200);
    },
  },
  {
    name: 'memory served: comets fly',
    props: { formed: true },
    drive: (h) => {
      boardWindow('chat', 700, 200);
      h.frames(3, 16);
      act(() => { announceMemoryServed({ widgetId: 'chat', memory: 3, images: 0 }); });
      h.frames(20, 40);
    },
  },
  {
    name: 'a face speaks, the pointer near her eyes, then gone',
    props: { shape: 'woman', formed: true },
    drive: (h) => {
      h.frames(5, 16);
      pointer(610, 300);
      voiceLevel = 0.6;
      h.frames(20, 16);
      voiceLevel = 0;
      act(() => { document.documentElement.dispatchEvent(new MouseEvent('pointerleave')); });
      h.frames(10, 16);
    },
  },
  {
    name: 'a face with her gaze off, a window arrives',
    props: { shape: 'woman', formed: true, life: { expressions: false, gaze: false, voice: true, arcs: true } },
    drive: (h) => {
      boardWindow('app-right', 900, 250);
      pointer(200, 100);
      h.frames(5, 16);
      act(() => { announceWindowsOpened([{ id: 'app-right' }]); });
      h.frames(25, 16);
    },
  },
  {
    name: 'a skull turns part of the way to the pointer, spinning',
    props: { shape: 'skull', spin: { turns: 1, seconds: 0.5, idle: 0.2 } },
    drive: (h) => {
      pointer(1100, 600);
      h.frames(20, 40);
    },
  },
];

async function play(s: Scenario) {
  scenes.length = 0;
  voiceLevel = 0;
  let queue = new Map<number, FrameRequestCallback>();
  let nextId = 1;
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.spyOn(Date, 'now').mockImplementation(() => 1_700_000_000_000 + now);
  let seed = 11;
  vi.spyOn(Math, 'random').mockImplementation(() => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; });
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { const id = nextId++; queue.set(id, cb); return id; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { queue.delete(id); });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} }));
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => null) as never);
  const notes: string[] = [];
  const logs = (window as unknown as { mnemo: { logs: { note: (s: string) => void } } }).mnemo.logs;
  vi.spyOn(logs, 'note').mockImplementation((line: string) => { notes.push(line); });
  const { container } = render(<BrainBackdrop {...s.props} />);
  const host = container.firstChild as HTMLElement;
  host.getBoundingClientRect = box(0, 0, 1200, 700);
  const h: Harness = {
    host,
    frames: (count, ms) => {
      for (let i = 0; i < count; i++) {
        now += ms;
        const pending = queue;
        queue = new Map();
        act(() => { pending.forEach((cb) => cb(now)); });
      }
    },
  };
  s.drive(h);
  const scene = scenes[0];
  const out = { frames: scene?.frames ?? [], times: scene?.times ?? [], notes, asked: queue.size };
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.classList.remove('mnemo-widget-interacting');
  document.querySelectorAll('[data-widget-id]').forEach((el) => el.remove());
  return out;
}

describe('BrainBackdrop frame — golden before the split', () => {
  it('gives the scene every frame as the reference', async () => {
    const record = await playTwice(SCENARIOS, play);
    checkGolden(join(__dirname, 'BrainBackdrop.frame.golden.json'), record);
  });
});
