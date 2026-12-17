// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * userVoice — whether the person is speaking to the assistant right now: the
 * orb's microphone hears a voice (useConversationListen, above START_RMS).
 *
 * The listening hook marks every frame of voice; the face on the backdrop and
 * in the Avatar Studio reads it every frame, like assistantThinking. While the
 * person speaks she listens: their voice counts as them being there, and she
 * does not yawn (a yawn while someone talks to her reads as rude, doc 180 §38).
 *
 * Two voices are told apart (doc 180 §46): the person speaking TO her (the
 * orb's conversation) and a room being listened to (the orb's continuous
 * listen, ROOM_LISTENER, a meeting written down). Only the first makes her
 * listen as a listener does: her eyes on them, a nod at their pauses. And the
 * words they said or wrote to her (`noteUserWords`) let her face mirror their
 * tone.
 *
 * A getter and no event: the face asks 60 times a second anyway. The clock is
 * this module's own, whatever clock the caller keeps.
 *
 * @module lib/userVoice
 */

/** How long after the last frame of voice the person still counts as speaking: the pauses between words. */
export const USER_VOICE_HOLD_MS = 1500;
/** The words the person said or wrote count for the face this long, then they are old news. */
export const USER_WORDS_FRESH_MS = 8000;
/** The orb's continuous listen of a room (OrbListenEngine): a voice it hears is not speaking to her. */
export const ROOM_LISTENER = 'orb-listen';

let lastVoiceAt = -Infinity;
let lastToHerAt = -Infinity;
let lastWords: { text: string; at: number } | null = null;
const clock = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** A frame of the microphone carried a voice; `toHer` false when it is a room being listened to. */
export function markUserVoice(now: number = clock(), toHer = true): void {
  lastVoiceAt = now;
  if (toHer) lastToHerAt = now;
}

/** Whether the person is speaking now (a voice heard within the last USER_VOICE_HOLD_MS). */
export function isUserSpeaking(now: number = clock()): boolean {
  return now - lastVoiceAt < USER_VOICE_HOLD_MS;
}

/**
 * The person speaking to her, now: seconds since their voice was last heard (it grows through
 * a pause), or null when nobody speaks to her (a room being listened to does not count).
 */
export function userAddressing(now: number = clock()): { quiet: number } | null {
  const since = now - lastToHerAt;
  return since < USER_VOICE_HOLD_MS ? { quiet: Math.max(0, since) / 1000 } : null;
}

/** The person said (the orb's transcript) or wrote (the chat) this to her. Empty text is nothing. */
export function noteUserWords(text: string, now: number = clock()): void {
  const said = text.trim();
  if (said) lastWords = { text: said, at: now };
}

/** The person's last words to her while they are fresh (USER_WORDS_FRESH_MS), else null. */
export function freshUserWords(now: number = clock()): { text: string; at: number } | null {
  return lastWords && now - lastWords.at < USER_WORDS_FRESH_MS ? lastWords : null;
}

/**
 * What a face reads of the person each frame, the same for the backdrop and the Avatar Studio:
 * someone's voice (presence), the person speaking to her, and their fresh words. Both faces call it
 * on every frame of their own loop, so it only reads. What it never hands over: a room being
 * listened to as someone speaking to her (`addressed` stays null), and words older than
 * USER_WORDS_FRESH_MS.
 */
export function faceHearingInput(now: number = clock()): { hearing: boolean; addressed: { quiet: number } | null; words: { text: string; at: number } | null } {
  return { hearing: isUserSpeaking(now), addressed: userAddressing(now), words: freshUserWords(now) };
}

/** Tests only: nobody has spoken. */
export function __resetUserVoiceForTests(): void {
  lastVoiceAt = -Infinity;
  lastToHerAt = -Infinity;
  lastWords = null;
}
