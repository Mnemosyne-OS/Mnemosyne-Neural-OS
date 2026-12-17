// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * lazyWithRetry.test.tsx — a chunk that can be asked for again.
 *
 * The scenario from the 2026-09-02 log, replayed: the fetch fails, the human
 * presses Retry in the REAL crash screen, and this time the network is asked
 * again. With plain `React.lazy` the third block here fails: the rejection is
 * cached and Retry re-throws it without calling the factory.
 *
 * ⚠️ Two tests here USED to hand a `Failed to fetch dynamically imported
 * module` to a mocked factory and expect the next attempt to succeed. A mock
 * has no module map; a browser does. Probed 2026-09-12 on Chromium 126 against
 * a 500 and against a refused connection: three `import()` calls on the same
 * specifier produced ONE request in the server log, and only a specifier with a
 * fresh query resolved. So the suite was green on a premise the platform
 * denies, and the retry it proved could never have happened in the app. The
 * error class now ends the load at once, and the tests say which failures a
 * second attempt can actually answer.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react';
import { Suspense } from 'react';
import { lazyWithRetry, loadWithRetry, isModuleLoadError, REPLAY_WINDOW_MS } from './lazyWithRetry';
import { ErrorBoundary } from '../components/ui/ErrorBoundary';
import { setLang } from '../i18n/useI18n';

const noSleep = async (_ms: number): Promise<void> => {};

/** What the browser says when the module itself never arrived. */
const NEVER_ARRIVED = () => new TypeError('Failed to fetch dynamically imported module: NotesWidget.tsx');
/** What a chunk that DID arrive says when it throws — retryable. */
const THREW_ONCE = () => new Error('socket hang up');

function Page({ label }: { label: string }): React.JSX.Element {
  return <div>page {label}</div>;
}

