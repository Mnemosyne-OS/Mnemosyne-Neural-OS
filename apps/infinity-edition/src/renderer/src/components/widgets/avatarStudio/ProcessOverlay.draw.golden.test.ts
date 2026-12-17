// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ProcessOverlay.draw.golden.test.ts — the golden reference of the overlay's
 * painter (`draw`, inside the canvas effect), pinned on the unsplit code before
 * its split (CONVENTIONS §4.3).
 *
 * Every canvas answers a recording context (goldenKit), the clock, the frames
 * (requestAnimationFrame), the resize observer and the pictures are scripted.
 * Each scenario renders the overlay, then plays its steps (a new view, a frame
 * at a given time, a resize) and records, per step, every canvas's journal
 * since the step before, whether a frame is still asked for, and the step list
 * the component shows (the map shown is set by `draw`).
 */
import { afterEach, beforeEach, describe, it, vi } from 'vitest';
import { createElement } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { join } from 'node:path';
import { checkGolden, playTwice, recordingContext, type RecordingContext } from '../../../testing/goldenKit';
import type { ProcessView } from './processView';
import type { PortraitSpec } from '@mnemosyne_os/avatar/portraitFigure';

vi.mock('../../../i18n/useI18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../i18n/useI18n')>();
  const t = (k: string) => k;
  return { ...actual, useI18n: () => ({ t, lang: 'en' }) };
});

import { ProcessOverlay } from './ProcessOverlay';

/** The scripted world one scenario plays in. */
const H = {
  now: 0,
  bw: 400,
  bh: 300,
  frames: new Map<number, FrameRequestCallback>(),
  nextFrame: 0,
  resize: [] as Array<() => void>,
  canvases: [] as Array<{ name: string; rec: RecordingContext }>,
};

/** The pictures the overlay may load, by data URL: their natural size. */
const PICTURES: Record<string, { w: number; h: number }> = {
  'data:photo': { w: 640, h: 480 },
  'data:matte': { w: 320, h: 400 },
  'data:photo2': { w: 300, h: 900 },
};

class FakeImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  naturalWidth = 0;
  naturalHeight = 0;
  __golden = '';
  set src(v: string) {
    const p = PICTURES[v];
    this.__golden = `img(${v})`;
    if (!p) { this.onerror?.(); return; }
    this.naturalWidth = p.w;
    this.naturalHeight = p.h;
    this.onload?.();
  }
}

beforeEach(() => {
  // The particles timer (onDone) never fires on its own: only frames played by hand move the overlay.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  vi.spyOn(performance, 'now').mockImplementation(() => H.now);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { const id = ++H.nextFrame; H.frames.set(id, cb); return id; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { H.frames.delete(id); });
  vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { H.resize.push(cb); } observe() {} disconnect() {} });
  vi.stubGlobal('Image', FakeImage);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    const el = this as HTMLCanvasElement & { __rec?: RecordingContext; __golden?: string };
    if (!el.__rec) {
      el.__golden = `canvas#${H.canvases.length}`;
      el.__rec = recordingContext(el);
      H.canvases.push({ name: el.__golden, rec: el.__rec });
    }
    return el.__rec.ctx as never;
  } as never);
  Object.defineProperty(HTMLCanvasElement.prototype, 'clientWidth', { configurable: true, get: () => H.bw });
  Object.defineProperty(HTMLCanvasElement.prototype, 'clientHeight', { configurable: true, get: () => H.bh });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>)['clientWidth'];
  delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>)['clientHeight'];
});

type Step =
  | { kind: 'view'; t: number; view: ProcessView }
  | { kind: 'frame'; t: number }
  | { kind: 'resize'; t: number; bw: number; bh: number; dpr: number };

interface Scenario { name: string; dpr?: number; view: ProcessView; steps: Step[] }

const classified = (at: number, px: number[], w: number, h: number) => ({
  px: Uint8Array.from(px),
  rgba: Uint8ClampedArray.from({ length: px.length * 4 }, (_, i) => (i * 37 + 11) % 256),
  width: w,
  height: h,
  at,
});
const points = (at: number, n: number) => ({
  list: Array.from({ length: n }, (_, i) => [10 + i * 13, 20 + (i * 29) % 70] as [number, number]),
  width: 200,
  height: 150,
  at,
});
const frames = (from: number, to: number, every: number): Step[] => {
  const out: Step[] = [];
  for (let t = from; t <= to; t += every) out.push({ kind: 'frame', t });
  return out;
};

