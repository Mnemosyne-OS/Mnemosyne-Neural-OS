// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbRelay — the bridge between the floating orb and the board (doc 156).
 * Pinned: the orb's end forwards the board events and only those, and stops
 * at cleanup; the board's end replays what arrives, and only from the list.
 */
import { describe, it, expect, vi } from 'vitest';
import { startOrbRelay, startRelayReceiver } from './orbRelay';
import { ORB_RELAY_EVENTS } from '../../../../../shared/windows/floatingOrbModel';

describe('startOrbRelay (the orb end)', () => {
  it('forwards each board event with its detail', async () => {
    const relay = vi.fn().mockResolvedValue({ success: true });
    const stop = startOrbRelay(window, relay);
    for (const type of ORB_RELAY_EVENTS) window.dispatchEvent(new CustomEvent(type, { detail: { from: type } }));
    for (const type of ORB_RELAY_EVENTS) expect(relay).toHaveBeenCalledWith(type, { from: type });
    stop();
  });

  it('leaves every other event alone', () => {
    const relay = vi.fn().mockResolvedValue({ success: true });
    const stop = startOrbRelay(window, relay);
    window.dispatchEvent(new CustomEvent('mnemo:window-op', { detail: {} }));
    expect(relay).not.toHaveBeenCalled();
    stop();
  });

  it('stops forwarding at cleanup', () => {
    const relay = vi.fn().mockResolvedValue({ success: true });
    startOrbRelay(window, relay)();
    window.dispatchEvent(new CustomEvent('mnemo:voice-action', { detail: { actionId: 'notes' } }));
    expect(relay).not.toHaveBeenCalled();
  });

  it('says it when the board refused (a silent drop reads as « nothing happened »)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const stop = startOrbRelay(window, vi.fn().mockResolvedValue({ success: false, error: 'NO_MAIN_WINDOW' }));
    window.dispatchEvent(new CustomEvent('mnemo:voice-action', { detail: { actionId: 'notes' } }));
    await new Promise(r => setTimeout(r, 0));
    expect(warn.mock.calls.some(c => String(c[1]).includes('NO_MAIN_WINDOW'))).toBe(true);
    warn.mockRestore();
    stop();
  });
});

describe('startRelayReceiver (the board end)', () => {
  function receiver() {
    let push: ((r: { type: string; detail: unknown }) => void) | null = null;
    const off = vi.fn();
    const stop = startRelayReceiver(window, cb => { push = cb; return off; });
    return { push: (r: { type: string; detail: unknown }) => push?.(r), off, stop };
  }

  it('replays a relayed event on the board window', () => {
    const seen = vi.fn();
    window.addEventListener('mnemo:voice-action', seen);
    const r = receiver();
    r.push({ type: 'mnemo:voice-action', detail: { actionId: 'notes', open: true } });
    expect(seen).toHaveBeenCalledTimes(1);
    expect((seen.mock.calls[0]?.[0] as CustomEvent).detail).toEqual({ actionId: 'notes', open: true });
    window.removeEventListener('mnemo:voice-action', seen);
    r.stop();
    expect(r.off).toHaveBeenCalled();
  });

  it('refuses an event outside the list', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const seen = vi.fn();
    window.addEventListener('mnemo:window-op', seen);
    receiver().push({ type: 'mnemo:window-op', detail: {} });
    expect(seen).not.toHaveBeenCalled();
    window.removeEventListener('mnemo:window-op', seen);
    warn.mockRestore();
  });
});
