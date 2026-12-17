// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * pluginCartridgeActions.appId.test.ts — the three vault doors of the bridge
 * pass the TRUSTED caller id to main (doc 58 R2, verification pass 05/10, F1).
 * Main refuses another app's sandbox only if it knows who is asking; the
 * payload cannot choose that id.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cartridgeActions } from './pluginCartridgeActions';

beforeEach(() => {
  vi.mocked(window.mnemo.social.ingest).mockClear();
  vi.mocked(window.mnemo.social.query).mockClear();
});

describe('vault doors carry the caller id, never the payload\'s', () => {
  const payload = { vault: 'APP-OTHER', content: 'x', appId: 'forged' };

  it.each(['social.ingest', 'mnemosyne.ingest'])('%s', async (action) => {
    await cartridgeActions[action]!.handler({ pluginId: 'mnemo-crm', payload });
    expect(vi.mocked(window.mnemo.social.ingest).mock.calls[0]![0]).toMatchObject({ appId: 'mnemo-crm' });
  });

  it('social.query', async () => {
    await cartridgeActions['social.query']!.handler({ pluginId: 'mnemo-crm', payload });
    expect(vi.mocked(window.mnemo.social.query).mock.calls[0]![0]).toMatchObject({ appId: 'mnemo-crm' });
  });
});

// Doc 135 §6.6.4: a cartridge names the PACK, never whose pack it is (M179).
describe('vault.pack.ensure carries the caller id, never the payload one', () => {
  it('passes the trusted pluginId to main', async () => {
    vi.mocked(window.mnemo.knowledge.ensurePack).mockClear();
    await cartridgeActions['vault.pack.ensure']!.handler({ pluginId: 'mnemo-law', payload: { pack: 'co', appId: 'forged' } });
    expect(vi.mocked(window.mnemo.knowledge.ensurePack).mock.calls[0]![0]).toMatchObject({ appId: 'mnemo-law', pack: 'co' });
  });
});

// Doc 288 §10: the :7799 memory methods, through the bridge. The id is the
// loaded plugin's, the permission is the bridge's, the method is fixed by the action.
describe('memory.* run one :7799 method in main, for the caller', () => {
  it.each([
    ['memory.vaults', 'sdk.vaults.list', 'vault:read'],
    ['memory.ask', 'sdk.ask', 'vault:read'],
    ['memory.spineAssignments', 'sdk.spine.assignments', 'vault:read'],
    ['memory.dreamBridges', 'sdk.dream.bridges', 'vault:read'],
    ['memory.ingest', 'sdk.ingest', 'vault:write'],
  ])('%s → %s behind %s', async (action, method, permission) => {
    const call = vi.mocked(window.mnemo.sdkApps.cartridgeCall);
    call.mockClear();
    call.mockResolvedValueOnce({ success: true, data: { success: true, answer: 'a' } });
    const cfg = cartridgeActions[action]!;
    expect(cfg.permission).toBe(permission);
    const out = await cfg.handler({ pluginId: '@mnemosyne-plugins/mnemo-arena', payload: { vault: 'ARENA', text: 'q', method: 'sdk.forget' } });
    expect(out).toEqual({ success: true, answer: 'a' });
    // The listing takes no argument; every other method passes the payload as is.
    const params = action === 'memory.vaults' ? {} : { vault: 'ARENA', text: 'q', method: 'sdk.forget' };
    expect(call.mock.calls[0]![0]).toEqual({ cartridgeId: '@mnemosyne-plugins/mnemo-arena', method, params });
  });

  it('a refusal in main reaches the cartridge as an error', async () => {
    vi.mocked(window.mnemo.sdkApps.cartridgeCall).mockResolvedValueOnce({ success: false, error: 'SCOPE_DENIED: "vault:read:DEV"' });
    await expect(cartridgeActions['memory.ask']!.handler({ pluginId: 'x', payload: { vault: 'DEV', text: 'q' } })).rejects.toThrow(/SCOPE_DENIED/);
  });
});
