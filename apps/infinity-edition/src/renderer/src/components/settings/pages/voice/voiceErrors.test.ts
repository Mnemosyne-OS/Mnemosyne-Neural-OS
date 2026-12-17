// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * voiceDownloadErrorKey — the download refusals whose code carries a value
 * (cold review of doc 31 §13.6: the card printed `DOWNLOAD_HTTP_404`).
 */
import { describe, it, expect } from 'vitest';
import { voiceDownloadErrorKey } from './voiceErrors';

describe('voiceDownloadErrorKey', () => {
  it('words a missing file, a stalled download and a wrong digest', () => {
    expect(voiceDownloadErrorKey('DOWNLOAD_HTTP_404')).toBe('voice.dlUnavailable');
    expect(voiceDownloadErrorKey('DOWNLOAD_HTTP_503')).toBe('voice.dlUnavailable');
    expect(voiceDownloadErrorKey('DOWNLOAD_STALLED:60s')).toBe('voice.dlStalled');
    expect(voiceDownloadErrorKey('[ERR_LLM_SERVER_CHECKSUM] tts-server-win-x64-vulkan.zip: got 1f2e')).toBe('voice.dlChecksum');
  });

  it('leaves every other code to the table', () => {
    for (const code of [undefined, '', 'ALREADY_RUNNING', 'QWEN3_WINDOWS_ONLY', 'ENGINE_RETIRED:xtts']) {
      expect(voiceDownloadErrorKey(code)).toBeUndefined();
    }
  });
});
