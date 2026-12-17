// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The GitHub Watch bridge (doc 193): founder-gated, and nothing but known
 * reader names and strings crosses into main.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cartridgeActions } from './pluginCartridgeActions';

const gw = () => vi.mocked(window.mnemo.githubWatch);

beforeEach(() => {
  gw().checkNow.mockReset();
  gw().setFollows.mockReset();
  gw().snapshot.mockReset();
});

describe('githubWatch bridge actions', () => {
  it('all three sit behind license:admin', () => {
    for (const k of ['githubWatch.snapshot', 'githubWatch.checkNow', 'githubWatch.setFollows', 'githubWatch.detail']) {
      expect(cartridgeActions[k]!.permission).toBe('license:admin');
    }
  });

  it('filters the reader names before they reach main', async () => {
    gw().checkNow.mockResolvedValue({ success: true, data: { ran: ['inbound'], skipped: null, snapshot: {} as never } });
    await cartridgeActions['githubWatch.checkNow']!.handler({ pluginId: 'p', payload: { volets: ['inbound', 42, 'drop'] } });
    expect(gw().checkNow).toHaveBeenCalledWith({ volets: ['inbound'] });
    await cartridgeActions['githubWatch.checkNow']!.handler({ pluginId: 'p', payload: undefined });
    expect(gw().checkNow).toHaveBeenLastCalledWith(undefined);
  });

  it('a detail sends a repo string and a number, nothing else', async () => {
    gw().detail.mockResolvedValue({ success: true, data: { key: 'o/r#1' } as never });
    await cartridgeActions['githubWatch.detail']!.handler({ pluginId: 'p', payload: { repo: 'o/r', number: 1, token: 'x' } });
    expect(gw().detail).toHaveBeenCalledWith({ repo: 'o/r', number: 1 });
  });

  it('only strings travel as follows', async () => {
    gw().setFollows.mockResolvedValue({ success: true, data: { follows: { creators: ['a'], projects: [] }, refused: [] } });
    await cartridgeActions['githubWatch.setFollows']!.handler({ pluginId: 'p', payload: { creators: ['a', { x: 1 }], projects: 'o/r' } });
    expect(gw().setFollows).toHaveBeenCalledWith({ creators: ['a'], projects: [] });
  });

  it('a refusal from main is thrown to the cartridge, not answered as empty data', async () => {
    gw().snapshot.mockResolvedValue({ success: false, error: 'FOUNDERS_REQUIRED' });
    await expect(cartridgeActions['githubWatch.snapshot']!.handler({ pluginId: 'p', payload: undefined })).rejects.toThrow('FOUNDERS_REQUIRED');
  });
});
