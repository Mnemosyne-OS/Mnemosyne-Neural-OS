// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AvatarStage.build.frame.golden.test.ts — the golden reference of the stage's
 * frame (`frame`, inside the scene's build), pinned on the unsplit code before
 * its split (CONVENTIONS §4.3).
 *
 * jsdom has no WebGL: the scene is a recorder, and so is the face animator,
 * whose step answers a scripted face. What the frame reads (the voice, the
 * sentence said, what she hears, whether an answer is awaited, the look from
 * outside, the pointer) is scripted step by step; the frames are run by hand
 * (requestAnimationFrame stubbed) at given times. Each step records what the
 * frame handed the animator and the scene, the eyes it asked for, the states
 * it reported, and the stage's data-state.
 */
import { afterEach, beforeEach, describe, it, vi } from 'vitest';
import { createElement } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { join } from 'node:path';
import { checkGolden, plain, playTwice } from '../../../testing/goldenKit';
import { DEFAULT_AI_FACE, type AiFaceConfig } from '../../../theme/aiFaceConfig';

/** The scripted world, and the journal every recorder writes into. */
const H = vi.hoisted(() => ({
  journal: [] as unknown[][],
  rec(...entry: unknown[]): void { this.journal.push(entry); },
  level: 0,
  spectrum: false,
  said: null as { text: string; at: number } | null,
  hearing: { hearing: false, addressed: null, words: null } as Record<string, unknown>,
  thinking: false as boolean | 'recall',
  eyes: null as unknown,
  face: null as Record<string, unknown> | null,
  grimace: null as string | null,
}));

vi.mock('@mnemosyne_os/avatar/brainScene', () => ({
  createBrainScene: (_canvas: unknown, opts: Record<string, unknown>) => {
    H.rec('build', { ...opts, pickTier: undefined });
    return {
      render: (args: unknown, life: number) => { H.rec('render', args, life); },
      resize: (...a: unknown[]) => { H.rec('resize', ...a); },
      dispose: () => { H.rec('dispose'); },
      setColors: (c: unknown) => { H.rec('setColors', c); },
      projectEyes: () => { H.rec('projectEyes'); return H.eyes; },
    };
  },
}));

vi.mock('@mnemosyne_os/avatar/faceAnimator', () => ({
  createFaceAnimator: (_rand: unknown, opts: { onMove?: (id: string) => void }) => {
    H.rec('animator', { ...opts, onMove: undefined });
    return {
      wake: (s: number) => { H.rec('wake', s); },
      express: (id: string) => { H.rec('express', id); },
      grimace: () => { H.rec('grimace'); if (H.grimace) opts.onMove?.(H.grimace); return H.grimace; },
      step: (dt: number, input: Record<string, unknown>) => {
        const spectrum = input['spectrum'] as Uint8Array | null;
        H.rec('step', dt, { ...input, spectrum: spectrum ? Array.from(spectrum.slice(0, 4)) : null });
        return H.face;
      },
    };
  },
}));

vi.mock('../../canvas/brain/usePortraitMap', () => ({ usePortraitMap: () => 'ready' }));
vi.mock('../../canvas/brain/brainColors', () => ({
  readBrainColors: () => ({ ground: '#010203', base: '#405060', glow: '#a0b0c0' }),
}));
vi.mock('../chat/ttsAudio', () => ({
  getTtsLevel: () => H.level,
  getTtsSpectrum: (out: Uint8Array) => { if (!H.spectrum) return false; for (let i = 0; i < out.length; i++) out[i] = (i * 7) % 256; return true; },
  getSpokenSentence: () => H.said,
}));
vi.mock('../../../lib/userVoice', () => ({ faceHearingInput: () => ({ ...H.hearing }) }));
vi.mock('../../../lib/assistantThinking', () => ({ assistantThought: () => H.thinking }));
vi.mock('../../shell/InfinityLoader', () => ({ default: () => null }));
vi.mock('../../../i18n/useI18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../i18n/useI18n')>();
  const t = (k: string) => k;
  return { ...actual, useI18n: () => ({ t, lang: 'en' }) };
});

