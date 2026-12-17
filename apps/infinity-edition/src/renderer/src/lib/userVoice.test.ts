// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * userVoice.test.ts — the person's voice, heard by the microphone, is what the
 * avatar's `hearing` input reads (faceHearing.test in the avatar package); the
 * person speaking TO her (not a room listened to) and their fresh words are
 * what her listening reads (faceListen.test, doc 180 §46).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  faceHearingInput, freshUserWords, isUserSpeaking, markUserVoice, noteUserWords, userAddressing,
  USER_VOICE_HOLD_MS, USER_WORDS_FRESH_MS, __resetUserVoiceForTests,
} from './userVoice';

describe('userVoice', () => {
  beforeEach(() => __resetUserVoiceForTests());

  it('a voice heard counts for the pauses between words, then it is gone', () => {
    expect(isUserSpeaking(10_000)).toBe(false);
    markUserVoice(10_000);
    expect(isUserSpeaking(10_000 + USER_VOICE_HOLD_MS - 1)).toBe(true);
    expect(isUserSpeaking(10_000 + USER_VOICE_HOLD_MS + 1)).toBe(false);
  });

  it('speaking to her: the quiet since their voice grows through a pause; gone after the hold', () => {
    expect(userAddressing(10_000)).toBeNull();
    markUserVoice(10_000);
    expect(userAddressing(10_000)).toEqual({ quiet: 0 });
    expect(userAddressing(10_400)!.quiet).toBeCloseTo(0.4, 6);
    expect(userAddressing(10_000 + USER_VOICE_HOLD_MS + 1)).toBeNull();
  });

  it('a room being listened to is someone there, never someone speaking to her', () => {
    markUserVoice(20_000, false);
    expect(isUserSpeaking(20_100)).toBe(true);
    expect(userAddressing(20_100)).toBeNull();
  });

  it('their words are fresh for a while, then old news; blank words are nothing', () => {
    noteUserWords('   ', 1_000);
    expect(freshUserWords(1_000)).toBeNull();
    noteUserWords('  Merci !  ', 2_000);
    expect(freshUserWords(2_500)).toEqual({ text: 'Merci !', at: 2_000 });
    expect(freshUserWords(2_000 + USER_WORDS_FRESH_MS + 1)).toBeNull();
  });

  it('a face reads all three at once, the same way on the backdrop and in the Studio', () => {
    markUserVoice(30_000);
    noteUserWords('Bonjour', 30_000);
    expect(faceHearingInput(30_200)).toEqual({ hearing: true, addressed: { quiet: 0.2 }, words: { text: 'Bonjour', at: 30_000 } });
    __resetUserVoiceForTests();
    expect(faceHearingInput(30_200)).toEqual({ hearing: false, addressed: null, words: null });
  });
});
