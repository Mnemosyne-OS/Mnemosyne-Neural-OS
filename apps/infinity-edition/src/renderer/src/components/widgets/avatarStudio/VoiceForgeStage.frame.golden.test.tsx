// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VoiceForgeStage's `frame`, pinned before it is split (CONVENTIONS §4.3).
 *
 * The stage is rendered with a hand-made forge (takes, a run, a player whose
 * analyser answers scripted bytes), its frames run by hand (requestAnimationFrame
 * queued, the clock stepped). The stage's canvas paints into a recording context;
 * the take cards' canvases get none, so they stay out of the journal. Recorded
 * per frame: the ordered journal of every 2D-context call and property set, the
 * canvas size, the clock's text, the centre's top, whether another frame was asked.
 * A frame past 300 calls is kept as its count, its first 40 calls and a digest of all of them.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, afterEach } from 'vitest';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { render, cleanup, act } from '@testing-library/react';
import { recordingContext, checkGolden, playTwice } from '../../../testing/goldenKit';
import type { ForgeTake, ForgeRun, VoiceForge } from './useVoiceForge';

vi.mock('../../../i18n/useI18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../i18n/useI18n')>();
  const t = (k: string, p?: Record<string, unknown>) => (p ? `${k}${JSON.stringify(p)}` : k);
  return { ...actual, useI18n: () => ({ t, lang: 'en' }), currentLang: () => 'en' };
});

import { VoiceForgeStage } from './VoiceForgeStage';

/** A take whose envelope is a fixed curve (some bars loud enough to shed sparks). */
function take(id: string, n: number, bars = 48): ForgeTake {
  const peaks = new Float32Array(bars);
  for (let i = 0; i < bars; i++) peaks[i] = ((i * 37 + n * 11) % 100) / 100;
  return { id, n, seed: 1000 + n, seconds: 2.5 + n, ms: 1800 + n * 100, cold: n === 1, peaks, lang: 'en', hint: 'Warm', instruct: `voice ${n}` } as unknown as ForgeTake;
}

/** An analyser that answers the same bytes every frame: a loud wave, a sloped spectrum. */
function analyser(loud: number) {
  return {
    frequencyBinCount: 64,
    fftSize: 128,
    getByteFrequencyData: (a: Uint8Array) => { for (let i = 0; i < a.length; i++) a[i] = (i * 7) % 256; },
    getByteTimeDomainData: (a: Uint8Array) => { for (let i = 0; i < a.length; i++) a[i] = 128 + Math.round(Math.sin(i / 3) * loud); },
  };
}

interface ForgeShape {
  takes?: ForgeTake[]; run?: ForgeRun | null; chosenId?: string | null; playing?: string | null;
  keptTakeId?: string | null; kept?: { label: string } | null; loud?: number | null; progress?: number;
}

function forgeOf(f: ForgeShape): VoiceForge {
  let p = f.progress ?? 0;
  return {
    phase: 'ready', installPct: null, takes: f.takes ?? [], run: f.run ?? null, chosenId: f.chosenId ?? null,
    playing: f.playing ?? null, kept: f.kept ?? null, keptTakeId: f.keptTakeId ?? null, keptIds: f.keptTakeId ? [f.keptTakeId] : [],
    keeping: false, error: null,
    player: {
      analyser: f.loud == null ? null : analyser(f.loud),
      progress: () => { p = Math.min(1, p + 0.05); return p; },
    },
    install: () => {}, cancelInstall: () => {}, forge: () => {}, choose: () => {}, play: () => {}, stop: () => {},
    keep: async () => null, use: async () => null,
  } as unknown as VoiceForge;
}

interface Scenario {
  name: string; width: number; height: number; forge: ForgeShape; frames: number; still?: boolean;
  /** Steps of the clock between two frames, ms. */
  step?: number; readout?: boolean;
}

const RUN: ForgeRun = { total: 3, done: 1, startedAt: 5_000, endedAt: null, instruct: 'a warm voice', firstN: 1 };

