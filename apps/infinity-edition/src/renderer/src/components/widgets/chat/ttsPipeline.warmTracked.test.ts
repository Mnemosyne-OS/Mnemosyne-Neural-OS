// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The local voice's warm-up is WATCHED: the title bar names the load and its
 * clock while it runs (lib/voiceTurnStatus). Untracked, a cold XTTS was a
 * 45 s silence the pill could only call « making the voice » — or, before
 * 2026-10-15, « listening ».
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { warmLocalIfConfigured } from './ttsPipeline';
import { TTS_ENGINE_KEY } from './ttsPreferences';
import { LOCAL_ENGINE_KEY } from './localTtsEngines';
import { isWarming, resetVoiceStatusForTests, publishVoiceStep, voiceStatus } from '../../../lib/voiceTurnStatus';

beforeEach(() => {
  resetVoiceStatusForTests();
  localStorage.setItem(TTS_ENGINE_KEY, 'local');
  localStorage.setItem(LOCAL_ENGINE_KEY, 'qwen3');
});
afterEach(() => {
  localStorage.removeItem(TTS_ENGINE_KEY);
  localStorage.removeItem(LOCAL_ENGINE_KEY);
  resetVoiceStatusForTests();
});

describe('warmLocalIfConfigured', () => {
  it('watches the Qwen3 start under its short name until main answers', async () => {
    let answer!: (v: unknown) => void;
    vi.mocked(window.mnemo.tts.localWarm).mockReturnValueOnce(new Promise(r => { answer = r; }) as never);
    warmLocalIfConfigured();
    expect(isWarming('tts', 'qwen3')).toBe(true);
    publishVoiceStep('orb', { kind: 'thinking' });
    expect(voiceStatus()?.warmups[0]).toMatchObject({ name: 'Qwen3-TTS', state: 'pending' });
    answer({ success: true });
    await new Promise(r => setTimeout(r, 0));
    expect(isWarming('tts', 'qwen3')).toBe(false);
  });

  // [DOC-31 §13.3] The caller names the engine it will speak with: the orb's
  // conversation engine may differ from read-aloud's (a declared split).
  it('warms the engine the CALLER names, and each engine once per session', () => {
    const before = vi.mocked(window.mnemo.tts.localWarm).mock.calls.length;
    warmLocalIfConfigured('chatterbox');
    expect(isWarming('tts', 'chatterbox')).toBe(true);
    // Read-aloud's engine (qwen3) was warmed by the test above: a later
    // read-aloud warm and a repeated orb warm ask main for nothing.
    warmLocalIfConfigured();
    warmLocalIfConfigured('chatterbox');
    expect(vi.mocked(window.mnemo.tts.localWarm).mock.calls.slice(before).map(c => c[0])).toEqual(['chatterbox']);
  });
});
