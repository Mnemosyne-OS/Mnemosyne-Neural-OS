// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * devServerLease.test.ts — a remount must not kill a dev server still wanted.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { acquireDevServer, releaseDevServer, resetDevServerLeasesForTests, START_CEILING_MS, STOP_GRACE_MS } from './devServerLease';

const start = vi.mocked(window.mnemo.plugins.startDevServer);
const stop = vi.mocked(window.mnemo.plugins.stopDevServer);

beforeEach(() => {
  vi.useFakeTimers();
  resetDevServerLeasesForTests();
  start.mockClear();
  stop.mockClear();
});
afterEach(() => {
  resetDevServerLeasesForTests();
  vi.useRealTimers();
});

describe('devServerLease', () => {
  it('mount → unmount → mount never stops the server', async () => {
    await acquireDevServer('@x/a');
    releaseDevServer('@x/a');
    await acquireDevServer('@x/a');
    await vi.advanceTimersByTimeAsync(STOP_GRACE_MS * 3);
    expect(stop).not.toHaveBeenCalled();
    expect(start).toHaveBeenCalledTimes(2);
  });

  it('the last release stops the server, after the grace and only once', async () => {
    await acquireDevServer('@x/a');
    releaseDevServer('@x/a');
    await vi.advanceTimersByTimeAsync(STOP_GRACE_MS - 1);
    expect(stop).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledWith('@x/a');
  });

  it('two holders: closing one keeps the server for the other', async () => {
    await acquireDevServer('@x/a');
    await acquireDevServer('@x/a');
    releaseDevServer('@x/a');
    await vi.advanceTimersByTimeAsync(STOP_GRACE_MS * 2);
    expect(stop).not.toHaveBeenCalled();
    releaseDevServer('@x/a');
    await vi.advanceTimersByTimeAsync(STOP_GRACE_MS);
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('a release without a lease schedules nothing', async () => {
    releaseDevServer('@x/a');
    await vi.advanceTimersByTimeAsync(STOP_GRACE_MS * 2);
    expect(stop).not.toHaveBeenCalled();
  });

  it('stop: false returns the lease without stopping (an extra window)', async () => {
    await acquireDevServer('@x/a');
    releaseDevServer('@x/a', { stop: false });
    await vi.advanceTimersByTimeAsync(STOP_GRACE_MS * 2);
    expect(stop).not.toHaveBeenCalled();
  });

  it('leases are per cartridge', async () => {
    await acquireDevServer('@x/a');
    await acquireDevServer('@x/b');
    releaseDevServer('@x/a');
    await vi.advanceTimersByTimeAsync(STOP_GRACE_MS);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledWith('@x/a');
  });

  it('a reopen restarts the grace: the stop never lands earlier than the grace after the LAST close', async () => {
    await acquireDevServer('@x/a');
    releaseDevServer('@x/a');
    await vi.advanceTimersByTimeAsync(1_000);
    await acquireDevServer('@x/a');
    await vi.advanceTimersByTimeAsync(200);
    releaseDevServer('@x/a');
    await vi.advanceTimersByTimeAsync(STOP_GRACE_MS - 1);
    expect(stop).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('a start that never answers ends at the ceiling', async () => {
    start.mockImplementationOnce(() => new Promise(() => {}));
    const pending = acquireDevServer('@x/a');
    const settled = expect(pending).rejects.toThrow('plugins.startDevServer timed out');
    await vi.advanceTimersByTimeAsync(START_CEILING_MS);
    await settled;
  });

  it('a stop that fails is logged, never swallowed', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    stop.mockRejectedValueOnce(new Error('boom'));
    await acquireDevServer('@x/a');
    releaseDevServer('@x/a');
    await vi.advanceTimersByTimeAsync(STOP_GRACE_MS);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('Error stopping dev server for @x/a'), expect.any(Error));
    error.mockRestore();
  });

  it('a holder that switches cartridge stops the old one once and keeps the new one', async () => {
    await acquireDevServer('@x/a');
    releaseDevServer('@x/a');
    await acquireDevServer('@x/b');
    await vi.advanceTimersByTimeAsync(STOP_GRACE_MS * 2);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledWith('@x/a');
  });
});
