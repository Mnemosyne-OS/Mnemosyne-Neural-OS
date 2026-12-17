// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The [CARTRIDGE-LAUNCH] line: one per opening, each step measured from the
 * end of the one before it, written even when the cartridge never speaks or
 * the opening fails, never for React StrictMode's rehearsal mount.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { BRIDGE_WAIT_MS, formatLaunchLine, servedByOf, startLaunchTimer } from './cartridgeLaunchTiming';
import type { StorageTiming } from './cartridgeOriginCopy';

const none: StorageTiming = { outcome: 'none', queueMs: 0, askMs: 4, busyMs: 0, exportMs: 0, importMs: 0, attempts: 0 };

let now = 1000;
beforeEach(() => {
  now = 1000;
  vi.useFakeTimers();
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A window the "frame" posts from: any object the timer compares by identity. */
const frameWin = {} as Window;
/** jsdom's MessageEvent refuses a plain object as `source`: set on the event itself. */
const postFrom = (source: unknown, data: unknown = { type: 'MNEMO_PLUGIN_REQUEST' }) => {
  const event = new MessageEvent('message', { data });
  Object.defineProperty(event, 'source', { value: source });
  window.dispatchEvent(event);
};

describe('servedByOf', () => {
  it('names the protocol, Vite, or a store app own server', () => {
    expect(servedByOf('mnemo-plugin://budget--abc/index.html', false)).toBe('protocol');
    expect(servedByOf('http://localhost:5222/index.html', false)).toBe('vite');
    expect(servedByOf('http://127.0.0.1:7600/', true)).toBe('server');
  });
});

describe('formatLaunchLine', () => {
  it('gives each step from the end of the previous one, and the copy breakdown', () => {
    const line = formatLaunchLine('@x/pixel', 'widget', 'open', {
      t0: 0, server: 10, servedBy: 'protocol', storage: 3010,
      storageTiming: { outcome: 'copied', queueMs: 0, askMs: 12, busyMs: 0, exportMs: 2100, importMs: 880, attempts: 1 },
      frame: 4010, bridge: 4300,
    });
    expect(line).toBe('[CARTRIDGE-LAUNCH] @x/pixel total 4300 ms · server 10 ms · storage 3000 ms (copied: queue 0 · ask 12 · export 2100 · import 880) · frame 1000 ms · bridge 290 ms · served by protocol · widget');
  });

  it('counts a message posted before the load event as 0 ms after the frame', () => {
    const line = formatLaunchLine('@x/a', 'window', 'open', { t0: 0, server: 1, servedBy: 'vite', storage: 2, storageTiming: none, frame: 900, bridge: 700 });
    expect(line).toContain('total 900 ms');
    expect(line).toContain('bridge 0 ms');
    expect(line).toContain('served by vite · window');
  });

  it('fits the main log note (400 characters) with a long id and every part', () => {
    const line = formatLaunchLine(`@mnemosyne-creations/${'x'.repeat(60)}`, 'widget', 'reload', {
      t0: 0, server: 10, servedBy: 'server', storage: 99_999,
      storageTiming: { outcome: 'failed', queueMs: 12_345, askMs: 1234, busyMs: 45_678, exportMs: 60_000, importMs: 60_000, attempts: 3 },
      frame: 123_456, bridge: 223_456,
    }, { reason: 'no message within 10 s' });
    expect(line.length).toBeLessThan(400);
  });
});

describe('startLaunchTimer', () => {
  it('writes one line once the frame loaded and the cartridge spoke', () => {
    const write = vi.fn();
    const t = startLaunchTimer('@x/a', 'widget', 'open', () => frameWin, write);
    now = 1012; t.server(false);
    now = 1020; t.storage(none, 'mnemo-plugin://a--1/index.html');
    now = 2020; t.frameLoaded();
    expect(write).not.toHaveBeenCalled();
    now = 2100; postFrom(frameWin);
    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0]![0]).toBe('[CARTRIDGE-LAUNCH] @x/a total 1100 ms · server 12 ms · storage 8 ms (none: queue 0 · ask 4) · frame 1000 ms · bridge 80 ms · served by protocol · widget');
    // Later loads and messages (a reload inside the frame) write nothing more.
    t.frameLoaded(); postFrom(frameWin); t.dispose();
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('ignores messages from any other window', () => {
    const write = vi.fn();
    const t = startLaunchTimer('@x/a', 'widget', 'open', () => frameWin, write);
    t.server(false); t.storage(none, 'mnemo-plugin://a--1/'); t.frameLoaded();
    postFrom({} as Window);
    postFrom(frameWin, 'not an object');
    expect(write).not.toHaveBeenCalled();
    t.dispose();
  });

  it('writes the line without the bridge when the cartridge stays silent', () => {
    const write = vi.fn();
    const t = startLaunchTimer('@x/a', 'window', 'open', () => frameWin, write);
    t.server(false); t.storage(none, 'http://localhost:5222/'); t.frameLoaded();
    vi.advanceTimersByTime(BRIDGE_WAIT_MS);
    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0]![0]).toMatch(/bridge - · served by vite · window · no message within 10 s$/);
  });

  it('says when the opening failed', () => {
    const write = vi.fn();
    const t = startLaunchTimer('@x/a', 'widget', 'open', () => frameWin, write);
    now = 1500; t.fail('NOT_A_DEV_CARTRIDGE');
    // The total runs to the failure: the wait before it is what the line is for.
    expect(write.mock.calls[0]![0]).toMatch(/^\[CARTRIDGE-LAUNCH\] @x\/a total 500 ms · server - .* · failed: NOT_A_DEV_CARTRIDGE$/);
  });

  it('keeps the first load: a second load before the cartridge spoke moves nothing', () => {
    const write = vi.fn();
    const t = startLaunchTimer('@x/a', 'widget', 'open', () => frameWin, write);
    now = 1010; t.server(false); t.storage(none, 'mnemo-plugin://a--1/');
    now = 1500; t.frameLoaded();
    now = 1900; t.frameLoaded();
    now = 2000; postFrom(frameWin);
    expect(write.mock.calls[0]![0]).toContain('frame 490 ms · bridge 500 ms');
  });

  it('stops listening once the line is written', () => {
    const removed = vi.spyOn(window, 'removeEventListener');
    const t = startLaunchTimer('@x/a', 'widget', 'open', () => frameWin, vi.fn());
    t.server(false); t.storage(none, 'mnemo-plugin://a--1/'); t.frameLoaded();
    postFrom(frameWin);
    expect(removed).toHaveBeenCalledWith('message', expect.any(Function));
  });

  it('never lets a line that cannot be written break the opening', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const t = startLaunchTimer('@x/a', 'widget', 'open', () => frameWin, () => { throw new Error('ipc gone'); });
    t.server(false);
    expect(() => t.fail('boom')).not.toThrow();
    expect(err).toHaveBeenCalled();
  });

  it('writes nothing for StrictMode\'s rehearsal mount, but a real close mid-launch is told', () => {
    const write = vi.fn();
    startLaunchTimer('@x/a', 'widget', 'open', () => frameWin, write).dispose();
    expect(write).not.toHaveBeenCalled();
    const t = startLaunchTimer('@x/a', 'widget', 'open', () => frameWin, write);
    now = 1100; t.server(false);
    now = 9000; t.dispose();
    // The 8 s the person waited before closing are the total, not the 100 ms of the server.
    expect(write.mock.calls[0]![0]).toMatch(/^\[CARTRIDGE-LAUNCH\] @x\/a total 8000 ms · server 100 ms .*· closed before it showed$/);
  });
});
