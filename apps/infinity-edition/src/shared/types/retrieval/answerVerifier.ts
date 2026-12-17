// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/retrieval/answerVerifier.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

/** What the verifier may say about one claim. */
export type ClaimVerdict = 'supported' | 'partial' | 'unsupported' | 'not-a-claim';

/** Why the app overruled the verifier on a claim. */
export type Downgrade = 'no-source' | 'unknown-source' | 'no-quote' | 'quote-too-short' | 'quote-not-in-source' | 'quote-from-assistant' | 'quote-wrong-speaker';

/** A claim after the checks, anchored in the answer. */
export interface CheckedClaim {
  /** The claim, exactly as it appears in the answer. */
  claim: string;
  /** Offsets in the ORIGINAL answer, for highlighting. */
  start: number;
  end: number;
  verdict: ClaimVerdict;
  sourceId: string | null;
  /** The quote exactly as it appears in the source, or null. */
  quote: string | null;
  /** For `partial`: what the source does not cover, as the verifier said it. */
  missing: string | null;
  /** Set when the app lowered the verifier's verdict. The UI says so. */
  downgraded?: Downgrade;
}

/** A claim the app could not use at all. Counted, never silent. */
export interface DroppedClaim {
  claim: string;
  /**
   * `copied-from-source`: not in the answer but in a SOURCE — the checker listed a
   * source sentence as if the answer had said it (field 2026-09-27, 3 manual
   * sentences in one check). Not an answer sentence left unchecked, so the screen
   * does not count it as one.
   */
  reason: 'not-in-answer' | 'copied-from-source' | 'bad-verdict' | 'duplicate';
}

export type VerificationResult =
  | {
      status: 'verified';
      claims: CheckedClaim[];
      dropped: DroppedClaim[];
      /** `not-a-claim` is not counted anywhere below. */
      counts: { supported: number; partial: number; unsupported: number; total: number };
      /** At least one counted claim, and none of them supported or partial. */
      nothingSupported: boolean;
    }
  | {
      /** Never shown as ✅ nor ❌ — "not verified", with the reason. */
      status: 'unverified';
      reason: 'unparseable' | 'cut-off' | 'no-claims-field' | 'empty-answer' | 'no-sources';
    };
