// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The lexicon leaves the window: saving it mirrors it to main, where the
 * agents' voice-overs are rendered (2026-09-24, "OS" read as "os").
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { applyLexicon, mirrorVoicePrefs, writeLexicon, resetVoicePrefsMirrorForTests } from './ttsPreferences';

const setPrefs = () =>
  (window as unknown as { mnemo: { voicePrefs: { set: ReturnType<typeof import('vitest').vi.fn> } } }).mnemo.voicePrefs.set;

beforeEach(() => {
  localStorage.clear();
  setPrefs().mockClear();
  resetVoicePrefsMirrorForTests();
});

describe('lexicon mirror', () => {
  it('writing the lexicon mirrors it to main', () => {
    writeLexicon({ OS: 'Ô Esse' });
    expect(setPrefs()).toHaveBeenCalledWith(expect.objectContaining({ lexicon: { OS: 'Ô Esse' } }));
  });

  it('the boot mirror carries it too', () => {
    localStorage.setItem('mnemo:tts_lexicon', JSON.stringify({ OS: 'Ô Esse' }));
    mirrorVoicePrefs();
    expect(setPrefs()).toHaveBeenCalledWith(expect.objectContaining({ lexicon: { OS: 'Ô Esse' } }));
  });

  it('the window applies the same rule as main', () => {
    localStorage.setItem('mnemo:tts_lexicon', JSON.stringify({ OS: 'Ô Esse' }));
    expect(applyLexicon('Mnemosyne OS')).toBe('Mnemosyne Ô Esse');
  });
});

/** 170 identical writes on 2026-09-30: every chat mount mirrored. */
describe('the mirror writes only what changed', () => {
  it('a second identical call sends nothing', async () => {
    mirrorVoicePrefs();
    await Promise.resolve();
    mirrorVoicePrefs();
    expect(setPrefs()).toHaveBeenCalledTimes(1);
  });

  it('a change is sent', () => {
    mirrorVoicePrefs();
    localStorage.setItem('mnemo:tts_lexicon', JSON.stringify({ IA: 'i a' }));
    mirrorVoicePrefs();
    expect(setPrefs()).toHaveBeenCalledTimes(2);
  });

  it('a refused write is tried again on the next call', async () => {
    setPrefs().mockResolvedValueOnce({ success: false, error: 'EACCES' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mirrorVoicePrefs();
    await new Promise((r) => setTimeout(r, 0));
    mirrorVoicePrefs();
    expect(setPrefs()).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});
