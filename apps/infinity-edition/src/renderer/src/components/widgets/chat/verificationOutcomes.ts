// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * verificationOutcomes.ts — verdicts that came back while their conversation was not
 * on screen (doc 129, field 2026-09-27).
 *
 * A check runs up to 100 s after its answer. `placeVerification` refuses to write a
 * verdict onto whatever answer now sits at the same index in another conversation —
 * but refusing alone lost it: Tony switched away, came back, and found « Vérification…
 * N s » still counting on an answer whose verdict had arrived and been dropped.
 * So an outcome is also kept here, under the `startedAt` of its pending mark (the
 * mark that is saved with the conversation), and a conversation loaded later swaps
 * its pending mark for the outcome.
 *
 * The memory copy covers the switch-and-come-back; `persistOutcome` also writes the
 * verdict into the conversation's FILE when it is not on screen, so a restart before
 * reopening it does not lose it either.
 *
 * @module chat/verificationOutcomes
 */
import type { MessageVerification } from './chatTypes';
import { withIpcTimeout } from '../../../lib/ipcTimeout';

/** Enough for any realistic session; the oldest go first. */
export const MAX_KEPT_OUTCOMES = 50;

const outcomes = new Map<number, MessageVerification>();

/** Keeps the outcome of the check whose pending mark was stamped `startedAt`. */
export function rememberOutcome(startedAt: number, outcome: MessageVerification): void {
  if (outcome.status === 'pending') return;
  outcomes.set(startedAt, outcome);
  while (outcomes.size > MAX_KEPT_OUTCOMES) {
    const oldest = outcomes.keys().next().value;
    if (oldest === undefined) break;
    outcomes.delete(oldest);
  }
}

/** A pending mark whose outcome is known becomes that outcome; anything else is returned as is. */
export function resolvePending(v: MessageVerification | undefined): MessageVerification | undefined {
  if (v?.status !== 'pending') return v;
  return outcomes.get(v.startedAt) ?? v;
}

/** Test seam. */
export function clearOutcomes(): void {
  outcomes.clear();
}

/** The part of a stored conversation this module touches. */
interface StoredConversation { messages?: Array<{ verification?: MessageVerification } & Record<string, unknown>> }

/**
 * The stored conversation with the pending mark `startedAt` replaced by `outcome`,
 * or null when no message carries that mark (nothing to write — never a guess by
 * index: the file may have moved on since).
 */
export function patchStoredConversation<C extends StoredConversation>(conv: C, startedAt: number, outcome: MessageVerification): C | null {
  if (!Array.isArray(conv.messages)) return null;
  let found = false;
  const messages = conv.messages.map((m) => {
    const v = m.verification;
    if (v?.status === 'pending' && v.startedAt === startedAt) { found = true; return { ...m, verification: outcome }; }
    return m;
  });
  return found ? { ...conv, messages } : null;
}

/** Reading and writing a conversation file: 15 s each is generous (rule 9). */
export const PERSIST_STEP_TIMEOUT_MS = 15_000;
const withIpcTimeoutStep = <T,>(p: Promise<T>, what: string): Promise<T> => withIpcTimeout(p, what, PERSIST_STEP_TIMEOUT_MS);

/**
 * Writes a verdict into the FILE of a conversation that is not on screen. Tony,
 * 2026-09-27: « pourquoi la vérif n'est pas persistante ? » — only the displayed
 * conversation is autosaved, so a verdict that came back while it was away lived in
 * memory only, and an app restart lost it. The file is read, the pending mark is
 * replaced, the file is written back through the same `conversation:save` as the
 * autosave. Every failure is said, never swallowed.
 *
 * ⚠️ Called ONLY for a conversation that is not displayed: the displayed one is
 * written by its autosave, and a read-patch-write racing it could put an older copy
 * of its messages back on disk.
 *
 * @returns true when the file now carries the verdict
 */
export async function persistOutcome(conversationId: string, startedAt: number, outcome: MessageVerification): Promise<boolean> {
  try {
    const conv = await withIpcTimeoutStep(window.mnemo.conversation.get(conversationId), 'reading the conversation') as StoredConversation | null;
    if (!conv) {
      console.warn(`[VERIFY] verdict not written: conversation ${conversationId} is not on disk`);
      return false;
    }
    const patched = patchStoredConversation(conv, startedAt, outcome);
    if (!patched) {
      console.warn(`[VERIFY] verdict not written: no pending check ${startedAt} in conversation ${conversationId}`);
      return false;
    }
    // The object read back IS a stored conversation; only its messages were touched.
    const ok = await withIpcTimeoutStep(window.mnemo.conversation.save(patched as unknown as ConversationData), 'saving the conversation');
    if (!ok) console.error(`[VERIFY] verdict not written: saving conversation ${conversationId} was refused`);
    return ok === true;
  } catch (err) {
    console.error('[VERIFY] verdict not written to its conversation file:', err);
    return false;
  }
}
