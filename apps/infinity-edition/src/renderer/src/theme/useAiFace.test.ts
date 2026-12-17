// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useAiFace.test.ts — the face worn now (doc 180 §10, doc 181 §2): read field
 * by field, the face of before avatars and the older background figure are not
 * lost, and the shown desktop's avatar decides.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { coerceAiFace, readAiFace, DEFAULT_AI_FACE } from './useAiFace';
import { addAvatar, assignDesktop, readAvatarBook, writeAvatarBook } from './useAvatars';
import { publishActiveDesktop, __resetActiveDesktopForTests } from '../lib/activeDesktop';

beforeEach(() => { localStorage.clear(); __resetActiveDesktopForTests(); });

describe('useAiFace', () => {
  it('an unreadable field falls back alone; presence stays within 20..100', () => {
    const c = coerceAiFace({ face: 'man', colors: 'neon', presence: 400, gaze: 'yes', voice: false });
    expect(c).toEqual({ ...DEFAULT_AI_FACE, face: 'man', presence: 100, voice: false });
    expect(coerceAiFace({ face: 'dragon' }).face).toBe('none');
    expect(coerceAiFace(null)).toEqual(DEFAULT_AI_FACE);
  });

  it('a face of one’s own is kept by its id; a path-like id is not a face', () => {
    expect(coerceAiFace({ face: 'face-3f9a1c0b7d2e' }).face).toBe('face-3f9a1c0b7d2e');
    expect(coerceAiFace({ face: 'face-../keys' }).face).toBe('none');
  });

  it('nothing stored: no face, unless one was the background figure before', () => {
    expect(readAiFace().face).toBe('none');
    localStorage.setItem('mnemo_background_config', JSON.stringify({ brain: { shape: 'woman' } }));
    expect(readAiFace().face).toBe('woman');
  });

  it('the face of before avatars wins over the old background figure', () => {
    localStorage.setItem('mnemo_background_config', JSON.stringify({ brain: { shape: 'woman' } }));
    localStorage.setItem('mnemo_ai_face', JSON.stringify({ face: 'kofi', presence: 60 }));
    expect(readAiFace()).toMatchObject({ face: 'kofi', presence: 60 });
  });

  it('the shown desktop wears its own avatar, the others the default one', () => {
    localStorage.setItem('mnemo_ai_face', JSON.stringify({ face: 'mei' }));
    let book = readAvatarBook();
    book = addAvatar(book, { id: 'avatar-lion', name: 'Leo', face: { ...DEFAULT_AI_FACE, face: 'leo' }, voice: null, lang: null });
    writeAvatarBook(assignDesktop(book, 'work', 'avatar-lion'));
    publishActiveDesktop({ id: 'work', desktops: [{ id: 'main', name: '' }, { id: 'work', name: 'Work' }] });
    expect(readAiFace().face).toBe('leo');
    publishActiveDesktop({ id: 'main', desktops: [{ id: 'main', name: '' }, { id: 'work', name: 'Work' }] });
    expect(readAiFace().face).toBe('mei');
  });
});
