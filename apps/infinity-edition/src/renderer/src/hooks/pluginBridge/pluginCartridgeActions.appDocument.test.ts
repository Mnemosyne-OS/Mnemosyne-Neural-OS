// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The wallet doors of the bridge (doc 177 §27.3): main signs for the TRUSTED pluginId, never one
 * the payload names, and a refusal of main comes back as an error the app can name.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cartridgeActions } from './pluginCartridgeActions';

const SHA = 'a'.repeat(64);

beforeEach(() => {
  vi.mocked(window.mnemo.wallet.signAppDocument).mockClear();
  vi.mocked(window.mnemo.wallet.verifyAppDocument).mockClear();
});

describe('wallet.signDocument', () => {
  it('asks the wallet permission and passes the caller id, never the payload one', async () => {
    expect(cartridgeActions['wallet.signDocument']!.permission).toBe('wallet:sign');
    vi.mocked(window.mnemo.wallet.signAppDocument).mockResolvedValueOnce({ success: true, data: { wallet: '0xabc', signature: '0xsig' } });
    const res = await cartridgeActions['wallet.signDocument']!.handler({ pluginId: 'mnemo-budget', payload: { sha256: SHA, pluginId: 'forged', message: 'pay me' } });
    expect(res).toEqual({ wallet: '0xabc', signature: '0xsig' });
    expect(vi.mocked(window.mnemo.wallet.signAppDocument).mock.calls[0]![0]).toEqual({ pluginId: 'mnemo-budget', sha256: SHA });
  });

  it('a wallet missing here comes back as its named error', async () => {
    await expect(cartridgeActions['wallet.signDocument']!.handler({ pluginId: 'mnemo-budget', payload: { sha256: SHA } })).rejects.toThrow('NO_WALLET');
  });
});

describe('wallet.verifyDocument', () => {
  it('needs no permission (checking uses no key); checks for the caller app and answers valid / mine', async () => {
    expect(cartridgeActions['wallet.verifyDocument']!.permission).toBeUndefined();
    vi.mocked(window.mnemo.wallet.verifyAppDocument).mockResolvedValueOnce({ success: true, data: { valid: true, mine: false } });
    const res = await cartridgeActions['wallet.verifyDocument']!.handler({ pluginId: 'mnemo-budget', payload: { sha256: SHA, wallet: '0xabc', signature: '0xsig', pluginId: 'forged' } });
    expect(res).toEqual({ valid: true, mine: false });
    expect(vi.mocked(window.mnemo.wallet.verifyAppDocument).mock.calls[0]![0]).toEqual({ pluginId: 'mnemo-budget', sha256: SHA, wallet: '0xabc', signature: '0xsig' });
  });
});
