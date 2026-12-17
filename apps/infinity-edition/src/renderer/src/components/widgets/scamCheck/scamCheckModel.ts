// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * scamCheckModel.ts — what the « Check a message » window shows for a level
 * and a reason (doc 243 lot 1). Pure, so the words and tones are tested
 * without the window.
 *
 * @module widgets/scamCheck/scamCheckModel
 */

export type ScamLevel = 0 | 1 | 2 | 3;

export interface ScamReason {
  readonly id: string;
  readonly strength: 'strong' | 'medium' | 'weak';
  readonly evidence: string;
  readonly detail?: { readonly host: string; readonly officialDomain: string };
}

export interface ScamCheckData {
  readonly level: ScamLevel;
  readonly reasons: readonly ScamReason[];
  readonly extracted: { readonly linkHosts: readonly string[]; readonly emails: readonly string[]; readonly phones: readonly string[]; readonly ipLinks: readonly string[] };
}

/**
 * The tone of each level. Level 0 is neutral, never the success colour:
 * finding no signal proves nothing (doc 243 §5), and on real scams the
 * rules read the text alone find little (§19).
 */
export const LEVEL_TONE: Readonly<Record<ScamLevel, 'danger' | 'warning' | 'info' | 'neutral'>> = {
  3: 'danger', 2: 'warning', 1: 'info', 0: 'neutral',
};

/** Reasons whose sentence already names what was read: no excerpt under them. */
const NO_EXCERPT: ReadonlySet<string> = new Set(['lookalike_domain', 'brand_link_mismatch', 'addresses_ai_blocked']);

/** The i18n key and parameters of one reason line, plus the excerpt shown beside it. */
export function reasonLine(r: ScamReason): { key: string; params: Record<string, string>; excerpt: string | null } {
  const params: Record<string, string> = { evidence: r.evidence };
  if (r.detail) { params.host = r.detail.host; params.official = r.detail.officialDomain; }
  return { key: `scamCheck.reason.${r.id}`, params, excerpt: NO_EXCERPT.has(r.id) || !r.evidence ? null : r.evidence };
}

/** The i18n key of an error code; an unknown code or a timeout reads as the generic failure. */
export function errorKey(code: string | undefined): string {
  return code === 'EMPTY_TEXT' || code === 'TOO_LONG' ? `scamCheck.error.${code}` : 'scamCheck.error.failed';
}

/** Hosts, raw IP links, addresses and numbers read in the message, for the « read » line. */
export function readItems(d: ScamCheckData): string[] {
  return [...d.extracted.linkHosts, ...d.extracted.ipLinks, ...d.extracted.emails, ...d.extracted.phones];
}
