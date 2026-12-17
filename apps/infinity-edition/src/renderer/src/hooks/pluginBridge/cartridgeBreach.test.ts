// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cartridgeBreach.test.ts — the `breach.*` doors of the bridge (doc 141 §4, §17).
 *
 * Two rules live HERE and nowhere else, so the verification pass of 07/10
 * found them held by nothing (mutants M08, M36):
 *  - HIBP's wait reaches the cartridge: a rejection only carries a message, so
 *    the bridge writes "RATE_LIMITED retryAfter=N" into it;
 *  - the cartridge id main checks against is the TRUSTED caller id, never one
 *    the payload names (that id decides whose declared emails may be searched).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cartridgeActions } from './pluginCartridgeActions';

beforeEach(() => {
  vi.mocked(window.mnemo.breach.lookup).mockReset();
});

describe('breach.lookup', () => {
  it('carries HIBP\'s wait into the rejection message', async () => {
    vi.mocked(window.mnemo.breach.lookup).mockResolvedValue({ success: false, error: 'RATE_LIMITED', data: { retryAfterSec: 3 } });
    await expect(cartridgeActions['breach.lookup']!.handler({ pluginId: 'mnemo-breach', payload: { account: 'a@x.io' } }))
      .rejects.toThrow('RATE_LIMITED retryAfter=3');
  });

  it('a refusal with no wait stays the bare code', async () => {
    vi.mocked(window.mnemo.breach.lookup).mockResolvedValue({ success: false, error: 'NOT_DECLARED', data: {} });
    await expect(cartridgeActions['breach.lookup']!.handler({ pluginId: 'mnemo-breach', payload: { account: 'a@x.io' } }))
      .rejects.toThrow(/^NOT_DECLARED$/);
  });

  it('sends the caller id, never the one a payload names', async () => {
    vi.mocked(window.mnemo.breach.lookup).mockResolvedValue({ success: true, data: { kind: 'absent', checkedAt: '2026-10-07T00:00:00.000Z' } });
    await cartridgeActions['breach.lookup']!.handler({ pluginId: 'mnemo-breach', payload: { account: 'a@x.io', cartridgeId: 'forged' } });
    expect(vi.mocked(window.mnemo.breach.lookup).mock.calls[0]![0]).toEqual({ cartridgeId: 'mnemo-breach', account: 'a@x.io' });
  });

  it('refuses an empty account before reaching main', async () => {
    await expect(cartridgeActions['breach.lookup']!.handler({ pluginId: 'mnemo-breach', payload: {} })).rejects.toThrow('MISSING_ACCOUNT');
    expect(window.mnemo.breach.lookup).not.toHaveBeenCalled();
  });
});
