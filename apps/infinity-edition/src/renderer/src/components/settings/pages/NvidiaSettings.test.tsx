// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NvidiaSettings.test.tsx — three answers about the hardware, not two.
 *
 * The banner rendered as soon as the CONFIG call answered, while the metrics
 * call was still in flight, so every machine flashed "No NVIDIA GPU detected".
 * And a metrics call that threw was swallowed by a bare `catch {}`, leaving
 * that same sentence standing for good — a verdict on a probe that never ran,
 * on the page whose whole job is to tell an NVIDIA owner they can turn CUDA on.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, act } from '@testing-library/react';
import NvidiaSettings from './NvidiaSettings';

const metricsGet = vi.mocked(window.mnemo.metrics.get);
const getConfig = vi.mocked(window.mnemo.model.getConfig);

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const withControllers = (controllers: unknown[]) =>
  ({ cpuLoad: 0, memUsed: 0, memTotal: 0, gpuInfo: { controllers } }) as never;

describe('NvidiaSettings — what the detection banner is allowed to claim', () => {
  it('names the card when one was actually read', async () => {
    getConfig.mockResolvedValue({ local: { gpuBackend: 'auto' } } as never);
    metricsGet.mockResolvedValue(withControllers([{ model: 'NVIDIA GeForce RTX 4050', vramTotal: 6144 }]));
    render(<NvidiaSettings />);

    await waitFor(() =>
      expect(screen.getByTestId('nvidia-detection')).toHaveTextContent('NVIDIA GeForce RTX 4050'));
    expect(screen.getByTestId('nvidia-detection')).toHaveTextContent('6144 MB VRAM');
  });

  it('says there is none only when the list was read and held no card it knows', async () => {
    getConfig.mockResolvedValue({ local: { gpuBackend: 'auto' } } as never);
    metricsGet.mockResolvedValue(withControllers([{ model: 'Microsoft Basic Display Adapter' }]));
    render(<NvidiaSettings />);

    await waitFor(() =>
      expect(screen.getByTestId('nvidia-detection')).toHaveTextContent(/No NVIDIA, AMD or Intel graphics card recognised/i));
  });

  it('does NOT claim there is none when the list could not be read', async () => {
    getConfig.mockResolvedValue({ local: { gpuBackend: 'auto' } } as never);
    metricsGet.mockRejectedValue(new Error('systeminformation blew up'));
    render(<NvidiaSettings />);

    await waitFor(() =>
      expect(screen.getByTestId('nvidia-detection')).toHaveTextContent(/could not read the list/i));
    // The accusation is the thing being tested: an unreadable list and an
    // absent card send the reader to two different next steps.
    expect(screen.getByTestId('nvidia-detection')).not.toHaveTextContent(/No NVIDIA GPU detected/i);
  });

  it('treats an EMPTY controller list as unread too', async () => {
    getConfig.mockResolvedValue({ local: { gpuBackend: 'auto' } } as never);
    metricsGet.mockResolvedValue(withControllers([]));
    render(<NvidiaSettings />);

    await waitFor(() =>
      expect(screen.getByTestId('nvidia-detection')).toHaveTextContent(/could not read the list/i));
  });

  it('says it is still looking while the probe is in flight', async () => {
    getConfig.mockResolvedValue({ local: { gpuBackend: 'auto' } } as never);
    // Never settles: this is the window the old banner filled with a verdict.
    metricsGet.mockImplementation(() => new Promise(() => {}) as never);
    render(<NvidiaSettings />);

    await waitFor(() =>
      expect(screen.getByTestId('nvidia-detection')).toHaveTextContent(/Looking for a graphics card/i));
    expect(screen.getByTestId('nvidia-detection')).not.toHaveTextContent(/recognised/i);
  });

  it('stops looking after the IPC ceiling when neither call ever answers (rule 9)', async () => {
    vi.useFakeTimers();
    try {
      getConfig.mockImplementation(() => new Promise(() => {}) as never);
      metricsGet.mockImplementation(() => new Promise(() => {}) as never);
      render(<NvidiaSettings />);
      // Nothing renders until the config call settles: without its ceiling the tab stays blank.
      expect(screen.queryByTestId('nvidia-detection')).toBeNull();

      // One ceiling for getConfig, then one for metrics.get: they run in turn.
      await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
      await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });

      expect(screen.getByTestId('nvidia-detection')).toHaveTextContent(/could not read the list/i);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('NvidiaSettings — AMD and Intel cards (2026-10-23)', () => {
  it('🚨 under an AMD card, the NVIDIA-only memory card is left out; with an NVIDIA card it stays', async () => {
    getConfig.mockResolvedValue({ local: { gpuBackend: 'auto' } } as never);
    metricsGet.mockResolvedValue(withControllers([{ model: 'AMD Radeon RX 7800 XT', vramTotal: 16384 }]));
    render(<NvidiaSettings />);
    await waitFor(() => expect(screen.getByTestId('nvidia-detection')).toHaveTextContent('AMD Radeon'));
    expect(screen.queryByText('Memory on the graphics card')).toBeNull();
    cleanup();

    metricsGet.mockResolvedValue(withControllers([{ model: 'NVIDIA GeForce RTX 4050', vramTotal: 6144 }]));
    render(<NvidiaSettings />);
    await waitFor(() => expect(screen.getByTestId('nvidia-detection')).toHaveTextContent('RTX 4050'));
    expect(screen.getByText('Memory on the graphics card')).toBeTruthy();
  });

  it('names an AMD card, speaks of Vulkan, and leaves out the CUDA reasons', async () => {
    getConfig.mockResolvedValue({ local: { gpuBackend: 'auto' } } as never);
    metricsGet.mockResolvedValue(withControllers([{ model: 'AMD Radeon RX 7800 XT', vramTotal: 16384 }]));
    render(<NvidiaSettings />);

    await waitFor(() =>
      expect(screen.getByTestId('nvidia-detection')).toHaveTextContent('Graphics card detected: AMD Radeon RX 7800 XT · 16384 MB VRAM'));
    expect(screen.getByText('Use the graphics card')).toBeInTheDocument();
    expect(screen.queryByText('Enable CUDA acceleration')).toBeNull();
    expect(screen.queryByText('With CUDA')).toBeNull();
  });

  it('keeps the CUDA switch on a machine with an NVIDIA card and an Intel iGPU', async () => {
    getConfig.mockResolvedValue({ local: { gpuBackend: 'auto' } } as never);
    metricsGet.mockResolvedValue(withControllers([{ model: 'Intel(R) Arc(TM) Graphics' }, { model: 'NVIDIA GeForce RTX 4050' }]));
    render(<NvidiaSettings />);

    await waitFor(() =>
      expect(screen.getByTestId('nvidia-detection')).toHaveTextContent('NVIDIA GeForce RTX 4050'));
    expect(screen.getByText('Enable CUDA acceleration')).toBeInTheDocument();
  });
});

describe('NvidiaSettings — the backend the local model loaded on', () => {
  const status = vi.mocked(window.mnemo.model.getStatus);

  it('says the backend and the layers the worker reported', async () => {
    getConfig.mockResolvedValue({ local: { gpuBackend: 'auto' } } as never);
    metricsGet.mockResolvedValue(withControllers([{ model: 'AMD Radeon RX 6600' }]));
    status.mockResolvedValueOnce({ localLoad: { backend: 'vulkan', gpuLayers: 20, totalLayers: 27 } } as never);
    render(<NvidiaSettings />);

    await waitFor(() =>
      expect(screen.getByTestId('gpu-load')).toHaveTextContent('Local model loaded on Vulkan, 20/27 layers on the card.'));
    expect(screen.getByTestId('gpu-load')).toHaveTextContent(/Part of the model runs on the CPU/);
  });

  it('says no model is loaded, without naming a backend', async () => {
    getConfig.mockResolvedValue({ local: { gpuBackend: 'auto' } } as never);
    metricsGet.mockResolvedValue(withControllers([{ model: 'AMD Radeon RX 6600' }]));
    status.mockResolvedValueOnce({ localLoad: null } as never);
    render(<NvidiaSettings />);

    await waitFor(() =>
      expect(screen.getByTestId('gpu-load')).toHaveTextContent('No local model loaded. The backend is chosen at the first load.'));
    expect(screen.getByTestId('gpu-load')).not.toHaveTextContent(/Vulkan|CUDA/);
  });

  it('says the state is unreadable when the status call fails', async () => {
    getConfig.mockResolvedValue({ local: { gpuBackend: 'auto' } } as never);
    metricsGet.mockResolvedValue(withControllers([{ model: 'AMD Radeon RX 6600' }]));
    status.mockRejectedValueOnce(new Error('main gone'));
    render(<NvidiaSettings />);

    await waitFor(() =>
      expect(screen.getByTestId('gpu-load')).toHaveTextContent('Could not read the state of the local model.'));
  });
});
