// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import EmbedSpaceSection from './EmbedSpaceSection';

type Status = EmbedSpaceStatus;

const idle: Status['progress'] = {
  running: false, target: 'q8', total: 0, done: 0, failed: 0, vaultsDone: 0, vaultsTotal: 0,
  current: null, startedAt: null, rate: null, outcome: null,
};

function status(over: Partial<Status> = {}): Status {
  return {
    gpu: { name: 'NVIDIA GeForce RTX 4050 Laptop GPU', vramMb: 6141 },
    install: { at: '2026-10-16T02:00:00Z', cudaSource: 'theia-torch', cudaPins: 'cu124', scriptVersion: 2 },
    files: { card: true, cpuFp32: true, q8: true },
    downloadBytes: 0,
    state: { target: 'q8', phase: 'idle', legacySpace: 'multilingual-e5-base:q8' },
    refusal: { fp32: null, q8: null },
    counts: { fp32: 28_328, q8: 0 },
    progress: idle,
    installing: false,
    card: { warm: false, lastError: null },
    ...over,
  };
}

type Fn = ReturnType<typeof vi.fn>;
const api = () => window.mnemo.embedSpace as unknown as {
  status: Fn; install: Fn; cancelInstall: Fn; bench: Fn; migrate: Fn; stop: Fn; onProgress: Fn; onInstallProgress: Fn;
};

beforeEach(() => {
  vi.clearAllMocks();
  api().onProgress.mockReturnValue(() => {});
  api().onInstallProgress.mockReturnValue(() => {});
});

