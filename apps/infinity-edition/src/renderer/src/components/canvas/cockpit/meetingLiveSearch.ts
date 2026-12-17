// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * meetingLiveSearch — the two searches a pill of the live card asks for
 * (doc 154 lot 9), each on a click and only on a click.
 *
 *  1. The MEMORY (`memory:recallLocal`, kind `term`): local, free, never a
 *     MAXIMUM vault, every line with its source (lot 1's door). The click is
 *     the consent, so an embedder off this machine is allowed (doc 154 §1.1).
 *  2. The WEB, on its own button: the person's web search as set in
 *     Settings › Web (`web:search`), with the pill as the PREPARED query, so
 *     no model rewrites it (doc 154 §0: no model where retrieval suffices).
 *     When web search is off, nothing is sent: the card offers the capture
 *     browser on the engine the person chose there, as another click.
 *
 * 🚨 Nothing here runs by itself. What the other participants say would leave
 * for a search engine; the pill clicked by the person is the consent, one
 * pill at a time (doc 154 §9). Pinned by `meetingLiveNoAutoWeb.drift.test.ts`.
 *
 * @module canvas/cockpit/meetingLiveSearch
 */
import { withIpcTimeout } from '../../../lib/ipcTimeout';

/**
 * What the memory said about a term.
 *
 * `withheld` (vaults kept back for their protection) is kept in the answer and
 * NEVER drawn: the lot 1 rule (doc 154 §1.1), and here a meeting screen is
 * often a SHARED screen — « 1 coffre protégé » would tell the room that a
 * private vault speaks of what was just said.
 */
export type TermRecall =
  | { status: 'lines'; lines: RecallLineDTO[]; withheld: number }
  | { status: 'error'; error: string };

/** How many memory lines a pill shows. */
export const TERM_RECALL_LIMIT = 4;
/** How many web results a pill shows. */
export const TERM_WEB_LIMIT = 5;
/**
 * The web search's own legs are bounded in main (15 s the search, 12 s each
 * page read in deep mode); this one bounds the whole round trip above them.
 */
export const TERM_WEB_TIMEOUT_MS = 30_000;

/** Ask the memory about a term heard in the meeting. */
export async function recallTerm(term: string): Promise<TermRecall> {
  try {
    const res = await withIpcTimeout(
      window.mnemo.memory.recallLocal({ kind: 'term', text: term, limit: TERM_RECALL_LIMIT }),
      'memory.recallLocal',
    );
    if (res?.success && res.data) return { status: 'lines', lines: res.data.lines, withheld: res.data.withheld };
    return { status: 'error', error: res?.error ?? 'NO_DATA' };
  } catch (err) {
    return { status: 'error', error: err instanceof Error ? err.message : 'RECALL_FAILED' };
  }
}

/** One web result, with what the card says of its source. */
export interface TermWebResult {
  title: string;
  url: string;
  snippet: string;
  /** The page's host, or the URL when it does not parse. */
  host: string;
}

/** What the web said about a term. */
export type TermWeb =
  | { status: 'results'; results: TermWebResult[]; provider: string; readAt: number }
  /** Web search is off in Settings › Web: nothing was sent. */
  | { status: 'off' }
  | { status: 'error'; error: string };

/**
 * The page's host, for the source line of a result (« aws.amazon.com · lu à … »).
 *
 * The catch falls back to the URL itself ON PURPOSE: an engine that returns a
 * URL `new URL` cannot parse still names a page, and the full string is a
 * more honest source than no source.
 */
export function hostOf(url: string): string {
  try { return new URL(url).hostname || url; }
  catch { return url; }
}

/** Search the web for a term, as the person set web search up. */
export async function searchTermOnWeb(term: string, now: () => number = Date.now): Promise<TermWeb> {
  try {
    const cfg = await withIpcTimeout(window.mnemo.web.getConfig(), 'web.getConfig');
    if (!cfg?.success || !cfg.data) return { status: 'error', error: cfg?.error ?? 'NO_CONFIG' };
    // 🎭 Off is not a failure and sends NOTHING: the card offers the browser instead.
    if (!cfg.data.enabled) return { status: 'off' };
    // The pill is the prepared query: main skips its model rewrite.
    const res = await withIpcTimeout(window.mnemo.web.search(term, term), 'web.search', TERM_WEB_TIMEOUT_MS);
    if (!res?.success || !res.data) return { status: 'error', error: res?.error ?? 'NO_DATA' };
    return {
      status: 'results',
      provider: res.data.provider,
      readAt: now(),
      results: res.data.results.slice(0, TERM_WEB_LIMIT).map((r) => ({
        // The engine's own snippet, bounded: the card is a glance, the page is one click away.
        title: r.title, url: r.url, snippet: r.snippet.slice(0, 160), host: hostOf(r.url),
      })),
    };
  } catch (err) {
    return { status: 'error', error: err instanceof Error ? err.message : 'WEB_FAILED' };
  }
}

/**
 * Open a page, or a search on the browser's chosen engine, in the capture
 * browser (doc 87). Answers the failure code, or null when it opened.
 */
export async function openInCaptureBrowser(urlOrTerm: string): Promise<string | null> {
  try {
    const res = await withIpcTimeout(window.mnemo.capture.browserOpen({ url: urlOrTerm }), 'capture.browserOpen');
    // 🎭 A preload that answers nothing is an unknown, never a failure.
    if (res && res.success === false) return res.error ?? 'OPEN_FAILED';
    return null;
  } catch (err) {
    console.warn('[MEETING-LIVE] browser open failed:', err instanceof Error ? err.message : err);
    return 'OPEN_FAILED';
  }
}
