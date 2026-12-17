// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The cartridge-facing credit balance (doc 66 §1).
 *
 * The host's own credits:status answers with the whole account, wallet ADDRESS
 * included. This projection is the boundary that keeps that address out of an
 * iframe, so the leak test here is the point of the file — the rest guards the
 * two ways a balance can lie: a stale cache after spending, and reporting 0 when
 * the balance is merely unknown.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readCartridgeCreditBalance, invalidateCartridgeCreditCache } from './creditsBalance';
import { actionRegistry } from '../pluginBridgeHandlers';

const status = () => window.mnemo.credits.status as unknown as ReturnType<typeof vi.fn>;

const account = (grantedUsdMicro: number, usedUsdMicro: number) => ({
  success: true,
  data: { wallet: '0x' + 'a'.repeat(40), status: 'active', grantedUsdMicro, usedUsdMicro },
});

beforeEach(() => {
  invalidateCartridgeCreditCache();
  status().mockReset();
  status().mockResolvedValue(account(5_000_000, 1_500_000));
});

describe('readCartridgeCreditBalance', () => {
  it('never hands the cartridge anything but the amount and a timestamp', async () => {
    const balance = await readCartridgeCreditBalance();
    expect(Object.keys(balance).sort()).toEqual(['credits', 'creditsUsdMicro', 'updatedAt']);
    expect(JSON.stringify(balance)).not.toContain('0xaaaa');
  });

  it('reports what is left, in USD and in exact micro-USD', async () => {
    const balance = await readCartridgeCreditBalance();
    expect(balance.creditsUsdMicro).toBe(3_500_000);
    expect(balance.credits).toBe(3.5);
  });

  it('never goes negative when usage overshot the grant', async () => {
    status().mockResolvedValue(account(1_000_000, 4_000_000));
    const balance = await readCartridgeCreditBalance();
    expect(balance.credits).toBe(0);
    expect(balance.creditsUsdMicro).toBe(0);
  });

  it('refuses to answer 0 when the balance is unknown', async () => {
    // Reporting 0 offline would read as "you are out of credits" and push the
    // user to top up for nothing.
    status().mockResolvedValue({ success: false, error: 'offline: gate unreachable' });
    await expect(readCartridgeCreditBalance()).rejects.toThrow(/credits-unavailable: offline/);
  });

  it('caps the passed-through reason', async () => {
    status().mockResolvedValue({ success: false, error: 'x'.repeat(400) });
    await expect(readCartridgeCreditBalance()).rejects.toThrow(/^credits-unavailable: x{120}$/);
  });

  it('serves a cached balance rather than hammering the gate', async () => {
    await readCartridgeCreditBalance();
    await readCartridgeCreditBalance();
    expect(status()).toHaveBeenCalledTimes(1);
  });

  it('re-reads once the cache is invalidated (spending must show)', async () => {
    await readCartridgeCreditBalance();
    status().mockResolvedValue(account(5_000_000, 5_000_000));
    invalidateCartridgeCreditCache();
    const after = await readCartridgeCreditBalance();
    expect(status()).toHaveBeenCalledTimes(2);
    expect(after.credits).toBe(0);
  });
});

describe('the bridge action', () => {
  /** The inference action, resolved once so the tests below stay readable. */
  const infer = () => {
    const action = actionRegistry['model.infer'];
    if (!action) throw new Error('model.infer is missing from the registry');
    return action.handler({ pluginId: 'demo', payload: {} });
  };

  it('is gated by wallet:read', () => {
    expect(actionRegistry['credits.balance']?.permission).toBe('wallet:read');
  });

  it('drops the cached balance after an inference, which may have spent', async () => {
    await readCartridgeCreditBalance();
    status().mockResolvedValue(account(5_000_000, 2_500_000));
    await infer();
    const after = await readCartridgeCreditBalance();
    expect(after.creditsUsdMicro).toBe(2_500_000);
  });

  it('still drops it when the inference failed (a failed call can be metered)', async () => {
    await readCartridgeCreditBalance();
    (window.mnemo.model.infer as unknown as ReturnType<typeof vi.fn>)
      .mockRejectedValueOnce(new Error('boom'));
    status().mockResolvedValue(account(5_000_000, 4_000_000));
    await expect(infer()).rejects.toThrow('boom');
    const after = await readCartridgeCreditBalance();
    expect(after.creditsUsdMicro).toBe(1_000_000);
  });
});
