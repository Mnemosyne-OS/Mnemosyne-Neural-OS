// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * devServerLease.ts — who still wants a cartridge's dev server, in THIS window.
 *
 * The widget and the standalone host started the server on mount and stopped
 * it on unmount. React StrictMode (dev) runs every effect mount → cleanup →
 * mount, so each cartridge open spawned `pnpm run dev:cartridge`, taskkilled it
 * while Vite was still loading its config ("The service was stopped", exit 1),
 * then spawned it again (observed 2026-10-07 on mnemo-breach). Two widgets of
 * the same cartridge on one board had the same defect without StrictMode:
 * closing one killed the server the other was showing.
 *
 * So a start takes a lease, an unmount returns it, and the stop is sent only
 * when the LAST lease is returned and nobody takes a new one within
 * `STOP_GRACE_MS`. A StrictMode remount does not need the grace: its cleanup
 * and its re-mount run in the same synchronous pass, so the new lease cancels
 * the pending stop before any timer can fire. The grace is for a human who
 * closes a cartridge and reopens it right away.
 *
 * Scope: one renderer. Across windows, main keeps the set of windows that
 * hold each server (PluginManager.devHolders): the stop sent here is a
 * release for THIS window, and main kills only when no window holds it. A
 * window closed by its cross is released by main on `destroyed`. The
 * standalone host still releases an extra window with `stop: false`.
 */

import { withIpcTimeout } from './ipcTimeout';

/** Long enough for an unmount → mount pair, short enough that a closed
 *  cartridge does not keep its Vite alive for long. */
export const STOP_GRACE_MS = 1_500;

/** Above main's own 30 s port poll (PluginManager.startDevServer) plus the
 *  port probe and the spawn. A store app's own server first waits for the
 *  person's answer to a native question (doc 201): the ceiling covers a
 *  human reading it too. */
export const START_CEILING_MS = 180_000;

type StartResult = Awaited<ReturnType<typeof window.mnemo.plugins.startDevServer>>;

const leases = new Map<string, number>();
const pendingStops = new Map<string, ReturnType<typeof setTimeout>>();

/** Take a lease and ask main for the server (main reuses one already spawned). */
export function acquireDevServer(pluginId: string): Promise<StartResult> {
  const pending = pendingStops.get(pluginId);
  if (pending !== undefined) {
    clearTimeout(pending);
    pendingStops.delete(pluginId);
  }
  leases.set(pluginId, (leases.get(pluginId) ?? 0) + 1);
  return withIpcTimeout(window.mnemo.plugins.startDevServer(pluginId), 'plugins.startDevServer', START_CEILING_MS);
}

/**
 * Return a lease. When it was the last one and `stop` is true, the server is
 * stopped after the grace period unless a new lease arrives first.
 */
export function releaseDevServer(pluginId: string, opts: { stop?: boolean; tag?: string } = {}): void {
  const tag = opts.tag ?? 'devServerLease';
  const held = leases.get(pluginId) ?? 0;
  // A release without a lease (a cleanup that ran before its async start
  // ever acquired) must not schedule a stop for someone else's server.
  if (held === 0) return;
  const left = held - 1;
  if (left > 0) {
    leases.set(pluginId, left);
    return;
  }
  leases.delete(pluginId);
  if (opts.stop === false || pendingStops.has(pluginId)) return;

  const timer = setTimeout(() => {
    pendingStops.delete(pluginId);
    if ((leases.get(pluginId) ?? 0) > 0) return;
    console.info(`[${tag}] Stopping dev server for ${pluginId}...`);
    withIpcTimeout(window.mnemo.plugins.stopDevServer(pluginId), 'plugins.stopDevServer').catch((err) => {
      console.error(`[${tag}] Error stopping dev server for ${pluginId}:`, err);
    });
  }, STOP_GRACE_MS);
  pendingStops.set(pluginId, timer);
}

/** Test seam: forget every lease and cancel pending stops. */
export function resetDevServerLeasesForTests(): void {
  for (const timer of pendingStops.values()) clearTimeout(timer);
  pendingStops.clear();
  leases.clear();
}
