// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The spoken stream's lazy warm-up names the engine the stream SPEAKS with
 * (doc 31 §13.3): `speakStream` synthesizes with `readVoiceEngine`, so with a
 * declared split it must not warm read-aloud's engine instead.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useTextToSpeech } from './useTextToSpeech';
import { TTS_ENGINE_KEY } from './ttsPreferences';
import { LOCAL_ENGINE_KEY, VOICE_ENGINE_KEY } from './localTtsEngines';

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.mocked(window.mnemo.tts.localWarm).mockClear();
  localStorage.setItem(TTS_ENGINE_KEY, 'local');
  localStorage.setItem(LOCAL_ENGINE_KEY, 'xtts');
  localStorage.setItem(VOICE_ENGINE_KEY, 'chatterbox');
  class Ctx {
    state = 'running'; currentTime = 0; destination = {};
    resume = async () => {};
    createAnalyser() { return { fftSize: 0, smoothingTimeConstant: 0, connect() {} }; }
    createGain() { return { gain: { value: 1 }, connect() {}, disconnect() {} }; }
    createBuffer(_c: number, length: number, rate: number) { return { duration: length / rate, copyToChannel() {} }; }
    createBufferSource() { return { connect() {}, stop() {}, onended: null, buffer: null, start() {} }; }
  }
  vi.stubGlobal('AudioContext', Ctx);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.removeItem(TTS_ENGINE_KEY);
  localStorage.removeItem(LOCAL_ENGINE_KEY);
  localStorage.removeItem(VOICE_ENGINE_KEY);
});

describe('speakStream warms the conversation engine', () => {
  it('🚨 with a split, the stream warms chatterbox (what it speaks with), not xtts', () => {
    const { result } = renderHook(() => useTextToSpeech());
    act(() => { result.current.speakStream('assistant', 'fr').end(); });
    const warmed = vi.mocked(window.mnemo.tts.localWarm).mock.calls.map(c => c[0]);
    expect(warmed).toEqual(['chatterbox']);
  });
});
