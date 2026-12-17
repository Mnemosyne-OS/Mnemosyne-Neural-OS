// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbReviewLive — the voice-command review, live (doc 207 §11.8).
 *
 * Every sentence the orb HEARD (never a typed one, never the agent door's
 * simulated turns) is noted here the moment it is routed: what the orb did
 * with it, then, for a sentence nobody acted on, the decision model's verdict
 * when main answers. The review window's far view draws this feed, so the
 * person can speak to the orb and watch each step land.
 *
 * Renderer memory only, the last few turns since the app started: the
 * notebook on disk (main) keeps what was listed; this keeps what happened.
 *
 * @module lib/orbReviewLive
 */

/** What main's `orbNotebook:observe` answers, as the preload types it. */
export type ObserveAnswer = {
  success: boolean;
  error?: string;
  data?: { skipped: string } | { kind: string; confidence: number; flagged: boolean };
};

/** One heard sentence and what became of it. */
export interface LiveTurn {
  id: number;
  at: number;
  text: string;
  /** The router's route (`action`, `window`, `ask`…). */
  routed: string;
  /** The planner took it (an app action) although the router said `ask`. */
  drive: boolean;
  /** Someone acted on it: the model is not asked. */
  acted: boolean;
  /**
   * The model's side. `checking` while main reads it; `read` with the verdict;
   * `skipped` with main's reason (`off`, `not-installed`); `failed` with the
   * error. Absent when the orb acted.
   */
  review?:
    | { state: 'checking' }
    | { state: 'read'; kind: string; confidence: number; flagged: boolean; ms: number }
    | { state: 'skipped'; reason: string }
    | { state: 'failed'; error: string };
}

/** How many turns the feed keeps: the far view shows the last one large and a few under it. */
export const LIVE_MAX = 6;

let turns: LiveTurn[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function emit(): void {
  for (const l of listeners) {
    try { l(); } catch (err) { console.warn('[orbReviewLive] a listener failed:', err); }
  }
}

/** The feed, newest first. A new array after every change (safe for React state). */
export function liveTurns(): readonly LiveTurn[] {
  return turns;
}

/** Called on every change; returns the unsubscribe. */
export function subscribeLiveTurns(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Notes a routed sentence. A sentence nobody acted on starts in `checking`. Returns its id. */
export function noteOrbTurn(t: { text: string; routed: string; drive: boolean; acted: boolean; at?: number }): number {
  const id = nextId++;
  const turn: LiveTurn = {
    id, at: t.at ?? Date.now(), text: t.text, routed: t.routed, drive: t.drive, acted: t.acted,
    ...(t.acted ? {} : { review: { state: 'checking' as const } }),
  };
  turns = [turn, ...turns].slice(0, LIVE_MAX);
  emit();
  return id;
}

/** Writes main's answer onto the turn it belongs to. A turn already pushed out of the feed is ignored. */
export function settleOrbTurn(id: number, answer: ObserveAnswer, now: number = Date.now()): void {
  const turn = turns.find((x) => x.id === id);
  if (!turn) return;
  const d = answer.data;
  const review: LiveTurn['review'] =
    !answer.success ? { state: 'failed', error: answer.error ?? 'UNKNOWN' }
      : d && 'skipped' in d ? { state: 'skipped', reason: d.skipped }
        : d && 'kind' in d ? { state: 'read', kind: d.kind, confidence: d.confidence, flagged: d.flagged, ms: Math.max(0, now - turn.at) }
          : { state: 'failed', error: 'NO_DATA' };
  turns = turns.map((x) => (x.id === id ? { ...x, review } : x));
  emit();
}

/** Test seam: empties the feed. */
export function resetLiveTurns(): void {
  turns = [];
  nextId = 1;
  emit();
}
