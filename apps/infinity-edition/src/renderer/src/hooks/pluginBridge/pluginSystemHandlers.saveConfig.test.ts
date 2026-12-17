// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * pluginSystemHandlers.saveConfig.test.ts — both outcomes of `saveGlobalConfig`
 * have the same shape.
 *
 * After B4 the door returned `true` on success and `{ success: false, error }`
 * on a refused key — an object, i.e. truthy: a cartridge checking `if (ok)`
 * read the refusal as a save, which is the exact lie B4 was written to stop.
 * The pre-B4 door returned model.saveConfig's own verdict object, so
 * `{ success, error? }` in both branches is the contract cartridges always had.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { handleSaveGlobalConfig } from './pluginSystemHandlers';

const getConfig = () => vi.mocked(window.mnemo.model.getConfig);
const saveConfig = () => vi.mocked(window.mnemo.model.saveConfig);
const ctx = { pluginId: 'p', payload: { geminiApiKey: 'AIza-test' } };

beforeEach(() => {
  getConfig().mockReset();
  getConfig().mockResolvedValue({ mode: 'local', local: {}, cloud: {} });
  saveConfig().mockReset();
});

describe('handleSaveGlobalConfig — one shape for both verdicts', () => {
  it('a save is { success: true }', async () => {
    saveConfig().mockResolvedValue({ success: true });
    await expect(handleSaveGlobalConfig(ctx)).resolves.toEqual({ success: true });
  });

  it('a refused key is { success: false, error } — and reads as false, not as a save', async () => {
    saveConfig().mockResolvedValue({ success: false, error: 'KEYSTORE_REFUSED' });
    const res = await handleSaveGlobalConfig(ctx);
    expect(res).toEqual({ success: false, error: 'KEYSTORE_REFUSED' });
  });

  it('🚨 the two branches answer the same shape, so `.success` is the test in both', async () => {
    saveConfig().mockResolvedValue({ success: true });
    const ok = await handleSaveGlobalConfig(ctx);
    saveConfig().mockResolvedValue({ success: false, error: 'DISK_WRITE_FAILED' });
    const ko = await handleSaveGlobalConfig(ctx);
    expect(typeof ok).toBe(typeof ko);
    expect(typeof ok).toBe('object');
    expect((ok as { success: boolean }).success).toBe(true);
    expect((ko as { success: boolean }).success).toBe(false);
  });
});
