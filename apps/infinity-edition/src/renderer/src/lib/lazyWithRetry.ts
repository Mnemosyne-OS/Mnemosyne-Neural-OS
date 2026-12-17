// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * lazyWithRetry — a `React.lazy` whose chunk can be asked for AGAIN.
 *
 * Measured 2026-09-02, in the app log: the canvas restored its windows five
 * seconds after a dev restart, two chunks (Chat, Settings › Profile) failed to
 * fetch at the same second, and seven presses on Retry over two minutes logged
 * seven times the same error. Nothing was broken on disk — both modules served
 * 200 a minute later. `React.lazy` keeps the REJECTED promise in the lazy
 * object itself, so a re-mount replays the rejection and never touches the
 * network: the Retry button looked dead because, for this failure, it was.
 *
 * Two answers, both here:
 *
 * 1. The load itself retries, with a growing pause, before it gives up. A
 *    server that is restarting is usually back within a second.
 * 2. When it does give up, the error is thrown ONCE to the boundary, and the
 *    next render that comes later — a press on Retry in the crash screen, the
 *    window being reopened — starts a fresh load, which fetches again.
 *
 * ⚠️ Measured 2026-09-12 in a real browser, and answer 1 does NOT hold for the
 * failure it was written for. The browser caches a failed module UNDER React,
 * in the document's module map: a second `import()` of the SAME specifier never
 * reaches the network. Probed on Chromium 126 against both shapes this app
 * meets — a 500 from the dev server, and a refused connection while it restarts
 * — three attempts 700 ms apart produced ONE request in the server log, and
 * only a specifier carrying a fresh query resolved. So the pause length was
 * never the question: the first attempt is the only one that is sent, and the
 * cures are a different url or a window reload. `loadWithRetry` stops on this
 * error class rather than spend a second of pauses on requests that do not
 * leave the page, and `isModuleLoadError` lets a crash screen drop the button
 * that cannot work. Answer 2 stands — it is what lets a REOPENED window try
 * again, and in dev the specifier it asks for may by then carry Vite's own
 * `?t=` stamp — but it is not a promise that the same url will suddenly load.
 *
 * ⚠️ "Later" is measured, not assumed. After a thrown render React replays the
 * render synchronously before settling on the boundary; that replay must see
 * the SAME error, or the boundary never shows and the chunk is fetched in a
 * loop (the first draft of this file did exactly that, caught by its test). A
 * render inside `REPLAY_WINDOW_MS` of the throw is React's; one after it is a
 * human's. No human presses Retry within a second of the screen appearing, and
 * React never re-renders a caught subtree on its own, so the window cannot
 * turn into a loop.
 *
 * Hand-rolled rather than wrapping `React.lazy`, because the reset has to
 * happen between the rejection and the throw, where `lazy` gives no seam.
 * Suspense is driven the way `lazy` drives it: a thrown thenable while the
 * chunk is pending (React 18).
 *
 * Plain `.ts` on purpose — `createElement`, no JSX — so the file exports
 * functions and nothing React Fast Refresh would treat as a component.
 *
 * @module lib/lazyWithRetry
 */
import { createElement, type ComponentProps, type ComponentType } from 'react';

export const DEFAULT_ATTEMPTS = 3;
export const DEFAULT_DELAY_MS = 400;
/** A render this soon after the throw is React's replay, not a person. */
export const REPLAY_WINDOW_MS = 1000;

export interface LazyRetryOptions {
  /**
   * Fetch attempts per load, ≥ 1 — spent only on errors a second request could
   * answer. A module that failed to fetch is not one of them (see the header):
   * that error ends the load on the first attempt, whatever this says.
   */
  attempts?: number;
  /** Pause before attempt n+1 is `delayMs × n`. */
  delayMs?: number;
  /** Shown in React DevTools and in the retry warning. */
  name?: string;
  /** Injected so a test never waits on a real clock. */
  sleep?: (ms: number) => Promise<void>;
  /** Injected so a test can stand on either side of the replay window. */
  now?: () => number;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * The engines' wording for "this module did not load". Phrases, not a loose
 * match on "module": a chunk that loaded and then threw `Cannot read
 * properties of undefined` is a bug in the chunk, and must stay retryable and
 * keep its Retry button.
 *
 * Chromium says "Failed to fetch dynamically imported module" for a fetch that
 * failed and "Failed to load module script" when the response was served with
 * the wrong MIME type; Firefox says "error loading dynamically imported
 * module"; Safari says "Importing a module script failed".
 */
const MODULE_LOAD_MESSAGE =
  /(failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|failed to load module script)/i;

/**
 * Whether this error is the browser refusing a module, rather than something a
 * loaded module did. Its consequence is the point: the document's module map
 * remembers the failure, so asking for the same url again is not a retry, it is
 * the same rejection handed back without a request (header, 2026-09-12). Only a
 * new url or a window reload clears it.
 */
export function isModuleLoadError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  return MODULE_LOAD_MESSAGE.test(message);
}

