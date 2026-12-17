// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevDiagnosticsContent.test.tsx — the polling loop, its cleanup, and the two
 * ACTIONABLE panels (runtime unload, disk purge).
 *
 * Rule 13 in CLAUDE.md: an interval MUST be cancelled on unmount. This is a
 * live diagnostics panel a dev may leave open for a whole session, so a leak
 * here is not theoretical — it is a `metrics:get` call firing every 4s from a
 * component tree that no longer exists.
 *
 * The destructive disk purge is a two-click gesture for anything above the
 * "safe" tier (see handlePurge in DevDiagnosticsContent.tsx): these tests pin
 * that a single click never deletes anything.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import DevDiagnosticsContent from './DevDiagnosticsContent';
import { mockMnemo } from '../../../../../test/setup';

const runtime = (overrides: Partial<Record<string, unknown>> = {}) => ({
  id: 'llm-1', kind: 'llm', detail: null, busy: false, approxBytes: null, device: null,
  ...overrides,
});

describe('DevDiagnosticsContent — polling and its cleanup', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockMnemo.metrics.get.mockResolvedValue({ cpuLoad: 10, memUsed: 20, memTotal: 16 });
    mockMnemo.docwatch.isActive.mockResolvedValue({ active: false });
    mockMnemo.runtime.list.mockResolvedValue({ success: true, data: { runtimes: [] } });
    mockMnemo.version.get.mockResolvedValue({ app: '1.0.1' });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  /**
   * One poll tick, with the async chain inside fetchRealData settled AND its
   * resulting state update flushed — wrapped in `act` because a bare
   * `advanceTimersByTimeAsync` resolves the promise chain but does not
   * guarantee React has committed the update before the next assertion.
   */
  async function tick(ms: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }

  it('samples once on mount, then again every POLL_MS', async () => {
    render(<DevDiagnosticsContent far={false} />);
    await tick(0);
    expect(mockMnemo.metrics.get).toHaveBeenCalledTimes(1);

    await tick(4000);
    expect(mockMnemo.metrics.get).toHaveBeenCalledTimes(2);

    await tick(4000);
    expect(mockMnemo.metrics.get).toHaveBeenCalledTimes(3);
  });

  it('stops polling once unmounted — the interval is actually cleared', async () => {
    const { unmount } = render(<DevDiagnosticsContent far={false} />);
    await tick(0);
    const callsBeforeUnmount = mockMnemo.metrics.get.mock.calls.length;

    unmount();

    // Advance well past several poll periods. A leaked interval would keep
    // firing fetchRealData against an unmounted tree.
    await tick(4000 * 5);
    expect(mockMnemo.metrics.get).toHaveBeenCalledTimes(callsBeforeUnmount);
  });

  it('surfaces a sampling error instead of freezing, and clears it on the next good poll', async () => {
    mockMnemo.metrics.get.mockRejectedValueOnce(new Error('ETIMEDOUT'));
    render(<DevDiagnosticsContent far={false} />);
    await tick(0);

    // Not findByText: its internal retry relies on REAL timers, which never
    // advance here — the fake clock only moves when this test moves it.
    expect(screen.getByText(/Sampling failed: ETIMEDOUT/)).toBeTruthy();

    // Next poll succeeds — the error banner must not be sticky.
    await tick(4000);
    expect(screen.queryByText(/Sampling failed/)).toBeNull();
  });
});

