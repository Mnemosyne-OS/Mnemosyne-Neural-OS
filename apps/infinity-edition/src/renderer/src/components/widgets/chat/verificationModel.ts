// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * verificationModel.ts — what the screen says about one answer's verification (doc 129 lot 4).
 *
 * Pure, so every sentence the panel can show is decided here and tested here.
 * The rules it carries:
 *  - ⚠️ counts as much as ❌: measured, half the planted errors come back as
 *    "partial" (the source carries the rest of the sentence);
 *  - "not verified" is never a verdict, and a `pending` that outlived its session
 *    is "interrupted", never "still running";
 *  - a COUNT, never a percentage of confidence;
 *  - nothing here says "true": a claim is carried by a served source, or it is not.
 *
 * @module chat/verificationModel
 */
import type { MessageVerification } from './chatTypes';
import type { CheckedClaim } from '../../../../../shared/types/retrieval/answerVerifier';

/** A check still "pending" after this long did not survive its session. */
export const VERIFY_STALE_MS = 150_000;

export type VerificationView =
  | { kind: 'pending'; elapsedS: number }
  | { kind: 'interrupted' }
  | { kind: 'failed'; code: string; detail?: string }
  | { kind: 'unverified'; reason: string }
  | { kind: 'nothing-to-check' }
  | { kind: 'all-supported'; supported: number; total: number; claims: CheckedClaim[]; unchecked: number }
  | { kind: 'flags'; supported: number; flagged: number; total: number; claims: CheckedClaim[]; unchecked: number }
  | { kind: 'nothing-supported'; total: number; claims: CheckedClaim[]; unchecked: number };

type T = (key: string, vars?: Record<string, string | number>) => string;

/**
 * The summary line, ONE function for the panel and the exported proof (two copies
 * drift). Neutral words — « prouvées », « à vérifier » — with no per-source count:
 * each proof names its own source under « Preuves ». Tony, 27/09: the manual is never
 * « ta mémoire », and a line never says what did NOT happen (« 0 par ta mémoire »).
 */
export function summaryOf(view: Extract<VerificationView, { kind: 'all-supported' | 'flags' | 'nothing-supported' }>, t: T): string {
  if (view.kind === 'nothing-supported') return t('chat.verifyNothingSupported', { n: view.total });
  return view.kind === 'all-supported'
    ? t('chat.verifyAllSupported', { n: view.total })
    : t('chat.verifySomeFlagged', { supported: view.supported, total: view.total, flagged: view.flagged });
}

/**
 * Reads one verification into the one thing the panel shows.
 *
 * @param v - The message's verification, or undefined when the mode was off
 * @param now - Epoch ms
 * @returns The view, or null when there is nothing to show
 */
export function viewVerification(v: MessageVerification | undefined, now: number): VerificationView | null {
  if (!v) return null;
  if (v.status === 'pending') {
    const elapsed = now - v.startedAt;
    if (!Number.isFinite(elapsed) || elapsed > VERIFY_STALE_MS) return { kind: 'interrupted' };
    return { kind: 'pending', elapsedS: Math.max(0, Math.floor(elapsed / 1000)) };
  }
  if (v.status === 'failed') return { kind: 'failed', code: v.code, ...(v.detail ? { detail: v.detail } : {}) };
  const r = v.result;
  if (r.status === 'unverified') return { kind: 'unverified', reason: r.reason };
  const claims = r.claims.filter((c) => c.verdict !== 'not-a-claim');
  const { supported, partial, unsupported, total } = r.counts;
  // Claims the checker produced but the app could not tie back to the answer.
  // Field 2026-09-27: "2 of 3 claims" on screen while the journal said 4 more had
  // been dropped — a count that leaves out what it could not check reads as the
  // whole answer checked. Duplicates are not unchecked (checked once), and neither is
  // a source sentence the checker listed as a claim: the answer never said it.
  const unchecked = r.dropped.filter((d) => d.reason === 'not-in-answer' || d.reason === 'bad-verdict').length;
  if (total === 0) return unchecked > 0 ? { kind: 'unverified', reason: 'claims-not-in-answer' } : { kind: 'nothing-to-check' };
  // An overruled proof is UNPROVEN, not absent (§11.6): an answer whose every claim
  // was overruled is "to check", never "none of this is in your memory".
  const unproven = claims.filter((c) => c.downgraded).length;
  if (supported + partial === 0 && unproven === 0) return { kind: 'nothing-supported', total, claims, unchecked };
  const flagged = partial + unsupported;
  if (flagged === 0) return { kind: 'all-supported', supported, total, claims, unchecked };
  return { kind: 'flags', supported, flagged, total, claims, unchecked };
}

/**
 * A claim or a quote as a line of text. Both are raw spans of Markdown (the answer,
 * a source), so they can carry bold, headings and list bullets the bubble renders
 * and a plain line does not. Field 2026-09-28: a claim spanning a week heading and
 * its first bullet read "Semaine du 8 au 14 septembre :** * Une phase…".
 */
export function plainClaim(s: string): string {
  return s
    .replace(/\*\*|__|`/g, '')
    .replace(/^\s*#+\s*/gm, '')
    .replace(/^\s*(?:[*•-]|\d+[.)])\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}
