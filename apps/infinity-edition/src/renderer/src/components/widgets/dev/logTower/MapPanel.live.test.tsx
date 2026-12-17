// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MapPanel.live.test.tsx — what the map draws beyond the journal: the engines
 * in memory plugged into the main process, and each process's CPU.
 *
 * The map is rendered alone and handed its samples one by one, so each test
 * says exactly which list followed which. jsdom has no layout: the map is its
 * fallback 520 px wide unless a test gives it a width.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import MapPanel from './MapPanel';
import { DOCK_SETTLE_MS } from './useLiveMap';
import type { AppProcessRow, CloudCall, ProcessSampleState } from './useProcessSample';
import type { LoadedRuntime } from '../devDiagnosticsTypes';
import { translate, setLang } from '../../../../i18n/useI18n';
import { totalBytes } from '../../../../lib/diagnosticsFormat';
import { CHIP_H } from '../../../../lib/logTower/liveMap';
import { sourceFromId } from '../../../../lib/logTower/logSource';
import { faceName, faceOf } from '../../../../lib/logTower/sourceFace';
import { emptyTower, ingest, type TowerState } from '../../../../lib/logTower/towerState';
import { EMBED_GPU_IDLE, REVIEW_DUPLICATE_KEY } from '../../../../lib/logTower/logFixtures';

const GB = 1024 ** 3;
/** One calm line, an hour old: the map is drawn, and nothing on it is lit. */
const tower = ingest(emptyTower(), [{ ts: Date.now() - 3_600_000, level: 'log', text: EMBED_GPU_IDLE }]);
const faces = (id: string) => {
  const face = faceOf(sourceFromId(id), new Map());
  return { face, name: faceName(face, translate) };
};

const rt = (id: string, kind: LoadedRuntime['kind'], over: Partial<LoadedRuntime> = {}): LoadedRuntime =>
  ({ id, kind, detail: null, busy: false, approxBytes: null, device: null, ...over });
const proc = (pid: number, role: AppProcessRow['role'], cpuPercent: number | null): AppProcessRow =>
  ({ pid, role, cpuPercent, memBytes: 0.4 * GB, peakMemBytes: 0.5 * GB });

/**
 * This machine as it was read on 2026-11-18: 22 processors, the interface at
 * 1.2 %, main at 0.2 %. What the board was drawing then is not known: these
 * are readings, not « at rest » figures.
 */
const CORES = 22;
const AS_READ = [proc(11, 'window', 1.2), proc(22, 'main', 0.2), proc(33, 'gpu', 2.3)];

const ready = (
  runtimes: LoadedRuntime[] | null, rows: AppProcessRow[] | null = AS_READ, cores: number | null = CORES,
  cloudCalls: CloudCall[] | null = [],
): ProcessSampleState => ({
  status: 'ready',
  sample: {
    processes: rows === null ? null : { rows, chromiumMemBytes: 0, partial: false, sampledAt: 'now' },
    runtimes,
    cloudCalls,
    cores,
  },
});
/** A call to a remote model: in flight unless it is given an end. */
const call = (model: string, over: Partial<CloudCall> = {}): CloudCall =>
  ({ provider: 'anthropic', model, route: 'byok', endedAt: null, ...over });
/** The sample of this machine as read, with these calls beside its engines. */
const calling = (runtimes: LoadedRuntime[], calls: CloudCall[] | null) => ready(runtimes, AS_READ, CORES, calls);
const LOADING: ProcessSampleState = { status: 'loading' };

const view = (procs: ProcessSampleState, journal: TowerState = tower) => (
  <MapPanel
    tower={journal} faceOf={faces} pack="lucide-color" now={Date.now()}
    selected={null} onSelect={() => {}} procs={procs} t={translate}
  />
);

const chips = () => [...document.querySelectorAll<HTMLElement>('.lt-model')];
const codes = () => chips().map(c => c.querySelector('.lt-model-code')?.textContent ?? c.textContent);
const links = () => [...document.querySelectorAll<SVGPathElement>('.lt-link')];
/** The layers the running dashes are drawn on, and what ONE of them draws (they all draw the same paths). */
const flowLayers = () => [...document.querySelectorAll<SVGSVGElement>('.lt-flow')];
const running = () => [...document.querySelectorAll<SVGPathElement>('.lt-flow[data-phase="0"] .lt-flow-path')];
const hub = (side: 'renderer' | 'main') => document.querySelector(`.lt-hub[data-side="${side}"]`) as HTMLElement;
const cpuOf = (side: 'renderer' | 'main') => hub(side).querySelector('.lt-hub-cpu')?.textContent;
const wave = (side: 'renderer' | 'main') => hub(side).querySelector('.lt-wake');
/** Where a chip is drawn: its side, its row, and its distance from that side's edge. */
const placeOf = (el: HTMLElement) => `${el.dataset.flank}:${el.style.top}:${el.style.left || el.style.right}`;
const ofOneCore = (n: number) => translate('devLogs.proc.ofOneCore', { n });

