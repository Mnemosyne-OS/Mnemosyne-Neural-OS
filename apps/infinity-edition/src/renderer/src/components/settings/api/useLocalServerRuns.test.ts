// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useLocalServerRuns — the screen's copy of main's engine decision, fed by the
 * real IPC answer for the card (`model:getGpu`) and the platform the preload
 * exposes (doc 76 §11.7).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readLocalServerRuns, resetLocalServerRunsCache } from './useLocalServerRuns';

function machine(platform: string, gpu: unknown): ReturnType<typeof vi.fn> {
  const mnemo = window.mnemo as unknown as {
    window: { platform: string };
    model: { getGpu: () => Promise<unknown>; getConfig: ReturnType<typeof vi.fn> };
  };
  mnemo.window.platform = platform;
  mnemo.model.getGpu = vi.fn().mockResolvedValue(gpu);
  return mnemo.model.getConfig;
}

beforeEach(() => { resetLocalServerRunsCache(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });

describe('readLocalServerRuns', () => {
  it('Windows with an NVIDIA card: the server runs', async () => {
    machine('win32', { available: true, backend: 'cuda' });
    expect(await readLocalServerRuns()).toBe(true);
  });

  it('a Mac, or a Windows card that is not NVIDIA: it does not', async () => {
    machine('darwin', { available: true, backend: 'metal' });
    expect(await readLocalServerRuns()).toBe(false);
    resetLocalServerRunsCache();
    machine('win32', { available: true, backend: 'vulkan' });
    expect(await readLocalServerRuns()).toBe(false);
    resetLocalServerRunsCache();
    machine('linux', { available: true, backend: 'cuda' });
    expect(await readLocalServerRuns()).toBe(false);
  });

  it('a card nobody could read counts as no server, and is asked again next time', async () => {
    machine('win32', null);
    expect(await readLocalServerRuns()).toBe(false);
    machine('win32', { available: true, backend: 'cuda' });
    expect(await readLocalServerRuns()).toBe(true);
  });

  it('never reads the saved config: the pages that show it own that answer', async () => {
    const getConfig = machine('win32', { available: true, backend: 'cuda' });
    getConfig.mockClear();
    await readLocalServerRuns();
    expect(getConfig).not.toHaveBeenCalled();
  });
});
