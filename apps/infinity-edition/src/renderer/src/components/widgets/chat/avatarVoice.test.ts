// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * avatarVoice.test.ts — the voice the app speaks in now (doc 181 §3): the shown
 * desktop's avatar's, or the app's own; an engine the app cannot run is never
 * taken; the language picks a voice when none was chosen; the Studio's
 * audition lasts one call.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { DEFAULT_AI_FACE } from '../../../theme/aiFaceConfig';
import { addAvatar, assignDesktop, coerceVoice, readAvatarBook, writeAvatarBook, type Avatar } from '../../../theme/useAvatars';
import { publishActiveDesktop, __resetActiveDesktopForTests } from '../../../lib/activeDesktop';
import { localVoiceLang, speakingClone, speakingElevenVoice, speakingFamily, speakingLang, speakingLens, speakingLocalEngine, speakingLocalVoice, spokenLocalLang, withAvatarVoice } from './avatarVoice';
import { MAIN_AVATAR_ID, patchAvatar } from '../../../theme/useAvatars';
import { LEGACY_LENS_KEY } from './mbtiLens';

const desks = [{ id: 'main', name: '' }, { id: 'work', name: 'Work' }];
const kenji: Avatar = { id: 'avatar-kenji', name: 'Kenji', face: { ...DEFAULT_AI_FACE, face: 'kenji' }, voice: { family: 'local', localEngine: 'piper', localVoice: 'en_US-amy-medium' }, lang: 'en' };

beforeEach(() => {
  localStorage.clear();
  __resetActiveDesktopForTests();
  localStorage.setItem('mnemo:tts_engine', 'system');
  writeAvatarBook(assignDesktop(addAvatar(readAvatarBook(), kenji), 'work', kenji.id));
});

