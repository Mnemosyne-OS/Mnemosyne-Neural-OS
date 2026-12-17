// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The local call a routine makes to the board's agent actions (doc 154 lot 5):
 * not served is said, a throw is a refusal, and a window that never answers
 * is a TIMEOUT at its own ceiling (rule 9), the timer cleared either way.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { callLocalAgentClient, registerAgentClient, __resetAgentClients, LOCAL_CALL_TIMEOUT_MS } from './cartridgeAgentClients';

afterEach(() => { __resetAgentClients(); vi.useRealTimers(); });

describe('callLocalAgentClient', () => {
  it('answers through the window that serves the action, NOT_SERVED otherwise', async () => {
    registerAgentClient({ cartridgeId: 'b', actions: new Set(['x']), call: async () => ({ ok: true, result: 1 }) });
    expect(await callLocalAgentClient('b', 'x')).toEqual({ ok: true, result: 1 });
    expect((await callLocalAgentClient('b', 'y')).error).toMatch(/^NOT_SERVED/);
  });

  it('a throw is a refusal, never an exception', async () => {
    registerAgentClient({ cartridgeId: 'b', actions: new Set(['x']), call: async () => { throw new Error('BOOM: gone'); } });
    expect(await callLocalAgentClient('b', 'x')).toEqual({ ok: false, error: 'BOOM: gone' });
  });

  it('a window that never answers is a TIMEOUT at its ceiling', async () => {
    vi.useFakeTimers();
    registerAgentClient({ cartridgeId: 'b', actions: new Set(['x']), call: () => new Promise(() => {}) });
    const p = callLocalAgentClient('b', 'x');
    await vi.advanceTimersByTimeAsync(LOCAL_CALL_TIMEOUT_MS + 1);
    expect((await p).error).toMatch(/^TIMEOUT/);
    expect(vi.getTimerCount()).toBe(0);
  });
});
