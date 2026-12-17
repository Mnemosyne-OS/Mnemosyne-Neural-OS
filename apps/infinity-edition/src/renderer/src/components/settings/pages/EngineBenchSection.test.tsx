// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import EngineBenchSection from './EngineBenchSection';

type Fn = ReturnType<typeof vi.fn>;
const api = () => window.mnemo.engineBench as unknown as { run: Fn; cancel: Fn; send: Fn; onProgress: Fn };

function result(over: Partial<EngineBenchResult['benches']['memory']> = {}): EngineBenchResult {
  return {
    schema: 1, runner: 'app-2.4.0-infinity',
    dataset: { id: 'mnemo-community-bench', version: '1', sha256: 'a'.repeat(64) },
    startedAt: '2026-12-04T10:00:00.000Z', finishedAt: '2026-12-04T10:01:00.000Z',
    machine: { platform: 'win32', osRelease: '10', arch: 'x64', cpu: 'Fake', cpuCores: 8, ramGb: 16, gpus: [], gpuNote: null },
    engine: { server: 'mnemosyne', model: 'multilingual-e5-base', quant: 'q8' },
    benches: {
      memory: {
        lines: 332, ingestMs: 20_000, ingestLinesPerSec: 16.6, textOnly: 0, asked: 12, hit1: 10, hit5: 12, mrr: 0.9,
        semanticUsed: 12, queryMsMedian: 41, queryMsP95: 88,
        embed: { provider: 'local-transformers', model: 'multilingual-e5-base', passagePrecision: 'q8', queryPrecision: 'q8', passageDevice: 'cpu' },
        cases: [], ...over,
      },
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  api().onProgress.mockReturnValue(() => {});
});

describe('EngineBenchSection (doc 291)', () => {
  it('runs, then shows the measured numbers, and sends main\'s copy on a click only', async () => {
    api().run.mockResolvedValue({ success: true, data: result() });
    api().send.mockResolvedValue({ success: true, data: { id: 'bench_7' } });
    render(<EngineBenchSection />);
    expect(api().send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Run the bench'));
    expect(await screen.findByText(/Found 12 of 12 in the top 5, 10 in first place/)).toBeTruthy();
    expect(screen.getByText(/16\.6 lines per second/)).toBeTruthy();
    expect(screen.getByText(/41 ms per question/)).toBeTruthy();
    expect(api().send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Send to Mnemosyne'));
    expect(await screen.findByText(/Sent\. Thank you \(id bench_7\)/)).toBeTruthy();
    // main sends its own copy: the page passes nothing.
    expect(api().send).toHaveBeenCalledWith();
  });

  it('a refusal is said in words, not as a code', async () => {
    api().run.mockResolvedValue({ success: false, error: 'EMBED_NOT_LOCAL' });
    render(<EngineBenchSection />);
    fireEvent.click(screen.getByText('Run the bench'));
    expect(await screen.findByText(/encoded by a cloud service/)).toBeTruthy();
    expect(screen.queryByText('Send to Mnemosyne')).toBeNull();
  });

  it('lines without a vector and questions served by words alone are shown, never hidden', async () => {
    api().run.mockResolvedValue({ success: true, data: result({ textOnly: 3, semanticUsed: 10 }) });
    render(<EngineBenchSection />);
    fireEvent.click(screen.getByText('Run the bench'));
    expect(await screen.findByText(/3 lines stored without a vector/)).toBeTruthy();
    expect(screen.getByText(/2 questions answered by words alone/)).toBeTruthy();
  });

  it('says « Sending… » while the send is in flight, and the button cannot be pressed twice', async () => {
    api().run.mockResolvedValue({ success: true, data: result() });
    let answer: (v: unknown) => void = () => undefined;
    api().send.mockReturnValue(new Promise((r) => { answer = r; }));
    render(<EngineBenchSection />);
    fireEvent.click(screen.getByText('Run the bench'));
    fireEvent.click(await screen.findByText('Send to Mnemosyne'));
    const busy = await screen.findByText('Sending…');
    expect((busy as HTMLButtonElement).disabled).toBe(true);
    answer({ success: false, error: 'HTTP 400' });
    expect(await screen.findByText(/HTTP 400/)).toBeTruthy();
  });

  it('copies through main\'s clipboard, and says so when it cannot', async () => {
    api().run.mockResolvedValue({ success: true, data: result() });
    const copyText = window.mnemo.dialog.copyText as unknown as Fn;
    copyText.mockResolvedValueOnce({ success: false, error: 'NO_CLIPBOARD' });
    render(<EngineBenchSection />);
    fireEvent.click(screen.getByText('Run the bench'));
    fireEvent.click(await screen.findByText('Copy'));
    expect(await screen.findByText(/could not be copied/)).toBeTruthy();
    expect(copyText).toHaveBeenCalledWith(expect.stringContaining('"hit5": 12'));
  });

  it('removes its progress listener on unmount', () => {
    const off = vi.fn();
    api().onProgress.mockReturnValue(off);
    const { unmount } = render(<EngineBenchSection />);
    unmount();
    expect(off).toHaveBeenCalled();
  });
});
