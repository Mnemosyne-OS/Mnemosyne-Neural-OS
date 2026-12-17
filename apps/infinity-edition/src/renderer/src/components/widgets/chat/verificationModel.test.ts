// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { viewVerification, summaryOf, plainClaim, VERIFY_STALE_MS } from './verificationModel';
import type { CheckedClaim, VerificationResult } from '../../../../../shared/types/retrieval/answerVerifier';

const claim = (verdict: CheckedClaim['verdict'], start = 0): CheckedClaim =>
  ({ claim: `c${start}`, start, end: start + 2, verdict, sourceId: verdict === 'supported' ? 'S1' : null, quote: null, missing: null });

const done = (claims: CheckedClaim[]): { status: 'done'; result: VerificationResult; ms: number } => {
  const counted = claims.filter((c) => c.verdict !== 'not-a-claim');
  const n = (v: string) => counted.filter((c) => c.verdict === v).length;
  const counts = { supported: n('supported'), partial: n('partial'), unsupported: n('unsupported'), total: counted.length };
  return { status: 'done', ms: 1200, result: { status: 'verified', claims, dropped: [], counts, nothingSupported: counts.total > 0 && counts.supported + counts.partial === 0 } };
};

describe('viewVerification', () => {
  it('shows nothing when the mode was off', () => {
    expect(viewVerification(undefined, 0)).toBeNull();
  });

  it('counts the seconds while pending, and calls a stale pending "interrupted", never running', () => {
    expect(viewVerification({ status: 'pending', startedAt: 1000 }, 4500)).toEqual({ kind: 'pending', elapsedS: 3 });
    expect(viewVerification({ status: 'pending', startedAt: 0 }, VERIFY_STALE_MS + 1)).toEqual({ kind: 'interrupted' });
  });

  it('a failure and an unverified output are their own states, never a verdict', () => {
    expect(viewVerification({ status: 'failed', code: 'VERIFY_TIMEOUT' }, 0)).toEqual({ kind: 'failed', code: 'VERIFY_TIMEOUT' });
    expect(viewVerification({ status: 'done', ms: 1, result: { status: 'unverified', reason: 'unparseable' } }, 0))
      .toEqual({ kind: 'unverified', reason: 'unparseable' });
  });

  it('an answer with no factual claim has nothing to check — not "all verified"', () => {
    expect(viewVerification(done([claim('not-a-claim')]), 0)).toEqual({ kind: 'nothing-to-check' });
  });

  it('⚠️ counts as a flag, like ❌ — half the planted errors came back as partial', () => {
    const v = viewVerification(done([claim('supported', 0), claim('partial', 5)]), 0);
    expect(v).toMatchObject({ kind: 'flags', supported: 1, flagged: 1, total: 2 });
  });

  it('all supported only when no claim is partial or unsupported', () => {
    expect(viewVerification(done([claim('supported'), claim('supported', 4)]), 0)).toMatchObject({ kind: 'all-supported', supported: 2, total: 2 });
  });

  it('counts the claims it could not tie to the answer, and never calls a fully dropped check "nothing to check"', () => {
    // Field 2026-09-27: "2 of 3 claims" on screen, "4 dropped" in the journal.
    const v = done([claim('supported'), claim('unsupported', 4)]);
    if (v.status !== 'done' || v.result.status !== 'verified') throw new Error('shape');
    v.result.dropped = [
      { claim: 'a', reason: 'not-in-answer' }, { claim: 'b', reason: 'bad-verdict' }, { claim: 'c', reason: 'duplicate' }, { claim: 'd', reason: 'copied-from-source' },
    ];
    expect(viewVerification(v, 0)).toMatchObject({ kind: 'flags', unchecked: 2 });

    const empty = done([]);
    if (empty.status !== 'done' || empty.result.status !== 'verified') throw new Error('shape');
    empty.result.dropped = [{ claim: 'a', reason: 'not-in-answer' }];
    expect(viewVerification(empty, 0)).toEqual({ kind: 'unverified', reason: 'claims-not-in-answer' });
  });

  it('an answer whose every claim was OVERRULED is "to check", never "none of this is in your memory" (M33)', () => {
    const v = viewVerification(done([
      { ...claim('unsupported'), downgraded: 'quote-not-in-source' },
      { ...claim('unsupported', 4), downgraded: 'quote-too-short' },
    ]), 0);
    expect(v).toMatchObject({ kind: 'flags', supported: 0, flagged: 2 });
  });

  it('an answer whose claims are all PARTIAL is "to check", never "none of this is in your memory" (M33b)', () => {
    const v = viewVerification(done([claim('partial', 0), claim('partial', 4)]), 0);
    expect(v).toMatchObject({ kind: 'flags', supported: 0 });
  });

  it('says the same short summary whatever the sources — each proof names its own (Tony, 27/09)', () => {
    const v = done([
      { ...claim('supported', 0), sourceId: 'S1' },
      { ...claim('supported', 4), sourceId: 'S9' },
    ]);
    if (v.status !== 'done') throw new Error('shape');
    (v as { sourceKinds?: Record<string, 'memory' | 'manual'> }).sourceKinds = { S1: 'memory', S9: 'manual' };
    const view = viewVerification(v, 0)!;
    const t = (k: string, vars?: Record<string, string | number>) => `${k}${vars ? JSON.stringify(vars) : ''}`;
    if (view.kind !== 'all-supported') throw new Error('kind');
    // No per-source count, so never a « 0 par ta mémoire ».
    expect(summaryOf(view, t)).toBe('chat.verifyAllSupported{"n":2}');
  });

  it('nothing supported is its own state: the answer is not in the memory', () => {
    const v = viewVerification(done([claim('unsupported'), claim('not-a-claim', 3)]), 0);
    expect(v).toMatchObject({ kind: 'nothing-supported', total: 1 });
    if (v?.kind !== 'nothing-supported') throw new Error('kind');
    expect(v.claims.map((c) => c.verdict)).toEqual(['unsupported']);
  });
});

describe('plainClaim', () => {
  it('drops the bold, headings and list bullets a raw span carries (field 2026-09-28)', () => {
    expect(plainClaim('Semaine du 8 au 14 septembre :**\n    *   Une phase de travail')).toBe('Semaine du 8 au 14 septembre : Une phase de travail');
    expect(plainClaim('## Titre\n1. premier\n- second')).toBe('Titre premier second');
  });

  it('keeps a hyphen or a star inside a sentence', () => {
    expect(plainClaim('le 1er-septembre, note * importante')).toBe('le 1er-septembre, note * importante');
  });
});
