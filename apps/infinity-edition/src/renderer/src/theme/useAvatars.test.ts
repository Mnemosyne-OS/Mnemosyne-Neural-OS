// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useAvatars.test.ts — the avatars (doc 181 §1-§2): the first one is made from
 * the face of before, a stored book is read entry by entry, removing one never
 * leaves a desktop pointing nowhere, and the last one stays.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { DEFAULT_AI_FACE } from './aiFaceConfig';
import {
  AVATAR_CAP, MAIN_AVATAR_ID, addAvatar, assignDesktop, avatarDisplayName, avatarForDesktop, coerceBook, coerceVoice, newAvatarId,
  patchAvatar, readAvatarBook, removeAvatar, setDefaultAvatar, writeAvatarBook, type Avatar, type AvatarBook,
} from './useAvatars';

beforeEach(() => localStorage.clear());

const av = (id: string, face = 'woman'): Avatar => ({ id, name: id, face: { ...DEFAULT_AI_FACE, face: face as Avatar['face']['face'] }, voice: null, lang: null });
const book2 = (): AvatarBook => ({ avatars: [av('avatar-a'), av('avatar-b', 'kofi')], defaultId: 'avatar-a', byDesktop: { work: 'avatar-b' } });

describe('useAvatars', () => {
  it('nothing stored: one avatar wearing the face of before avatars', () => {
    localStorage.setItem('mnemo_ai_face', JSON.stringify({ face: 'kitten', gaze: false }));
    const book = readAvatarBook();
    expect(book.avatars).toHaveLength(1);
    expect(book.defaultId).toBe(MAIN_AVATAR_ID);
    expect(book.avatars[0]?.face).toMatchObject({ face: 'kitten', gaze: false });
  });

  it('a stored book is read entry by entry: a bad avatar, a duplicate, a dangling desktop are dropped', () => {
    const book = coerceBook({
      avatars: [av('avatar-a'), { id: '../x', name: 'evil' }, av('avatar-a', 'leo'), { ...av('avatar-b'), lang: 'klingon', voice: { family: 'cloud' } }],
      defaultId: 'avatar-gone',
      byDesktop: { work: 'avatar-b', home: 'avatar-gone' },
    });
    expect(book?.avatars.map(a => a.id)).toEqual(['avatar-a', 'avatar-b']);
    expect(book?.avatars[0]?.face.face).toBe('woman');
    expect(book?.avatars[1]).toMatchObject({ lang: null, voice: null });
    expect(book?.defaultId).toBe('avatar-a');
    expect(book?.byDesktop).toEqual({ work: 'avatar-b' });
    expect(coerceBook({ avatars: [] })).toBeNull();
  });

  it('a voice keeps only what it is: its family and its named fields', () => {
    expect(coerceVoice({ family: 'local', localEngine: 'piper', localVoice: 'fr_FR-siwis', junk: 1 })).toEqual({ family: 'local', localEngine: 'piper', localVoice: 'fr_FR-siwis' });
    expect(coerceVoice({ family: 'local', localVoice: 'x'.repeat(500) })).toEqual({ family: 'local' });
    expect(coerceVoice(null)).toBeNull();
  });

  it('a desktop wears its own avatar, or the default one', () => {
    const b = book2();
    expect(avatarForDesktop(b, 'work').id).toBe('avatar-b');
    expect(avatarForDesktop(b, 'home').id).toBe('avatar-a');
    expect(avatarForDesktop(b, null).id).toBe('avatar-a');
    expect(avatarForDesktop(setDefaultAvatar(b, 'avatar-b'), 'home').id).toBe('avatar-b');
  });

  it('removing an avatar sends its desktops back to the default, and a removed default passes on; the last one stays', () => {
    let b = removeAvatar(book2(), 'avatar-b');
    expect(b.byDesktop).toEqual({});
    expect(b.avatars.map(a => a.id)).toEqual(['avatar-a']);
    b = removeAvatar(book2(), 'avatar-a');
    expect(b.defaultId).toBe('avatar-b');
    expect(removeAvatar(b, 'avatar-b')).toBe(b);
  });

  it('a patch merges the face field by field; a name is cut at its maximum', () => {
    const b = patchAvatar(book2(), 'avatar-a', { name: 'n'.repeat(90), face: { presence: 40 } });
    expect(b.avatars[0]?.name).toHaveLength(60);
    expect(b.avatars[0]?.face).toMatchObject({ face: 'woman', presence: 40 });
    expect(b.avatars[1]).toEqual(book2().avatars[1]);
  });

  it('assigning: an unknown avatar or null gives the desktop back to the default', () => {
    expect(assignDesktop(book2(), 'home', 'avatar-a').byDesktop).toEqual({ work: 'avatar-b', home: 'avatar-a' });
    expect(assignDesktop(book2(), 'work', null).byDesktop).toEqual({});
    expect(assignDesktop(book2(), 'work', 'avatar-zzz').byDesktop).toEqual({});
  });

  it('no more than the cap; a new id is never one already there', () => {
    let b: AvatarBook = { avatars: [av('avatar-a')], defaultId: 'avatar-a', byDesktop: {} };
    for (let i = 0; i < AVATAR_CAP + 5; i++) b = addAvatar(b, av(newAvatarId(b, 1000)));
    expect(b.avatars).toHaveLength(AVATAR_CAP);
    expect(new Set(b.avatars.map(a => a.id)).size).toBe(AVATAR_CAP);
  });

  it('what is written is what is read back', () => {
    writeAvatarBook(book2());
    expect(readAvatarBook()).toEqual(book2());
  });
});

describe('an avatar’s personality (doc 181 §13.7)', () => {
  it('a lens survives being stored, a value that is no lens is dropped', () => {
    const book = coerceBook({ ...book2(), avatars: [{ ...av('avatar-a'), lens: 'INFJ' }, { ...av('avatar-b'), lens: 'nope' }] });
    expect(book?.avatars[0]?.lens).toBe('INFJ');
    expect(book?.avatars[1] && 'lens' in book.avatars[1]).toBe(false);
  });

  it('a patch sets the lens of one avatar alone', () => {
    const next = patchAvatar(book2(), 'avatar-b', { lens: 'off' });
    expect(next.avatars.map(a => a.lens)).toEqual([undefined, 'off']);
  });

  it('the principal assistant’s name stands for the default avatar with none of its own', () => {
    const book = { ...book2(), avatars: [{ ...av('avatar-a'), name: '' }, av('avatar-b')] };
    expect(avatarDisplayName(book.avatars[0]!, book, 'Irina')).toBe('Irina');
    expect(avatarDisplayName(book.avatars[1]!, book, 'Irina')).toBe('avatar-b');
    expect(avatarDisplayName({ ...book.avatars[1]!, name: '' }, book, 'Irina')).toBe('');
  });
});

describe('a favorite avatar (doc 181 §13.8)', () => {
  it('a star survives being stored, anything but true is no star', () => {
    const book = coerceBook({ ...book2(), avatars: [{ ...av('avatar-a'), favorite: true }, { ...av('avatar-b'), favorite: 'yes' }] });
    expect(book?.avatars[0]?.favorite).toBe(true);
    expect(book?.avatars[1] && 'favorite' in book.avatars[1]).toBe(false);
  });

  it('a patch stars one avatar alone, and takes the star back', () => {
    const starred = patchAvatar(book2(), 'avatar-b', { favorite: true });
    expect(starred.avatars.map(a => a.favorite)).toEqual([undefined, true]);
    expect(patchAvatar(starred, 'avatar-b', { favorite: false }).avatars[1]?.favorite).toBe(false);
  });
});
