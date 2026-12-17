// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbListenSources — « qu'est-ce qu'on écoute ? » (doc 31 §14.7): the person's
 * list of sources for the continuous listen, each with a name and an icon they
 * chose, and the one picked last.
 *
 * Tony, 2026-10-16: YouTube, Instagram, Facebook, Meet…, a « + ajouter », a
 * source chosen at the start or on the note, and maybe a spine of its own
 * later. The spine is NOT built: the source rides the note (front matter, a
 * tag and a line of text) so it can become one.
 *
 * - A source is data (localStorage); its icon is a KEY in a closed list, never
 *   a component or a path: an icon is code, a stored value is not.
 * - Absent or unreadable list: the four Tony named. A stored list keeps only
 *   its readable entries; an icon no longer offered falls back to the first.
 * - The last choice is an id; one that no longer exists reads as « no source ».
 *
 * @module shell/floatingOrb/orbListenSources
 */
import { useCallback, useEffect, useState } from 'react';
import {
  BookOpen, Facebook, Globe, GraduationCap, Headphones, Instagram, Mic, Music, Phone, Podcast, Presentation, Radio, Tv, Users, Video, Youtube,
  type LucideIcon,
} from 'lucide-react';

/** The icons a source may wear, by key. */
export const LISTEN_SOURCE_ICONS = {
  youtube: Youtube, instagram: Instagram, facebook: Facebook, video: Video, users: Users, mic: Mic,
  tv: Tv, radio: Radio, podcast: Podcast, phone: Phone, music: Music, book: BookOpen,
  presentation: Presentation, graduation: GraduationCap, headphones: Headphones, globe: Globe,
} as const satisfies Record<string, LucideIcon>;

export type ListenSourceIcon = keyof typeof LISTEN_SOURCE_ICONS;
export const LISTEN_SOURCE_ICON_KEYS = Object.keys(LISTEN_SOURCE_ICONS) as ListenSourceIcon[];

export interface ListenSource { id: string; name: string; icon: ListenSourceIcon }

/** A name the person can read in a menu pill. */
export const LISTEN_SOURCE_NAME_MAX = 40;

export const DEFAULT_LISTEN_SOURCES: readonly ListenSource[] = [
  { id: 'youtube', name: 'YouTube', icon: 'youtube' },
  { id: 'instagram', name: 'Instagram', icon: 'instagram' },
  { id: 'facebook', name: 'Facebook', icon: 'facebook' },
  { id: 'meet', name: 'Meet', icon: 'video' },
];

const SOURCES_KEY = 'mnemo:orb_listen_sources';
const CHOICE_KEY = 'mnemo:orb_listen_source';
/** Fired on every write, so every orb of this window shows the same list. */
export const LISTEN_SOURCES_EVENT = 'mnemo:orb-listen-sources';

const isIcon = (v: unknown): v is ListenSourceIcon => typeof v === 'string' && v in LISTEN_SOURCE_ICONS;

/** A name cleaned for a pill and a front matter line: one line, trimmed, bounded. */
export function cleanSourceName(raw: string): string {
  return raw.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, LISTEN_SOURCE_NAME_MAX);
}

/** A stored list read back defensively. */
export function coerceListenSources(raw: unknown): ListenSource[] {
  if (!Array.isArray(raw)) return [...DEFAULT_LISTEN_SOURCES];
  const out: ListenSource[] = [];
  for (const item of raw) {
    const s = item as Partial<ListenSource> | null;
    const name = typeof s?.name === 'string' ? cleanSourceName(s.name) : '';
    if (!s || typeof s.id !== 'string' || !s.id || !name) continue;
    if (out.some(o => o.id === s.id)) continue;
    out.push({ id: s.id, name, icon: isIcon(s.icon) ? s.icon : LISTEN_SOURCE_ICON_KEYS[0] as ListenSourceIcon });
  }
  return out;
}

export function readListenSources(): ListenSource[] {
  try {
    const raw = localStorage.getItem(SOURCES_KEY);
    return raw ? coerceListenSources(JSON.parse(raw)) : [...DEFAULT_LISTEN_SOURCES];
  } catch (err) {
    console.warn('[orb-listen] sources unreadable, the default ones are shown:', err instanceof Error ? err.message : err);
    return [...DEFAULT_LISTEN_SOURCES];
  }
}

function writeListenSources(sources: ListenSource[]): void {
  try {
    localStorage.setItem(SOURCES_KEY, JSON.stringify(sources));
  } catch (err) {
    console.warn('[orb-listen] sources not saved, they last until the app restarts:', err instanceof Error ? err.message : err);
  }
}

/** The id picked last, or '' for « no source ». */
export function readListenSourceChoice(): string {
  try {
    return localStorage.getItem(CHOICE_KEY) ?? '';
  } catch (err) {
    console.warn('[orb-listen] source choice unreadable, no source is used:', err instanceof Error ? err.message : err);
    return '';
  }
}

function writeListenSourceChoice(id: string): void {
  try {
    localStorage.setItem(CHOICE_KEY, id);
  } catch (err) {
    console.warn('[orb-listen] source choice not saved:', err instanceof Error ? err.message : err);
  }
}

/** A new id that no source of the list has. */
function freshId(name: string, taken: readonly ListenSource[]): string {
  const base = name.toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'source';
  let id = base;
  for (let n = 2; taken.some(s => s.id === id); n++) id = `${base}-${n}`;
  return id;
}

/**
 * The list, the source picked last (null = none), and the two ways to change
 * them; followed live by every orb of this window.
 */
export function useListenSources(): {
  sources: ListenSource[];
  chosen: ListenSource | null;
  choose: (id: string) => void;
  add: (name: string, icon: ListenSourceIcon) => ListenSource | null;
} {
  const [sources, setSources] = useState<ListenSource[]>(readListenSources);
  const [chosenId, setChosenId] = useState<string>(readListenSourceChoice);
  useEffect(() => {
    const on = () => { setSources(readListenSources()); setChosenId(readListenSourceChoice()); };
    window.addEventListener(LISTEN_SOURCES_EVENT, on);
    return () => window.removeEventListener(LISTEN_SOURCES_EVENT, on);
  }, []);
  const choose = useCallback((id: string) => {
    setChosenId(id);
    writeListenSourceChoice(id);
    window.dispatchEvent(new CustomEvent(LISTEN_SOURCES_EVENT));
  }, []);
  const add = useCallback((rawName: string, icon: ListenSourceIcon): ListenSource | null => {
    const name = cleanSourceName(rawName);
    if (!name || !isIcon(icon)) return null;
    const current = readListenSources();
    const source: ListenSource = { id: freshId(name, current), name, icon };
    const next = [...current, source];
    writeListenSources(next);
    setSources(next);
    window.dispatchEvent(new CustomEvent(LISTEN_SOURCES_EVENT));
    return source;
  }, []);
  const chosen = sources.find(s => s.id === chosenId) ?? null;
  return { sources, chosen, choose, add };
}