import { AvatarStage, type StageCue } from './AvatarStage';

const frames = new Map<number, FrameRequestCallback>();
let nextFrame = 0;

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { const id = ++nextFrame; frames.set(id, cb); return id; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id); });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 10, top: 20, width: 400, height: 300, right: 410, bottom: 320, x: 10, y: 20, toJSON: () => ({}) } as DOMRect);
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 400 });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 300 });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete (HTMLElement.prototype as unknown as Record<string, unknown>)['clientWidth'];
  delete (HTMLElement.prototype as unknown as Record<string, unknown>)['clientHeight'];
});

/** One step: the world as it is, then one frame at `now` (or an event on the stage). */
interface Step {
  now: number;
  event?: 'move' | 'leave' | 'dblclick';
  at?: { x: number; y: number };
  look?: { x: number; y: number } | null;
  face?: Partial<AiFaceConfig>;
  cue?: StageCue;
  level?: number;
  spectrum?: boolean;
  said?: { text: string; at: number } | null;
  hearing?: Record<string, unknown>;
  thinking?: boolean | 'recall';
  eyes?: unknown;
  answer?: Record<string, unknown> | null;
  grimace?: string | null;
}

interface Scenario { name: string; face: Partial<AiFaceConfig>; steps: Step[] }

const talk = (talking: boolean) => ({ talking, mouth: talking ? 0.6 : 0, brow: 0.1 });

const SCENARIOS: Scenario[] = [
  {
    name: 'the pointer over the stage: her eyes follow it, then it leaves',
    face: { face: 'woman' },
    steps: [
      { now: 1000, answer: talk(false) },
      { now: 1016, event: 'move', at: { x: 300, y: 80 } },
      { now: 1016, eyes: { l: [1, 2], r: [3, 4] } },
      { now: 1033 },
      { now: 1500 },
      { now: 1516, event: 'move', at: { x: 40, y: 290 } },
      { now: 1533 },
      { now: 1550, event: 'leave' },
      { now: 1566 },
      { now: 1583, event: 'dblclick', grimace: 'tongue' },
      { now: 1600, event: 'dblclick', grimace: null },
    ],
  },
  {
    name: 'she speaks: voice, spectrum, a fresh then stale sentence, talking reported once',
    face: { face: 'woman' },
    steps: [
      { now: 2000, answer: talk(false), level: 0.4, spectrum: true, said: { text: 'Bonjour', at: 1990 } },
      { now: 2016, answer: talk(true) },
      { now: 2033 },
      { now: 2050, event: 'move', at: { x: 100, y: 100 } },
      { now: 2066 },
      { now: 11000, said: { text: 'Bonjour', at: 1990 }, spectrum: false, level: 0.1 },
      { now: 11016, answer: talk(false), said: null },
      { now: 11033, cue: { kind: 'move', id: 'smile' as never, n: 1 } },
      { now: 11050, cue: { kind: 'wake', n: 2 } },
    ],
  },
  {
    name: 'the life switches off: no voice, no gaze, no expressions',
    face: { face: 'woman', voice: false, gaze: false, expressions: false },
    steps: [
      { now: 500, answer: talk(false), level: 0.9, spectrum: true, said: { text: 'Hé', at: 499 } },
      { now: 516, event: 'move', at: { x: 250, y: 50 }, eyes: { l: [0, 0], r: [1, 1] } },
      { now: 533 },
      { now: 550, face: { face: 'woman', voice: true, gaze: true, expressions: true } },
      { now: 566 },
    ],
  },
  {
    name: 'a look from outside: smoothed from its first sample, a moved sample is someone there',
    face: { face: 'woman' },
    steps: [
      { now: 100, answer: talk(false), hearing: { hearing: true, addressed: { quiet: 0.2 }, words: null }, thinking: 'recall' },
      { now: 116, look: { x: 0.5, y: -0.2 } },
      { now: 133 },
      { now: 150, look: { x: 0.501, y: -0.2 } },
      { now: 166, look: { x: -0.4, y: 0.6 } },
      { now: 183, event: 'move', at: { x: 50, y: 50 } },
      { now: 200, thinking: false },
      { now: 216, look: null },
      { now: 233, look: { x: 0.1, y: 0.1 } },
      { now: 900 },
    ],
  },
  {
    name: 'no face answered by the animator',
    face: { face: 'woman' },
    steps: [
      { now: 300, answer: null },
      { now: 316, event: 'move', at: { x: 120, y: 200 } },
      { now: 333 },
    ],
  },
];