const SCENARIOS: Scenario[] = [
  { name: 'empty, narrow: the guides, then the loop stops', width: 600, height: 400, forge: {}, frames: 3, readout: true },
  { name: 'a take lands, wide: drawn in over the reveal, chosen green', width: 900, height: 500, forge: { takes: [take('a', 1)], chosenId: 'a' }, frames: 10, step: 90 },
  { name: 'a take lands, narrow, nothing chosen, no readout box', width: 640, height: 420, forge: { takes: [take('a', 1), take('b', 2)] }, frames: 4, step: 300, readout: false },
  { name: 'playing loud: spectrum, glow, playhead, sparks out and fading', width: 820, height: 520, forge: { takes: [take('a', 1), take('b', 2)], playing: 'b', loud: 90 }, frames: 14, step: 16 },
  { name: 'playing quiet: no sparks', width: 820, height: 520, forge: { takes: [take('a', 1)], playing: 'a', loud: 3, keptTakeId: 'a' }, frames: 4, step: 16 },
  { name: 'a run under way: arcs, the clock', width: 760, height: 480, forge: { takes: [take('a', 1)], run: RUN }, frames: 4, step: 200 },
  { name: 'a run ended, a voice kept: the green wave out', width: 760, height: 480, forge: { takes: [take('a', 1), take('b', 2), take('c', 3)], run: { ...RUN, done: 3, endedAt: 9_000 }, keptTakeId: 'c', kept: { label: 'Warm 3' } }, frames: 12, step: 150 },
  { name: 'reduced motion: drawn at once, no sparks, no wave', width: 820, height: 520, forge: { takes: [take('a', 1)], playing: 'a', loud: 90, kept: { label: 'Warm 1' }, keptTakeId: 'a' }, frames: 3, step: 16, still: true },
];

/** Per element class: its box on the page (the stage at the origin). */
function boxOf(el: Element, s: Scenario): DOMRect {
  const r = (left: number, top: number, width: number, height: number) =>
    ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
  if (el.classList.contains('as-readout')) return s.readout === false ? r(0, 0, 0, 0) : r(0, 0, 300, 70);
  if (el.classList.contains('as-forge-takes')) return r(0, s.height - 90, s.width, 80);
  return r(0, 0, s.width, s.height);
}

/** A frame of a few hundred calls is kept whole; a bigger one (the spectrum) by its count and digest. */
function callsOf(journal: unknown[][]): unknown {
  const lines = journal.map((c) => JSON.stringify(c));
  if (lines.length <= 300) return lines;
  return { n: lines.length, head: lines.slice(0, 40), sha1: createHash('sha1').update(lines.join('\n')).digest('hex') };
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function play(s: Scenario) {
  const queue = new Map<number, FrameRequestCallback>();
  let nextId = 1;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { const id = nextId++; queue.set(id, cb); return id; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { queue.delete(id); });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: s.still === true && q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {} }));
  let clock = 1_000;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  vi.spyOn(Date, 'now').mockImplementation(() => 5_000 + clock);
  let seed = 7;
  vi.spyOn(Math, 'random').mockImplementation(() => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; });
  const rec = recordingContext({ width: 0, height: 0 });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (!this.classList.contains('as-forge-canvas')) return null;
    return rec.ctx;
  } as unknown as HTMLCanvasElement['getContext']);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('as-forge-canvas') ? s.width : 0; });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('as-forge-canvas') ? s.height : 0; });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) { return boxOf(this, s); });
  const forge = forgeOf(s.forge);
  const { container } = render(<VoiceForgeStage forge={forge} />);
  const canvas = container.querySelector('canvas.as-forge-canvas') as HTMLCanvasElement;
  const frames: unknown[] = [];
  for (let i = 0; i < s.frames; i++) {
    clock += s.step ?? 50;
    rec.journal.length = 0;
    const due = [...queue.values()];
    queue.clear();
    act(() => { for (const cb of due) cb(clock); });
    frames.push({
      ran: due.length,
      calls: callsOf(rec.journal),
      size: [canvas.width, canvas.height],
      clockText: container.querySelector('.as-forge-clock')?.textContent ?? null,
      centerTop: (container.querySelector('.as-forge-center') as HTMLElement | null)?.style.top ?? null,
      asked: queue.size,
    });
  }
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  return frames;
}

describe('VoiceForgeStage frame — golden before the split', () => {
  it('paints every scenario as the reference', async () => {
    const record = await playTwice(SCENARIOS, play);
    checkGolden(join(__dirname, 'VoiceForgeStage.frame.golden.json'), record);
  });
});