describe('avatarVoice', () => {
  it('on a desktop that wears an avatar with a voice, its voice; elsewhere, the app’s', () => {
    publishActiveDesktop({ id: 'main', desktops: desks });
    expect(speakingFamily()).toBe('system');
    expect(speakingLang()).toBeUndefined();
    publishActiveDesktop({ id: 'work', desktops: desks });
    expect(speakingFamily()).toBe('local');
    expect(speakingLocalEngine('xtts')).toBe('piper');
    expect(speakingLocalVoice('piper')).toBe('en_US-amy-medium');
    expect(speakingLang()).toBe('en');
    // A language the caller gives wins: the chat knows the language of its answer.
    expect(speakingLang('fr')).toBe('fr');
  });

  it('an engine the app does not know is never taken: the surface keeps its own', () => {
    writeAvatarBook(assignDesktop(addAvatar(readAvatarBook(), { ...kenji, id: 'avatar-x', voice: { family: 'local', localEngine: 'nonexistent' } }), 'work', 'avatar-x'));
    publishActiveDesktop({ id: 'work', desktops: desks });
    expect(speakingLocalEngine('piper')).toBe('piper');
  });

  it('a language and no chosen voice: the engine’s voice for that language', () => {
    writeAvatarBook(assignDesktop(addAvatar(readAvatarBook(), { ...kenji, id: 'avatar-es', voice: null, lang: 'es' }), 'work', 'avatar-es'));
    publishActiveDesktop({ id: 'work', desktops: desks });
    expect(speakingLocalVoice('piper')).toBe('es_ES-sharvard-medium');
  });

  // Field 2026-12-09: app in Spanish, a French avatar voice read the Spanish answers.
  it('text in another language than the voice: the engine’s voice for the text’s language', () => {
    const irina = { ...kenji, id: 'avatar-irina', voice: { family: 'local' as const, localEngine: 'piper', localVoice: 'fr_FR-siwis-medium' }, lang: 'fr' as const };
    writeAvatarBook(assignDesktop(addAvatar(readAvatarBook(), irina), 'work', 'avatar-irina'));
    publishActiveDesktop({ id: 'work', desktops: desks });
    expect(speakingLocalVoice('piper', 'es')).toBe('es_ES-sharvard-medium');
    expect(speakingLocalVoice('piper', 'fr')).toBe('fr_FR-siwis-medium');
    expect(speakingLocalVoice('piper')).toBe('fr_FR-siwis-medium');
    // A language Piper has no voice for keeps the chosen one rather than inventing.
    expect(speakingLocalVoice('piper', 'ru')).toBe('fr_FR-siwis-medium');
  });

  it('on an engine whose voices are languages, the clone keeps its timbre and speaks the text’s language', () => {
    const iris = { ...kenji, voice: { family: 'local' as const, localEngine: 'qwen3', localVoice: 'fr', clone: 'Iris' }, lang: 'fr' as const };
    publishActiveDesktop({ id: 'main', desktops: desks });
    expect(withAvatarVoice(iris, () => speakingLocalVoice('qwen3', 'es'))).toBe('es');
    expect(withAvatarVoice(iris, () => speakingClone('qwen3'))).toBe('Iris');
  });

  it('an ElevenLabs voice of its own, else the app’s', () => {
    localStorage.setItem('mnemo:tts_eleven_voice', 'app-voice');
    publishActiveDesktop({ id: 'main', desktops: desks });
    const eleven = { ...kenji, voice: { family: 'elevenlabs' as const, elevenVoiceId: 'v-123' } };
    expect(withAvatarVoice(eleven, () => speakingElevenVoice())).toBe('v-123');
  });

  // Doc 181 §10: a voice made in the studio is a named voice of the library.
  it('a named voice reaches Qwen3 only, and survives being stored', () => {
    const iris = { ...kenji, voice: { family: 'local' as const, localEngine: 'qwen3', clone: 'Iris' } };
    expect(withAvatarVoice(iris, () => speakingClone('qwen3'))).toBe('Iris');
    // Another engine never receives a name it cannot speak.
    expect(withAvatarVoice(iris, () => speakingClone('piper'))).toBeUndefined();
    expect(withAvatarVoice(kenji, () => speakingClone('qwen3'))).toBeUndefined();
    expect(coerceVoice({ family: 'local', localEngine: 'qwen3', clone: 'Iris' })).toEqual(iris.voice);
    expect(coerceVoice({ family: 'local', clone: 42 })).toEqual({ family: 'local' });
  });

  // Doc 181 §13.2: what the Studio says she reads in is what the speaking path picks.
  it('the language of a local voice: the voice itself on Qwen3, the prefix of its id on Piper', () => {
    expect(localVoiceLang('qwen3', 'de')).toBe('de');
    expect(localVoiceLang('piper', 'fr_FR-siwis-medium')).toBe('fr');
    expect(localVoiceLang('piper', 'amy')).toBeNull();
    expect(localVoiceLang('nonexistent', 'fr')).toBeNull();
    expect(localVoiceLang('qwen3', '')).toBeNull();
  });

  it('the language she reads in: a voice picked by hand wins over the avatar’s, a made voice follows it', () => {
    // Kenji's language is English and his Piper voice is English.
    expect(spokenLocalLang(kenji)).toBe('en');
    // A French voice picked by hand on an English avatar: she reads in French.
    expect(spokenLocalLang({ ...kenji, voice: { family: 'local', localEngine: 'piper', localVoice: 'fr_FR-siwis-medium' } })).toBe('fr');
    // A voice of the forge carries no voice of its own: Qwen3 reads in the avatar's language.
    expect(spokenLocalLang({ ...kenji, voice: { family: 'local', localEngine: 'qwen3', clone: 'Iris' }, lang: 'ru' })).toBe('ru');
    // Piper has no German voice: German falls to English, and the Studio can say so.
    expect(spokenLocalLang({ ...kenji, voice: { family: 'local', localEngine: 'piper' }, lang: 'de' })).toBe('en');
    // No local voice, nothing to say.
    expect(spokenLocalLang({ ...kenji, voice: { family: 'system' } })).toBeNull();
    expect(spokenLocalLang({ ...kenji, voice: null })).toBeNull();
  });

  it('the Studio’s audition lasts exactly one call, even when the call throws', () => {
    publishActiveDesktop({ id: 'main', desktops: desks });
    expect(withAvatarVoice(kenji, () => speakingFamily())).toBe('local');
    expect(speakingFamily()).toBe('system');
    expect(() => withAvatarVoice(kenji, () => { throw new Error('boom'); })).toThrow('boom');
    expect(speakingFamily()).toBe('system');
  });
});

describe('speakingLens (doc 181 §13.9)', () => {
  it('the lens of the avatar the shown desktop wears, with who and where', () => {
    writeAvatarBook(patchAvatar(readAvatarBook(), kenji.id, { lens: 'ENTJ' }));
    publishActiveDesktop({ id: 'work', desktops: desks });
    expect(speakingLens()).toEqual({ lens: 'ENTJ', avatarId: kenji.id, desktopId: 'work' });
  });

  it('an avatar that chose no lens speaks with the chat’s lens of before', () => {
    localStorage.setItem(LEGACY_LENS_KEY, 'INFP');
    publishActiveDesktop({ id: 'main', desktops: desks });
    expect(speakingLens()).toEqual({ lens: 'INFP', avatarId: MAIN_AVATAR_ID, desktopId: 'main' });
  });

  it('before the board says its desktop, the default avatar, and no desktop', () => {
    expect(speakingLens()).toEqual({ lens: 'off', avatarId: MAIN_AVATAR_ID, desktopId: null });
  });
});
