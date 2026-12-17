// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The disarm lever (doc 152 §3.3). Born as a probe of the verification pass:
 * the pending incident is reported FIRST, then main is
 * told with the localized line; a window with no engine RELAYS to the one
 * that has it, and only disarms directly when nobody answers.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { GUARD_CHANNEL, RELAY_MS, registerGuardEngine, requestDisarm, resetGuardStateForTests } from './guardState';

beforeEach(() => resetGuardStateForTests());
afterEach(() => {
  resetGuardStateForTests();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('requestDisarm', () => {
  it('flushes the pending incident before main is told, and sends the engine line', async () => {
    const order: string[] = [];
    vi.mocked(window.mnemo.guard.disarm).mockImplementation(async req => {
      order.push(`disarm:${req.cause}:${req.text ?? ''}`);
      return { success: true, data: undefined };
    });
    const off = registerGuardEngine(
      async () => { await new Promise(r => setTimeout(r, 5)); order.push('flush'); },
      cause => `ligne ${cause}`,
    );
    const ok = await requestDisarm('click');
    off();
    expect(ok).toBe(true);
    expect(order).toEqual(['flush', 'disarm:click:ligne click']);
  });

  it('a window WITHOUT an engine that nobody answers disarms itself, with its localized line', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(window.mnemo.guard.disarm).mockResolvedValue({ success: true, data: undefined });
    const p = requestDisarm('voice', 'Sentinel désarmé (voix)');
    await vi.advanceTimersByTimeAsync(RELAY_MS + 10);
    await p;
    expect(window.mnemo.guard.disarm).toHaveBeenCalledWith({ cause: 'voice', text: 'Sentinel désarmé (voix)' });
  });

  it('the engine of the primary window answers a relayed disarm: flush first', async () => {
    const order: string[] = [];
    vi.mocked(window.mnemo.guard.disarm).mockImplementation(async req => {
      order.push(`disarm:${req.cause}`);
      return { success: true, data: undefined };
    });
    const off = registerGuardEngine(async () => { order.push('flush'); }, c => `ligne ${c}`);
    const other = new BroadcastChannel(GUARD_CHANNEL);
    other.postMessage({ type: 'disarm', cause: 'voice' });
    other.close();
    await vi.waitFor(() => expect(order).toEqual(['flush', 'disarm:voice']));
    off();
  });
});
