// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LocalModelBenchSection.test.tsx — the local model bench card (doc 291 §Local model):
 * names the model, runs the ticked tests, draws each case as it finishes,
 * then one tile per test.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act, within } from '@testing-library/react';
import LocalModelBenchSection from './LocalModelBenchSection';
import { consumeSettingsDeepLink } from '../../../lib/settingsDeepLink';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({
    t: (k: string, p?: Record<string, unknown>) => (p ? `${k} ${JSON.stringify(p)}` : k),
    tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {},
  }),
}));

const bench = () => window.mnemo.localModelBench as unknown as Record<string, ReturnType<typeof vi.fn>>;

const STATUS = {
  models: [
    { id: 'lfm', name: 'LFM2.5-8B-A1B-Q4_K_M.gguf', quant: 'Q4_K_M', active: true },
    { id: 'gemma', name: 'gemma-4-E2B-it-Q4_K_M.gguf', quant: 'Q4_K_M', active: false },
  ],
  modelId: 'lfm',
  model: { name: 'LFM2.5-8B-A1B-Q4_K_M.gguf', quant: 'Q4_K_M', downloaded: true }, loaded: false, busy: false, nativeTools: true,
};
const GEMMA = { ...STATUS, modelId: 'gemma', model: { name: 'gemma-4-E2B-it-Q4_K_M.gguf', quant: 'Q4_K_M', downloaded: true }, nativeTools: false };

const RESULT = {
  schema: 1, runner: 'app-2.4.0-infinity', dataset: { id: 'mnemo-community-bench', version: '1', sha256: 'a'.repeat(64) },
  startedAt: '2026-12-04T20:00:00.000Z', finishedAt: '2026-12-04T20:05:00.000Z',
  machine: { platform: 'win32', osRelease: '10', arch: 'x64', cpu: 'Fake', cpuCores: 8, ramGb: 16, gpus: [], gpuNote: null },
  engine: { server: 'mnemosyne-app', model: 'LFM2.5-8B-A1B-Q4_K_M.gguf', quant: 'Q4_K_M' },
  benches: {
    speed: { warmupMs: 900, runs: [
      ...[120, 127, 125].map((v) => ({ case: 'short', promptTokens: 30, outputTokens: 200, ttftMs: 40, genTokPerSec: v, promptTokPerSec: 700, source: 'server' as const })),
      { case: 'long', promptTokens: 900, outputTokens: 200, ttftMs: 300, genTokPerSec: 60, promptTokPerSec: 700, source: 'server' as const },
    ] },
    recall: { asked: 18, correct: 17, truncatedSuspected: true, cases: [
      ...Array.from({ length: 12 }, (_, i) => ({ id: `q${i}`, size: 'short', ok: true, ms: 900, promptTokens: 1500 })),
      ...Array.from({ length: 6 }, (_, i) => ({ id: `l${i}`, size: 'long', ok: i !== 0, ms: 4000, promptTokens: 9500 })),
    ] },
    tools: { asked: 8, correct: 8, mode: 'native' as const, cases: [] },
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  consumeSettingsDeepLink();
  bench().status!.mockImplementation(async (id?: string) => ({ success: true, data: id === 'gemma' ? GEMMA : STATUS }));
  bench().history!.mockResolvedValue({ success: true, data: [] });
});
afterEach(() => cleanup());