async function play(s: Scenario): Promise<unknown> {
  H.journal = []; H.level = 0; H.spectrum = false; H.said = null;
  H.hearing = { hearing: false, addressed: null, words: null }; H.thinking = false; H.eyes = null; H.face = null; H.grimace = null;
  frames.clear(); nextFrame = 0;
  let seed = 7;
  vi.spyOn(Math, 'random').mockImplementation(() => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; });
  const look = { current: null as { x: number; y: number } | null };
  let face: AiFaceConfig = { ...DEFAULT_AI_FACE, ...s.face };
  let cue: StageCue | null = null;
  const onState = (st: unknown) => H.rec('state', st);
  const el = () => createElement(AvatarStage, { face, figure: null, cue, onState, lookRef: look });
  const view = render(el());
  // The build waits for a painted frame, then a task.
  const painted = [...frames.values()];
  frames.clear();
  act(() => { for (const cb of painted) cb(0); });
  await act(async () => { await new Promise(r => setTimeout(r, 0)); });
  const steps: unknown[] = [{ label: 'built', calls: plain(H.journal.splice(0)) }];
  const host = screen.getByTestId('avatar-stage');
  for (const step of s.steps) {
    if (step.level !== undefined) H.level = step.level;
    if (step.spectrum !== undefined) H.spectrum = step.spectrum;
    if (step.said !== undefined) H.said = step.said;
    if (step.hearing !== undefined) H.hearing = step.hearing;
    if (step.thinking !== undefined) H.thinking = step.thinking;
    if (step.eyes !== undefined) H.eyes = step.eyes;
    if (step.answer !== undefined) H.face = step.answer;
    if (step.grimace !== undefined) H.grimace = step.grimace;
    if (step.look !== undefined) look.current = step.look;
    if (step.face || step.cue) {
      if (step.face) face = { ...DEFAULT_AI_FACE, ...step.face };
      if (step.cue) cue = step.cue;
      view.rerender(el());
    }
    if (step.event === 'move') {
      host.dispatchEvent(new MouseEvent('pointermove', { clientX: (step.at?.x ?? 0) + 10, clientY: (step.at?.y ?? 0) + 20 }));
    } else if (step.event === 'leave') {
      host.dispatchEvent(new MouseEvent('pointerleave'));
    } else if (step.event === 'dblclick') {
      host.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    } else {
      const due = [...frames.values()];
      frames.clear();
      act(() => { for (const cb of due) cb(step.now); });
    }
    steps.push({ now: step.now, event: step.event ?? 'frame', calls: plain(H.journal.splice(0)), state: host.getAttribute('data-state') });
  }
  view.unmount();
  steps.push({ label: 'unmounted', calls: plain(H.journal.splice(0)) });
  vi.mocked(Math.random).mockRestore();
  return steps;
}

describe('AvatarStage.build.frame — golden reference', () => {
  it('replays every scenario as recorded on the unsplit code', async () => {
    const record = await playTwice(SCENARIOS, play);
    checkGolden(join(__dirname, 'AvatarStage.build.frame.golden.json'), record);
  });
});
