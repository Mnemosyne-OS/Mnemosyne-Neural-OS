// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest';
import { withCeiling } from './callCeiling';

afterEach(() => { vi.useRealTimers(); });

describe('withCeiling', () => {
  it('passes the answer through when it comes in time, and leaves no timer', async () => {
    vi.useFakeTimers();
    await expect(withCeiling(Promise.resolve(7), 1000, 'SLOW')).resolves.toBe(7);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('fails with the named code when the answer never comes', async () => {
    vi.useFakeTimers();
    const p = withCeiling(new Promise(() => {}), 1000, 'LAYERS_TIMEOUT');
    vi.advanceTimersByTime(1000);
    await expect(p).rejects.toThrow('LAYERS_TIMEOUT');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('passes a failure through unchanged', async () => {
    await expect(withCeiling(Promise.reject(new Error('NO_API_KEY')), 1000, 'SLOW')).rejects.toThrow('NO_API_KEY');
  });
});
