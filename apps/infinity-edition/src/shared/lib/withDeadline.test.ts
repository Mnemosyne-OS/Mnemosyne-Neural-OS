// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * withDeadline — the race three subsystems had each written for themselves.
 *
 * What earns tests here is not the happy path but the three ways this shape
 * goes wrong: a timer that outlives its race (one leaked per call, for the life
 * of the process), a guard rejection nobody attached a handler to, and a
 * spent budget silently treated as "no wait at all" instead of a refusal.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { withDeadline } from './withDeadline';

afterEach(() => { vi.useRealTimers(); });

describe('withDeadline', () => {
  it('passes the work through when it wins', async () => {
    await expect(withDeadline('x', 1_000, Promise.resolve(42))).resolves.toBe(42);
  });

  it("passes the work's own rejection through, unwrapped", async () => {
    // A failing call must not come back looking like a timeout.
    const boom = new Error('the endpoint said no');
    await expect(withDeadline('x', 1_000, Promise.reject(boom))).rejects.toBe(boom);
  });

  it('names the label and the ceiling when it gives up', async () => {
    vi.useFakeTimers();
    const pending = withDeadline('bridges scan', 3_000, new Promise(() => {}));
    const assertion = expect(pending).rejects.toThrow('bridges scan timed out after 3s');
    await vi.advanceTimersByTimeAsync(3_001);
    await assertion;
  });

  it('refuses outright when the budget is already spent', async () => {
    // 🎭 Zero is not a very short wait: it means the night has no time left,
    // and starting a call that cannot finish would burn a model round for
    // nothing. Negative arrives the same way — `Math.min(cap, remaining())`
    // goes below zero once the ceiling is past.
    await expect(withDeadline('late task', 0, Promise.resolve(1)))
      .rejects.toThrow('late task skipped — no time left on the ceiling');
    await expect(withDeadline('late task', -50, Promise.resolve(1)))
      .rejects.toThrow('no time left');
    await expect(withDeadline('late task', Number.NaN, Promise.resolve(1)))
      .rejects.toThrow('no time left');
  });

  it('lets the caller word the refusal itself', async () => {
    // The dream says "the dream's safety ceiling is spent" because a spent
    // NIGHT and a slow CALL are different events in its ledger.
    await expect(withDeadline('t', 0, Promise.resolve(1), 't skipped — the ceiling is spent'))
      .rejects.toThrow("t skipped — the ceiling is spent");
  });

  it('clears its timer when the work wins — no timer outlives the race', async () => {
    // 🚨 The defect this shape invites: one leaked timer per call, forever.
    // Counted through the real clock rather than asserted about the source.
    vi.useFakeTimers();
    const before = vi.getTimerCount();
    await withDeadline('x', 60_000, Promise.resolve('done'));
    expect(vi.getTimerCount(), 'a timer survived a race it lost').toBe(before);
  });

  it('clears its timer when the work REJECTS too', async () => {
    vi.useFakeTimers();
    const before = vi.getTimerCount();
    await withDeadline('x', 60_000, Promise.reject(new Error('nope'))).catch(() => {});
    expect(vi.getTimerCount()).toBe(before);
  });

  it('never leaves the guard rejection unhandled when the work wins', async () => {
    // `Promise.race` attaches to BOTH sides, which is what keeps the losing
    // guard from surfacing as an unhandledRejection — the exact shape that put
    // an extra line in the log for every honest failure elsewhere (doc 86 §18).
    vi.useFakeTimers();
    const seen: unknown[] = [];
    const onUnhandled = (r: unknown): void => { seen.push(r); };
    process.on('unhandledRejection', onUnhandled);
    try {
      await withDeadline('x', 10, Promise.resolve('fast'));
      await vi.advanceTimersByTimeAsync(50);
      await Promise.resolve();
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
    expect(seen).toEqual([]);
  });
});