beforeEach(() => {
  localStorage.setItem('mnemo_lang', 'en');
  setLang('en');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

describe('loadWithRetry', () => {
  it('returns the first success without sleeping', async () => {
    const sleep = vi.fn(noSleep);
    const factory = vi.fn().mockResolvedValue('ok');
    await expect(loadWithRetry(factory, { sleep })).resolves.toBe('ok');
    expect(factory).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('retries with a growing pause and returns the late success', async () => {
    const sleep = vi.fn(noSleep);
    const factory = vi.fn()
      .mockRejectedValueOnce(new Error('first'))
      .mockRejectedValueOnce(new Error('second'))
      .mockResolvedValue('ok');
    await expect(loadWithRetry(factory, { sleep, delayMs: 100 })).resolves.toBe('ok');
    expect(factory).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([100, 200]);
  });

  it('rethrows the LAST error once the attempts are spent', async () => {
    const factory = vi.fn()
      .mockRejectedValueOnce(new Error('first'))
      .mockRejectedValueOnce(new Error('second'))
      .mockRejectedValueOnce(new Error('third'));
    await expect(loadWithRetry(factory, { sleep: noSleep })).rejects.toThrow('third');
    expect(factory).toHaveBeenCalledTimes(3);
  });

  it('treats a nonsense attempt count as one attempt', async () => {
    const factory = vi.fn().mockRejectedValue(new Error('nope'));
    await expect(loadWithRetry(factory, { attempts: 0, sleep: noSleep })).rejects.toThrow('nope');
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('does NOT retry a module that never arrived, whatever attempts says', async () => {
    // The browser will not fetch that url again in this document, so attempts
    // 2 and 3 would be a second of loader for requests that are never sent.
    const sleep = vi.fn(noSleep);
    const factory = vi.fn().mockRejectedValue(NEVER_ARRIVED());
    await expect(loadWithRetry(factory, { attempts: 5, sleep })).rejects.toThrow(/dynamically imported module/);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('still retries a failure a second request could answer', async () => {
    const factory = vi.fn().mockRejectedValueOnce(THREW_ONCE()).mockResolvedValue('ok');
    await expect(loadWithRetry(factory, { sleep: noSleep })).resolves.toBe('ok');
    expect(factory).toHaveBeenCalledTimes(2);
  });
});

describe('isModuleLoadError', () => {
  it('knows each engine wording for a module that did not load', () => {
    for (const message of [
      'Failed to fetch dynamically imported module: http://localhost:5175/x.tsx',
      'error loading dynamically imported module',
      'Importing a module script failed.',
      'Failed to load module script: Expected a JavaScript module script but the server '
        + 'responded with a MIME type of "text/html".',
    ]) {
      expect(isModuleLoadError(new TypeError(message))).toBe(true);
    }
  });

  it('does not claim a crash that happened INSIDE a loaded module', () => {
    // The consequence of a false positive is a window whose Retry disappears
    // for an ordinary bug, so the match is on phrases, not on "module".
    for (const message of [
      'Cannot read properties of undefined (reading "module")',
      'Module not found: some bundler complaint',
      'socket hang up',
      '',
    ]) {
      expect(isModuleLoadError(new Error(message))).toBe(false);
    }
    expect(isModuleLoadError(null)).toBe(false);
    expect(isModuleLoadError({ message: 'Failed to fetch dynamically imported module' })).toBe(false);
  });
});

describe('lazyWithRetry', () => {
  it('renders like React.lazy when the chunk loads', async () => {
    const factory = vi.fn().mockResolvedValue({ default: Page });
    const Lazy = lazyWithRetry(factory, { sleep: noSleep });
    render(<Suspense fallback={<div>loading</div>}><Lazy label="one" /></Suspense>);
    expect(await screen.findByText('page one')).toBeTruthy();
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('survives a hiccup without the boundary ever seeing it', async () => {
    const factory = vi.fn()
      .mockRejectedValueOnce(THREW_ONCE())
      .mockResolvedValue({ default: Page });
    const Lazy = lazyWithRetry(factory, { sleep: noSleep });
    render(
      <ErrorBoundary fallbackLabel="Spatial Canvas">
        <Suspense fallback={<div>loading</div>}><Lazy label="two" /></Suspense>
      </ErrorBoundary>,
    );
    expect(await screen.findByText('page two')).toBeTruthy();
    expect(screen.queryByTestId('error-boundary-retry')).toBeNull();
  });

  it('asks the network AGAIN when the human presses Retry', async () => {
    // Every attempt of the first load fails; the load the human triggers
    // succeeds. A retryable class on purpose: for a module that never arrived
    // the crash screen draws no Retry to press (see ErrorBoundary.test).
    let calls = 0;
    const factory = vi.fn(async () => {
      calls += 1;
      if (calls <= 3) throw THREW_ONCE();
      return { default: Page };
    });
    // A clock this test moves by hand: React's replay happens at the same
    // instant as the throw, the human's press comes well after.
    let clock = 0;
    const Lazy = lazyWithRetry(factory, { attempts: 3, sleep: noSleep, now: () => clock });
    render(
      <ErrorBoundary fallbackLabel="Spatial Canvas">
        <Suspense fallback={<div>loading</div>}><Lazy label="three" /></Suspense>
      </ErrorBoundary>,
    );
    const retry = await screen.findByTestId('error-boundary-retry');
    // One load, three attempts, and React's replay saw the SAME error: no 4th fetch.
    expect(factory).toHaveBeenCalledTimes(3);

    clock = REPLAY_WINDOW_MS + 1;
    await act(async () => { fireEvent.click(retry); });
    expect(await screen.findByText('page three')).toBeTruthy();
    expect(factory).toHaveBeenCalledTimes(4);
  });

  it('rethrows to a Retry pressed inside the replay window, without fetching', async () => {
    // The guard on the window: a render this soon is treated as React's own
    // replay. Fetching here is how the first draft looped forever.
    const factory = vi.fn().mockRejectedValue(THREW_ONCE());
    let clock = 0;
    const Lazy = lazyWithRetry(factory, { attempts: 1, sleep: noSleep, now: () => clock });
    render(
      <ErrorBoundary fallbackLabel="Spatial Canvas">
        <Suspense fallback={<div>loading</div>}><Lazy label="five" /></Suspense>
      </ErrorBoundary>,
    );
    const retry = await screen.findByTestId('error-boundary-retry');
    expect(factory).toHaveBeenCalledTimes(1);
    clock = REPLAY_WINDOW_MS - 1;
    await act(async () => { fireEvent.click(retry); });
    expect(await screen.findByTestId('error-boundary-retry')).toBeTruthy();
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('starts a fresh load when the rejection landed while nothing was mounted', async () => {
    // The widget is closed during the retry pause; the rejection lands with no
    // render to throw it. A mount minutes later must fetch, not replay it.
    let reject: (e: unknown) => void = () => {};
    let calls = 0;
    const factory = vi.fn(() => {
      calls += 1;
      if (calls === 1) return new Promise<{ default: typeof Page }>((_r, rej) => { reject = rej; });
      return Promise.resolve({ default: Page });
    });
    let clock = 0;
    const Lazy = lazyWithRetry(factory, { attempts: 1, sleep: noSleep, now: () => clock });
    const first = render(<Suspense fallback={<div>loading</div>}><Lazy label="six" /></Suspense>);
    expect(screen.getByText('loading')).toBeTruthy();
    first.unmount();
    await act(async () => { reject(new TypeError('Failed to fetch dynamically imported module')); });
    clock = REPLAY_WINDOW_MS + 1;
    render(
      <ErrorBoundary fallbackLabel="Spatial Canvas">
        <Suspense fallback={<div>loading</div>}><Lazy label="six" /></Suspense>
      </ErrorBoundary>,
    );
    expect(await screen.findByText('page six')).toBeTruthy();
    expect(screen.queryByTestId('error-boundary-retry')).toBeNull();
    expect(factory).toHaveBeenCalledTimes(2);
  });
  it('shows the crash screen with the error that stood after the retries', async () => {
    const factory = vi.fn().mockRejectedValue(new TypeError('Failed to fetch dynamically imported module: x.tsx'));
    const Lazy = lazyWithRetry(factory, { sleep: noSleep, name: 'x' });
    render(
      <ErrorBoundary fallbackLabel="Spatial Canvas">
        <Suspense fallback={<div>loading</div>}><Lazy label="four" /></Suspense>
      </ErrorBoundary>,
    );
    await waitFor(() => expect(screen.getByText(/Failed to fetch dynamically imported module: x\.tsx/)).toBeTruthy());
  });
});
