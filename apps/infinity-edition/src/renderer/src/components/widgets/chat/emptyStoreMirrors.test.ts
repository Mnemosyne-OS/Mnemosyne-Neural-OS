// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * An empty store never erases main's copy (open interface prep, lot 6).
 *
 * Three preferences live in the renderer's localStorage and are mirrored to
 * main: retrieval-prefs.json, voice-prefs.json, dir-rules.json. A personal
 * interface runs on another origin, so it starts with an EMPTY localStorage, as
 * did the dev app on 2026-11-02 when Chromium recreated its store. Before this,
 * mounting the chat (or booting) sent the built-in defaults and replaced the
 * person's choices in main; opening the folder-rules panel sent `{}`.
 *
 * Rule: nothing chosen in this store, nothing sent at mount. A change the
 * person makes is always sent.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useChatSettings } from './useChatSettings';
import { RETRIEVAL_KEYS } from './retrievalPrefs';
import { mirrorStoredVoicePrefs, resetVoicePrefsMirrorForTests, TTS_ENGINE_KEY } from './ttsPreferences';

type Fn = ReturnType<typeof vi.fn>;
const bridge = () => (window as unknown as { mnemo: { retrieval: { setPrefs: Fn }; voicePrefs: { set: Fn } } }).mnemo;

beforeEach(() => {
  localStorage.clear();
  bridge().retrieval.setPrefs.mockClear();
  bridge().voicePrefs.set.mockClear();
  resetVoicePrefsMirrorForTests();
});

describe('retrieval preferences from an empty store', () => {
  it('mounting the chat sends nothing to main, and writes no default into the store', () => {
    renderHook(() => useChatSettings());
    expect(bridge().retrieval.setPrefs).not.toHaveBeenCalled();
    for (const key of Object.values(RETRIEVAL_KEYS)) expect(localStorage.getItem(key), key).toBeNull();
  });

  it('a second mount still sends nothing (the first wrote no default that would look chosen)', () => {
    renderHook(() => useChatSettings()).unmount();
    renderHook(() => useChatSettings());
    expect(bridge().retrieval.setPrefs).not.toHaveBeenCalled();
  });

  it('a change the person makes is sent', () => {
    const { result } = renderHook(() => useChatSettings());
    act(() => { result.current.setTopK(50); });
    expect(bridge().retrieval.setPrefs).toHaveBeenCalledWith(expect.objectContaining({ topK: 50 }));
    expect(localStorage.getItem(RETRIEVAL_KEYS.topK)).toBe('50');
  });
});

describe('voice preferences from an empty store', () => {
  it('mounting the chat writes no companion-voice default and sends no voice prefs', () => {
    renderHook(() => useChatSettings());
    expect(localStorage.getItem('mnemo:chat_companion_voice')).toBeNull();
    expect(bridge().voicePrefs.set).not.toHaveBeenCalled();
  });

  it('mounting the chat with a stored voice choice still mirrors it (it carries the language)', () => {
    localStorage.setItem(TTS_ENGINE_KEY, 'neural');
    renderHook(() => useChatSettings());
    expect(bridge().voicePrefs.set).toHaveBeenCalledTimes(1);
  });

  it('the boot mirror sends nothing when no voice was ever chosen here', () => {
    mirrorStoredVoicePrefs();
    expect(bridge().voicePrefs.set).not.toHaveBeenCalled();
  });

  it('the boot mirror sends when a choice is stored', () => {
    localStorage.setItem(TTS_ENGINE_KEY, 'neural');
    mirrorStoredVoicePrefs();
    expect(bridge().voicePrefs.set).toHaveBeenCalledTimes(1);
  });

  it('a per-engine voice counts as a choice', () => {
    localStorage.setItem('mnemo:tts_local_voice_piper', 'fr_FR-siwis-medium');
    mirrorStoredVoicePrefs();
    expect(bridge().voicePrefs.set).toHaveBeenCalledTimes(1);
  });
});
