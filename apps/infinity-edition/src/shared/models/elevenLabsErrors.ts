// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * elevenLabsErrors.ts — what an ElevenLabs refusal MEANS, as a named code.
 *
 * Four refusals send the person to four different places: no key (Settings ›
 * Voice, paste one), a key the service refuses (ElevenLabs, check the key), a
 * quota spent (ElevenLabs, the plan), a voice that no longer exists (Settings ›
 * Voice, pick another). Folded into one "HTTP 401", three people out of four are
 * sent to do the one thing that cannot help them — the doc 90 lesson.
 *
 * ⚠️ NO IMPORTS: the renderer bundles this file too (the cartridge bridge maps
 * the chat door's raw error through it), same rule as `selfHostedUrl.ts`.
 *
 * @module models/elevenLabsErrors
 */

export type ElevenLabsErrorCode =
  | 'ELEVENLABS_NO_KEY'
  | 'ELEVENLABS_KEYS_LOCKED'
  | 'ELEVENLABS_NO_VOICE'
  | 'ELEVENLABS_KEY_REFUSED'
  | 'ELEVENLABS_QUOTA_EXCEEDED'
  | 'ELEVENLABS_VOICE_NOT_FOUND'
  | 'ELEVENLABS_BUSY'
  | 'ELEVENLABS_TIMEOUT'
  | 'ELEVENLABS_UNREACHABLE'
  | 'ELEVENLABS_HTTP';

/**
 * A refusal from the HTTP status and the body ElevenLabs sent with it.
 * 🪤 A spent quota arrives as a 401 like a bad key, told apart only by the
 * body's `quota_exceeded` — reading the status alone would tell a paying
 * person that their key is wrong.
 */
export function classifyElevenLabsHttp(status: number, body: string): ElevenLabsErrorCode {
  if (/quota_exceeded/i.test(body)) return 'ELEVENLABS_QUOTA_EXCEEDED';
  if (status === 401 || status === 403) return 'ELEVENLABS_KEY_REFUSED';
  if (status === 404 || /voice_not_found/i.test(body)) return 'ELEVENLABS_VOICE_NOT_FOUND';
  if (status === 429) return 'ELEVENLABS_BUSY';
  return 'ELEVENLABS_HTTP';
}

/**
 * The code behind a raw error string from the chat's `tts:elevenSpeak`
 * (`No ElevenLabs API key`, `HTTP 401: {...}`, an abort), or null when the
 * string names nothing this module knows. A string that already starts with a
 * code keeps it.
 */
export function elevenLabsCodeOf(message: string): ElevenLabsErrorCode | null {
  const m = message.trim();
  const own = /^(ELEVENLABS_[A-Z_]+)/.exec(m);
  if (own) return own[1] as ElevenLabsErrorCode;
  if (/^No ElevenLabs API key/i.test(m)) return 'ELEVENLABS_NO_KEY';
  if (/^No voice selected/i.test(m)) return 'ELEVENLABS_NO_VOICE';
  const http = /^HTTP (\d{3}):?\s*([\s\S]*)$/.exec(m);
  if (http) return classifyElevenLabsHttp(Number(http[1]), http[2] ?? '');
  if (/timeout|timed out|aborted/i.test(m)) return 'ELEVENLABS_TIMEOUT';
  return null;
}
