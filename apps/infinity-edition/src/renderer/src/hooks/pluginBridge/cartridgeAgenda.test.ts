// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';

const answerExternalAdd = vi.fn();
vi.mock('../../components/widgets/agenda/agendaBridge', () => ({
  answerExternalAdd: (...args: unknown[]) => answerExternalAdd(...args),
}));

import { cartridgeAgendaAdd } from './cartridgeAgenda';

describe('cartridgeAgendaAdd', () => {
  // Braces matter: a function returned by beforeEach is run as a teardown, and
  // mockReset returns the mock itself, so it would be CALLED after every test.
  beforeEach(() => {
    answerExternalAdd.mockReset();
  });

  it('hands the events to the agent door, with the CALLER id as source', async () => {
    answerExternalAdd.mockResolvedValue({ requestId: 'x', ok: true, added: 1, skipped: 0, truncated: 0 });
    const events = [{ title: 'Relancer Paul', start: '2026-10-12T09:00', alarmMinutesBefore: 0 }];
    const res = await cartridgeAgendaAdd('@mnemosyne-plugins/mnemo-archipel', { events, source: 'spoofed' });
    expect(res).toEqual({ added: 1, skipped: 0, truncated: 0 });
    const req = answerExternalAdd.mock.calls[0]![0];
    expect(req.events).toBe(events);
    // The source comes from the bridge, never from the payload.
    expect(req.source).toBe('@mnemosyne-plugins/mnemo-archipel');
  });

  it('reports what did not land alongside what did', async () => {
    answerExternalAdd.mockResolvedValue({ requestId: 'x', ok: true, added: 2, skipped: 1, truncated: 3 });
    await expect(cartridgeAgendaAdd('p', { events: [] })).resolves.toEqual({ added: 2, skipped: 1, truncated: 3 });
  });

  it('refuses a payload without an events array, before touching the store', async () => {
    await expect(cartridgeAgendaAdd('p', {})).rejects.toThrow('INVALID_PAYLOAD');
    await expect(cartridgeAgendaAdd('p', null)).rejects.toThrow('INVALID_PAYLOAD');
    await expect(cartridgeAgendaAdd('p', { events: 'x' })).rejects.toThrow('INVALID_PAYLOAD');
    expect(answerExternalAdd).not.toHaveBeenCalled();
  });

  it('rejects with the store code when nothing was written', async () => {
    answerExternalAdd.mockResolvedValue({ requestId: 'x', ok: false, error: 'EMPTY_PLAN', skipped: 2, truncated: 0 });
    await expect(cartridgeAgendaAdd('p', { events: [{}] })).rejects.toThrow('EMPTY_PLAN');
  });

  it('gives up with TIMEOUT when the store never answers', async () => {
    vi.useFakeTimers();
    try {
      answerExternalAdd.mockReturnValue(new Promise(() => {}));
      const pending = expect(cartridgeAgendaAdd('p', { events: [{}] })).rejects.toThrow('TIMEOUT');
      await vi.advanceTimersByTimeAsync(15_000);
      await pending;
    } finally {
      vi.useRealTimers();
    }
  });

  it('a store failure keeps its own words, it is not a timeout', async () => {
    answerExternalAdd.mockImplementation(async () => { throw new Error('STORE_BROKEN'); });
    await expect(cartridgeAgendaAdd('p', { events: [{}] })).rejects.toThrow('STORE_BROKEN');
  });
});