/**
 * Runs `factory` until it resolves or `attempts` is spent. Rethrows the LAST
 * error — the one the human would see is the one that stood after the retries,
 * not the first hiccup.
 */
export async function loadWithRetry<T>(
  factory: () => Promise<T>,
  opts: LazyRetryOptions = {},
): Promise<T> {
  const attempts = Math.max(1, Math.floor(opts.attempts ?? DEFAULT_ATTEMPTS));
  const delayMs = Math.max(0, opts.delayMs ?? DEFAULT_DELAY_MS);
  const sleep = opts.sleep ?? defaultSleep;
  let lastError: unknown;
  for (let n = 1; n <= attempts; n++) {
    try {
      return await factory();
    } catch (err) {
      lastError = err;
      if (isModuleLoadError(err)) {
        // Not a pause away from working: the browser has this url down as
        // failed and will not ask for it again in this document. Say so once
        // and give the error to the boundary now, instead of holding the
        // window on a loader for attempts that are never sent.
        console.warn(
          `[lazyWithRetry] ${opts.name ?? 'chunk'} did not load, and the browser will not fetch this url again in this page — reload the window:`,
          err instanceof Error ? err.message : String(err),
        );
        break;
      }
      if (n < attempts) {
        console.warn(
          `[lazyWithRetry] ${opts.name ?? 'chunk'} failed to load (attempt ${n}/${attempts}), retrying:`,
          err instanceof Error ? err.message : String(err),
        );
        await sleep(delayMs * n);
      }
    }
  }
  throw lastError;
}

type ChunkState<T> =
  | { status: 'idle' }
  | { status: 'pending'; promise: Promise<void> }
  | { status: 'ready'; component: T }
  | { status: 'rejected'; error: unknown; rejectedAt: number; thrownAt: number | null };

/**
 * Drop-in for `lazy(() => import(...))`. Same props, same Suspense contract.
 *
 * Generic on the COMPONENT, as `React.lazy` is, not on its props: a factory
 * written `.then(m => ({ default: m.X }))` only infers when the module's
 * default is the thing being matched.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  opts: LazyRetryOptions = {},
): ComponentType<ComponentProps<T>> {
  type P = ComponentProps<T>;
  const now = opts.now ?? Date.now;
  let state: ChunkState<T> = { status: 'idle' };

  const begin = (): Extract<ChunkState<T>, { status: 'pending' }> => {
    const promise = loadWithRetry(factory, opts).then(
      (mod) => { state = { status: 'ready', component: mod.default }; },
      (error: unknown) => { state = { status: 'rejected', error, rejectedAt: now(), thrownAt: null }; },
    );
    return { status: 'pending', promise };
  };

  function LazyRetry(props: P) {
    // Read once into a local: the closures above reassign `state`, and the
    // narrowing below has to hold on a value nothing else can move.
    let s: ChunkState<T> = state;
    if (s.status === 'rejected' && now() - (s.thrownAt ?? s.rejectedAt) > REPLAY_WINDOW_MS) {
      // A render well after the boundary saw the error — or well after a
      // rejection nobody was mounted to throw (the widget was closed during
      // the retry pause): someone asked again, and gets a fresh load, not the
      // old error.
      s = { status: 'idle' };
    }
    if (s.status === 'idle') s = begin();
    state = s;
    if (s.status === 'pending') throw s.promise;
    if (s.status === 'rejected') {
      if (s.thrownAt === null) s.thrownAt = now();
      throw s.error;
    }
    return createElement(s.component as ComponentType<P>, props);
  }
  LazyRetry.displayName = `LazyRetry(${opts.name ?? 'chunk'})`;
  return LazyRetry;
}
