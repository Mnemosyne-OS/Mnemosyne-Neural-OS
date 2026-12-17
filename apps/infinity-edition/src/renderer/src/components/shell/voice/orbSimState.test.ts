// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbSimState — what a simulated sentence changes in the orb (doc 149 §18).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  closeOrbForAgent, openOrbForAgent, orbClosed, orbSilent, resetOrbSimForTests, setOrbSinkReady, silentSpeechStream,
} from './orbSimState';

afterEach(() => { resetOrbSimForTests(); vi.useRealTimers(); });

describe('orbSimState', () => {
  it('the silent stream reveals each line at once and drains on the next tick, once', () => {
    vi.useFakeTimers();
    const drain = vi.fn();
    const s = silentSpeechStream(drain);
    const started = vi.fn();
    s.push('Atlas', started);
    expect(started).toHaveBeenCalledTimes(1);
    s.end();
    expect(drain).not.toHaveBeenCalled();
    vi.advanceTimersByTime(0);
    expect(drain).toHaveBeenCalledTimes(1);
  });

  it('an orb that never takes sentences is a TIMEOUT that says the wait', async () => {
    const r = await openOrbForAgent({}, { isOpen: false, setOpen: vi.fn(), waitMs: 120 });
    expect(r).toMatchObject({ ok: false });
    expect(r.error).toMatch(/^TIMEOUT: the orb did not take sentences within 0 s/);
  });

  it('opened by an agent: quiet until it closes; the close is the agent\'s to make', async () => {
    const setOpen = vi.fn((open: boolean) => setOrbSinkReady(open));
    expect((await openOrbForAgent({}, { isOpen: false, setOpen })).ok).toBe(true);
    expect(orbSilent()).toBe(true);
    expect(closeOrbForAgent({ isOpen: true, setOpen })).toEqual({ ok: true, result: { open: false } });
    expect(setOpen).toHaveBeenLastCalledWith(false);
    expect(orbSilent()).toBe(false);
  });

  it('🚨 an orb the PERSON opened stays open when an agent « closes what it opened »', async () => {
    setOrbSinkReady(true);
    const setOpen = vi.fn();
    expect(await openOrbForAgent({}, { isOpen: true, setOpen })).toEqual({ ok: true, result: { open: true, alreadyOpen: true } });
    expect(closeOrbForAgent({ isOpen: true, setOpen }).result).toMatchObject({ open: true, closed: false });
    expect(setOpen).not.toHaveBeenCalled();
  });

  it('the orb closing by any hand ends an agent\'s opening: a later orb the person opens is theirs', async () => {
    const setOpen = vi.fn((open: boolean) => setOrbSinkReady(open));
    await openOrbForAgent({}, { isOpen: false, setOpen });
    orbClosed(); // the person closed it
    setOrbSinkReady(true); // and opened it again themselves
    expect(closeOrbForAgent({ isOpen: true, setOpen }).result).toMatchObject({ closed: false });
  });
});
