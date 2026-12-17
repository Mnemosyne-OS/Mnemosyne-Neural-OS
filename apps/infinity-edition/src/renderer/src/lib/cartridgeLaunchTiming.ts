// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cartridgeLaunchTiming.ts — one line in the main log per cartridge opening,
 * with the time each step took.
 *
 *   [CARTRIDGE-LAUNCH] <id> total 2140 ms · server 12 ms · storage 3 ms (none)
 *     · frame 1630 ms · bridge 495 ms · served by protocol · widget
 *
 * Why it exists: on 2026-12-03 a slow opening could only be dated from the
 * agent door's own journal (open + ready + one action), and nothing said when
 * a cartridge first painted, nor when its storage copy (doc 287) began. Each
 * step is the time since the previous one ended, measured with
 * `performance.now()` in the renderer, so the line is right even when the
 * main process writes it late.
 *
 * Steps, in order:
 *  - server:  `plugins.startDevServer` answered (instant for static files,
 *             Vite or a store app's own server otherwise);
 *  - storage: `ensureCartridgeStorage` resolved (the one-time origin copy,
 *             with its own breakdown in brackets);
 *  - frame:   the cartridge frame's first `load` event;
 *  - bridge:  the first message the cartridge document posted to the shell
 *             (its SDK saying hello, or a first request). A cartridge that
 *             never speaks leaves `bridge -` after BRIDGE_WAIT_MS.
 *
 * `window.mnemo.logs.note` is the only renderer path into the main log file:
 * `console.*` stays in DevTools (logHandlers, logs:note).
 *
 * @module lib/cartridgeLaunchTiming
 */
import type { StorageTiming } from './cartridgeOriginCopy';

/** How long after its frame loaded a cartridge may stay silent before the line is written without it. */
export const BRIDGE_WAIT_MS = 10_000;
/** An unmount sooner than this, with no step done, is React StrictMode's rehearsal: no line. */
const REHEARSAL_MS = 250;

/** Where the cartridge's files come from. */
export type ServedBy = 'protocol' | 'vite' | 'server';
/** Which host opened it: a window on the board, or a detached window. */
export type LaunchHost = 'widget' | 'window';

/** What the opening reports, step by step (absolute `performance.now()` stamps). */
export interface LaunchMarks {
  t0: number;
  server?: number;
  servedBy?: ServedBy;
  storage?: number;
  storageTiming?: StorageTiming;
  frame?: number;
  bridge?: number;
}

/** The handle a host keeps for one opening. */
export interface LaunchTimer {
  /** `startDevServer` answered; `ownServer` when main runs a store app's own server (doc 201). */
  server(ownServer: boolean): void;
  /** `ensureCartridgeStorage` resolved for the URL the frame will load. */
  storage(t: StorageTiming, frameUrl: string): void;
  /** The frame fired `load` (only the first one counts). */
  frameLoaded(): void;
  /** The opening failed before the cartridge showed. */
  fail(reason: string): void;
  /** The host unmounted: writes the line if it was not written yet. */
  dispose(): void;
}

/** Which server a URL points at; `ownServer` is a store app's own server (doc 201). */
export function servedByOf(url: string, ownServer: boolean): ServedBy {
  if (ownServer) return 'server';
  return /^https?:\/\//i.test(url) ? 'vite' : 'protocol';
}

const ms = (a: number | undefined, b: number | undefined): string =>
  a === undefined || b === undefined ? '-' : `${Math.max(0, Math.round(b - a))} ms`;

/** The storage step's own breakdown, short: only the parts that cost something. */
export function formatStorage(t: StorageTiming | undefined): string {
  if (!t) return '';
  const parts = [`queue ${Math.round(t.queueMs)}`, `ask ${Math.round(t.askMs)}`];
  if (t.busyMs > 0) parts.push(`busy ${Math.round(t.busyMs)}`);
  if (t.attempts > 0) parts.push(`export ${Math.round(t.exportMs)}`, `import ${Math.round(t.importMs)}`);
  if (t.attempts > 1) parts.push(`${t.attempts} attempts`);
  return ` (${t.outcome}: ${parts.join(' · ')})`;
}

/**
 * The line, from the marks. Each step is measured from the end of the one
 * before it; a message the cartridge posted before its `load` event counts
 * as 0 ms after the frame. An opening that failed or was closed (`ending.at`)
 * counts its total up to that moment: the wait the person gave up on is the
 * number the line exists for.
 */
export function formatLaunchLine(
  pluginId: string,
  host: LaunchHost,
  kind: 'open' | 'reload',
  m: LaunchMarks,
  ending: { reason?: string; at?: number } = {},
): string {
  const bridgeAt = m.bridge !== undefined && m.frame !== undefined ? Math.max(m.bridge, m.frame) : m.bridge;
  const last = ending.at ?? bridgeAt ?? m.frame ?? m.storage ?? m.server;
  const total = last === undefined ? '-' : `${Math.round(last - m.t0)} ms`;
  const bridge = m.frame === undefined ? '-' : m.bridge === undefined ? '-' : ms(m.frame, bridgeAt);
  return [
    `[CARTRIDGE-LAUNCH] ${pluginId} total ${total}`,
    `server ${ms(m.t0, m.server)}`,
    `storage ${ms(m.server, m.storage)}${formatStorage(m.storageTiming)}`,
    `frame ${ms(m.storage, m.frame)}`,
    `bridge ${bridge}`,
    `served by ${m.servedBy ?? '-'}`,
    `${host}${kind === 'reload' ? ' reload' : ''}${ending.reason ? ` · ${ending.reason}` : ''}`,
  ].join(' · ');
}

/**
 * Starts timing one opening. The timer listens for the frame's first message
 * itself, so the plugin bridge (whose effects are pinned by
 * cartridgeSdkDrift) is left untouched.
 *
 * @param pluginId - The cartridge
 * @param host - The host that opens it
 * @param kind - A first open, or a remount of the same window (update, Reload)
 * @param frameWindow - Reads the frame's window at message time
 * @param write - Where the line goes (the main log by default)
 */
export function startLaunchTimer(
  pluginId: string,
  host: LaunchHost,
  kind: 'open' | 'reload',
  frameWindow: () => Window | null | undefined,
  write: (line: string) => void = (line) => window.mnemo?.logs?.note?.(line),
): LaunchTimer {
  const marks: LaunchMarks = { t0: performance.now() };
  let ownServer = false;
  let written = false;
  let bridgeTimer: ReturnType<typeof setTimeout> | null = null;

  const onMessage = (event: MessageEvent) => {
    if (marks.bridge !== undefined) return;
    const frame = frameWindow();
    if (!frame || event.source !== frame) return;
    if (!event.data || typeof event.data !== 'object' || typeof (event.data as { type?: unknown }).type !== 'string') return;
    marks.bridge = performance.now();
    if (marks.frame !== undefined) finish();
  };
  window.addEventListener('message', onMessage);

  /** `endedEarly`: a failure or a close, whose total runs to now. */
  function finish(reason?: string, endedEarly = false): void {
    if (written) return;
    written = true;
    window.removeEventListener('message', onMessage);
    if (bridgeTimer !== null) { clearTimeout(bridgeTimer); bridgeTimer = null; }
    try {
      const ending = { ...(reason ? { reason } : {}), ...(endedEarly ? { at: performance.now() } : {}) };
      write(formatLaunchLine(pluginId, host, kind, marks, ending));
    } catch (err) {
      // The line is telemetry: losing it must never break the opening it describes.
      console.error('[CARTRIDGE-LAUNCH] line not written:', err);
    }
  }

  return {
    server(own) {
      if (marks.server !== undefined) return;
      marks.server = performance.now();
      ownServer = own;
    },
    storage(t, frameUrl) {
      if (marks.storage !== undefined) return;
      marks.storage = performance.now();
      marks.storageTiming = t;
      marks.servedBy = servedByOf(frameUrl, ownServer);
    },
    frameLoaded() {
      if (marks.frame !== undefined || written) return;
      marks.frame = performance.now();
      if (marks.bridge !== undefined) { finish(); return; }
      bridgeTimer = setTimeout(() => finish(`no message within ${BRIDGE_WAIT_MS / 1000} s`), BRIDGE_WAIT_MS);
    },
    fail(reason) {
      finish(`failed: ${reason.slice(0, 120)}`, true);
    },
    dispose() {
      if (written) return;
      const rehearsal = marks.server === undefined && performance.now() - marks.t0 < REHEARSAL_MS;
      if (rehearsal) {
        written = true;
        window.removeEventListener('message', onMessage);
        return;
      }
      finish(marks.frame === undefined ? 'closed before it showed' : 'closed before it spoke', true);
    },
  };
}
