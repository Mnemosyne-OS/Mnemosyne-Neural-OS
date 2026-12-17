// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useAvatars — the assistant's avatars (doc 181 §1-§2): a face, a voice and a
 * language under one name, and which desktop wears which.
 *
 * Kept in localStorage and synced like the face was (a custom event in this
 * window, the storage event across windows): the Avatar Studio writes, the
 * board's background reads. The desktop → avatar table lives here rather than
 * in the layout file, which only the board writes.
 *
 * The first read with nothing stored makes the first avatar from the face
 * setting of before avatars, so nobody loses the face they wore.
 *
 * @module theme/useAvatars
 */
import { useCallback, useEffect, useState } from 'react';
import { LANGUAGES, type LangCode } from '../i18n/useI18n';
import { coerceAiFace, readLegacyAiFace, type AiFaceConfig } from './aiFaceConfig';
import { isMbtiLens, type MbtiLens } from '../components/widgets/chat/mbtiLens';

/** The voice an avatar speaks in; null on the avatar = the app's own (Settings › Voice). */
export interface AvatarVoice {
  family: 'system' | 'local' | 'elevenlabs';
  /** A local engine of the registry (localTtsEngines) and one of its voices. */
  localEngine?: string;
  localVoice?: string;
  /** An ElevenLabs voice id (the key stays main-side). */
  elevenVoiceId?: string;
  /**
   * A named voice of the library instead of the recorded sample (doc 181 §10):
   * one the voice studio made, or a clip a human dropped in `speakers/`.
   * Qwen3 only; main refuses an unknown name rather than speak another voice.
   */
  clone?: string;
}

export interface Avatar {
  id: string;
  /** Its name in the Studio; empty = never named. */
  name: string;
  face: AiFaceConfig;
  voice: AvatarVoice | null;
  /** The language its voice reads in; null = the app's. */
  lang: LangCode | null;
  /**
   * Its personality: the chat's cognitive lens, one of the sixteen or 'off'
   * (doc 181 §13.7). Absent = never chosen: it speaks with the chat's lens of
   * before (mbtiLens `lensOf`).
   */
  lens?: MbtiLens;
  /** Starred in the Studio: offered first when a desktop is given an avatar (doc 181 §13.8). */
  favorite?: boolean;
}

export interface AvatarBook {
  avatars: Avatar[];
  /** Worn by every desktop that has none of its own. */
  defaultId: string;
  /** Desktop id → avatar id. */
  byDesktop: Record<string, string>;
}

/** More than this is a list nobody reads at a glance; the Studio stops offering « new ». */
export const AVATAR_CAP = 24;
export const AVATAR_NAME_MAX = 60;
/** The first avatar, made from the face of before avatars. */
export const MAIN_AVATAR_ID = 'avatar-main';

const LS_KEY = 'mnemo_avatars';
const CHANGED_EVENT = 'mnemo:avatars-changed';
const ID_RE = /^avatar-[a-z0-9-]{1,40}$/;
const VOICE_FIELD_MAX = 200;

const isLang = (v: unknown): v is LangCode => typeof v === 'string' && Object.prototype.hasOwnProperty.call(LANGUAGES, v);
const shortString = (v: unknown): string | undefined => (typeof v === 'string' && v.length > 0 && v.length <= VOICE_FIELD_MAX ? v : undefined);

/** A stored voice, or null when it is not one. */
export function coerceVoice(raw: unknown): AvatarVoice | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  if (p.family !== 'system' && p.family !== 'local' && p.family !== 'elevenlabs') return null;
  const localEngine = shortString(p.localEngine), localVoice = shortString(p.localVoice), elevenVoiceId = shortString(p.elevenVoiceId);
  const clone = shortString(p.clone);
  return {
    family: p.family,
    ...(localEngine ? { localEngine } : {}),
    ...(localVoice ? { localVoice } : {}),
    ...(elevenVoiceId ? { elevenVoiceId } : {}),
    ...(clone ? { clone } : {}),
  };
}

function coerceAvatar(raw: unknown): Avatar | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  if (typeof p.id !== 'string' || !ID_RE.test(p.id)) return null;
  return {
    id: p.id,
    name: typeof p.name === 'string' ? p.name.slice(0, AVATAR_NAME_MAX) : '',
    face: coerceAiFace(p.face),
    voice: coerceVoice(p.voice),
    lang: isLang(p.lang) ? p.lang : null,
    ...(isMbtiLens(p.lens) ? { lens: p.lens } : {}),
    ...(p.favorite === true ? { favorite: true } : {}),
  };
}

/** A stored book, entry by entry; null when nothing of it is usable. */
export function coerceBook(raw: unknown): AvatarBook | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  const seen = new Set<string>();
  const avatars = (Array.isArray(p.avatars) ? p.avatars : []).flatMap(a => {
    const av = coerceAvatar(a);
    if (!av || seen.has(av.id)) return [];
    seen.add(av.id);
    return [av];
  }).slice(0, AVATAR_CAP);
  const first = avatars[0];
  if (!first) return null;
  const defaultId = typeof p.defaultId === 'string' && seen.has(p.defaultId) ? p.defaultId : first.id;
  const byDesktop: Record<string, string> = {};
  if (p.byDesktop && typeof p.byDesktop === 'object') {
    for (const [desk, id] of Object.entries(p.byDesktop as Record<string, unknown>)) {
      if (typeof id === 'string' && seen.has(id) && desk.length > 0 && desk.length <= 80) byDesktop[desk] = id;
    }
  }
  return { avatars, defaultId, byDesktop };
}

