// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * voiceSession — one microphone, one conversation.
 *
 * There are now two places that can start a spoken turn: the fullscreen
 * assistant behind the infinity logo, and the orb the chat window shows once
 * the canvas is zoomed out. Both drive the same singleton machinery — one
 * recorder, one TTS pipeline, one barge-in listener — so two open at once is
 * not "two conversations", it is one conversation hearing itself twice and a
 * user watching two orbs answer over each other.
 *
 * The rule is takeover, not refusal: starting a session anywhere ends the one
 * that was running. Refusing the new one would be worse — the user pressed an
 * orb and nothing would happen, with the reason (a session they may have
 * forgotten, possibly hidden behind a widget) invisible.
 *
 * @module shell/voice/voiceSession
 */

/** Fired when a session claims the microphone. Everyone else must stand down. */
export const VOICE_TAKEOVER_EVENT = 'mnemo:voice-takeover';

let owner: string | null = null;

/** Who holds the microphone right now, or null. */
export function voiceSessionOwner(): string | null {
  return owner;
}

/**
 * Claims the microphone for `id`, ending whoever had it.
 *
 * Idempotent: re-claiming for the same id is silent, so a re-render never makes
 * a session tell itself to stop.
 */
export function claimVoiceSession(id: string): void {
  if (owner === id) return;
  owner = id;
  window.dispatchEvent(new CustomEvent(VOICE_TAKEOVER_EVENT, { detail: { owner: id } }));
}

/** Releases it, if `id` still holds it — a late release must not evict the
 *  session that took over in the meantime. */
export function releaseVoiceSession(id: string): void {
  if (owner === id) owner = null;
}

/** Calls back with the new owner on every takeover. Returns the detach. */
export function onVoiceTakeover(fn: (owner: string) => void): () => void {
  const handler = (e: Event) => {
    const next = (e as CustomEvent<{ owner?: string }>).detail?.owner;
    if (typeof next === 'string') fn(next);
  };
  window.addEventListener(VOICE_TAKEOVER_EVENT, handler);
  return () => window.removeEventListener(VOICE_TAKEOVER_EVENT, handler);
}