// These exercise a click → one awaited IPC round-trip → a re-render. Real
// timers throughout: findByText's own retry loop needs a clock that moves on
// its own, which is exactly what the fake-timer suite above cannot offer it.
describe('DevDiagnosticsContent — held runtimes (unload)', () => {
  beforeEach(() => {
    mockMnemo.metrics.get.mockResolvedValue({ cpuLoad: 10, memUsed: 20, memTotal: 16 });
    mockMnemo.docwatch.isActive.mockResolvedValue({ active: false });
    mockMnemo.version.get.mockResolvedValue({ app: '1.0.1' });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('names a refused drop as "still busy" rather than pretending it worked', async () => {
    mockMnemo.runtime.list.mockResolvedValue({ success: true, data: { runtimes: [runtime()] } });
    mockMnemo.runtime.unload.mockResolvedValue({
      success: true,
      data: { dropped: false, runtimes: [runtime()] },
    });

    render(<DevDiagnosticsContent far={false} />);

    const unloadBtn = await screen.findByText('Unload');
    fireEvent.click(unloadBtn);

    expect(await screen.findByText('Still in use, left loaded.')).toBeTruthy();
    expect(mockMnemo.runtime.unload).toHaveBeenCalledWith('llm-1');
  });

  it('reports a partial sweep by name — how many freed, how many stayed', async () => {
    mockMnemo.runtime.list.mockResolvedValue({ success: true, data: { runtimes: [runtime()] } });
    mockMnemo.runtime.unloadIdle.mockResolvedValue({
      success: true,
      data: { unloaded: [runtime({ id: 'embed-1', kind: 'embed' })], skipped: [runtime({ busy: true })], runtimes: [] },
    });

    render(<DevDiagnosticsContent far={false} />);

    fireEvent.click(await screen.findByText('Free memory'));

    expect(await screen.findByText('1 unloaded, 1 left loaded (in use).')).toBeTruthy();
  });
});

describe('DevDiagnosticsContent — reclaimable disk (two-click purge)', () => {
  beforeEach(() => {
    mockMnemo.metrics.get.mockResolvedValue({ cpuLoad: 10, memUsed: 20, memTotal: 16 });
    mockMnemo.docwatch.isActive.mockResolvedValue({ active: false });
    mockMnemo.runtime.list.mockResolvedValue({ success: true, data: { runtimes: [] } });
    mockMnemo.version.get.mockResolvedValue({ app: '1.0.1' });
    // The cached read on mount answers "never measured"; the Measure click walks.
    mockMnemo.storage.usage.mockImplementation(async (opts?: { cached?: boolean }) => (opts?.cached
      ? { success: true, data: null }
      : { success: true, data: { targets: [{ id: 'models', tier: 'redownload', bytes: 5 * 1024 ** 3 }], measuredAt: 1_000, adjustedAt: null } }));
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('never deletes on the first click for a non-safe tier — it arms a confirm instead', async () => {
    render(<DevDiagnosticsContent far={false} />);

    fireEvent.click(await screen.findByText('Measure'));

    const deleteBtn = await screen.findByText('Delete');
    fireEvent.click(deleteBtn);

    // First click only arms it — nothing has been purged yet.
    expect(mockMnemo.storage.purge).not.toHaveBeenCalled();
    expect(await screen.findByText('Confirm?')).toBeTruthy();

    mockMnemo.storage.purge.mockResolvedValue({
      success: true,
      data: { freedBytes: 5 * 1024 ** 3, targets: [], measuredAt: 1_000, adjustedAt: 2_000 },
    });
    fireEvent.click(screen.getByText('Confirm?'));

    expect(await screen.findByText(/5 GB freed\./)).toBeTruthy();
    expect(mockMnemo.storage.purge).toHaveBeenCalledWith('models');
  });

  it('clears caches straight away — the safe tier owes no confirmation', async () => {
    mockMnemo.storage.purgeSafe.mockResolvedValue({
      success: true,
      data: { purged: ['chromium'], freedBytes: 1.2 * 1024 ** 3, targets: [], measuredAt: 1_000, adjustedAt: 2_000 },
    });

    render(<DevDiagnosticsContent far={false} />);

    fireEvent.click(await screen.findByText('Measure'));
    fireEvent.click(await screen.findByText('Clear caches'));

    expect(await screen.findByText(/1.2 GB freed\./)).toBeTruthy();
    expect(mockMnemo.storage.purgeSafe).toHaveBeenCalledTimes(1);
    expect(mockMnemo.storage.purge).not.toHaveBeenCalled();
  });
  it('says it is measuring while the walk runs, with a spinner that really turns', async () => {
    let finish: (v: unknown) => void = () => {};
    mockMnemo.storage.usage.mockImplementation((opts?: { cached?: boolean }) => (opts?.cached
      ? Promise.resolve({ success: true, data: null })
      : new Promise(resolve => { finish = resolve; })));
    render(<DevDiagnosticsContent far={false} />);

    fireEvent.click(await screen.findByText('Measure'));

    const busy = await screen.findByText('Measuring…');
    expect(busy.closest('button')!.querySelector('svg')!.classList.contains('mnemo-spin')).toBe(true);
    finish({ success: true, data: { targets: [{ id: 'models', tier: 'redownload', bytes: 5 * 1024 ** 3 }], measuredAt: 1_000, adjustedAt: null } });
    expect(await screen.findByText('Measure again')).toBeTruthy();
  });

  it('shows the last measurement of the session on mount, with its total, without walking again', async () => {
    mockMnemo.storage.usage.mockImplementation(async (opts?: { cached?: boolean }) => ({
      success: true,
      data: opts?.cached
        ? { targets: [
          { id: 'models', tier: 'redownload', bytes: 5 * 1024 ** 3 },
          { id: 'trace', tier: 'safe', bytes: 1 * 1024 ** 3 },
          { id: 'zonos', tier: 'reinstall', bytes: null },
        ], measuredAt: 1_000, adjustedAt: 5_000 }
        : null,
    }));
    render(<DevDiagnosticsContent far={false} />);

    const total = await screen.findByTestId('disk-total');
    // An absent row is left out of the sum, never counted as 0 nor turning the total into "—".
    expect(total.textContent).toContain('6 GB');
    expect(total.textContent).toMatch(/deletes taken off at/);
    expect(mockMnemo.storage.usage).not.toHaveBeenCalledWith();
    expect(mockMnemo.storage.usage).toHaveBeenCalledWith({ cached: true });
  });
});

describe('DevDiagnosticsContent — who answers the agents', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockMnemo.metrics.get.mockResolvedValue({ cpuLoad: 10, memUsed: 20, memTotal: 16 });
    mockMnemo.docwatch.isActive.mockResolvedValue({ active: false });
    mockMnemo.runtime.list.mockResolvedValue({ success: true, data: { runtimes: [] } });
    mockMnemo.version.get.mockResolvedValue({ app: '1.0.1' });
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks(); });

  const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });

  it('says this app serves the port, and how many are on it', async () => {
    mockMnemo.system.agentPort.mockResolvedValue({
      success: true,
      status: { serving: true, port: 7799, since: 1, reason: null, clients: 3, apps: 2 },
    });
    render(<DevDiagnosticsContent far={false} />);
    await settle();
    const card = screen.getByTestId('diagnostics-agent-port');
    expect(card.textContent).toContain('7799');
    expect(card.textContent).toContain('3');
  });

  it('says plainly when another process holds it', async () => {
    mockMnemo.system.agentPort.mockResolvedValue({
      success: true,
      status: { serving: false, port: 7799, since: null, reason: 'held', clients: 0, apps: 0 },
    });
    render(<DevDiagnosticsContent far={false} />);
    await settle();
    const card = screen.getByTestId('diagnostics-agent-port');
    // 🚨 The panel's whole discipline: an absent field is never a zero, and a
    // port answered by someone else is never silence.
    expect(card.textContent?.toLowerCase()).toContain('daemon');
  });

  it('a status nobody could read is a dash, never "serving"', async () => {
    mockMnemo.system.agentPort.mockResolvedValue({ success: false, error: 'IPC down' });
    render(<DevDiagnosticsContent far={false} />);
    await settle();
    const card = screen.getByTestId('diagnostics-agent-port');
    expect(card.textContent).toContain('—');
    expect(card.textContent).not.toContain('7799');
  });
});