/** The first avatar: the face of before avatars, no voice or language of its own. */
const firstAvatar = (): Avatar => ({ id: MAIN_AVATAR_ID, name: '', face: readLegacyAiFace(), voice: null, lang: null });

/** The first book: one avatar wearing the face of before avatars. */
export function firstBook(): AvatarBook {
  return { avatars: [firstAvatar()], defaultId: MAIN_AVATAR_ID, byDesktop: {} };
}

/** The stored book, or the first one made from the face of before. */
export function readAvatarBook(): AvatarBook {
  try {
    const raw = localStorage.getItem(LS_KEY);
    const book = raw ? coerceBook(JSON.parse(raw)) : null;
    if (book) return book;
  } catch (err) {
    console.warn('[useAvatars] could not read the avatars:', err);
  }
  return firstBook();
}

/** Writes the book and tells every reader in this window (other windows hear the storage event). */
export function writeAvatarBook(book: AvatarBook): void {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(book));
  } catch (err) {
    console.warn('[useAvatars] could not save the avatars:', err);
  }
  // Deferred: a writer may run inside a state updater, during render.
  queueMicrotask(() => window.dispatchEvent(new CustomEvent(CHANGED_EVENT)));
}

/** Calls `fn` when the book changes, here or in another window; returns the unsubscribe. */
export function onAvatarBookChange(fn: () => void): () => void {
  const onStorage = (e: StorageEvent) => { if (e.key === LS_KEY) fn(); };
  window.addEventListener(CHANGED_EVENT, fn);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CHANGED_EVENT, fn);
    window.removeEventListener('storage', onStorage);
  };
}

// ── Pure changes ─────────────────────────────────────────────────────────────

/**
 * The name an avatar goes by: its own, else the principal assistant's name
 * for the default avatar (Settings › Profile), else '' (the caller says
 * « unnamed »).
 */
export function avatarDisplayName(a: Avatar, book: AvatarBook, principalName: string): string {
  return a.name || (a.id === book.defaultId ? principalName : '');
}

/** The avatar a desktop wears: its own, or the default one. */
export function avatarForDesktop(book: AvatarBook, desktopId: string | null): Avatar {
  const own = desktopId ? book.byDesktop[desktopId] : undefined;
  return book.avatars.find(a => a.id === own) ?? book.avatars.find(a => a.id === book.defaultId) ?? book.avatars[0] ?? firstAvatar();
}

/** A fresh avatar id, never one already in the book. */
export function newAvatarId(book: AvatarBook, now = Date.now()): string {
  let n = now;
  while (book.avatars.some(a => a.id === `avatar-${n.toString(36)}`)) n++;
  return `avatar-${n.toString(36)}`;
}

/** A new avatar at the end of the book; the book unchanged at the cap. */
export function addAvatar(book: AvatarBook, avatar: Avatar): AvatarBook {
  if (book.avatars.length >= AVATAR_CAP || book.avatars.some(a => a.id === avatar.id)) return book;
  return { ...book, avatars: [...book.avatars, avatar] };
}

/** One avatar changed; its face merged field by field. */
export function patchAvatar(book: AvatarBook, id: string, patch: Partial<Omit<Avatar, 'id' | 'face'>> & { face?: Partial<AiFaceConfig> }): AvatarBook {
  return {
    ...book,
    avatars: book.avatars.map(a => (a.id !== id ? a : {
      ...a,
      ...(patch.name !== undefined ? { name: patch.name.slice(0, AVATAR_NAME_MAX) } : {}),
      ...(patch.voice !== undefined ? { voice: patch.voice } : {}),
      ...(patch.lang !== undefined ? { lang: patch.lang } : {}),
      ...(patch.lens !== undefined ? { lens: patch.lens } : {}),
      ...(patch.favorite !== undefined ? { favorite: patch.favorite } : {}),
      ...(patch.face ? { face: coerceAiFace({ ...a.face, ...patch.face }) } : {}),
    })),
  };
}

/** An avatar gone: the desktops that wore it wear the default; the last one stays. */
export function removeAvatar(book: AvatarBook, id: string): AvatarBook {
  const avatars = book.avatars.filter(a => a.id !== id);
  const first = avatars[0];
  if (!first) return book;
  const byDesktop = Object.fromEntries(Object.entries(book.byDesktop).filter(([, a]) => a !== id));
  return { avatars, defaultId: book.defaultId === id ? first.id : book.defaultId, byDesktop };
}

export function setDefaultAvatar(book: AvatarBook, id: string): AvatarBook {
  return book.avatars.some(a => a.id === id) ? { ...book, defaultId: id } : book;
}

/** A desktop given an avatar of its own, or back to the default (null). */
export function assignDesktop(book: AvatarBook, desktopId: string, avatarId: string | null): AvatarBook {
  const byDesktop = { ...book.byDesktop };
  if (avatarId && book.avatars.some(a => a.id === avatarId)) byDesktop[desktopId] = avatarId;
  else delete byDesktop[desktopId];
  return { ...book, byDesktop };
}

// ── React ────────────────────────────────────────────────────────────────────

/** The book and a way to change it; every window that reads it follows a change made in any of them. */
export function useAvatarBook(): [AvatarBook, (change: (book: AvatarBook) => AvatarBook) => void] {
  const [book, setBook] = useState<AvatarBook>(readAvatarBook);
  useEffect(() => onAvatarBookChange(() => setBook(readAvatarBook())), []);
  const change = useCallback((fn: (b: AvatarBook) => AvatarBook) => {
    // Read fresh rather than from this render: another window may have written since.
    const next = fn(readAvatarBook());
    writeAvatarBook(next);
    setBook(next);
  }, []);
  return [book, change];
}
