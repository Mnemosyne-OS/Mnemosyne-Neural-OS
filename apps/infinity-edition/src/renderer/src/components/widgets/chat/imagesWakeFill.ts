// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * imagesWakeFill.ts — the image search an answer missed because the image
 * memory was still loading, run again once it is ready (field 2026-12-11:
 * the first question after a launch loads the engine for ~85 s, past the
 * turn's 8 s grace).
 *
 * WAIT, never wake: the engine status is polled until it is warm and no index
 * pass runs, and only then is the search asked. A cold search would load the
 * engine itself (beside a local model) and lift a stop the person set, both of
 * which the chat turn refuses (doc 178). The search covers exactly the vaults
 * the turn would have searched; the turn sent their ids.
 */
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import type { ChatImageResult, Message } from './chatTypes';

export type ImagesWaking = NonNullable<Message['imagesWaking']>;

export type WakeFillOutcome =
  | { state: 'found'; results: ChatImageResult[]; allPaths: string[] }
  | { state: 'none' }
  /** Not ready by the deadline, refused, or broken: the person asks again. */
  | { state: 'gave-up' }
  | { state: 'cancelled' };

export interface WakeFillDeps {
  status(): Promise<{ warm: boolean; indexRunning: boolean } | null>;
  search(req: { query: string; workspaceIds: string[] }): Promise<
    | { state: 'searched'; results: ChatImageResult[]; allPaths: string[] }
    | { state: 'transient' }
    | { state: 'absent' }
    | null
  >;
  sleep(ms: number): Promise<void>;
  now(): number;
}

/** How often the engine status is asked while it loads. */
export const WAKE_POLL_MS = 3_000;
/** The loads measured were 43 s and 85 s; past this the line says « ask again ». */
export const WAKE_DEADLINE_MS = 4 * 60_000;
/** The explorer search refuses longer queries (explorerSearch.ts). */
const MAX_QUERY_CHARS = 300;

/** Waits for the engine, then runs the missed search once. */
export async function waitThenSearch(
  waking: ImagesWaking,
  deps: WakeFillDeps,
  isCancelled: () => boolean,
): Promise<WakeFillOutcome> {
  const query = waking.query.trim();
  if (query.length === 0 || query.length > MAX_QUERY_CHARS || waking.workspaceIds.length === 0) {
    return { state: 'gave-up' };
  }
  const deadline = deps.now() + WAKE_DEADLINE_MS;
  while (deps.now() < deadline) {
    if (isCancelled()) return { state: 'cancelled' };
    const s = await deps.status();
    if (isCancelled()) return { state: 'cancelled' };
    if (s && s.warm && !s.indexRunning) {
      const r = await deps.search({ query, workspaceIds: waking.workspaceIds });
      if (isCancelled()) return { state: 'cancelled' };
      if (r?.state === 'searched') {
        return r.results.length > 0 ? { state: 'found', results: r.results, allPaths: r.allPaths } : { state: 'none' };
      }
      if (r?.state !== 'transient') return { state: 'gave-up' };
    }
    await deps.sleep(WAKE_POLL_MS);
  }
  return { state: 'gave-up' };
}

/** The real engine, through the preload bridge, every call under a deadline (rule 9). */
export const liveWakeFillDeps: WakeFillDeps = {
  async status() {
    try {
      const res = await withIpcTimeout(window.mnemo.theia.status(), 'theia.status');
      return res.success && res.data ? { warm: res.data.warm, indexRunning: res.data.indexRunning } : null;
    } catch (err) {
      console.warn('[CHAT] image memory status unreadable while waiting:', err);
      return null;
    }
  },
  async search(req) {
    try {
      // The search itself waits up to 25 s main-side (explorerSearch.ts).
      const res = await withIpcTimeout(window.mnemo.theia.explorerSearch(req), 'theia.explorerSearch', 30_000);
      if (!res.success || !res.data) {
        console.warn('[CHAT] missed image search refused:', res.error);
        return null;
      }
      const d = res.data;
      if (d.state === 'searched') return { state: 'searched', results: d.results, allPaths: d.allPaths };
      return { state: d.state };
    } catch (err) {
      console.warn('[CHAT] missed image search failed:', err);
      return null;
    }
  },
  sleep: (ms) => new Promise(r => setTimeout(r, ms)),
  now: () => Date.now(),
};
