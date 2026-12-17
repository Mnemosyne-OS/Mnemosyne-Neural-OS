// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ProcessPanel.test.tsx — what is running, beside what is failing, with an
 * unread number shown as unread.
 *
 * The panel draws the sample its screen takes (LogTower): here it is mounted
 * under the real sampler, so these tests hold the pair.
 */
import { StrictMode } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor, act } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ProcessPanel from './ProcessPanel';
import { PROCESS_POLL_MS, useProcessSample } from './useProcessSample';
import type { TowerState } from '../../../../lib/logTower/towerState';
import { IPC_TIMEOUT_MS } from '../../../../lib/ipcTimeout';
import { translate, setLang } from '../../../../i18n/useI18n';
import { emptyTower, ingest, type RawLogEntry } from '../../../../lib/logTower/towerState';
import { FREEZE, REVIEW_DUPLICATE_KEY, VOICE_RENDER_FAILED } from '../../../../lib/logTower/logFixtures';
import { mockMnemo } from '../../../../../../test/setup';

const GB = 1024 ** 3;
/** The machine these readings were taken on, 2026-11-18: 22 logical processors. */
const CORES = 22;
const base = {
  cpuLoad: 0, memUsed: 50, memTotal: 16, memUsedBytes: 8 * GB, memFreeBytes: 8 * GB, tempCpu: null,
  cpuCores: new Array<number>(CORES).fill(3),
};
// The interface and the main process as they were read that day: 1.2 % and
// 0.2 % of the whole machine, which is what the metrics channel carries.
const rows = [
  { pid: 11, role: 'window', displays: [0], cpuPercent: 1.2, memBytes: 1.4 * GB, peakMemBytes: 1.5 * GB },
  { pid: 22, role: 'main', cpuPercent: 0.2, memBytes: 0.6 * GB, peakMemBytes: 0.7 * GB },
  // A process on its first sample: Chromium's reading is not a measured idle.
  { pid: 33, role: 'gpu', cpuPercent: null, memBytes: null, peakMemBytes: null },
];
const withProcesses = { ...base, appProcesses: { rows, chromiumMemBytes: 2 * GB, partial: true, sampledAt: 'now' } };
const line = (ts: number, level: RawLogEntry['level'], text: string): RawLogEntry => ({ ts, level, text });
const rowOf = (pid: number) => [...document.querySelectorAll('.lt-proc')].find(r => r.textContent?.includes(`· ${pid}`)) as HTMLElement;

/** The panel under the sampler its screen runs, on or off as the screen would have it. */
function Sampled({ tower, now, enabled = true }: { tower: TowerState; now: number; enabled?: boolean }) {
  const procs = useProcessSample(enabled);
  return <ProcessPanel tower={tower} now={now} procs={procs} t={translate} />;
}

