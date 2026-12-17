// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * voiceLang.test.ts — the avatar's language and its voice move together (doc
 * 181 §13.2): a language chosen drops a voice picked by hand for another one,
 * and a voice picked by hand gives the avatar its language.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_AI_FACE } from '../../../theme/aiFaceConfig';
import type { Avatar } from '../../../theme/useAvatars';
import { spokenLocalLang } from '../chat/avatarVoice';
import { langChoice, voiceChoice } from './voiceLang';

const ana: Avatar = { id: 'avatar-ana', name: 'Ana', face: { ...DEFAULT_AI_FACE, face: 'amara' }, voice: { family: 'local', localEngine: 'piper', localVoice: 'fr_FR-siwis-medium' }, lang: 'fr' };

describe('langChoice', () => {
  it('a language for which the hand-picked voice does not speak: the voice goes, the engine stays', () => {
    const patch = langChoice(ana, 'en');
    expect(patch).toEqual({ lang: 'en', voice: { family: 'local', localEngine: 'piper' } });
    // And she now reads in the language chosen.
    expect(spokenLocalLang({ ...ana, ...patch })).toBe('en');
  });

  it('the language of the voice picked: nothing else changes', () => {
    expect(langChoice(ana, 'fr')).toEqual({ lang: 'fr' });
  });

  it('the app’s language, a made voice, another family: only the language', () => {
    expect(langChoice(ana, null)).toEqual({ lang: null });
    expect(langChoice({ ...ana, voice: { family: 'local', localEngine: 'qwen3', clone: 'Iris' } }, 'ru')).toEqual({ lang: 'ru' });
    expect(langChoice({ ...ana, voice: { family: 'system' } }, 'de')).toEqual({ lang: 'de' });
  });

  it('a clone name is kept when the voice is dropped', () => {
    const worn: Avatar = { ...ana, voice: { family: 'local', localEngine: 'qwen3', localVoice: 'fr', clone: 'Iris' } };
    expect(langChoice(worn, 'es')).toEqual({ lang: 'es', voice: { family: 'local', localEngine: 'qwen3', clone: 'Iris' } });
  });
});

describe('voiceChoice', () => {
  it('a voice picked by hand: the avatar takes its language', () => {
    expect(voiceChoice({ family: 'local', localEngine: 'piper', localVoice: 'es_ES-sharvard-medium' })).toEqual({
      voice: { family: 'local', localEngine: 'piper', localVoice: 'es_ES-sharvard-medium' }, lang: 'es',
    });
    expect(voiceChoice({ family: 'local', localEngine: 'qwen3', localVoice: 'zh' }).lang).toBe('zh');
  });

  it('a voice with no language the app knows: the language is left alone', () => {
    expect(voiceChoice({ family: 'local', localEngine: 'piper', localVoice: 'it_IT-riccardo-x_low' })).toEqual({
      voice: { family: 'local', localEngine: 'piper', localVoice: 'it_IT-riccardo-x_low' },
    });
    expect(voiceChoice({ family: 'local', localEngine: 'piper' })).toEqual({ voice: { family: 'local', localEngine: 'piper' } });
  });
});
