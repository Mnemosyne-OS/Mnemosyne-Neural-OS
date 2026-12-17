// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { buildVerifiedExport, exportFileName, stampOf } from './verificationExport';
import type { MessageVerification } from './chatTypes';
import type { CheckedClaim, VerificationResult } from '../../../../../shared/types/retrieval/answerVerifier';

// A t() that shows the key and its variables, so the test reads what reaches the document.
const t = (key: string, vars?: Record<string, string | number>) =>
  vars ? `${key}(${Object.entries(vars).map(([k, v]) => `${k}=${v}`).join(',')})` : key;

const NOW = new Date(2026, 8, 28, 9, 5).getTime();

function done(claims: CheckedClaim[], extra: Partial<Extract<MessageVerification, { status: 'done' }>> = {}): MessageVerification {
  const n = (v: string) => claims.filter((c) => c.verdict === v).length;
  const counts = { supported: n('supported'), partial: n('partial'), unsupported: n('unsupported'), total: claims.length };
  const result: VerificationResult = { status: 'verified', claims, dropped: [], counts, nothingSupported: counts.supported + counts.partial === 0 };
  return { status: 'done', result, ms: 800, at: NOW - 60_000, ...extra };
}

const C = (verdict: CheckedClaim['verdict'], claim: string, extra: Partial<CheckedClaim> = {}): CheckedClaim =>
  ({ claim, start: 0, end: claim.length, verdict, sourceId: null, quote: null, missing: null, ...extra });

describe('buildVerifiedExport', () => {
  it('writes the disclaimer, both dates, the question, the answer and every claim with its proof', () => {
    const md = buildVerifiedExport({
      question: 'Qu’est-ce que Theia ?',
      answer: 'Theia est la mémoire **visuelle**.',
      verification: done([
        C('supported', 'Theia est la mémoire **visuelle**.', { sourceId: 'S2', quote: 'Theia = le moteur de vision' }),
        C('unsupported', 'Elle date de 2020.'),
      ], { sourceLabels: { S2: 'Agent Memory · 2026-08-27 · 5w ago' } }),
      t, now: NOW,
    })!;
    expect(md).toContain('chat.verifyExportDisclaimer');
    expect(md).toContain('chat.verifyExportCheckedAt(date=2026-09-28 09:04)');
    expect(md).toContain('> Qu’est-ce que Theia ?');
    expect(md).toContain('Theia est la mémoire **visuelle**.'); // the answer as shown, untouched
    expect(md).toContain('1. Theia est la mémoire visuelle.');  // the claim list, plain
    expect(md).toContain('chat.verifyExportSource(source=Agent Memory · 2026-08-27 · 5w ago,quote=Theia = le moteur de vision)');
    expect(md).toContain('2. Elle date de 2020.');
    expect(md).toContain('✕ chat.verifyExportToCheck');
  });

  it('writes an overruled proof as unproven, not as absent', () => {
    const md = buildVerifiedExport({
      question: 'q', answer: 'a b c',
      verification: done([C('supported', 'x'), C('unsupported', 'a b c', { downgraded: 'quote-not-in-source' })]),
      t, now: NOW,
    })!;
    expect(md).toContain('⚠ chat.verifyExportUnproven');
  });

  it('refuses to export anything that is not a finished check — an export of "not verified" reads as a proof', () => {
    for (const v of [
      undefined,
      { status: 'pending', startedAt: NOW } as MessageVerification,
      { status: 'failed', code: 'VERIFY_TIMEOUT' } as MessageVerification,
      { status: 'done', ms: 1, result: { status: 'unverified', reason: 'unparseable' } } as MessageVerification,
      done([]),
    ]) {
      expect(buildVerifiedExport({ question: 'q', answer: 'a', verification: v, t, now: NOW })).toBeNull();
    }
  });

  it('names the file after the local minute', () => {
    expect(stampOf(NOW)).toBe('2026-09-28 09:05');
    expect(exportFileName(NOW)).toBe('verified-answer-2026-09-28_09h05.md');
  });
});
