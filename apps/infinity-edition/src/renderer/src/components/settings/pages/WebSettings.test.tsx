// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WebSettings.test.tsx — the Docker verdict is re-measured while the page is
 * open (sweep G24), and never by two probes at once.
 *
 * Field, 2026-09-05: the probe ran once, on mount. Tony opened the page, read
 * the verdict, started Docker Desktop, and the page kept the verdict of the
 * instant of mount until he left and came back. The panel's own test covers
 * the button and the stamp; THIS one covers the wiring — the timer, when it
 * rests, and the refusal to stack probes — because every piece can be green
 * while the seam between them is what the field found.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react';
import WebSettings from './WebSettings';
import { DOCKER_REPOLL_MS } from './web/dockerRecheck';

type Fn = ReturnType<typeof vi.fn>;
const web = () => (window as unknown as { mnemo: { web: { searxngStatus: Fn; getConfig: Fn } } }).mnemo.web;

const searxngCfg = { enabled: true, provider: 'searxng', searxngUrl: 'http://127.0.0.1:8888', maxResults: 5, reformulate: true, depth: 'fast', strictRelevance: true, triggerWords: [] };
const status = (docker: string) => ({ success: true, data: { docker, container: 'absent', url: 'http://127.0.0.1:8888' } });

/** Let the config promise and the first probe settle under fake timers. */
const settle = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); }); };

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useFakeTimers();
  localStorage.setItem('mnemo_lang', 'en');
  web().getConfig.mockResolvedValue({ success: true, data: searxngCfg });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the Docker verdict is re-measured while the page is open (G24)', () => {
  it('probes again after the interval while Docker is not ready', async () => {
    web().searxngStatus.mockResolvedValue(status('no-daemon'));
    render(<WebSettings />);
    await settle();
    expect(web().searxngStatus).toHaveBeenCalledTimes(1);

    await act(async () => { vi.advanceTimersByTime(DOCKER_REPOLL_MS); });
    await settle();
    expect(web().searxngStatus).toHaveBeenCalledTimes(2);
  });

  it('rests once Docker is ready — the button remains the way to look again', async () => {
    web().searxngStatus.mockResolvedValue(status('ready'));
    render(<WebSettings />);
    await settle();
    expect(web().searxngStatus).toHaveBeenCalledTimes(1);

    await act(async () => { vi.advanceTimersByTime(DOCKER_REPOLL_MS * 3); });
    await settle();
    expect(web().searxngStatus).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('searxng-docker-recheck'));
    await settle();
    expect(web().searxngStatus).toHaveBeenCalledTimes(2);
  });

  it('never stacks a second probe on one still in flight', async () => {
    // The first probe never answers within the window: the interval and the
    // button must both wait for it, not pile up (the main-side probe is
    // bounded at 15 s, longer than the interval).
    let release: (v: unknown) => void = () => {};
    web().searxngStatus.mockImplementationOnce(() => new Promise(res => { release = res; }));
    render(<WebSettings />);
    await settle();
    expect(web().searxngStatus).toHaveBeenCalledTimes(1);

    await act(async () => { vi.advanceTimersByTime(DOCKER_REPOLL_MS * 2); });
    await settle();
    expect(web().searxngStatus).toHaveBeenCalledTimes(1);

    const recheck = screen.getByTestId('searxng-docker-recheck') as HTMLButtonElement;
    expect(recheck.disabled).toBe(true);
    fireEvent.click(recheck);
    expect(web().searxngStatus).toHaveBeenCalledTimes(1);

    web().searxngStatus.mockResolvedValue(status('no-daemon'));
    await act(async () => { release(status('no-daemon')); });
    await settle();
    expect(recheck.disabled).toBe(false);
    expect(screen.getByTestId('searxng-docker-checked-at')).toBeTruthy();
  });

  it('claims no time until a probe has answered, and keeps the last good stamp over a failed one', async () => {
    let release: (v: unknown) => void = () => {};
    web().searxngStatus.mockImplementationOnce(() => new Promise(res => { release = res; }));
    render(<WebSettings />);
    await settle();
    expect(screen.queryByTestId('searxng-docker-checked-at')).toBeNull();

    await act(async () => { release(status('no-daemon')); });
    await settle();
    const first = screen.getByTestId('searxng-docker-checked-at').textContent;

    web().searxngStatus.mockRejectedValueOnce(new Error('ipc down'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await act(async () => { vi.advanceTimersByTime(DOCKER_REPOLL_MS); });
    await settle();
    expect(warn).toHaveBeenCalled();
    expect(screen.getByTestId('searxng-docker-checked-at').textContent).toBe(first);
    warn.mockRestore();
  });

  it('stops looking when the page goes away', async () => {
    web().searxngStatus.mockResolvedValue(status('no-daemon'));
    const { unmount } = render(<WebSettings />);
    await settle();
    unmount();
    await act(async () => { vi.advanceTimersByTime(DOCKER_REPOLL_MS * 3); });
    expect(web().searxngStatus).toHaveBeenCalledTimes(1);
  });
});
