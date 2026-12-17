// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The Intel NPU card in Settings › Intelligence (doc 294 §6): the switch stays shut
 * until the engine is prepared, each step starts its job, a refused OpenVINO
 * and a fallback are said, and the card is absent off Windows.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import NpuEngineSection from './NpuEngineSection';

// The house loading ritual is ChatModelPill's own (tested there): here, only that it opens on LFM3.
vi.mock('../../../widgets/chat/ChatModelPill', () => ({
  LocalLoadModal: ({ option }: { option: { id: string } }) => <div data-testid="load-modal">{option.id}</div>,
}));

type Fn = ReturnType<typeof vi.fn>;
const api = () => window.mnemo.npu as unknown as { status: Fn; setEnabled: Fn; start: Fn; cancel: Fn; onProgress: Fn };
const base: NpuStatus = {
  platformOk: true, enabled: false, pin: '2026.5.1', installed: false, pkgVersion: null, versionOk: null, devices: null,
  model: { repo: 'OpenVINO/LFM3-1.7B-int8-ov', present: false, bytes: 1_762_524_985, dir: '' },
  prepared: null, inUse: null, last: null, activeModel: 'lfm3-1.7b-q4', activeHasTwin: true, job: null, devOverride: false,
};
const view = (over: Partial<NpuStatus>) => ({ success: true, data: { ...base, ...over } });