const MAP_A = classified(500, [0, 1, 2, 1, 2, 0], 3, 2);
const MAP_B = classified(500, [2, 2, 1, 0], 2, 2);
const SPEC = {} as PortraitSpec;

const SCENARIOS: Scenario[] = [
  {
    name: 'nothing to show yet, then the photo alone',
    view: { step: 'cutting', startedAt: 0 },
    steps: [
      { kind: 'frame', t: 10 },
      { kind: 'view', t: 20, view: { step: 'cutting', startedAt: 0, photo: 'data:photo' } },
      { kind: 'frame', t: 40 },
    ],
  },
  {
    name: 'the cut-out over the photo, its points set down one after the other',
    dpr: 2,
    view: { step: 'reading', startedAt: 0, photo: 'data:photo', matte: 'data:matte', points: points(100, 7) },
    steps: frames(100, 1400, 150),
  },
  {
    name: 'points without the photo are not drawn',
    view: { step: 'reading', startedAt: 0, matte: 'data:matte', points: points(0, 4) },
    steps: [{ kind: 'frame', t: 300 }],
  },
  {
    name: 'a picture that cannot be decoded draws nothing',
    view: { step: 'cutting', startedAt: 0, photo: 'data:broken' },
    steps: [{ kind: 'frame', t: 50 }],
  },
  {
    name: 'the map read early waits for the points, then wipes down and stays',
    view: { step: 'formed', startedAt: 0, photo: 'data:photo2', points: points(0, 5), classified: MAP_A, spec: SPEC },
    steps: [...frames(0, 1000, 250), ...frames(1100, 2300, 200), { kind: 'frame', t: 2400 }],
  },
  {
    name: 'a new map is built again; a resize redraws at the new size',
    dpr: 1.5,
    view: { step: 'formed', startedAt: 0, photo: 'data:photo', classified: MAP_A },
    steps: [
      { kind: 'frame', t: 1200 },
      { kind: 'frame', t: 1500 },
      { kind: 'view', t: 1600, view: { step: 'formed', startedAt: 0, photo: 'data:photo', classified: MAP_B } },
      { kind: 'frame', t: 1700 },
      { kind: 'resize', t: 1800, bw: 260, bh: 520, dpr: 1 },
      { kind: 'frame', t: 2600 },
    ],
  },
];

/** What every canvas was told since the last call, then forgotten. */
function drain(): Record<string, unknown[][]> {
  const out: Record<string, unknown[][]> = {};
  for (const c of H.canvases) {
    if (c.rec.journal.length) out[c.name] = c.rec.journal.splice(0);
  }
  return out;
}

async function play(s: Scenario): Promise<unknown> {
  H.now = 0; H.bw = 400; H.bh = 300;
  H.frames.clear(); H.nextFrame = 0; H.resize = []; H.canvases = [];
  window.devicePixelRatio = s.dpr ?? 1;
  const steps: unknown[] = [];
  const snap = (label: string, t: number) => steps.push({
    label,
    t,
    journals: drain(),
    frameAsked: H.frames.size,
    list: screen.getAllByRole('listitem').map(li => li.getAttribute('data-state')),
  });
  const view = render(createElement(ProcessOverlay, { view: s.view }));
  snap('mount', 0);
  for (const step of s.steps) {
    H.now = step.t;
    if (step.kind === 'view') {
      view.rerender(createElement(ProcessOverlay, { view: step.view }));
    } else if (step.kind === 'frame') {
      const due = [...H.frames.values()];
      H.frames.clear();
      act(() => { for (const cb of due) cb(step.t); });
    } else {
      H.bw = step.bw; H.bh = step.bh; window.devicePixelRatio = step.dpr;
      act(() => { for (const cb of H.resize) cb(); });
    }
    snap(step.kind, step.t);
  }
  view.unmount();
  return steps;
}

describe('ProcessOverlay.draw — golden reference', () => {
  it('replays every scenario as recorded on the unsplit code', async () => {
    const record = await playTwice(SCENARIOS, play);
    checkGolden(join(__dirname, 'ProcessOverlay.draw.golden.json'), record);
  });
});
