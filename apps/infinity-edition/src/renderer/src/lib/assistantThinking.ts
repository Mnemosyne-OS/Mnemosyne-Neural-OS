// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * assistantThinking — whether an answer is being written right now (doc 180 §28, §44).
 *
 * A chat raises it while its reply streams; the face on the backdrop reads it
 * every frame and looks away to think, as people do before they speak. A
 * count, so two chats writing at once stay « thinking » until both are done;
 * a getter and no event, since the face asks for it 60 times a second anyway.
 *
 * The voice orb raises it too, as a `'recall'`: from the end of the person's
 * sentence to her first spoken word she searches her memory (§44).
 *
 * @module lib/assistantThinking
 */

/** A written answer, or one she is about to say aloud (she searches her memory). */
export type ThinkingKind = 'write' | 'recall';

const writing: Record<ThinkingKind, number> = { write: 0, recall: 0 };

/** An answer starts being written; call what it returns when it is done (twice is harmless). */
export function beginThinking(kind: ThinkingKind = 'write'): () => void {
  writing[kind]++;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    writing[kind] = Math.max(0, writing[kind] - 1);
  };
}

/** Whether any answer is being written now. */
export function isAssistantThinking(): boolean {
  return writing.write + writing.recall > 0;
}

/** What she thinks now, as the face reads it: `'recall'` when a spoken answer is awaited, else whether one is written. */
export function assistantThought(): boolean | 'recall' {
  return writing.recall > 0 ? 'recall' : writing.write > 0;
}