describe('DevDiagnosticsContent — the gauge skin and a load nobody measured', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.setItem('mnemo:diagnostics-meter-skin', 'gauge');
    mockMnemo.docwatch.isActive.mockResolvedValue({ active: false });
    mockMnemo.runtime.list.mockResolvedValue({ success: true, data: { runtimes: [] } });
    mockMnemo.version.get.mockResolvedValue({ app: '1.0.1' });
  });
  afterEach(() => { cleanup(); localStorage.removeItem('mnemo:diagnostics-meter-skin'); vi.useRealTimers(); vi.clearAllMocks(); });

  const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });

  it('an unmeasured CPU load has NO dial — a needle parked at 0 % under a "—" is the panel contradicting itself', async () => {
    mockMnemo.metrics.get.mockResolvedValue({ cpuLoad: null, memUsed: 20, memTotal: 16 });
    render(<DevDiagnosticsContent far={false} />);
    await settle();
    // The memory dial is measured and stays; the CPU one is absent, not zero.
    expect(screen.getAllByTestId('racing-gauge')).toHaveLength(1);
  });

  it('a measured CPU load has its dial', async () => {
    mockMnemo.metrics.get.mockResolvedValue({ cpuLoad: 10, memUsed: 20, memTotal: 16 });
    render(<DevDiagnosticsContent far={false} />);
    await settle();
    expect(screen.getAllByTestId('racing-gauge')).toHaveLength(2);
  });
});
