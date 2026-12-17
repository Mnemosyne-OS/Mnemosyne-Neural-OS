// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MapPanel.sampled.test.tsx — the map under the REAL sampler, as LogTower and
 * FarMap mount it: what `runtime:list` and `metrics:get` answer goes through
 * useProcessSample before it is drawn.
 *
 * MapPanel.live.test.tsx hands the map a sample written by hand. These cases
 * are the ones a hand-written sample cannot hold: a read still in flight when
 * the window hides, a machine sample slower than the pace, and the list of
 * remote calls carried from one end to the other. Each was a finding of the
 * cold review of lots 13 to 17 (doc 248 §3.16).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import MapPanel from './MapPanel';
import { useProcessSample } from './useProcessSample';
import { translate, setLang } from '../../../../i18n/useI18n';
import { sourceFromId } from '../../../../lib/logTower/logSource';
import { faceName, faceOf } from '../../../../lib/logTower/sourceFace';
import { emptyTower, ingest } from '../../../../lib/logTower/towerState';
import { EMBED_GPU_IDLE } from '../../../../lib/logTower/logFixtures';
import { mockMnemo } from '../../../../../../test/setup';

const GB = 1024 ** 3;
const rows = [
  { pid: 11, role: 'window', displays: [0], cpuPercent: 1.2, memBytes: 1.4 * GB, peakMemBytes: 1.5 * GB },
  { pid: 22, role: 'main', cpuPercent: 0.2, memBytes: 0.6 * GB, peakMemBytes: 0.7 * GB },
];
const machine = {
  cpuLoad: 0, memUsed: 50, memTotal: 16, memUsedBytes: 8 * GB, memFreeBytes: 8 * GB, tempCpu: null,
  cpuCores: new Array<number>(22).fill(3),
  appProcesses: { rows, chromiumMemBytes: 2 * GB, partial: false, sampledAt: 'now' },
};
const engine = (id: string, kind: string) => ({ id, kind, detail: null, busy: false, approxBytes: null, device: null });
const tower = ingest(emptyTower(), [{ ts: Date.now() - 3_600_000, level: 'log', text: EMBED_GPU_IDLE }]);
const faces = (id: string) => {
  const face = faceOf(sourceFromId(id), new Map());
  return { face, name: faceName(face, translate) };
};

function Sampled() {
  const procs = useProcessSample();
  return (
    <MapPanel
      tower={tower} faceOf={faces} pack="lucide-color" now={Date.now()}
      selected={null} onSelect={() => {}} procs={procs} t={translate}
    />
  );
}
const chips = () => [...document.querySelectorAll<HTMLElement>('.lt-model')];
const drawn = () => chips().map(c => `${c.textContent}:${c.getAttribute('data-phase') ?? 'on'}`);
/** The machine sample answers after `ms`, as the metrics worker does. */
const machineAnswersAfter = (ms: number) => {
  mockMnemo.metrics.get.mockImplementation(() => new Promise(resolve => setTimeout(() => resolve(machine), ms)));
};

describe('the map under the real sampler', () => {
  const hidden = { value: false };

  beforeEach(() => {
    setLang('en');
    vi.useFakeTimers();
    hidden.value = false;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden.value });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete (document as unknown as Record<string, unknown>).hidden;
    mockMnemo.metrics.get.mockResolvedValue(machine);
    mockMnemo.runtime.list.mockResolvedValue({ success: true, data: { runtimes: [], cloudCalls: [] } });
  });
  const visibility = (isHidden: boolean) => {
    hidden.value = isHidden;
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
  };

  it('forgets what it read when the window hides WHILE a read is in flight, and nobody « arrives » at its return', async () => {
    let list = [engine('llm', 'llm')];
    mockMnemo.runtime.list.mockImplementation(() => Promise.resolve({ success: true, data: { runtimes: list, cloudCalls: [] } }));
    machineAnswersAfter(600);

    render(<Sampled />);
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(drawn()).toEqual(['LLM:on']);

    // The second read leaves at 4 s; the window hides 100 ms into it.
    await act(async () => { await vi.advanceTimersByTimeAsync(3400); });
    visibility(true);
    // Its answer lands while the window is hidden: it belongs to a showing that is over.
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(chips().some(c => c.textContent?.startsWith('LLM'))).toBe(false);

    // An hour passes; the embedder is loaded meanwhile.
    list = [engine('llm', 'llm'), engine('embed', 'embed')];
    await act(async () => { await vi.advanceTimersByTimeAsync(3_600_000); });
    visibility(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(drawn()).toEqual(['LLM:on', 'EMB:on']);
  });

  it('reads at once when the window shows again, even if the read of the showing before never answered', async () => {
    mockMnemo.runtime.list.mockImplementation(() => Promise.resolve({ success: true, data: { runtimes: [engine('llm', 'llm')], cloudCalls: [] } }));
    // The first machine sample hangs for a minute.
    machineAnswersAfter(60_000);
    render(<Sampled />);
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    visibility(true);
    const before = mockMnemo.metrics.get.mock.calls.length;
    visibility(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(mockMnemo.metrics.get.mock.calls.length).toBe(before + 1);
    expect(drawn()).toEqual(['LLM:on']);
  });

  it('keeps reading the engine list at its pace while the machine sample is slow', async () => {
    const asked: number[] = [];
    const t0 = Date.now();
    mockMnemo.runtime.list.mockImplementation(() => {
      asked.push(Date.now() - t0);
      return Promise.resolve({ success: true, data: { runtimes: [], cloudCalls: [] } });
    });
    // A bad day: the machine sample takes nine seconds.
    machineAnswersAfter(9000);
    render(<Sampled />);
    await act(async () => { await vi.advanceTimersByTimeAsync(40_000); });
    const gaps = asked.slice(1).map((t, i) => t - (asked[i] ?? 0));
    // Main lists a finished call for six seconds: the list is read more often than that.
    expect(Math.max(...gaps)).toBeLessThan(6000);
  });

  it('draws a remote call that started while the machine sample was still awaited', async () => {
    let calls: unknown[] = [];
    mockMnemo.runtime.list.mockImplementation(() => Promise.resolve({ success: true, data: { runtimes: [engine('llm', 'llm')], cloudCalls: calls } }));
    machineAnswersAfter(9000);
    render(<Sampled />);
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(drawn()).toEqual(['LLM:on']);
    calls = [{ provider: 'mnemo', model: 'gemini-3.1-flash-lite', route: 'sponsored', endedAt: null }];
    // The next tick of the pace, the machine sample still pending.
    await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
    expect(drawn()).toEqual(['LLM:on', 'API:in']);
  });

  it('still draws a remote call once the WHOLE sample has landed', async () => {
    const inFlight = { provider: 'mnemo', model: 'gemini-3.1-flash-lite', route: 'sponsored', endedAt: null };
    mockMnemo.runtime.list.mockImplementation(() => Promise.resolve({ success: true, data: { runtimes: [engine('llm', 'llm')], cloudCalls: [inFlight] } }));
    machineAnswersAfter(600);
    render(<Sampled />);
    // When the list answered, then once the machine sample did too.
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(drawn()).toEqual(['LLM:on', 'API:on']);
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(drawn()).toEqual(['LLM:on', 'API:on']);
  });
});