describe('the engines in memory, on the map', () => {
  beforeEach(() => setLang('en'));
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

  it('plugs every engine in memory into the main process, under its code', () => {
    render(view(ready([rt('llm', 'llm'), rt('embed', 'embed'), rt('tts:qwen3', 'tts-neural')])));
    expect(codes()).toEqual(['LLM', 'EMB', 'TTS']);
    expect(links()).toHaveLength(3);

    // Every link ENDS on the main process: on its left or its right edge, at its mid-height.
    const main = hub('main');
    const left = parseFloat(main.style.left);
    const right = left + parseFloat(main.style.width);
    const mid = parseFloat(main.style.top) + parseFloat(main.style.height) / 2;
    chips().forEach((c, i) => {
      const end = (links()[i]?.getAttribute('d') ?? '').trim().split(' ').slice(-2).map(Number);
      expect(end).toEqual([c.dataset.flank === 'right' ? right : left, mid]);
    });
    // And none ends on the interface: it holds no engine.
    const interfaceMid = parseFloat(hub('renderer').style.top) + parseFloat(hub('renderer').style.height) / 2;
    expect(mid).not.toBe(interfaceMid);
    // The first two chips sit level with the main process, one on each side of it.
    const level = chips().slice(0, 2).map(c => [c.dataset.flank, parseFloat(c.style.top) + CHIP_H / 2]);
    expect(level).toEqual([['right', mid], ['left', mid]]);
  });

  it('names an engine whole for who cannot see its chip: what it is, what it runs, on what, its weight', () => {
    render(view(ready([rt('llm', 'llm', { detail: 'LFM2-8B-Q4.gguf', device: 'vulkan', approxBytes: 4.9 * GB, busy: true })])));
    const label = chips()[0]?.getAttribute('aria-label');
    expect(label).toBe([
      translate('devDiagnostics.runtime.kind.llm'), 'LFM2-8B-Q4.gguf', 'vulkan', totalBytes(4.9 * GB),
      translate('devDiagnostics.runtime.inUse'),
    ].join(' · '));
    // A weight nobody measured is left out of the sentence, never written as a zero.
    cleanup();
    render(view(ready([rt('embed', 'embed')])));
    expect(chips()[0]?.getAttribute('aria-label')).toBe(translate('devDiagnostics.runtime.kind.embed'));
  });

  it('says an engine is at work on its chip and along its link, and nothing of an idle one', () => {
    render(view(ready([rt('llm', 'llm', { busy: true }), rt('embed', 'embed')])));
    expect(chips().map(c => c.hasAttribute('data-busy'))).toEqual([true, false]);
    expect(links().map(l => l.hasAttribute('data-busy'))).toEqual([true, false]);
    // The dashes that run follow the busy link's own path, and only it.
    expect(running().map(r => [r.getAttribute('data-tone'), r.getAttribute('d')]))
      .toEqual([['work', links()[0]?.getAttribute('d')]]);
  });

  it('runs no dash for an engine whose list could not be read again', () => {
    const { rerender } = render(view(ready([rt('llm', 'llm', { busy: true })])));
    expect(running()).toHaveLength(1);
    // It was at work four seconds ago. Now nobody knows: nothing is drawn as running.
    rerender(view(ready(null)));
    expect(chips().map(c => c.hasAttribute('data-unread'))).toEqual([true]);
    expect(running()).toHaveLength(0);
  });

  it('marks an engine that runs on a graphics card, and no other', () => {
    render(view(ready([
      rt('embed-gpu', 'embed-gpu', { device: 'cuda' }), rt('llm', 'llm', { device: 'cpu' }), rt('tts:qwen3', 'tts-neural'),
    ])));
    expect(chips().map(c => c.querySelector('.lt-model-gpu') !== null)).toEqual([true, false, false]);
  });

  it('draws a list nobody could read as ONE dashed chip, and an empty list as no chip', () => {
    // Before the first answer.
    const { rerender } = render(view(LOADING));
    expect(chips()).toHaveLength(1);
    expect(chips()[0]?.hasAttribute('data-unread')).toBe(true);
    expect(chips()[0]?.textContent).toBe('—');
    expect(chips()[0]?.getAttribute('aria-label')).toBe(translate('devLogs.proc.loading'));

    // Read, and nothing is in memory: nothing is drawn. No chip is what « none » looks like.
    rerender(view(ready([])));
    expect(chips()).toHaveLength(0);
    expect(links()).toHaveLength(0);

    // The list was refused this time: unread again, never « none ».
    rerender(view(ready(null)));
    expect(chips().map(c => c.hasAttribute('data-unread'))).toEqual([true]);
    expect(chips()[0]?.getAttribute('aria-label')).toBe(translate('devLogs.map.modelsUnread'));

    // Nothing could be read at all: the reason is on the chip.
    rerender(view({ status: 'error', reason: 'main is frozen' }));
    expect(chips()[0]?.getAttribute('aria-label')).toBe(translate('devLogs.proc.failed', { why: 'main is frozen' }));
  });

  it('opens on the engines already there without an arrival: nobody just came', () => {
    render(view(ready([rt('llm', 'llm'), rt('embed', 'embed')])));
    expect(document.querySelector('[data-phase]')).toBeNull();
  });

  it('lets an engine come to connect once: the one read for the first time since the last list', () => {
    vi.useFakeTimers();
    const { rerender } = render(view(ready([rt('embed', 'embed')])));
    const before = placeOf(chips()[0] as HTMLElement);

    rerender(view(ready([rt('llm', 'llm'), rt('embed', 'embed')])));
    // The newcomer is marked, on its chip and on its link. The one already there is not, and did not move.
    expect(chips().map(c => [c.getAttribute('data-kind'), c.getAttribute('data-phase')])).toEqual([['embed', null], ['llm', 'in']]);
    expect(links().map(l => l.getAttribute('data-phase'))).toEqual([null, 'in']);
    expect(placeOf(chips()[0] as HTMLElement)).toBe(before);

    // The same list again, before the arrival has been drawn: still one arrival, not a second.
    rerender(view(ready([rt('llm', 'llm'), rt('embed', 'embed')])));
    expect(document.querySelectorAll('.lt-model[data-phase="in"]')).toHaveLength(1);

    act(() => { vi.advanceTimersByTime(DOCK_SETTLE_MS + 20); });
    expect(document.querySelector('[data-phase]')).toBeNull();
    expect(codes()).toEqual(['EMB', 'LLM']);
  });

  it('replays no arrival after a read that failed between two good ones', () => {
    const both = [rt('llm', 'llm'), rt('embed', 'embed')];
    const { rerender } = render(view(ready(both)));
    rerender(view(ready(null)));
    expect(chips().map(c => c.hasAttribute('data-unread'))).toEqual([true]);
    rerender(view(ready(both)));
    // The two were there all along: the failed read was not an unload followed by a load.
    expect(codes()).toEqual(['LLM', 'EMB']);
    expect(document.querySelector('[data-phase]')).toBeNull();

    // The same for a sample that failed whole.
    rerender(view({ status: 'error', reason: 'main is frozen' }));
    rerender(view(ready(both)));
    expect(document.querySelector('[data-phase]')).toBeNull();
  });

  it('withdraws an engine that left, then gives its socket to the last one', () => {
    vi.useFakeTimers();
    const { rerender } = render(view(ready([rt('llm', 'llm'), rt('embed', 'embed'), rt('ocr:mineru', 'ocr')])));
    const [llmAt, embedAt] = chips().map(placeOf);

    rerender(view(ready([rt('embed', 'embed'), rt('ocr:mineru', 'ocr')])));
    // Still drawn where it was, marked as leaving, while its link withdraws.
    expect(chips().map(c => [c.getAttribute('data-kind'), c.getAttribute('data-phase')]))
      .toEqual([['llm', 'out'], ['embed', null], ['ocr', null]]);
    expect(links()[0]?.getAttribute('data-phase')).toBe('out');

    act(() => { vi.advanceTimersByTime(DOCK_SETTLE_MS + 20); });
    expect(codes()).toEqual(['OCR', 'EMB']);
    const at = (kind: string) => placeOf(chips().find(c => c.getAttribute('data-kind') === kind) as HTMLElement);
    // One chip moved (the last, into the freed socket); the other stayed where the eye left it.
    expect(at('ocr')).toBe(llmAt);
    expect(at('embed')).toBe(embedAt);
  });

  it('does not run dashes along the link of an engine that left while it worked', () => {
    const { rerender } = render(view(ready([rt('llm', 'llm', { busy: true })])));
    expect(running()).toHaveLength(1);
    rerender(view(ready([])));
    expect(chips()[0]?.getAttribute('data-phase')).toBe('out');
    expect(running()).toHaveLength(0);
    expect(flowLayers()).toHaveLength(0);
  });

  const NINE: Array<LoadedRuntime['kind']> = ['llm', 'embed', 'embed-gpu', 'rerank', 'wake', 'stt-gpu', 'tts-neural', 'ocr', 'img'];
  /** How far apart the two processes stand: from the interface's top to the main process's. */
  const apart = () => parseFloat(hub('main').style.top) - parseFloat(hub('renderer').style.top);

  it('moves the two processes apart so that every engine has its socket', () => {
    const { rerender } = render(view(ready(NINE.slice(0, 6).map(k => rt(k, k)))));
    const six = apart();
    expect(chips()).toHaveLength(6);

    // Nine engines need five rows a side: the map makes the room rather than hide four of them.
    rerender(view(ready(NINE.map(k => rt(k, k)))));
    expect(codes()).toEqual(['LLM', 'EMB', 'EMB', 'RANK', 'WAKE', 'STT', 'TTS', 'OCR', 'IMG']);
    expect(document.querySelector('.lt-model[data-more]')).toBeNull();
    expect(apart()).toBeGreaterThan(six);
    // And no chip rises above the interface: paths run there.
    const top = parseFloat(hub('renderer').style.top);
    for (const c of chips()) expect(parseFloat(c.style.top)).toBeGreaterThanOrEqual(top);
  });

  it('folds the engines past the twelfth into a last chip that counts them', () => {
    const fourteen = [
      ...NINE.map(k => rt(k, k)), rt('img-rmbg', 'img-rmbg'), rt('phrase-matte', 'phrase-matte'), rt('stt-local', 'stt-local'),
      rt('tts:chatterbox', 'tts-neural'), rt('ocr:mineru', 'ocr'),
    ];
    render(view(ready(fourteen)));
    // Six rows a side: eleven engines, and a twelfth chip standing for the three others.
    expect(chips()).toHaveLength(12);
    expect(codes().slice(-2)).toEqual(['MASK', '+3']);
    expect(chips()[11]?.getAttribute('aria-label')).toBe(translate('devLogs.map.more', { n: 3 }));
    expect(links()).toHaveLength(12);
  });

  it('draws an engine this build does not know under its own id, never a crash', () => {
    render(view(ready([rt('new', 'future-engine' as LoadedRuntime['kind'], { detail: 'v1' })])));
    expect(codes()).toEqual(['future-engine']);
    expect(chips()[0]?.getAttribute('aria-label')).toBe('future-engine · v1');
  });

  describe('by the room a flank has', () => {
    const widthIs = (px: number) => {
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(px);
    };
    const llm = [rt('llm', 'llm', { detail: 'LFM2-8B-Q4.gguf', device: 'vulkan' })];
    const glyph = () => chips()[0]?.querySelector('svg:not(.lt-model-gpu)');

    it('wears its code alone when four panels share the screen, and still its bolt', () => {
      widthIs(403);
      render(view(ready(llm)));
      expect(codes()).toEqual(['LLM']);
      expect(glyph()).toBeNull();
      expect(chips()[0]?.querySelector('.lt-model-gpu')).not.toBeNull();
      expect(chips()[0]?.querySelector('.lt-model-detail')).toBeNull();
    });

    it('wears its glyph too when three do', () => {
      widthIs(544);
      render(view(ready(llm)));
      expect(glyph()).not.toBeNull();
      expect(chips()[0]?.querySelector('.lt-model-detail')).toBeNull();
    });

    it('says the model it runs when the map has the window to itself', () => {
      widthIs(1000);
      render(view(ready(llm)));
      expect(glyph()).not.toBeNull();
      expect(chips()[0]?.querySelector('.lt-model-detail')?.textContent).toBe('LFM2-8B-Q4.gguf');
    });

    it('narrows the process before it cuts a chip, in a window 375 px wide', () => {
      widthIs(351);
      render(view(ready(llm)));
      const main = hub('main');
      expect(parseFloat(main.style.width)).toBe(207);
      // The chip keeps the 56 px its code needs, and stays inside the map.
      const c = chips()[0] as HTMLElement;
      expect(parseFloat(c.style.maxWidth)).toBeGreaterThanOrEqual(56);
      expect(parseFloat(c.style.left) + parseFloat(c.style.maxWidth)).toBeLessThanOrEqual(351 + 1e-9);
    });

    it('gives the graphics-card twin of an engine that engine’s glyph, so the bolt says « on the card » once', () => {
      widthIs(544);
      render(view(ready([rt('embed', 'embed'), rt('embed-gpu', 'embed-gpu', { device: 'cuda' })])));
      const glyphs = chips().map(c => c.querySelector('svg:not(.lt-model-gpu)')?.getAttribute('class'));
      expect(glyphs[0]).toBeTruthy();
      expect(glyphs[1]).toBe(glyphs[0]);
      expect(chips().map(c => c.querySelector('.lt-model-gpu') !== null)).toEqual([false, true]);
    });

    describe('from across the board', () => {
      const heightIs = (px: number) => {
        vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(px);
      };
      const farView = () => (
        <MapPanel
          tower={tower} faceOf={faces} pack="lucide-color" now={Date.now()}
          selected={null} onSelect={() => {}} procs={ready(llm)} far t={translate}
        />
      );
      const map = () => document.querySelector('.lt-map') as HTMLElement;
      const scale = () => Number(map().dataset.scale);

      it('wears no title, and is enlarged until it fills its box in width', () => {
        widthIs(1080);
        heightIs(1300);
        render(farView());
        expect(document.querySelector('.lt-panel-head')).toBeNull();
        expect(scale()).toBeGreaterThan(1);
        expect(map().style.transform).toBe(`scale(${scale()})`);
        expect(parseFloat(map().style.width) * scale()).toBeCloseTo(1080, 6);
      });

      it('is never enlarged past the height of its box', () => {
        widthIs(1080);
        heightIs(700);
        render(farView());
        // Its height, once enlarged, and the margin it keeps, hold in the box.
        expect(parseFloat(map().style.height) * scale()).toBeLessThanOrEqual(700);
        heightIs(1300);
        cleanup();
        render(farView());
        const tall = scale();
        heightIs(700);
        cleanup();
        render(farView());
        expect(scale()).toBeLessThan(tall);
      });

      it('is never enlarged for a box narrower than the narrowest map', () => {
        // 700 px enlarged twice would be a map drawn for 350 px, one under the floor.
        widthIs(700);
        heightIs(3000);
        render(farView());
        expect(scale()).toBe(1.75);
        cleanup();
        widthIs(702);
        render(farView());
        expect(scale()).toBe(2);
      });

      it('is drawn smaller than up close before its foot is cut', () => {
        widthIs(700);
        heightIs(300);
        render(farView());
        expect(scale()).toBeLessThan(1);
      });

      it('is drawn at its own size up close, whatever the box', () => {
        widthIs(1080);
        heightIs(1300);
        render(view(ready(llm)));
        expect(map().dataset.scale).toBeUndefined();
        expect(map().style.transform).toBe('');
        expect(document.querySelector('.lt-panel-head')).not.toBeNull();
      });
    });

    it('is redrawn for the size its box reports', () => {
      // An observer that keeps its callback, as the browser calls it on a resize.
      const stock = Object.getOwnPropertyDescriptor(window, 'ResizeObserver') as PropertyDescriptor;
      let report: (() => void) | null = null;
      class Reporting {
        constructor(cb: () => void) { report = cb; }
        observe(): void {}
        disconnect(): void {}
      }
      Object.defineProperty(window, 'ResizeObserver', { value: Reporting, configurable: true });
      try {
        widthIs(1000);
        render(view(ready(llm)));
        expect(chips()[0]?.querySelector('.lt-model-detail')).not.toBeNull();
        widthIs(403);
        act(() => { (report as unknown as () => void)(); });
        expect(chips()[0]?.querySelector('.lt-model-detail')).toBeNull();
        expect(glyph()).toBeNull();
      } finally {
        Object.defineProperty(window, 'ResizeObserver', stock);
      }
    });

    it('holds still under a resize by keeping the scrollbar’s place, and never by flushing React', () => {
      const dir = join(process.cwd(), 'src/renderer/src/components/widgets/dev/logTower');
      // The map is drawn to the size of its box: a scrollbar that came and went
      // changed that size, and the map was drawn again for it (lot 14).
      const css = readFileSync(join(dir, 'logTower.css'), 'utf8');
      const rule = /\.lt-panel\[data-panel='map'\] \.lt-panel-body \{([^}]*)\}/.exec(css)?.[1] ?? '';
      expect(rule).toMatch(/scrollbar-gutter:\s*stable both-edges/);
      expect(rule).toMatch(/overflow-x:\s*hidden/);
      // A flush inside a resize report flushes the whole app's pending updates
      // there, and Chromium logged an error this viewer then counted (lot 18).
      for (const file of ['MapPanel.tsx', 'LogTower.tsx']) {
        expect(readFileSync(join(dir, file), 'utf8'), file).not.toMatch(/flushSync\(/);
      }
    });
  });
});