describe('the local model bench card', () => {
  it('names the model with its quantisation, and the three tests start ticked', async () => {
    bench().status!.mockResolvedValue({ success: true, data: { ...STATUS, models: STATUS.models.slice(0, 1) } });
    render(<LocalModelBenchSection />);
    expect(await screen.findByText('LFM2.5-8B-A1B-Q4_K_M.gguf')).toBeTruthy();
    expect(screen.getByText('Q4_K_M')).toBeTruthy();
    const tests = within(screen.getByRole('group')).getAllByRole('button');
    expect(tests.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'true', 'true']);
    expect(screen.getByText('localBench.willLoad')).toBeTruthy();
  });

  it('runs only the tests left ticked', async () => {
    bench().run!.mockResolvedValue({ success: true, data: RESULT });
    render(<LocalModelBenchSection />);
    fireEvent.click(await screen.findByRole('button', { name: /localBench\.test\.recall/ }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'localBench.run' })); });
    expect(bench().run).toHaveBeenCalledWith(['speed', 'tools'], undefined);
  });

  it('another model on disk can be picked: its status is read, and the run is on it', async () => {
    bench().run!.mockResolvedValue({ success: true, data: RESULT });
    render(<LocalModelBenchSection />);
    const select = await screen.findByRole('combobox', { name: 'localBench.modelLabel' }) as HTMLSelectElement;
    expect(select.value).toBe('lfm');
    expect([...select.options].map((o) => o.textContent)).toEqual([
      'LFM2.5-8B-A1B-Q4_K_M.gguf · localBench.active', 'gemma-4-E2B-it-Q4_K_M.gguf',
    ]);
    await act(async () => { fireEvent.change(select, { target: { value: 'gemma' } }); });
    expect(bench().status).toHaveBeenLastCalledWith('gemma');
    expect(screen.getByText('localBench.toolsPrompted')).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'localBench.run' })); });
    expect(bench().run).toHaveBeenCalledWith(['speed', 'recall', 'tools'], 'gemma');
  });

  it('the runs kept on this machine are listed with their date, the speed drawn against the fastest', async () => {
    bench().history!.mockResolvedValue({ success: true, data: [
      { at: '2026-12-04T22:00:00.000Z', model: 'gemma-4-E2B-it-Q4_K_M.gguf', quant: 'Q4_K_M', tokPerSec: 78.7, ttftMs: 96, recall: null, tools: null, sentId: 'bench_3' },
      { at: '2026-12-03T10:00:00.000Z', model: 'LFM2.5-8B-A1B-Q4_K_M.gguf', quant: 'Q4_K_M', tokPerSec: 127, ttftMs: 40, recall: { correct: 16, asked: 18 }, tools: { correct: 8, asked: 8, mode: 'native' }, sentId: null },
    ] });
    render(<LocalModelBenchSection />);
    const h = await screen.findByTestId('local-bench-history');
    expect(within(h).getByText('78.7')).toBeTruthy();
    expect(within(h).getByText('16/18')).toBeTruthy();
    expect(within(h).getAllByLabelText('localBench.history.sent')).toHaveLength(1);
    const bars = [...h.querySelectorAll<HTMLElement>('.lmb-hbar > span')].map((b) => b.style.width);
    expect(bars[1]).toBe('100%');
    expect(parseFloat(bars[0]!)).toBeCloseTo(62, 0);
  });

  it('draws each case as it finishes, with the live speed', async () => {
    let push: (p: LocalBenchProgress) => void = () => undefined;
    bench().onProgress!.mockImplementation((cb: (p: LocalBenchProgress) => void) => { push = cb; return () => {}; });
    let finish: (v: unknown) => void = () => undefined;
    bench().run!.mockReturnValue(new Promise((r) => { finish = r; }));
    render(<LocalModelBenchSection />);
    const start = await screen.findByRole('button', { name: 'localBench.run' });
    await act(async () => { fireEvent.click(start); });
    act(() => {
      push({ phase: 'speed', done: 1, total: 6, item: { id: 'short #1', ok: true, tokPerSec: 126.4, ttftMs: 40 } });
      push({ phase: 'recall', done: 1, total: 18, item: { id: 'q01', ok: false, size: 'short' } });
    });
    // Past the load phase the model is in memory, whatever the status said before the run.
    expect(screen.getByText('localBench.loaded')).toBeTruthy();
    const speed = screen.getByTestId('local-bench-lane-speed');
    expect(speed.querySelectorAll('.lmb-dot.ok')).toHaveLength(1);
    expect(within(speed).getByText(/126\.4/)).toBeTruthy();
    const recall = screen.getByTestId('local-bench-lane-recall');
    expect(recall.querySelectorAll('.lmb-dot')).toHaveLength(18);
    expect(recall.querySelectorAll('.lmb-dot.ko')).toHaveLength(1);
    expect(recall.querySelectorAll('.lmb-dot.now')).toHaveLength(1);
    await act(async () => { finish({ success: false, error: 'CANCELLED' }); });
    expect(screen.getByRole('alert').textContent).toBe('localBench.error.CANCELLED');
  });

  it('shows one tile per test, the number first, and says when the notebook did not fit', async () => {
    bench().run!.mockResolvedValue({ success: true, data: RESULT });
    render(<LocalModelBenchSection />);
    const start = await screen.findByRole('button', { name: 'localBench.run' });
    await act(async () => { fireEvent.click(start); });
    const tiles = screen.getByTestId('local-bench-scores');
    // Median of the short case only (120, 125, 127), like the public runner: the long run is left out.
    expect(within(tiles).getByText('125')).toBeTruthy();
    expect(within(tiles).getByText('17')).toBeTruthy();
    expect(within(tiles).getByText(/"short":12,"shortN":12,"long":5,"longN":6/)).toBeTruthy();
    expect(within(tiles).getByText('8')).toBeTruthy();
    expect(screen.getByText('localBench.truncated')).toBeTruthy();
  });

  it('sends main its own copy once, and says so', async () => {
    bench().run!.mockResolvedValue({ success: true, data: RESULT });
    bench().send!.mockResolvedValue({ success: true, data: { id: 'bench_9' } });
    render(<LocalModelBenchSection />);
    const start = await screen.findByRole('button', { name: 'localBench.run' });
    await act(async () => { fireEvent.click(start); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'localBench.send' })); });
    expect(bench().send).toHaveBeenCalledWith();
    expect(screen.getByText(/localBench\.sent .*bench_9/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'localBench.send' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('with no local model, the tests are off and a button leads to the model setting', async () => {
    bench().status!.mockResolvedValue({ success: true, data: { model: null, loaded: false, busy: false, nativeTools: false } });
    render(<LocalModelBenchSection />);
    expect(await screen.findByText('localBench.noModel')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'localBench.run' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'localBench.pickModel' }));
    expect(consumeSettingsDeepLink()).toEqual({ page: 'api', tab: 'model' });
  });

  it('a busy model keeps Start off and says why', async () => {
    bench().status!.mockResolvedValue({ success: true, data: { ...STATUS, busy: true } });
    render(<LocalModelBenchSection />);
    expect(await screen.findByText('localBench.busy')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'localBench.run' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('a status that fails says so in words', async () => {
    bench().status!.mockResolvedValue({ success: false, error: 'IPC_TIMEOUT' });
    render(<LocalModelBenchSection />);
    expect((await screen.findByRole('alert')).textContent).toContain('localBench.error.generic');
  });
});
