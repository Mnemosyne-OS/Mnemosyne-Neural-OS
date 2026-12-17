// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * linkOpen.test.ts — handing an address to a browser, and saying whether it went.
 *
 * 🚨 THE GUARANTEE IS THAT IT ANSWERS. Every other rule in this module exists so
 * a shortcut is never a button that quietly does nothing: main stopped
 * swallowing its two failure paths, a missing bridge is a failure, an older
 * preload that answers nothing is an UNKNOWN rather than a lie in either
 * direction. A call that never settles defeats all of it at once — the chip's
 * `.then` never runs and the chip is silent forever — and that was the one route
 * none of them covered (sweep, 2026-09-15).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { openLink } from './linkOpen';
import { mockMnemo } from '../../../../../test/setup';

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => { vi.restoreAllMocks(); });

describe('openLink — the two routes, and what each answers', () => {
  it('hands an OS open its answer straight back', async () => {
    mockMnemo.openExternal.mockResolvedValue({ success: true });
    await expect(openLink('https://reddit.com', 'os')).resolves.toEqual({ ok: true, error: undefined });
  });

  it('carries main’s own refusal code', async () => {
    mockMnemo.openExternal.mockResolvedValue({ success: false, error: 'DISALLOWED_URL' });
    await expect(openLink('https://reddit.com', 'os')).resolves.toEqual({ ok: false, error: 'DISALLOWED_URL' });
  });

  it('🎭 a preload that answers NOTHING is an unknown, not a failure', async () => {
    // Older preloads returned void here. The browser coming up is the proof; an
    // invented error would send someone looking for a problem that is not there.
    mockMnemo.openExternal.mockResolvedValue(undefined);
    await expect(openLink('https://reddit.com', 'os')).resolves.toEqual({ ok: true });
  });

  it('a missing capture bridge is named, never silent', async () => {
    const real = mockMnemo.capture.browserOpen;
    // Removed outright, the way a preload that failed to load leaves it.
    mockMnemo.capture.browserOpen = undefined as never;
    try {
      await expect(openLink('https://reddit.com', 'capture')).resolves.toEqual({
        ok: false, error: 'NO_BRIDGE',
      });
    } finally { mockMnemo.capture.browserOpen = real; }
  });

  it('🚨 a missing OS bridge is named too, never read as an old preload that said nothing', async () => {
    // Verifier pass, 2026-09-25: the OS route turned "no function at all" into
    // `undefined`, then into the unknown-means-ok branch. A dead preload read
    // as a chip that opened.
    const real = mockMnemo.openExternal;
    mockMnemo.openExternal = undefined as never;
    try {
      await expect(openLink('https://reddit.com', 'os')).resolves.toEqual({
        ok: false, error: 'NO_BRIDGE',
      });
    } finally { mockMnemo.openExternal = real; }
  });

  it('a bridge that throws is reported (rule 7)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockMnemo.openExternal.mockRejectedValue(new Error('boom'));
    await expect(openLink('https://reddit.com', 'os')).resolves.toEqual({ ok: false, error: 'boom' });
  });
});

describe('🚨 openLink always SETTLES', () => {
  /** A bridge that takes the call and never comes back. */
  const silent = () => new Promise<never>(() => { /* no answer, ever */ });

  it('a main that never answers becomes a failure, not a forever wait (rule 9)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.useFakeTimers();
    try {
      mockMnemo.openExternal.mockImplementation(silent);
      const call = openLink('https://reddit.com', 'os');
      await vi.advanceTimersByTimeAsync(16_000);
      await expect(call).resolves.toEqual({ ok: false, error: 'IPC_TIMEOUT' });
    } finally { vi.useRealTimers(); }
  });

  it('and the capture route too — both go through the same deadline', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.useFakeTimers();
    try {
      mockMnemo.capture.browserOpen.mockImplementation(silent);
      const call = openLink('https://reddit.com', 'capture');
      await vi.advanceTimersByTimeAsync(16_000);
      await expect(call).resolves.toEqual({ ok: false, error: 'IPC_TIMEOUT' });
    } finally { vi.useRealTimers(); }
  });

  it('🎭 an answer that ARRIVES disarms the deadline — no timer outlives the call', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      mockMnemo.openExternal.mockResolvedValue({ success: true });
      const before = vi.getTimerCount();
      await openLink('https://reddit.com', 'os');
      expect(vi.getTimerCount()).toBe(before);
    } finally { vi.useRealTimers(); }
  });
});
