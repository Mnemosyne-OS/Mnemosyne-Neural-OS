// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * usePerfMode.test.ts — the hardware auto-detect heuristic
 *
 * Only the pure decision (shouldAutoEnablePerfMode) is unit-tested: the rest of
 * the hook is DOM/localStorage/compositor behavior that jsdom can't meaningfully
 * exercise. This is the one branch-heavy bit where a wrong threshold or GPU regex
 * would silently mis-enable (or never enable) the light mode.
 */
import { describe, it, expect } from 'vitest';
import { shouldAutoEnablePerfMode } from './usePerfMode';

const GB = 1024 ** 3;
/** Build a probe whose total RAM is `gb` gigabytes, split into used/free. */
const ram = (gb: number) => ({ memUsedBytes: gb * GB * 0.5, memFreeBytes: gb * GB * 0.5 });

describe('shouldAutoEnablePerfMode', () => {
  it('returns false for missing/empty metrics', () => {
    expect(shouldAutoEnablePerfMode(null)).toBe(false);
    expect(shouldAutoEnablePerfMode(undefined)).toBe(false);
    expect(shouldAutoEnablePerfMode({})).toBe(false);
  });

  it('does NOT enable on a capable host (16 GB + dedicated GPU)', () => {
    expect(shouldAutoEnablePerfMode({
      ...ram(16),
      gpuInfo: { controllers: [{ model: 'NVIDIA GeForce RTX 4070' }] },
    })).toBe(false);
  });

  it('enables on low RAM (8 GB) even with a dedicated GPU', () => {
    expect(shouldAutoEnablePerfMode({
      ...ram(8),
      gpuInfo: { controllers: [{ model: 'NVIDIA GeForce RTX 4070' }] },
    })).toBe(true);
  });

  it('enables on an integrated-only GPU with plenty of RAM (16 GB)', () => {
    expect(shouldAutoEnablePerfMode({
      ...ram(16),
      gpuInfo: { controllers: [{ model: 'Intel Iris Xe Graphics' }] },
    })).toBe(true);
  });

  it('does NOT enable when a dedicated card sits alongside the integrated one', () => {
    // Two controllers (typical laptop: Intel iGPU + NVIDIA dGPU) → has dedicated.
    expect(shouldAutoEnablePerfMode({
      ...ram(32),
      gpuInfo: { controllers: [{ model: 'Intel UHD Graphics' }, { model: 'NVIDIA RTX 3060' }] },
    })).toBe(false);
  });

  it('recognizes AMD/Radeon as dedicated', () => {
    expect(shouldAutoEnablePerfMode({
      ...ram(16),
      gpuInfo: { controllers: [{ model: 'AMD Radeon RX 6800' }] },
    })).toBe(false);
  });

  it('does NOT enable when GPU info is absent and RAM is ample', () => {
    // No controllers → integratedOnly is false (we can't claim it's weak).
    expect(shouldAutoEnablePerfMode(ram(16))).toBe(false);
  });

  it('enables on a low-RAM machine with no GPU info', () => {
    expect(shouldAutoEnablePerfMode(ram(4))).toBe(true);
  });
});