describe('a remote model being called, on the map', () => {
  beforeEach(() => { setLang('en'); vi.useFakeTimers(); });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });
  const llm = [rt('llm', 'llm', { detail: 'LFM2-8B-Q4.gguf' })];
  const remote = () => chips().filter(c => c.dataset.kind === 'cloud' || c.dataset.kind === 'lan');

  it('comes to connect when the call starts, and runs dashes while the answer is awaited', () => {
    const { rerender } = render(view(calling(llm, [])));
    expect(remote()).toHaveLength(0);
    rerender(view(calling(llm, [call('claude-fable-5-2')])));
    const chip = remote()[0] as HTMLElement;
    expect(chip.dataset.phase).toBe('in');
    expect(chip.hasAttribute('data-busy')).toBe(true);
    expect(chip.querySelector('.lt-model-code')?.textContent).toBe('API');
    expect(chip.getAttribute('aria-label')).toBe('Cloud model · anthropic · claude-fable-5-2 · in use');
    // No bolt: it runs on nobody's graphics card here.
    expect(chip.querySelector('.lt-model-gpu')).toBeNull();
    act(() => { vi.advanceTimersByTime(DOCK_SETTLE_MS); });
    expect(running().map(r => r.getAttribute('data-tone'))).toEqual(['work']);
  });

  it('stays drawn, at rest, for a call that already ended, then withdraws', () => {
    const { rerender } = render(view(calling(llm, [])));
    // Started and ended between two samples: main still lists it for a few seconds.
    rerender(view(calling(llm, [call('claude-fable-5-2', { endedAt: Date.now() - 300 })])));
    expect(remote()).toHaveLength(1);
    expect(remote()[0]?.hasAttribute('data-busy')).toBe(false);
    expect(flowLayers()).toHaveLength(0);
    rerender(view(calling(llm, [])));
    expect(remote()[0]?.dataset.phase).toBe('out');
    act(() => { vi.advanceTimersByTime(DOCK_SETTLE_MS); });
    expect(remote()).toHaveLength(0);
  });

  it('is one chip per model, at work while any of its calls is in flight', () => {
    render(view(calling(llm, [
      call('claude-fable-5-2', { endedAt: Date.now() - 300 }),
      call('claude-fable-5-2'),
      call('gemma', { provider: 'selfhosted', route: 'selfhosted' }),
    ])));
    expect(remote().map(c => `${c.dataset.kind}:${c.querySelector('.lt-model-code')?.textContent}:${c.hasAttribute('data-busy')}`))
      .toEqual(['cloud:API:true', 'lan:LAN:true']);
    expect(remote()[1]?.getAttribute('aria-label')).toBe('Model on the local network · selfhosted · gemma · in use');
  });

  it('takes its socket after every engine, and moves neither process when it comes', () => {
    // Four engines fill two rows: a fifth chip starts a third.
    const four = [rt('llm', 'llm'), rt('embed', 'embed'), rt('wake', 'wake'), rt('ocr', 'ocr')];
    const { rerender } = render(view(calling(four, [])));
    const tops = () => [hub('renderer').style.top, hub('main').style.top];
    const before = tops();
    const engines = chips().map(placeOf);
    rerender(view(calling(four, [call('claude-fable-5-2')])));
    expect(chips()).toHaveLength(5);
    expect(chips()[4]?.dataset.kind).toBe('cloud');
    expect(chips().slice(0, 4).map(placeOf)).toEqual(engines);
    expect(tops()).toEqual(before);
  });

  it('moves neither process when it comes beside six engines, where a seventh chip opens a row', () => {
    // Up to five chips the two processes stand at their shortest distance
    // anyway: six engines is where the socket kept for a remote model matters.
    const six = [rt('llm', 'llm'), rt('embed', 'embed'), rt('wake', 'wake'), rt('ocr', 'ocr'), rt('stt', 'stt-local'), rt('tts', 'tts-neural')];
    const tops = () => [hub('renderer').style.top, hub('main').style.top];
    const { rerender } = render(view(calling(six, [])));
    const before = tops();
    rerender(view(calling(six, [call('claude-fable-5-2')])));
    expect(chips()).toHaveLength(7);
    expect(tops()).toEqual(before);
  });

  it('wears a cloud, or a network for a server of the person’s own, when the flank has room for a glyph', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(544);
    render(view(calling(llm, [call('claude-fable-5-2'), call('gemma', { provider: 'selfhosted', route: 'selfhosted' })])));
    const glyphOf = (c: HTMLElement | undefined) => c?.querySelector('svg')?.getAttribute('class') ?? '';
    expect(glyphOf(remote()[0])).toContain('lucide-cloud');
    expect(glyphOf(remote()[1])).toContain('lucide-network');
  });

  it('draws the engines alone when main does not list the calls', () => {
    render(view(calling(llm, null)));
    expect(chips()).toHaveLength(1);
    expect(remote()).toHaveLength(0);
  });
});

