// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbConversationRecorder — a conversation with the pinned orb, written where
 * the chat writes its own: one file in the conversation store, then its mirror
 * in memory (the Conversations vault, one SESSION chronicle kept up to date).
 *
 * Field 2026-10-24: a 20-minute talk with the floating orb reached neither.
 * Only the chat handed its turns to a store; the orb kept them in a ref, and
 * the restart that followed took them with it.
 *
 * Same path as the chat's autosave (useConversationManager): debounced save,
 * then `vectorize` in 'live' mode with no explicit target, which main routes to
 * the Conversations vault. Main decides the rest: an unchanged conversation
 * costs no embedding, and a protected target refuses a cloud embedding.
 *
 * The file and its mirror are two verdicts (field 2026-10-28, doc 178 §9):
 * while the voice held the card the mirror timed out after every turn, and
 * the save's catch printed « the conversation is not on disk yet » eighteen
 * times about a file that was on disk. Only the SAVE speaks of the disk, and
 * only the save reaches the screen (`onSaveState`).
 */
import { genConvId } from '../../widgets/chat/chatTypes';
import { withDeadlineCode } from '../../../lib/ipcTimeout';
import type { VoiceTurn } from '../voice/VoiceAssistant';

/** The chat's autosave debounce: one write per burst of turns. */
export const ORB_SAVE_DEBOUNCE_MS = 500;
/** The chat's auto-title length. */
const TITLE_CHARS = 60;

/** What the recorder tells its view after each write of the file. */
export interface OrbRecorderOptions {
  /**
   * `true` once a write reached the disk, `false` when one did not or could
   * not be confirmed. The mirror in memory never calls this: a mirror that
   * waits is not a conversation lost.
   */
  onSaveState?: (saved: boolean) => void;
}

export interface OrbConversationRecorder {
  /** One turn of the conversation, as the session hands it over. */
  record: (turn: VoiceTurn) => void;
  /** Writes what is pending now (the conversation ends). */
  flush: () => void;
  readonly id: string;
}

/**
 * A recorder for ONE conversation: its id is drawn here, and every turn it is
 * given lands in that conversation's file.
 *
 * @param opts.onSaveState Told after each write whether the file is on disk
 * @returns The recorder; call `flush` when the conversation ends
 */
export function createOrbConversationRecorder(opts: OrbRecorderOptions = {}): OrbConversationRecorder {
  const { onSaveState } = opts;
  const id = genConvId();
  const messages: ConversationMessage[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;

  const save = () => {
    timer = null;
    // The chat's rule: a conversation is worth a file once the human said something.
    const firstHuman = messages.find(m => m.role === 'user');
    if (!firstHuman) return;
    const conv: ConversationData = {
      id,
      title: firstHuman.content.slice(0, TITLE_CHARS),
      messages: messages.slice(),
      updatedAt: new Date().toISOString(),
      vectorizationMode: 'live',
    };
    withDeadlineCode(window.mnemo.conversation.save(conv), 'ORB_CONV_SAVE_TIMEOUT')
      // Two arguments, not then + catch: a failure of the mirror below must
      // never land in the handler that speaks of the disk.
      .then(ok => {
        // `false` is a write that did not happen: the next turn retries the whole file.
        if (!ok) {
          console.error('[orb-conv] save refused by main — the conversation is not on disk yet:', id);
          onSaveState?.(false);
          return;
        }
        onSaveState?.(true);
        window.dispatchEvent(new CustomEvent('conv:changed'));
        mirror();
      }, (err: unknown) => {
        // A deadline is not a refusal: main may still write the file. Said as unconfirmed.
        console.error('[orb-conv] save not confirmed — the conversation may not be on disk:', id, err instanceof Error ? err.message : String(err));
        onSaveState?.(false);
      });
  };

  // The file is on disk when this runs. While vectorisation is parked main
  // answers `deferred` at once and mirrors the conversation once afterwards.
  const mirror = () => {
    // An empty target: main routes it to the Conversations vault.
    withDeadlineCode(window.mnemo.conversation.vectorize(id, ''), 'ORB_CONV_VECTORIZE_TIMEOUT')
      .then(res => { if (!res?.success) console.warn('[orb-conv] memory mirror not written (the conversation is on disk):', id, res?.error ?? 'unknown'); })
      .catch((err: unknown) => {
        console.warn('[orb-conv] memory mirror not confirmed (the conversation is on disk):', id, err instanceof Error ? err.message : String(err));
      });
  };

  return {
    id,
    record(turn) {
      const content = turn.content.trim();
      if (!content) return;
      messages.push({
        role: turn.role === 'user' ? 'user' : 'mnemosyne',
        content,
        timestamp: new Date().toISOString(),
        spoken: true,
        ...(turn.command ? { command: true } : {}),
        ...(turn.aside ? { aside: true } : {}),
      });
      if (timer) clearTimeout(timer);
      timer = setTimeout(save, ORB_SAVE_DEBOUNCE_MS);
    },
    flush() {
      if (!timer) return;
      clearTimeout(timer);
      save();
    },
  };
}
