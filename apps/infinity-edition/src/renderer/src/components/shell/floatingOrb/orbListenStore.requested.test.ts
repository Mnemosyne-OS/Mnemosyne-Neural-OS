// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * onOrbListenRequested — the edge every conversation ends on (doc 31 §14.14):
 * told once per request, never for a listen already asked for, gone once
 * unsubscribed, and one subscriber that throws never skips the next.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { onOrbListenRequested, orbListenState, requestOrbListen, resetOrbListenForTests, stopOrbListen } from './orbListenStore';

beforeEach(() => { resetOrbListenForTests(); });
afterEach(() => { resetOrbListenForTests(); vi.restoreAllMocks(); });

describe('onOrbListenRequested', () => {
  it('tells each request once, and never a listen already asked for', () => {
    const cb = vi.fn();
    const off = onOrbListenRequested(cb);
    requestOrbListen();
    requestOrbListen();
    expect(cb).toHaveBeenCalledTimes(1);
    stopOrbListen('person');
    requestOrbListen();
    expect(cb).toHaveBeenCalledTimes(2);
    off();
  });

  it('the state is already « starting » when a subscriber is told', () => {
    let seen: string | null = null;
    const off = onOrbListenRequested(() => { seen = orbListenState().phase; });
    requestOrbListen();
    expect(seen).toBe('starting');
    off();
  });

  it('unsubscribed, it is told nothing', () => {
    const cb = vi.fn();
    onOrbListenRequested(cb)();
    requestOrbListen();
    expect(cb).not.toHaveBeenCalled();
  });

  it('a subscriber that throws does not skip the next one, nor fail the press', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const next = vi.fn();
    const offA = onOrbListenRequested(() => { throw new Error('boom'); });
    const offB = onOrbListenRequested(next);
    expect(() => requestOrbListen()).not.toThrow();
    expect(next).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalled();
    offA();
    offB();
  });
});