describe('the dashes that run, on the map', () => {
  beforeEach(() => setLang('en'));
  afterEach(cleanup);

  /** The Review window failed one second ago: its half, its path and the interface are lit. */
  const failing = ingest(emptyTower(), [{ ts: Date.now() - 1_000, level: 'error', text: REVIEW_DUPLICATE_KEY }]);
  const lit = () => [...document.querySelectorAll<SVGPathElement>('.lt-edge[data-heat="error"]')].map(e => e.getAttribute('d'));

  it('draws no layer at all while nothing runs', () => {
    // A calm journal and idle engines: nothing is composited for a motion that is not there.
    render(view(ready([rt('llm', 'llm'), rt('embed', 'embed')])));
    expect(flowLayers()).toHaveLength(0);
  });

  it('runs dashes along the path of a half that just failed, and along the bridge for the interface', () => {
    render(view(ready([]), failing));
    // Review's own path, and the bridge the interface's failure crossed to reach the journal.
    expect(lit()).toHaveLength(2);
    expect(running().map(r => r.getAttribute('d')).sort()).toEqual(lit().sort());
    expect(running().every(r => r.getAttribute('data-tone') === 'error')).toBe(true);
  });

  it('runs nothing for a failure that is no longer recent', () => {
    const old = ingest(emptyTower(), [{ ts: Date.now() - 3_600_000, level: 'error', text: REVIEW_DUPLICATE_KEY }]);
    render(view(ready([]), old));
    expect(lit()).toHaveLength(0);
    expect(flowLayers()).toHaveLength(0);
  });

  it('draws the dashes four times, each drawing told its turn, all of the same paths', () => {
    render(view(ready([rt('llm', 'llm', { busy: true })]), failing));
    const layers = flowLayers();
    expect(layers.map(l => l.getAttribute('data-phase'))).toEqual(['0', '1', '2', '3']);
    // Its turn is what shifts its dashes and delays its showing (logTower.css reads --lt-phase).
    expect(layers.map(l => l.style.getPropertyValue('--lt-phase'))).toEqual(['0', '1', '2', '3']);
    const drawn = (layer: Element) => [...layer.querySelectorAll('.lt-flow-path')].map(x => `${x.getAttribute('data-tone')}:${x.getAttribute('d')}`);
    for (const layer of layers) expect(drawn(layer)).toEqual(drawn(layers[0] as Element));
    // The failing path, the bridge, and the engine's link: errors and work side by side.
    expect(drawn(layers[0] as Element).map(x => x.split(':')[0]).sort()).toEqual(['error', 'error', 'work']);
  });

  describe('for a source that is writing lines now', () => {
    const node = (name: string) => [...document.querySelectorAll<HTMLElement>('.lt-node')]
      .find(n => n.querySelector('.lt-node-name')?.textContent === name) as HTMLElement;
    const tones = () => running().map(r => r.getAttribute('data-tone'));

    it('marks the half and runs quiet dots along its path, towards the process it writes through', () => {
      const writing = ingest(emptyTower(), [{ ts: Date.now() - 1_000, level: 'log', text: EMBED_GPU_IDLE }]);
      render(view(ready([]), writing));
      const half = document.querySelector('.lt-node[data-writing]') as HTMLElement;
      expect(half).not.toBeNull();
      expect(half.getAttribute('data-heat')).toBe('calm');
      expect(tones()).toEqual(['write']);
      // Its own path, and not the bridge: nothing failed.
      expect(running()[0]?.getAttribute('d')).toBe(document.querySelector('.lt-edge:not(.lt-edge-bridge)')?.getAttribute('d'));
    });

    it('marks nothing for a line of the journal read at opening, written an hour ago', () => {
      render(view(ready([])));
      expect(document.querySelector('.lt-node[data-writing]')).toBeNull();
      expect(flowLayers()).toHaveLength(0);
    });

    it('keeps the dashes of a failure on a half that failed and still writes', () => {
      const both = ingest(emptyTower(), [
        { ts: Date.now() - 2_000, level: 'error', text: REVIEW_DUPLICATE_KEY },
        { ts: Date.now() - 1_000, level: 'log', text: EMBED_GPU_IDLE },
      ]);
      render(view(ready([]), both));
      const review = node(faces('window:review').name);
      expect(review.getAttribute('data-heat')).toBe('error');
      expect(review.hasAttribute('data-writing')).toBe(true);
      // Review's path and the bridge in the failure's tone, the engine's in the quiet one.
      expect(tones().sort()).toEqual(['error', 'error', 'write']);
    });

    it('says on the « +N » node that one of the halves it stands for is writing', () => {
      // 520 px: five halves a row, nine places. Twelve sources leave four behind « +4 ».
      const word = (i: number) => String.fromCharCode(97 + i).repeat(4);
      const old = Array.from({ length: 12 }, (_, i) => ({
        ts: Date.now() - 3_600_000, level: 'log' as const, text: `[${word(i).toUpperCase()}-X] ${'line '.repeat(12 - i)}`,
      }));
      // Every source wrote once, an hour ago; the first ones wrote more, so they keep a place.
      const repeated = old.flatMap((l, i) => Array.from({ length: 12 - i }, () => l));
      const quiet = ingest(emptyTower(), repeated);
      render(view(ready([]), quiet));
      const more = document.querySelector('.lt-node[data-more]') as HTMLElement;
      expect(more).not.toBeNull();
      expect(more.hasAttribute('data-writing')).toBe(false);
      cleanup();
      // A half that has a node of its own writes: that node says so, « +N » does not.
      const first = old[0] as { ts: number; level: 'log'; text: string };
      render(view(ready([]), ingest(quiet, [{ ...first, ts: Date.now() - 500 }])));
      expect(document.querySelectorAll('.lt-node[data-writing]')).toHaveLength(1);
      expect(document.querySelector('.lt-node[data-more]')?.hasAttribute('data-writing')).toBe(false);
      cleanup();
      // The one that talks least, hidden behind « +N », writes a line now.
      const last = old[11] as { ts: number; level: 'log'; text: string };
      render(view(ready([]), ingest(quiet, [{ ...last, ts: Date.now() - 500 }])));
      const now = document.querySelector('.lt-node[data-more]') as HTMLElement;
      expect(now.hasAttribute('data-writing')).toBe(true);
      // It has no path of its own, so nothing runs for it.
      expect(flowLayers()).toHaveLength(0);
    });
  });
});