describe('NpuEngineSection', () => {
  beforeEach(() => {
    for (const k of ['status', 'setEnabled', 'start', 'cancel'] as const) api()[k].mockReset();
    api().onProgress.mockReset();
    api().onProgress.mockImplementation(() => () => {});
    api().start.mockResolvedValue(view({}));
    api().setEnabled.mockResolvedValue(view({ enabled: true }));
  });

  it('nothing installed: the switch is shut and the first step starts the install', async () => {
    api().status.mockResolvedValue(view({}));
    render(<NpuEngineSection />);
    const toggle = await screen.findByRole('switch', { name: /run the local model on the npu/i });
    expect(toggle).toBeDisabled();
    expect(document.body.textContent).toMatch(/OpenVINO engine 2026\.5\.1/);
    fireEvent.click(screen.getByRole('button', { name: /^install$/i }));
    await waitFor(() => expect(api().start).toHaveBeenCalledWith('install'));
  });

  it('says an installed rc is not accepted', async () => {
    api().status.mockResolvedValue(view({ installed: true, pkgVersion: '2026.5.1rc1', versionOk: false }));
    render(<NpuEngineSection />);
    expect(await screen.findByText(/OpenVINO 2026\.5\.1rc1 is not accepted\. Waiting for 2026\.5\.1\./)).toBeTruthy();
  });

  it('prepared: the switch turns the engine on', async () => {
    api().status.mockResolvedValue(view({ installed: true, model: { ...base.model, present: true }, prepared: { at: 'x', deviceName: 'AI Boost', loadMs: 197_000, sameAsCpu: true } }));
    render(<NpuEngineSection />);
    await screen.findByText(/agrees with the cpu/i);
    fireEvent.click(screen.getByLabelText(/run the local model on the npu/i));
    await waitFor(() => expect(api().setEnabled).toHaveBeenCalledWith(true));
  });

  it('on and in use: names the NPU; on and not used: says why', async () => {
    api().status.mockResolvedValue(view({ enabled: true, inUse: { deviceName: 'Intel(R) AI Boost', pkgVersion: '2026.5.1', loadMs: 17_400, cacheHit: true, unverified: false } }));
    const { unmount } = render(<NpuEngineSection />);
    expect(await screen.findByText(/in use on Intel\(R\) AI Boost · loaded in 17\.4 s/i)).toBeTruthy();
    unmount();
    api().status.mockResolvedValue(view({ enabled: true, last: { entryId: 'lfm3-1.7b-q4', used: false, reason: 'failed', detail: '[ERR_NPU_NO_NPU]', at: 'x' } }));
    render(<NpuEngineSection />);
    expect(await screen.findByText(/not in use: the npu failed/i)).toBeTruthy();
  });

  it('shows a running job and its end; a failure is said', async () => {
    let push!: (p: NpuProgressEvent) => void;
    api().onProgress.mockImplementation((cb: (p: NpuProgressEvent) => void) => { push = cb; return () => {}; });
    api().status.mockResolvedValue(view({}));
    render(<NpuEngineSection />);
    await screen.findByRole('button', { name: /^download$/i });
    act(() => push({ job: 'download', pct: 42, stage: 'download' }));
    expect((await screen.findAllByText(/42 %/)).length).toBeGreaterThan(0);
    expect(screen.getByTestId('npu-job-progress').textContent).toMatch(/42 %/);
    act(() => push({ job: 'download', pct: 0, stage: 'failed', done: true, error: 'NPU_MODEL_SIZE: bad' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(/NPU_MODEL_SIZE/);
  });

  it('an unreadable status is said, with a retry', async () => {
    api().status.mockResolvedValue({ success: false, error: 'boom' });
    render(<NpuEngineSection />);
    expect(await screen.findByText(/the npu engine did not answer/i)).toBeTruthy();
    api().status.mockResolvedValue(view({}));
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    await screen.findByRole('button', { name: /^install$/i });
  });

  it('one button runs the missing steps in order, then turns the engine on', async () => {
    let push!: (p: NpuProgressEvent) => void;
    api().onProgress.mockImplementation((cb: (p: NpuProgressEvent) => void) => { push = cb; return () => {}; });
    const present = { ...base.model, present: true };
    const prepared = { at: 'x', deviceName: 'AI Boost', loadMs: 139_000, sameAsCpu: true };
    api().status.mockResolvedValue(view({}));
    render(<NpuEngineSection />);
    fireEvent.click(await screen.findByRole('button', { name: /set up the npu/i }));
    await waitFor(() => expect(api().start).toHaveBeenLastCalledWith('install'));
    api().status.mockResolvedValue(view({ installed: true, versionOk: true }));
    act(() => push({ job: 'install', pct: 100, stage: 'done', done: true }));
    await waitFor(() => expect(api().start).toHaveBeenLastCalledWith('download'));
    api().status.mockResolvedValue(view({ installed: true, versionOk: true, model: present }));
    act(() => push({ job: 'download', pct: 100, stage: 'done', done: true }));
    await waitFor(() => expect(api().start).toHaveBeenLastCalledWith('prepare'));
    api().status.mockResolvedValue(view({ installed: true, versionOk: true, model: present, prepared }));
    act(() => push({ job: 'prepare', pct: 100, stage: 'done', done: true }));
    await waitFor(() => expect(api().setEnabled).toHaveBeenCalledWith(true));
    expect(api().start).toHaveBeenCalledTimes(3);
  });

  it('a failed step stops the chain: the next one is not started', async () => {
    let push!: (p: NpuProgressEvent) => void;
    api().onProgress.mockImplementation((cb: (p: NpuProgressEvent) => void) => { push = cb; return () => {}; });
    api().status.mockResolvedValue(view({}));
    render(<NpuEngineSection />);
    fireEvent.click(await screen.findByRole('button', { name: /set up the npu/i }));
    await waitFor(() => expect(api().start).toHaveBeenCalledWith('install'));
    api().status.mockResolvedValue(view({ installed: true, versionOk: true }));
    act(() => push({ job: 'install', pct: 0, stage: 'failed', done: true, error: 'NPU_PIP: offline' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    await new Promise((r) => setTimeout(r, 20));
    expect(api().start).toHaveBeenCalledTimes(1);
    expect(api().setEnabled).not.toHaveBeenCalled();
  });

  it('an active model with no NPU version: one button downloads LFM3 when missing, then opens its loading', async () => {
    const model = window.mnemo.model as unknown as { isReady: Fn; download: Fn };
    model.isReady = vi.fn().mockResolvedValue(false);
    model.download = vi.fn().mockResolvedValue({ success: true });
    api().status.mockResolvedValue(view({ activeModel: 'qwen35-2b', activeHasTwin: false }));
    render(<NpuEngineSection />);
    fireEvent.click(await screen.findByRole('button', { name: /use lfm3 1\.7b for the orb/i }));
    await waitFor(() => expect(model.download).toHaveBeenCalledWith('lfm3-1.7b-q4'));
    expect((await screen.findByTestId('load-modal')).textContent).toBe('lfm3-1.7b-q4');
  });

  it('a download is followed like every model download: bytes out of the total, speed, time left', async () => {
    let push!: (p: NpuProgressEvent) => void;
    api().onProgress.mockImplementation((cb: (p: NpuProgressEvent) => void) => { push = cb; return () => {}; });
    api().status.mockResolvedValue(view({ installed: true, versionOk: true }));
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    try {
      render(<NpuEngineSection />);
      await screen.findByRole('button', { name: /^download$/i });
      const total = 2_000_000_000;
      act(() => push({ job: 'download', pct: 10, stage: 'download', received: 200_000_000, total }));
      const line = await screen.findByTestId('npu-job-progress');
      expect(line.textContent).toMatch(/GB · 10\.0 %/);
      // One sample measures no speed: a dash, never a zero.
      expect(line.textContent).toMatch(/— · —/);
      now.mockReturnValue(1_010_000);
      act(() => push({ job: 'download', pct: 15, stage: 'download', received: 300_000_000, total }));
      // 100 MB in 10 s = 10 MB/s; 1.7 GB left at that speed = about 3 min.
      expect(screen.getByTestId('npu-job-progress').textContent).toMatch(/10\.0 MB\/s · 3 min/);
    } finally {
      now.mockRestore();
    }
  });

  it('is absent off Windows', async () => {
    api().status.mockResolvedValue(view({ platformOk: false }));
    const { container } = render(<NpuEngineSection />);
    await waitFor(() => expect(api().status).toHaveBeenCalled());
    await waitFor(() => expect(container.textContent).toBe(''));
  });
});
