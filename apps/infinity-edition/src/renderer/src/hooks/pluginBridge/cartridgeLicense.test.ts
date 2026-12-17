// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * cartridgeLicense.test.ts — the third state is what a cartridge must never lose.
 * A reply nobody could verify, a failed bridge and a timeout all read `unknown`,
 * so a cartridge never refuses a paying customer because the network dropped.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { verdictOf, readCartridgeLicense } from './cartridgeLicense';

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('verdictOf', () => {
  it('licensed is active', () => {
    expect(verdictOf({ success: true, data: { licensed: true } })).toBe('active');
  });
  it('a checked absence is inactive', () => {
    expect(verdictOf({ success: true, data: { licensed: false } })).toBe('inactive');
  });
  it('an unverified "false" is unknown, never inactive', () => {
    expect(verdictOf({ success: true, data: { licensed: false, unverified: true } })).toBe('unknown');
  });
  it('a failed or empty reply is unknown', () => {
    expect(verdictOf({ success: false })).toBe('unknown');
    expect(verdictOf({ success: true })).toBe('unknown');
    expect(verdictOf(null)).toBe('unknown');
    expect(verdictOf({ success: true, data: {} })).toBe('unknown');
  });
});

describe('readCartridgeLicense', () => {
  it('passes the verdict through', async () => {
    await expect(readCartridgeLicense(async () => ({ success: true, data: { licensed: false } }))).resolves.toEqual({ verdict: 'inactive' });
  });
  it('a thrown bridge is unknown', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(readCartridgeLicense(async () => { throw new Error('boom'); })).resolves.toEqual({ verdict: 'unknown' });
  });
  it('a call that never answers is unknown after the timeout', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const p = readCartridgeLicense(() => new Promise(() => {}), 1000);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(p).resolves.toEqual({ verdict: 'unknown' });
  });
});
