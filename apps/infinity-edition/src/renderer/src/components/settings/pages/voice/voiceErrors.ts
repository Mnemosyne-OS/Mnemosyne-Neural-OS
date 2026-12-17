// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * voiceErrors — the codes `tts:*` refuses with, in words.
 *
 * Two screens install voices (the Piper browser and the local-engine section)
 * and both go through main's `runInstallJob`, which answers ALREADY_RUNNING when
 * a download is already in flight. Neither screen worded it, so a second click
 * on Download put "ALREADY_RUNNING" on screen — and both fell back to the
 * untranslated slug 'download-failed' when there was nothing else to say.
 *
 * `ENGINE_NOT_INSTALLED:<engine>` is not here on purpose: it carries a value in
 * the code itself, so its call site splits it and fills the engine name in.
 *
 * @module settings/voice/voiceErrors
 */
import type { ErrorTable } from '../../../../lib/ipcErrors';

export const VOICE_ERROR_KEYS: ErrorTable = {
  ALREADY_RUNNING: 'voice.ttsBusy',
  LICENSE_REQUIRED: 'voice.ttsLocalLicense',
  // Main refuses the Qwen3-TTS install off Windows (doc 31 §13.6); the card
  // already says so, this covers a click that reached main anyway.
  QWEN3_WINDOWS_ONLY: 'voice.qwen3WindowsOnly',
};

/**
 * The download refusals that carry a value after their code (an HTTP status,
 * a stall time, a file name and its digest), so no exact-match table can hold
 * them. Without this the card printed `DOWNLOAD_HTTP_404` (cold review of
 * doc 31 §13.6: a pinned release not published yet answers exactly that).
 * Undefined for anything else, which the table above then words.
 */
export function voiceDownloadErrorKey(code: string | undefined): string | undefined {
  if (!code) return undefined;
  if (code.startsWith('DOWNLOAD_HTTP_')) return 'voice.dlUnavailable';
  if (code.startsWith('DOWNLOAD_STALLED')) return 'voice.dlStalled';
  if (code.includes('_CHECKSUM]')) return 'voice.dlChecksum';
  return undefined;
}

/**
 * The three answers main gives for a Piper voice it cannot hand to its engine
 * (a file in a format the engine does not read, fetched again on its own):
 * they carry a percentage or a voice id after the code, so they are worded
 * here. Without this the Test button printed `VOICE_UPDATING:40`.
 */
export function voiceRepairErrorKey(code: string | undefined): string | undefined {
  if (!code) return undefined;
  if (code.includes('VOICE_FORMAT_UNSUPPORTED')) return 'tts.fallback.formatUnsupported';
  if (code.includes('VOICE_UPDATING:') || code.includes('VOICE_UPDATE_WAITING')) return 'tts.fallback.updatingShort';
  return undefined;
}

/** The same, already translated; undefined for any other code. */
export function voiceRepairText(code: string | undefined, t: (key: string) => string): string | undefined {
  const key = voiceRepairErrorKey(code);
  return key ? t(key) : undefined;
}
