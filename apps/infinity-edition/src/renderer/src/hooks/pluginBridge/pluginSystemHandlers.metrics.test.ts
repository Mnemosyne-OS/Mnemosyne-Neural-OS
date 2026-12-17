// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * pluginSystemHandlers.metrics.test.ts — what a cartridge is told about the GPU
 * is a measurement or nothing (sweep D6).
 *
 * `npuLoad` was Math.random() in main, and this bridge put `?? 0` on top of
 * it: a cartridge received an invented percentage twice over. Now a load the
 * sampler could not read is `null` on the wire; only nvidia-smi's own
 * utilisation figure becomes a percentage string.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { handleGetSystemMetrics } from './pluginSystemHandlers';

type Fn = ReturnType<typeof vi.fn>;
const metricsGet = () => (window as unknown as { mnemo: { metrics: { get: Fn } } }).mnemo.metrics.get;

const base = { cpuLoad: 12, memUsed: 40, memUsedBytes: 2 * 1024 ** 3, memTotal: 16 };

beforeEach(() => { metricsGet().mockReset(); });

describe('handleGetSystemMetrics — the GPU load a cartridge is told', () => {
  it('forwards the measured utilisation as a percentage', async () => {
    metricsGet().mockResolvedValue({ ...base, gpuInfo: { controllers: [{ utilizationGpu: 37 }] } });
    expect((await handleGetSystemMetrics()).gpuLoad).toBe('37%');
  });

  it('says null when nobody measured it — never 0%', async () => {
    metricsGet().mockResolvedValue({ ...base });
    expect((await handleGetSystemMetrics()).gpuLoad).toBeNull();
    metricsGet().mockResolvedValue({ ...base, gpuInfo: { controllers: [{}] } });
    expect((await handleGetSystemMetrics()).gpuLoad).toBeNull();
  });

  it('keeps a REAL zero — an idle card is a measurement', async () => {
    metricsGet().mockResolvedValue({ ...base, gpuInfo: { controllers: [{ utilizationGpu: 0 }] } });
    expect((await handleGetSystemMetrics()).gpuLoad).toBe('0%');
  });
});