describe('ProcessPanel', () => {
  beforeEach(() => {
    setLang('en');
    mockMnemo.metrics.get.mockResolvedValue(withProcesses);
    mockMnemo.runtime.list.mockResolvedValue({ success: true, data: { runtimes: [] } });
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('names our processes and draws a bar only for what was measured', async () => {
    render(<Sampled tower={emptyTower()} now={Date.now()} />);
    await waitFor(() => expect(rowOf(22)).toBeTruthy());
    expect(rowOf(22).querySelector('.lt-proc-name')?.textContent).toContain(translate('devDiagnostics.proc.main'));
    expect(rowOf(11).querySelector('.lt-bar[data-kind="cpu"] .lt-bar-fill')).toBeTruthy();
    // No reading, no bar, and a dash where the number would be: never a 0.
    expect(rowOf(33).querySelector('.lt-bar-fill')).toBeNull();
    expect(rowOf(33).querySelector('.lt-proc-cost')?.textContent).toContain('—');
    expect(rowOf(33).querySelector('.lt-proc-cost')?.textContent).not.toMatch(/\b0 ?%/);
  });

  it('writes a CPU as a share of ONE core, and never as the bare share of the machine', async () => {
    // The count that rides on the sample is the one that divides: this
    // renderer's own (the machine running the test) says another number here.
    vi.spyOn(navigator, 'hardwareConcurrency', 'get').mockReturnValue(3);
    render(<Sampled tower={emptyTower()} now={Date.now()} />);
    await waitFor(() => expect(rowOf(22)).toBeTruthy());
    const cost = (pid: number) => rowOf(pid).querySelector('.lt-proc-cost')?.textContent ?? '';
    // 1.2 % of 22 processors is 26 % of one; 0.2 % is 4 %.
    expect(cost(11).startsWith(`${translate('devLogs.proc.ofOneCore', { n: 26 })} · `)).toBe(true);
    expect(cost(22).startsWith(`${translate('devLogs.proc.ofOneCore', { n: 4 })} · `)).toBe(true);
    // The machine's own figure is not printed: two « % » of two wholes would disagree.
    expect(cost(11)).not.toContain('1.2');
    const fill = rowOf(11).querySelector('.lt-bar[data-kind="cpu"] .lt-bar-fill') as HTMLElement;
    expect(parseFloat(fill.style.width)).toBeCloseTo(26.4, 6);
    expect(fill.hasAttribute('data-hot')).toBe(false);
  });

  it('fills the bar, and marks it, when a process holds a whole core', async () => {
    // A main loop pinned on its core reads 4.5 % of 22 processors.
    mockMnemo.metrics.get.mockResolvedValue({
      ...base,
      appProcesses: { rows: [{ pid: 22, role: 'main', cpuPercent: 4.6, memBytes: 0.6 * GB, peakMemBytes: 0.7 * GB }], chromiumMemBytes: GB, partial: false, sampledAt: 'now' },
    });
    render(<Sampled tower={emptyTower()} now={Date.now()} />);
    await waitFor(() => expect(rowOf(22)).toBeTruthy());
    const fill = rowOf(22).querySelector('.lt-bar[data-kind="cpu"] .lt-bar-fill') as HTMLElement;
    expect(fill.style.width).toBe('100%');
    expect(fill.hasAttribute('data-hot')).toBe(true);
    expect(rowOf(22).querySelector('.lt-proc-cost')?.textContent).toContain(translate('devLogs.proc.ofOneCore', { n: 101 }));
  });

  it("takes the processor count from the renderer when the sample carries none, and says nothing without one", async () => {
    const { cpuCores: _none, ...withoutCores } = base;
    void _none;
    mockMnemo.metrics.get.mockResolvedValue({ ...withoutCores, appProcesses: withProcesses.appProcesses });
    const count = vi.spyOn(navigator, 'hardwareConcurrency', 'get').mockReturnValue(4);
    const { unmount } = render(<Sampled tower={emptyTower()} now={Date.now()} />);
    await waitFor(() => expect(rowOf(11)).toBeTruthy());
    // 1.2 % of 4 processors.
    expect(rowOf(11).querySelector('.lt-proc-cost')?.textContent).toContain(translate('devLogs.proc.ofOneCore', { n: 5 }));
    unmount();

    // Nobody can say how many: a share of the machine is not a share of a core.
    count.mockReturnValue(undefined as unknown as number);
    render(<Sampled tower={emptyTower()} now={Date.now()} />);
    await waitFor(() => expect(rowOf(11)).toBeTruthy());
    expect(rowOf(11).querySelector('.lt-proc-cost')?.textContent?.startsWith('— · ')).toBe(true);
    expect(rowOf(11).querySelector('.lt-bar[data-kind="cpu"] .lt-bar-fill')).toBeNull();
  });

  it("puts the main loop's last freeze on the main process's own row", async () => {
    const tower = ingest(emptyTower(), FREEZE.map((text, i) => line(1000 + i, 'warn', text)));
    render(<Sampled tower={tower} now={Date.now()} />);
    await waitFor(() => expect(rowOf(22)).toBeTruthy());
    expect(rowOf(22).querySelector('.lt-proc-note')?.textContent).toContain('5217');
    expect(rowOf(11).querySelector('.lt-proc-note')).toBeNull();
    // These lines are stamped in 1970: a freeze of another day says which day.
    const day = new Date(1000).toLocaleDateString(undefined, { day: '2-digit', month: '2-digit' });
    expect(rowOf(22).querySelector('.lt-proc-note')?.textContent).toContain(`(${day})`);
  });

  it('counts what each side of the bridge got wrong', async () => {
    const tower = ingest(emptyTower(), [
      line(1, 'error', REVIEW_DUPLICATE_KEY), line(2, 'error', REVIEW_DUPLICATE_KEY),
      line(3, 'error', VOICE_RENDER_FAILED),
    ]);
    render(<Sampled tower={tower} now={Date.now()} />);
    const sides = [...document.querySelectorAll('.lt-side')].map(s => [s.querySelector('.lt-side-name')?.textContent, s.querySelector('.lt-badge')?.textContent]);
    expect(sides).toEqual([['Interface', '2'], ['Main process', '1']]);
    // Old problems: counted, and still.
    expect(document.querySelector('.lt-side[data-heat="error"]')).toBeNull();
  });

  it('marks an engine that is working, and says when none is in memory', async () => {
    mockMnemo.runtime.list.mockResolvedValue({
      success: true,
      data: { runtimes: [{ id: 'embed-gpu#1', kind: 'embed-gpu', detail: 'EmbeddingGemma', busy: true, approxBytes: null, device: 'NVIDIA' }] },
    });
    const { unmount } = render(<Sampled tower={emptyTower()} now={Date.now()} />);
    await waitFor(() => expect(document.querySelector('.lt-proc[data-busy]')).toBeTruthy());
    // A weight nobody measured is a dash.
    expect(document.querySelector('.lt-proc[data-busy] .lt-proc-cost')?.textContent).toBe('NVIDIA · —');
    unmount();

    mockMnemo.runtime.list.mockResolvedValue({ success: true, data: { runtimes: [] } });
    render(<Sampled tower={emptyTower()} now={Date.now()} />);
    expect(await screen.findByText(translate('devLogs.proc.noRuntime'))).toBeTruthy();
  });

  it('names an engine this build does not know by its own id, never by a locale key', async () => {
    // A main process newer than this window can list a kind it has no name for.
    mockMnemo.runtime.list.mockResolvedValue({
      success: true,
      data: { runtimes: [{ id: 'new', kind: 'future-engine', detail: 'v1', busy: false, approxBytes: null, device: null }] },
    });
    render(<Sampled tower={emptyTower()} now={Date.now()} />);
    const engine = () => document.querySelector('.lt-proc:not([data-role]) .lt-proc-name');
    await waitFor(() => expect(engine()).toBeTruthy());
    expect(engine()?.textContent).toBe('future-engine · v1');
  });

  /** What stands under the « processes » heading when there is no row to draw. */
  const underProcesses = () => document.querySelector('.lt-sub')?.nextElementSibling;

  it('draws a dash, never an empty list, when the answer carries no process block', async () => {
    // Main leaves the block out when its attribution threw for that sample:
    // an answer without it is a read that failed, not our processes costing nothing.
    mockMnemo.metrics.get.mockResolvedValue(base);
    render(<Sampled tower={emptyTower()} now={Date.now()} />);
    expect(await screen.findByText(translate('devLogs.proc.noRuntime'))).toBeTruthy();
    expect(document.querySelector('.lt-proc[data-role]')).toBeNull();
    expect(underProcesses()?.textContent).toBe('—');
  });

  it('draws the same dash when the process read did not answer at all', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockMnemo.metrics.get.mockRejectedValue(new Error('metrics.get timed out'));
    render(<Sampled tower={emptyTower()} now={Date.now()} />);
    // The engine list still came back: the panel is ready, and says only what
    // it knows about the half it lacks.
    expect(await screen.findByText(translate('devLogs.proc.noRuntime'))).toBeTruthy();
    expect(underProcesses()?.textContent).toBe('—');
  });

  it('draws an engine list main REFUSED as a dash, not as « no engine in memory »', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockMnemo.metrics.get.mockResolvedValue(withProcesses);
    mockMnemo.runtime.list.mockResolvedValue({ success: false, error: 'registry locked' });
    render(<Sampled tower={emptyTower()} now={Date.now()} />);
    await waitFor(() => expect(document.querySelectorAll('.lt-sub').length).toBe(2));
    // Refused is unread: « none in memory » would be a claim nobody measured.
    expect(screen.queryByText(translate('devLogs.proc.noRuntime'))).toBeNull();
    expect(document.querySelectorAll('.lt-sub')[1]?.nextElementSibling?.textContent).toBe('—');
  });

  it('gives up on a process read that never answers, and still shows the engines', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      mockMnemo.metrics.get.mockReturnValue(new Promise(() => {}));
      mockMnemo.runtime.list.mockClear();
      render(<Sampled tower={emptyTower()} now={Date.now()} />);
      // The engine list is drawn when IT answers: it does not wait for the
      // machine sample, which can take seconds.
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      expect(screen.queryByText(translate('devLogs.proc.loading'))).toBeNull();
      expect(screen.getByText(translate('devLogs.proc.noRuntime'))).toBeTruthy();
      expect(underProcesses()?.textContent).toBe('—');
      expect(mockMnemo.runtime.list).toHaveBeenCalledTimes(1);
      // Without the deadline on the machine sample the sampler waited for ever
      // and never read the list again.
      await act(async () => { await vi.advanceTimersByTimeAsync(IPC_TIMEOUT_MS + PROCESS_POLL_MS); });
      expect(mockMnemo.runtime.list.mock.calls.length).toBeGreaterThanOrEqual(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives up on an engine list that never answers, and reads the processes again', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      mockMnemo.runtime.list.mockReturnValue(new Promise(() => {}));
      mockMnemo.metrics.get.mockClear();
      render(<Sampled tower={emptyTower()} now={Date.now()} />);
      await act(async () => { await vi.advanceTimersByTimeAsync(IPC_TIMEOUT_MS + PROCESS_POLL_MS + 200); });
      // The list is unread (a dash), the processes are drawn, and the sampler went on.
      expect(rowOf(22)).toBeTruthy();
      expect(mockMnemo.metrics.get.mock.calls.length).toBeGreaterThanOrEqual(2);
    } finally {
      vi.useRealTimers();
      mockMnemo.runtime.list.mockResolvedValue({ success: true, data: { runtimes: [] } });
    }
  });

  it('does not ask again while a sample is still on its way', async () => {
    vi.useFakeTimers();
    try {
      // A machine sample that takes nine seconds: longer than two intervals.
      mockMnemo.metrics.get.mockClear();
      mockMnemo.metrics.get.mockImplementation(() => new Promise(resolve => setTimeout(() => resolve(withProcesses), 9000)));
      render(<Sampled tower={emptyTower()} now={Date.now()} />);
      await act(async () => { await vi.advanceTimersByTimeAsync(8500); });
      expect(mockMnemo.metrics.get).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('forgets what it read when its window hides, and reads at once when it shows again', async () => {
    const hidden = { value: false };
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden.value });
    try {
      render(<Sampled tower={emptyTower()} now={Date.now()} />);
      await waitFor(() => expect(rowOf(22)).toBeTruthy());
      hidden.value = true;
      act(() => { document.dispatchEvent(new Event('visibilitychange')); });
      // What was read is not shown as what is true an hour later.
      expect(document.querySelector('.lt-proc')).toBeNull();
      expect(screen.getByText(translate('devLogs.proc.loading'))).toBeTruthy();
      mockMnemo.metrics.get.mockClear();
      hidden.value = false;
      act(() => { document.dispatchEvent(new Event('visibilitychange')); });
      // Asked at once, on the event: not at the next tick of the four seconds.
      expect(mockMnemo.metrics.get).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(rowOf(22)).toBeTruthy());
    } finally {
      delete (document as unknown as Record<string, unknown>).hidden;
    }
  });

  it('draws an engine with the glyph of its family, the one its chip wears on the map', async () => {
    mockMnemo.runtime.list.mockResolvedValue({
      success: true,
      data: { runtimes: [
        { id: 'embed', kind: 'embed', detail: null, busy: false, approxBytes: null, device: null },
        { id: 'embed-gpu', kind: 'embed-gpu', detail: null, busy: false, approxBytes: null, device: 'cuda' },
        { id: 'llm', kind: 'llm', detail: null, busy: false, approxBytes: null, device: 'cpu' },
      ] },
    });
    render(<Sampled tower={emptyTower()} now={Date.now()} />);
    const glyphs = () => [...document.querySelectorAll('.lt-proc:not([data-role]) > svg')].map(g => g.getAttribute('class'));
    await waitFor(() => expect(glyphs()).toHaveLength(3));
    const [embed, embedGpu, llm] = glyphs();
    // The graphics-card twin wears its engine's glyph; another engine wears another.
    expect(embedGpu).toBe(embed);
    expect(llm).not.toBe(embed);
  });

  it("never asks faster than the Diagnostics window: each ask is a whole sample of the machine", () => {
    // Read from the Diagnostics window's own source: its pace is not exported.
    const source = readFileSync(join(__dirname, '..', 'DevDiagnosticsContent.tsx'), 'utf8');
    const diagnostics = Number(/const POLL_MS = (\d[\d_]*);/.exec(source)?.[1]?.replace(/_/g, ''));
    expect(diagnostics).toBeGreaterThan(0);
    expect(PROCESS_POLL_MS).toBeGreaterThanOrEqual(diagnostics);
  });

  it('asks for nothing while the window is hidden', async () => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    try {
      mockMnemo.metrics.get.mockClear();
      render(<Sampled tower={emptyTower()} now={Date.now()} />);
      await new Promise(resolve => setTimeout(resolve, 30));
      expect(mockMnemo.metrics.get).not.toHaveBeenCalled();
    } finally {
      delete (document as unknown as Record<string, unknown>).hidden;
    }
  });

  it('asks once when React mounts it twice in a row, as it does in development', async () => {
    // Strict mode runs every effect, its cleanup and the effect again, at once.
    // Two requests leaving together are two reads of Chromium a millisecond
    // apart: the second one's CPU is that millisecond, and the map wrote it.
    mockMnemo.metrics.get.mockClear();
    mockMnemo.runtime.list.mockClear();
    render(<StrictMode><Sampled tower={emptyTower()} now={Date.now()} /></StrictMode>);
    await waitFor(() => expect(rowOf(22)).toBeTruthy());
    expect(mockMnemo.metrics.get).toHaveBeenCalledTimes(1);
    expect(mockMnemo.runtime.list).toHaveBeenCalledTimes(1);
  });

  it('asks for nothing while its screen shows neither the map nor this panel', async () => {
    mockMnemo.metrics.get.mockClear();
    mockMnemo.runtime.list.mockClear();
    render(<Sampled tower={emptyTower()} now={Date.now()} enabled={false} />);
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(mockMnemo.metrics.get).not.toHaveBeenCalled();
    expect(mockMnemo.runtime.list).not.toHaveBeenCalled();
  });

  it('forgets what it read when its screen stops asking: the next reading starts from « reading »', async () => {
    const { rerender } = render(<Sampled tower={emptyTower()} now={Date.now()} />);
    await waitFor(() => expect(rowOf(22)).toBeTruthy());
    rerender(<Sampled tower={emptyTower()} now={Date.now()} enabled={false} />);
    // A reading taken before the panels left is not shown as what is true now.
    expect(document.querySelector('.lt-proc')).toBeNull();
    expect(screen.getByText(translate('devLogs.proc.loading'))).toBeTruthy();
  });

  it('shows the reason when nothing could be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockMnemo.metrics.get.mockRejectedValue(new Error('main is frozen'));
    mockMnemo.runtime.list.mockRejectedValue(new Error('main is frozen'));
    render(<Sampled tower={emptyTower()} now={Date.now()} />);
    expect((await screen.findByRole('alert')).textContent).toContain('main is frozen');
  });

  it('stops sampling when it leaves the screen', async () => {
    vi.useFakeTimers();
    try {
      const { unmount } = render(<Sampled tower={emptyTower()} now={Date.now()} />);
      await vi.advanceTimersByTimeAsync(PROCESS_POLL_MS + 100);
      const calls = mockMnemo.metrics.get.mock.calls.length;
      expect(calls).toBeGreaterThanOrEqual(2);
      unmount();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(mockMnemo.metrics.get.mock.calls.length).toBe(calls);
    } finally {
      vi.useRealTimers();
    }
  });
});
