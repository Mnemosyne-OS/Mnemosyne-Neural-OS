// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * pluginCartridgeActions.status.test.ts — `mnemosyne.status` reports the SAME
 * shape whether the read succeeded or failed.
 *
 * The catch branch used to return `{ vaultReady: false, state: 'offline',
 * chronicleCount: 0 }` — silently, and missing `vaults`/`model`, both present
 * on the success path. A cartridge that reads `.vaults.length` or `.model`
 * after seeing `state: 'offline'` would crash on the field the happy path
 * always provides, and the failure itself never reached a log.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cartridgeActions } from './pluginCartridgeActions';

const memoryStats = () => vi.mocked(window.mnemo.vault.memoryStats);
const getStatus = () => vi.mocked(window.mnemo.model.getStatus);
const ctx = { pluginId: 'p', payload: undefined };

beforeEach(() => {
  memoryStats().mockReset();
  getStatus().mockReset();
});

describe('mnemosyne.status — offline shape matches the online shape', () => {
  it('reports vaults/model/chronicleCount as empty/null on a rejected read, not absent', async () => {
    memoryStats().mockRejectedValue(new Error('db closed'));
    getStatus().mockResolvedValue({ installedModels: [] });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const handler = cartridgeActions['mnemosyne.status']!.handler;
    const result = (await handler(ctx)) as Record<string, unknown>;

    expect(result.state).toBe('offline');
    expect(result.vaultReady).toBe(false);
    expect(result.vaults).toEqual([]);
    expect(result.model).toBeNull();
    expect(result.chronicleCount).toBe(0);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('keeps the online shape unchanged', async () => {
    memoryStats().mockResolvedValue({
      success: true,
      stats: [{ vaultId: 'V', displayName: 'V', chronicleCount: 3, state: 'ready', estimatedBytes: 0 }],
    });
    getStatus().mockResolvedValue({ installedModels: ['x'] });

    const handler = cartridgeActions['mnemosyne.status']!.handler;
    const result = (await handler(ctx)) as Record<string, unknown>;

    expect(result.state).toBe('online');
    expect(result.chronicleCount).toBe(3);
    expect(result.model).toEqual({ installedModels: ['x'] });
  });
});