describe('EmbedSpaceSection', () => {
  it('says it is reading, then why it cannot run on a machine without a card', async () => {
    api().status.mockResolvedValueOnce({ success: true, data: status({ gpu: null, install: null, refusal: { fp32: 'NO_GPU', q8: null } }) });
    render(<EmbedSpaceSection />);
    expect(screen.getByText(/Reading the state of the card/)).toBeTruthy();
    expect(await screen.findByTestId('embed-space-refusal')).toBeTruthy();
    expect(screen.queryByTestId('embed-space-go')).toBeNull();
    expect(screen.queryByTestId('embed-space-install')).toBeNull();
  });

  it('says the read failed instead of drawing a state nobody read', async () => {
    api().status.mockResolvedValueOnce({ success: false, error: 'boom' });
    render(<EmbedSpaceSection />);
    expect(await screen.findByText(/could not be read: boom/)).toBeTruthy();
  });

  it('offers the install, with what it downloads, when the engine or the files are missing', async () => {
    api().status.mockResolvedValueOnce({ success: true, data: status({ install: null, downloadBytes: 1_665_293_108, refusal: { fp32: 'ENGINE_NOT_INSTALLED', q8: null } }) });
    render(<EmbedSpaceSection />);
    fireEvent.click(await screen.findByTestId('embed-space-install'));
    await waitFor(() => expect(api().install).toHaveBeenCalled());
  });

  it('🚨 counts before it asks, and only a measurement gives a duration', async () => {
    api().status.mockResolvedValue({ success: true, data: status() });
    render(<EmbedSpaceSection />);
    expect(await screen.findByTestId('embed-space-count')).toBeTruthy();
    // No estimate before the card was measured on this machine.
    expect(screen.queryByTestId('embed-space-estimate')).toBeNull();
    fireEvent.click(screen.getByTestId('embed-space-bench'));
    expect(await screen.findByTestId('embed-space-estimate')).toBeTruthy();
    fireEvent.click(screen.getByTestId('embed-space-go'));
    await waitFor(() => expect(api().migrate).toHaveBeenCalledWith('fp32'));
  });

  it('🚨 the go button waits for the count: never a pass launched on a number nobody read', async () => {
    api().status.mockResolvedValue({ success: true, data: status({ counts: null }) });
    render(<EmbedSpaceSection />);
    const go = await screen.findByTestId('embed-space-go') as HTMLButtonElement;
    expect(go.disabled).toBe(true);
  });

  it('a boot catch-up on a machine already on the card is drawn as a running pass', async () => {
    const running = { ...idle, running: true, target: 'fp32' as const, total: 2, done: 0, startedAt: new Date().toISOString(), current: 'NOTES' };
    api().status.mockResolvedValue({ success: true, data: status({ state: { target: 'fp32', phase: 'done' }, progress: running }) });
    render(<EmbedSpaceSection />);
    expect((await screen.findByTestId('embed-space-running')).textContent).toContain('0 / 2');
    expect(screen.queryByTestId('embed-space-back')).toBeNull();
  });

  it('a slow card probe is said as such, not as no card', async () => {
    api().status.mockResolvedValueOnce({ success: true, data: status({ gpu: null, refusal: { fp32: 'GPU_PROBE_SLOW', q8: null } }) });
    render(<EmbedSpaceSection />);
    expect((await screen.findByTestId('embed-space-refusal')).textContent).toMatch(/did not answer in time/);
  });

  it('a known failure code is said in words', async () => {
    api().status.mockResolvedValue({ success: true, data: status() });
    api().migrate.mockResolvedValueOnce({ success: false, error: 'ALREADY_RUNNING' });
    render(<EmbedSpaceSection />);
    fireEvent.click(await screen.findByTestId('embed-space-go'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/already running/);
  });

  it('🚨 an install the card cannot run (Blackwell under old CUDA libraries) is said in words, not as a code', async () => {
    api().status.mockResolvedValue({ success: true, data: status({ install: null, refusal: { fp32: 'ENGINE_NOT_INSTALLED', q8: null } }) });
    api().install.mockResolvedValueOnce({ success: false, error: 'ARCH_UNSUPPORTED' });
    render(<EmbedSpaceSection />);
    fireEvent.click(await screen.findByTestId('embed-space-install'));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/CUDA libraries do not run on this card/);
    expect(alert.textContent).not.toMatch(/ARCH_UNSUPPORTED/);
  });

  it('shows k / n and Stop while a pass runs, and no rate before there is one', async () => {
    const running = { ...idle, running: true, target: 'fp32' as const, total: 100, done: 10, startedAt: new Date().toISOString(), current: 'NOTES' };
    api().status.mockResolvedValue({ success: true, data: status({ state: { target: 'fp32', phase: 'migrating' }, progress: running }) });
    render(<EmbedSpaceSection />);
    const box = await screen.findByTestId('embed-space-running');
    expect(box.textContent).toContain('10 / 100 recomputed');
    expect(box.textContent).not.toContain('per second');
    fireEvent.click(screen.getByTestId('embed-space-stop'));
    await waitFor(() => expect(api().stop).toHaveBeenCalled());
  });

  it('a pass that stopped says why and offers to resume', async () => {
    api().status.mockResolvedValue({
      success: true,
      data: status({ state: { target: 'fp32', phase: 'migrating' }, progress: { ...idle, target: 'fp32', outcome: { phase: 'stopped', reason: 'EMBEDDER_FAILING' } } }),
    });
    render(<EmbedSpaceSection />);
    expect(await screen.findByTestId('embed-space-paused')).toBeTruthy();
    fireEvent.click(screen.getByTestId('embed-space-resume'));
    await waitFor(() => expect(api().migrate).toHaveBeenCalledWith('fp32'));
  });

  it('once on the card, the way back is offered and named as a second pass', async () => {
    api().status.mockResolvedValue({
      success: true,
      data: status({ state: { target: 'fp32', phase: 'done', finishedAt: '2026-10-16T03:00:00Z' }, counts: { fp32: 0, q8: 28_328 } }),
    });
    render(<EmbedSpaceSection />);
    fireEvent.click(await screen.findByTestId('embed-space-back'));
    await waitFor(() => expect(api().migrate).toHaveBeenCalledWith('q8'));
  });

  it('follows the pushed progress, and re-reads the state when a pass ends', async () => {
    let push: ((p: EmbedSpaceMigrationProgress) => void) | null = null;
    api().onProgress.mockImplementation((cb: (p: EmbedSpaceMigrationProgress) => void) => { push = cb; return () => {}; });
    api().status.mockResolvedValue({ success: true, data: status() });
    render(<EmbedSpaceSection />);
    await screen.findByTestId('embed-space-count');
    const calls = api().status.mock.calls.length;
    await act(async () => { push!({ ...idle, running: false, outcome: { phase: 'done' } }); });
    await waitFor(() => expect(api().status.mock.calls.length).toBeGreaterThan(calls));
  });

  it('🚨 says the download in decimal GB: 1.67 for the two model files, not 1.55', async () => {
    api().status.mockResolvedValueOnce({ success: true, data: status({ install: null, downloadBytes: 1_665_293_108, refusal: { fp32: 'ENGINE_NOT_INSTALLED', q8: null } }) });
    render(<EmbedSpaceSection />);
    await screen.findByTestId('embed-space-install');
    expect(screen.getByText(/1\.67 GB/)).toBeTruthy();
    expect(screen.queryByText(/1\.55/)).toBeNull();
  });

  describe('on Settings › Vaults (hideWithoutCard, doc 160 §10.4)', () => {
    it('🚨 draws nothing at all on a machine where nvidia-smi names no card', async () => {
      api().status.mockResolvedValueOnce({ success: true, data: status({ gpu: null, install: null, refusal: { fp32: 'NO_GPU', q8: null } }) });
      const { container } = render(<EmbedSpaceSection hideWithoutCard />);
      await waitFor(() => expect(api().status).toHaveBeenCalled());
      await act(async () => { await Promise.resolve(); });
      expect(container.innerHTML).toBe('');
    });

    it('with a card: its own titled frame, and the switch inside', async () => {
      api().status.mockResolvedValueOnce({ success: true, data: status() });
      render(<EmbedSpaceSection hideWithoutCard />);
      expect(await screen.findByText('Memory on the graphics card')).toBeTruthy();
      expect(await screen.findByTestId('embed-space-go')).toBeTruthy();
    });

    it('an unreadable status hides the card and says it in the log', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      api().status.mockResolvedValueOnce({ success: false, error: 'boom' });
      const { container } = render(<EmbedSpaceSection hideWithoutCard />);
      await waitFor(() => expect(warn).toHaveBeenCalled());
      expect(container.innerHTML).toBe('');
    });
  });
});
