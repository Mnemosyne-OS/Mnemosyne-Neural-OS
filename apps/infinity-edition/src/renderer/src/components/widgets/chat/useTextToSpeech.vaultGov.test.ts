// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useTextToSpeech.vaultGov.test.ts — doc 77 §5 (M2): a protected answer is
 * never handed to the cloud voice.
 *
 * Both renderer doors are pinned: `speak` (the chat's read-aloud) and
 * `speakStream` (the voice orb's growable pipeline). With ElevenLabs chosen,
 * an answer grounded in a protected vault is spoken by the system voice and
 * `tts.elevenSpeak` is never called; an ungrounded one still goes to it, so
 * the test cannot pass by never reaching ElevenLabs at all.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useTextToSpeech } from './useTextToSpeech';
import { TTS_ENGINE_KEY, ELEVEN_VOICE_KEY } from './ttsPreferences';

const spoken: string[] = [];

beforeEach(() => {
  spoken.length = 0;
  localStorage.setItem(TTS_ENGINE_KEY, 'elevenlabs');
  localStorage.setItem(ELEVEN_VOICE_KEY, 'voice-1');
  vi.mocked(window.mnemo.tts.elevenSpeak).mockClear();
  class Utterance { text: string; onstart?: () => void; onend?: () => void; onerror?: () => void; constructor(t: string) { this.text = t; } }
  vi.stubGlobal('SpeechSynthesisUtterance', Utterance);
  // The PCM path opens a shared AudioContext before it synthesizes; jsdom has none.
  class Ctx { state = 'running'; currentTime = 0; destination = {}; resume = async () => {}; createGain() { return { gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {} }; } createBuffer() { return { copyToChannel() {}, getChannelData: () => new Float32Array(0), duration: 0 }; } createBufferSource() { return { connect() {}, start() {}, stop() {}, onended: null, buffer: null }; } }
  vi.stubGlobal('AudioContext', Ctx);
  Object.defineProperty(window, 'speechSynthesis', {
    configurable: true,
    value: { speak: (u: Utterance) => { spoken.push(u.text); }, cancel: () => {}, getVoices: () => [] },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.removeItem(TTS_ENGINE_KEY);
  localStorage.removeItem(ELEVEN_VOICE_KEY);
});

describe('doc 77 §5 (M2) — protected memory never reaches the cloud voice', () => {
  it('speakStream: a grounded stream speaks with the system voice, ElevenLabs is never called', async () => {
    const { result } = renderHook(() => useTextToSpeech());
    await act(async () => {
      const s = result.current.speakStream('assistant', 'fr', { protectedVaults: ['Journal'] });
      s.push('Ton journal dit ceci.');
      s.end();
    });
    expect(window.mnemo.tts.elevenSpeak).not.toHaveBeenCalled();
    expect(spoken.join(' ')).toContain('Ton journal dit ceci.');
  });

  // Second mechanism: a grounding that lands AFTER the stream opened on the cloud
  // voice still reaches main's backstop, sentence by sentence.
  it('speakStream: a grounding that arrives after the stream opened is handed to main with each sentence', async () => {
    const { result } = renderHook(() => useTextToSpeech());
    const gov = { protectedVaults: [] as string[] };
    await act(async () => {
      const s = result.current.speakStream('assistant', 'fr', gov);
      gov.protectedVaults = ['Journal'];
      s.push('Ton journal dit ceci.');
      s.end();
    });
    await vi.waitFor(() => expect(window.mnemo.tts.elevenSpeak).toHaveBeenCalled());
    expect(vi.mocked(window.mnemo.tts.elevenSpeak).mock.calls[0]?.[4]).toEqual(['Journal']);
  });

  it('speak: a grounded answer speaks with the system voice, ElevenLabs is never called', async () => {
    const { result } = renderHook(() => useTextToSpeech());
    await act(async () => { result.current.speak('m1', 'Ton journal dit ceci.', 'fr', { protectedVaults: ['Journal'] }); });
    expect(window.mnemo.tts.elevenSpeak).not.toHaveBeenCalled();
    expect(spoken.join(' ')).toContain('Ton journal dit ceci.');
  });

  it('speak: an ungrounded answer still goes to ElevenLabs (the control)', async () => {
    const { result } = renderHook(() => useTextToSpeech());
    await act(async () => { result.current.speak('m2', 'Il fait beau.', 'fr'); });
    await vi.waitFor(() => expect(window.mnemo.tts.elevenSpeak).toHaveBeenCalled());
  });
});