describe('how hard each process is working, on the map', () => {
  beforeEach(() => setLang('en'));
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('writes each process’s CPU as a share of one core', () => {
    render(view(ready([])));
    // 1.2 % and 0.2 % of 22 processors.
    expect(cpuOf('renderer')).toBe(ofOneCore(26));
    expect(cpuOf('main')).toBe(ofOneCore(4));
    expect(cpuOf('main')).toContain('of one core');
    const fill = (side: 'renderer' | 'main') => (hub(side).querySelector('.lt-bar-fill') as HTMLElement | null)?.style.width;
    expect(parseFloat(fill('renderer') ?? '')).toBeCloseTo(26.4, 6);
    expect(parseFloat(fill('main') ?? '')).toBeCloseTo(4.4, 6);
  });

  it('fills the bar, and marks it, from one whole core', () => {
    // A main loop pinned on its core: 5 % of 22 processors.
    render(view(ready([], [proc(11, 'window', 1.2), proc(22, 'main', 5)])));
    const fill = hub('main').querySelector('.lt-bar-fill') as HTMLElement;
    expect(fill.style.width).toBe('100%');
    expect(fill.hasAttribute('data-hot')).toBe(true);
    expect(cpuOf('main')).toBe(ofOneCore(110));
    expect(hub('renderer').querySelector('.lt-bar-fill')?.hasAttribute('data-hot')).toBe(false);
  });

  it('adds up the windows, and writes the sum as a floor when one was not read', () => {
    const { rerender } = render(view(ready([], [proc(11, 'window', 1.2), proc(12, 'window', 0.5), proc(22, 'main', 0.2)])));
    expect(cpuOf('renderer')).toBe(ofOneCore(37));
    // A window on its first sample has no reading yet.
    rerender(view(ready([], [proc(11, 'window', 1.2), proc(12, 'window', null), proc(22, 'main', 0.2)])));
    expect(cpuOf('renderer')).toBe(`≥ ${ofOneCore(26)}`);
  });

  it('writes a dash and draws no bar for a load nobody measured', () => {
    const { rerender } = render(view(LOADING));
    const unread = () => (['renderer', 'main'] as const).map(side => [cpuOf(side), hub(side).querySelector('.lt-bar-fill')]);
    expect(unread()).toEqual([['—', null], ['—', null]]);
    // The answer came without its process block.
    rerender(view(ready([], null)));
    expect(unread()).toEqual([['—', null], ['—', null]]);
    // Nobody could say how many processors: a share of the machine is not a share of a core.
    rerender(view(ready([], AS_READ, null)));
    expect(unread()).toEqual([['—', null], ['—', null]]);
  });

  /** One more sample where the interface uses `percent` of the machine. */
  const interfaceAt = (percent: number | null) => ready([], [proc(11, 'window', percent), proc(22, 'main', 0.2)]);

  it('sends one wave when a process goes from calm to at work, and marks it at work', () => {
    const { rerender } = render(view(interfaceAt(1.2)));
    expect(wave('renderer')).toBeNull();
    expect(hub('renderer').hasAttribute('data-active')).toBe(false);

    // 2.5 % of 22 processors: 0.55 core.
    rerender(view(interfaceAt(2.5)));
    expect(wave('renderer')).not.toBeNull();
    expect(hub('renderer').hasAttribute('data-active')).toBe(true);
    // The main process did nothing of the kind.
    expect(wave('main')).toBeNull();
    expect(hub('main').hasAttribute('data-active')).toBe(false);
  });

  it('sends no second wave while the process hovers around the line', () => {
    const { rerender } = render(view(interfaceAt(1.2)));
    rerender(view(interfaceAt(2.5)));
    const first = wave('renderer');
    // 0.48 core, 0.55, 0.48: one rise, read three more times.
    for (const percent of [2.2, 2.5, 2.2]) {
      rerender(view(interfaceAt(percent)));
      expect(wave('renderer')).toBe(first);
      expect(hub('renderer').hasAttribute('data-active')).toBe(true);
    }
  });

  it('sends a new wave only after the process was calm again', () => {
    const { rerender } = render(view(interfaceAt(1.2)));
    rerender(view(interfaceAt(2.5)));
    const first = wave('renderer');
    rerender(view(interfaceAt(1.0)));
    expect(hub('renderer').hasAttribute('data-active')).toBe(false);
    rerender(view(interfaceAt(2.5)));
    // A new element: the motion plays again, once.
    expect(wave('renderer')).not.toBeNull();
    expect(wave('renderer')).not.toBe(first);
  });

  it('sends no wave for a process found at work when the map opens', () => {
    render(view(interfaceAt(2.5)));
    expect(hub('renderer').hasAttribute('data-active')).toBe(true);
    expect(wave('renderer')).toBeNull();
  });

  it('sends no wave for a load that was only unread in between', () => {
    const { rerender } = render(view(interfaceAt(1.2)));
    rerender(view(interfaceAt(2.5)));
    const first = wave('renderer');
    // A sample that failed whole: nothing is claimed while there is no load on screen.
    rerender(view({ status: 'error', reason: 'main is frozen' }));
    expect(hub('renderer').hasAttribute('data-active')).toBe(false);
    expect(cpuOf('renderer')).toBe('—');
    rerender(view(interfaceAt(2.5)));
    // It never stopped working: the same wave, already played.
    expect(hub('renderer').hasAttribute('data-active')).toBe(true);
    expect(wave('renderer')).toBe(first);
  });

  it('starts again from where it finds things after the sampler forgot (a window that was hidden)', () => {
    const { rerender } = render(view(ready([rt('embed', 'embed')], [proc(11, 'window', 1.2), proc(22, 'main', 0.2)])));
    // The sampler forgets when its window hides, and says « reading » again.
    rerender(view(LOADING));
    // An hour later: the interface is at work and a model was loaded meanwhile.
    rerender(view(ready([rt('embed', 'embed'), rt('llm', 'llm')], [proc(11, 'window', 2.5), proc(22, 'main', 0.2)])));
    // Neither « just » happened: no arrival, no wave. What is true now is drawn.
    expect(document.querySelector('[data-phase]')).toBeNull();
    expect(wave('renderer')).toBeNull();
    expect(hub('renderer').hasAttribute('data-active')).toBe(true);
    expect(codes()).toEqual(['EMB', 'LLM']);
  });

  it('keeps the two processes and the engines on a journal with no line (a cleared view)', () => {
    const { rerender } = render(view(interfaceAt(1.2)));
    rerender(view(ready([rt('llm', 'llm')], [proc(11, 'window', 2.5), proc(22, 'main', 0.2)])));
    const played = wave('renderer');
    expect(played).not.toBeNull();
    // « Clear »: the journal has no source left. What runs does not depend on it.
    rerender(view(ready([rt('llm', 'llm')], [proc(11, 'window', 2.5), proc(22, 'main', 0.2)]), emptyTower()));
    expect(document.querySelector('.lt-empty')?.textContent).toBe(translate('devLogs.waitingOutput'));
    expect(cpuOf('main')).toBe(ofOneCore(4));
    expect(codes()).toEqual(['LLM']);
    // And the wave of a rise already played is not played again: the same element.
    expect(wave('renderer')).toBe(played);
  });

  it('keeps an exit marked for longer than its motion lasts in the stylesheet', () => {
    // The two are written apart (useLiveMap, logTower.css): cut short, a chip
    // would vanish while its link is still withdrawing.
    const css = readFileSync(join(__dirname, 'logTower.css'), 'utf8');
    const seconds = ['lt-dock-in', 'lt-dock-out', 'lt-draw', 'lt-undraw'].map(name => {
      const found = new RegExp(`animation: ${name} ([\\d.]+)s`).exec(css);
      expect(found, name).not.toBeNull();
      return Number(found?.[1]);
    });
    expect(DOCK_SETTLE_MS).toBeGreaterThan(Math.max(...seconds) * 1000);
  });
});
