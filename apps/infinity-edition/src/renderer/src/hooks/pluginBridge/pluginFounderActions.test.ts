// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * pluginFounderActions.test.ts: `founder.is` gives a cartridge one boolean,
 * never the wallet, and anything unreadable is `false`.
 */
import { describe, expect, it, vi, afterEach } from 'vitest';
import { mockMnemo } from '../../../../test/setup';
import { founderActions } from './pluginFounderActions';
import { cartridgeActions } from './pluginCartridgeActions';

const ctx = () => ({ pluginId: '@mnemosyne-plugins/mnemo-crm', payload: undefined }) as never;
const getStatus = () => mockMnemo.license.getStatus as ReturnType<typeof vi.fn>;
afterEach(() => vi.clearAllMocks());

describe('founder.is', () => {
  it('is one ungated action, merged into the bridge registry', () => {
    expect(Object.keys(founderActions)).toEqual(['founder.is']);
    expect(founderActions['founder.is']!.permission).toBeUndefined();
    expect(cartridgeActions['founder.is']).toBe(founderActions['founder.is']);
  });

  it('answers true for the founder, with nothing else in the reply', async () => {
    getStatus().mockResolvedValueOnce({ success: true, data: { licensed: true, source: 'FOUNDER', isFounder: true } });
    expect(await founderActions['founder.is']!.handler(ctx())).toEqual({ founder: true });
  });

  it('answers false for anyone else, a failed status, or a status that throws', async () => {
    getStatus().mockResolvedValueOnce({ success: true, data: { licensed: true, source: 'NFT' } });
    expect(await founderActions['founder.is']!.handler(ctx())).toEqual({ founder: false });
    getStatus().mockResolvedValueOnce({ success: false, error: 'boom', data: { licensed: false, source: 'NONE', isFounder: true } });
    expect(await founderActions['founder.is']!.handler(ctx())).toEqual({ founder: false });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    getStatus().mockRejectedValueOnce(new Error('IPC down'));
    expect(await founderActions['founder.is']!.handler(ctx())).toEqual({ founder: false });
    expect(warn).toHaveBeenCalled();
  });
});
