// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * queuedReasonLine — the sentence for a message or bug report kept instead of sent.
 *
 * Three of the reasons never clear on their own (no wallet, no key, a key this
 * computer cannot open), so they must not promise "as soon as possible" (field
 * report 2026-10-17: a Mac whose messages AND bug reports never left, with
 * nothing saying why). Shared by the Messages window and the bug report modal
 * so the two never name the same cause differently.
 *
 * @module lib/queuedReasonLine
 */

type Translate = (k: string, v?: Record<string, string | number>) => string;

const QUEUED_REASONS: ReadonlySet<string> = new Set([
  'NO_WALLET', 'NO_KEY', 'KEY_UNREADABLE', 'WALLET', 'OFFLINE', 'PACED', 'GATE_DOWN',
]);
const STUCK_REASONS: ReadonlySet<string> = new Set(['NO_WALLET', 'NO_KEY', 'KEY_UNREADABLE', 'WALLET']);

/** Whether this reason will never clear without the author doing something. */
export function isStuckQueued(reason: string | null | undefined): boolean {
  return !!reason && STUCK_REASONS.has(reason);
}

/**
 * The line for a known reason, or `fallback` (the surface's own generic
 * "kept" line). 🎭 No reason from main (an older main, a dropped field) keeps
 * the old line rather than guessing one.
 */
export function queuedReasonLine(t: Translate, reason: string | null | undefined, fallback: string): string {
  return reason && QUEUED_REASONS.has(reason) ? t(`founderMessages.queuedReason.${reason}`) : fallback;
}
