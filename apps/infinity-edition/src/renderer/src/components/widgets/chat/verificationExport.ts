// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * verificationExport.ts — a verified answer as a dated Markdown proof (doc 129 lot 5).
 *
 * What a legal or compliance reader needs: the question, the answer as shown, when
 * it was checked, and for each claim its verdict and the exact words of the source
 * that carry it — or why nothing does. Pure (text in, text out), so every line of the
 * document is tested.
 *
 * 🚨 The document never says "true" or "certified": the first line under the title
 * says it records what the memory contains, not what is true (doc 129 §6).
 * 🎭 Only a finished, parsed check can be exported; anything else returns null and
 * the button is not drawn — an export of "not verified" would read as a proof.
 *
 * @module chat/verificationExport
 */
import type { MessageVerification } from './chatTypes';
import { viewVerification, summaryOf, plainClaim } from './verificationModel';
import type { CheckedClaim } from '../../../../../shared/types/retrieval/answerVerifier';

type T = (key: string, vars?: Record<string, string | number>) => string;

const plain = plainClaim;

/** Local date and time, to the minute, unambiguous across locales (ISO order). */
export function stampOf(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** The file name the save dialog proposes. */
export function exportFileName(ms: number): string {
  return `verified-answer-${stampOf(ms).replace(' ', '_').replace(':', 'h')}.md`;
}

/**
 * Builds the proof document.
 *
 * @returns The Markdown, or null when there is no finished check to export
 */
export function buildVerifiedExport(input: {
  question: string;
  answer: string;
  verification: MessageVerification | undefined;
  t: T;
  now: number;
}): string | null {
  const { question, answer, verification, t, now } = input;
  if (!verification || verification.status !== 'done') return null;
  const view = viewVerification(verification, now);
  if (!view || (view.kind !== 'all-supported' && view.kind !== 'flags' && view.kind !== 'nothing-supported')) return null;

  const labels = verification.sourceLabels ?? {};
  const kinds = verification.sourceKinds ?? {};
  const fromManual = (c: CheckedClaim): boolean => !!c.sourceId && kinds[c.sourceId] === 'manual';
  const summary = summaryOf(view, t);

  const verdictOf = (c: CheckedClaim): string =>
    c.downgraded ? `⚠ ${t('chat.verifyExportUnproven')}`
    : c.verdict === 'supported' ? `✓ ${t('chat.verifyExportSupported')}`
    : c.verdict === 'partial' ? `⚠ ${c.missing ? t('chat.verifyMissing', { missing: c.missing }) : t('chat.verifyExportPartial')}`
    : `✕ ${t('chat.verifyExportToCheck')}`;

  const lines: string[] = [
    `# ${t('chat.verifyExportTitle')}`,
    '',
    `_${t('chat.verifyExportDisclaimer')}_`,
    '',
    `- ${t('chat.verifyExportCheckedAt', { date: stampOf(verification.at ?? now) })}`,
    `- ${t('chat.verifyExportExportedAt', { date: stampOf(now) })}`,
    '',
    `## ${t('chat.verifyExportQuestion')}`,
    '',
    ...question.trim().split('\n').map((l) => `> ${l}`),
    '',
    `## ${t('chat.verifyExportAnswer')}`,
    '',
    answer.trim(),
    '',
    `## ${t('chat.verifyExportCheck')}`,
    '',
    `**${summary}**`,
  ];
  if (view.unchecked > 0) lines.push('', t('chat.verifyUnchecked', { n: view.unchecked }));
  lines.push('');
  view.claims.forEach((c, i) => {
    lines.push(`${i + 1}. ${plain(c.claim)}`);
    lines.push(`   - ${verdictOf(c)}`);
    if (c.quote && c.sourceId) {
      lines.push(`   - ${t('chat.verifyExportSource', { source: fromManual(c) ? t('chat.verifyManualSource') : labels[c.sourceId] ?? c.sourceId, quote: plain(c.quote) })}`);
    }
  });
  lines.push('');
  return lines.join('\n');
}
