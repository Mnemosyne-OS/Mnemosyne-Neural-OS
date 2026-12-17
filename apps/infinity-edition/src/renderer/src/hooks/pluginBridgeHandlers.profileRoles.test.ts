// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * `profile.roles` (doc 177 §18): a cartridge reads the roles chosen at the
 * install, and nothing else of the profile.
 */
import { describe, it, expect, vi } from 'vitest';
import { actionRegistry } from './pluginBridgeHandlers';

const handler = actionRegistry['profile.roles']!;
const ctx = { pluginId: '@mnemosyne-plugins/mnemo-budget', payload: undefined };

describe('profile.roles', () => {
  it('rides vault:read, a permission the budget already holds', () => {
    expect(handler.permission).toBe('vault:read');
  });

  it('answers only the role ids the install offers, in the person\'s order, each once; never the rest of the profile', async () => {
    vi.mocked(window.mnemo.profile.get).mockResolvedValue({
      identity: ['engineering', 'developer', 'astronaut', 42, 'developer', 'personal'],
      vaultRootPath: 'C:\\Users\\a\\INFINITY', geminiApiKey: 'secret',
    } as never);
    const res = await handler.handler(ctx as never);
    expect(res).toEqual({ roles: ['engineering', 'developer', 'personal'] });
    expect(JSON.stringify(res)).not.toMatch(/INFINITY|secret/);
  });

  it('no profile, or no identity: an empty list, never a guess', async () => {
    vi.mocked(window.mnemo.profile.get).mockResolvedValue(null as never);
    await expect(handler.handler(ctx as never)).resolves.toEqual({ roles: [] });
    vi.mocked(window.mnemo.profile.get).mockResolvedValue({ name: 'Tony' } as never);
    await expect(handler.handler(ctx as never)).resolves.toEqual({ roles: [] });
  });
});
