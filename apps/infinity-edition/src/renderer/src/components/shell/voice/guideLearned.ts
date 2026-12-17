// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * guideLearned — what a guided path learned from the person's answers
 * (doc 183 §3-§5): an app they are not interested in, a choice they make
 * often, a question they skip.
 *
 * Typed entries, read by kind and key, never by similarity: « was Muse
 * refused? » has a yes or a no, and a nearest-neighbour recall always answers
 * something (doc 183 §3.1).
 *
 * 🪤 Kept in localStorage, not in a vault (doc 183 §3, deviation of
 * 2026-10-27): the core has no « every chronicle of a type » read, and adding
 * one means rebuilding the engine's dist while other sessions work on main.
 * The orb's other learned things live here too (the transcript repairs of
 * doc 121, the language notice). The walls of doc 58 hold by construction:
 * nothing here is indexed, dreamed or retrieved.
 *
 * Pure apart from the injectable store; the card and the orb both read it.
 *
 * @module components/shell/voice/guideLearned
 */
import type { DoorsTree, LearnKind } from '../../../../../shared/types/manual/manualDoors';

/** One thing learned. `count` is the times an option was chosen (option.preferred). */
export interface LearnedEntry {
  kind: LearnKind;
  /** An app id, an option id, a node id, or `@offer` / `@open:<app>` for a declined offer. */
  key: string;
  /** When it was learned, or last chosen. */
  at: number;
  count?: number;
}

/** The part of `Storage` this module uses. */
export interface LearnedStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Dispatched in THIS window when a path learns or forgets, so the card re-reads; other windows hear a `storage` event. */
export const GUIDE_LEARNED_EVENT = 'mnemo:guide-learned';

/** An option chosen this many times is offered first (doc 183 §4). Declared, not measured. */
export const PREFERRED_AFTER = 3;

/** The key a declined offer is kept under. */
export const OFFER_KEY = '@offer';
/** The key a declined offer on an app's opening is kept under. */
export const openKey = (appId: string): string => `@open:${appId}`;
/** True for a key that names an app (`@mnemosyne-plugins/muse`), false for a declined offer. 🪤 App ids start with `@` too. */
export const isAppKey = (key: string): boolean => key !== OFFER_KEY && !key.startsWith('@open:');

const KEY_PREFIX = 'mnemo:guide-learned:';

function store(explicit?: LearnedStore | null): LearnedStore | null {
  if (explicit !== undefined) return explicit;
  return typeof localStorage === 'undefined' ? null : localStorage;
}

/**
 * What a path learned. 🎭 An unreadable store reads as « nothing learned »:
 * the orb then offers again, which is the side that hides nothing the person
 * never said no to.
 */
export function readLearned(guide: string, s?: LearnedStore | null): LearnedEntry[] {
  try {
    const raw = store(s)?.getItem(KEY_PREFIX + guide);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((e): e is LearnedEntry => !!e && typeof e === 'object'
      && typeof (e as LearnedEntry).kind === 'string' && typeof (e as LearnedEntry).key === 'string'
      && typeof (e as LearnedEntry).at === 'number');
  } catch (err) {
    console.warn(`[guide] what "${guide}" learned could not be read, read as nothing:`, err);
    return [];
  }
}

function write(guide: string, entries: LearnedEntry[], s?: LearnedStore | null): boolean {
  try {
    const st = store(s);
    if (!st) return false;
    st.setItem(KEY_PREFIX + guide, JSON.stringify(entries));
  } catch (err) {
    console.warn(`[guide] what "${guide}" learned could not be saved:`, err);
    return false;
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(GUIDE_LEARNED_EVENT, { detail: { guide } }));
  return true;
}

/**
 * Learns one thing. A kind the path does not declare is never written
 * (doc 183 §4): the caller passes the path's `learns`.
 *
 * @returns false when nothing was written (kind not declared, store refused)
 */
export function learn(guide: string, learns: readonly LearnKind[], kind: LearnKind, key: string, now: number, s?: LearnedStore | null): boolean {
  if (!learns.includes(kind)) return false;
  const entries = readLearned(guide, s);
  const i = entries.findIndex(e => e.kind === kind && e.key === key);
  const found = i >= 0 ? entries[i] : undefined;
  if (found) entries[i] = kind === 'option.preferred' ? { ...found, at: now, count: (found.count ?? 0) + 1 } : { ...found, at: now };
  else entries.push(kind === 'option.preferred' ? { kind, key, at: now, count: 1 } : { kind, key, at: now });
  return write(guide, entries, s);
}

/** Forgets one thing (the card's button, « repropose-moi Muse »). */
export function forget(guide: string, kind: LearnKind, key: string, s?: LearnedStore | null): boolean {
  const entries = readLearned(guide, s);
  const kept = entries.filter(e => !(e.kind === kind && e.key === key));
  if (kept.length === entries.length) return false;
  return write(guide, kept, s);
}

/** True when this exact thing was learned. */
export function has(entries: readonly LearnedEntry[], kind: LearnKind, key: string): boolean {
  return entries.some(e => e.kind === kind && e.key === key);
}

/** Times an option was chosen; 0 when never. */
export function chosenCount(entries: readonly LearnedEntry[], optionKey: string): number {
  return entries.find(e => e.kind === 'option.preferred' && e.key === optionKey)?.count ?? 0;
}

/** The entries the card shows: preferences only once they change something (PREFERRED_AFTER). */
export function shownEntries(entries: readonly LearnedEntry[]): LearnedEntry[] {
  return entries
    .filter(e => e.kind !== 'option.preferred' || (e.count ?? 0) >= PREFERRED_AFTER)
    .sort((a, b) => b.at - a.at);
}

/** The line a learned entry is read as, in the person's words. */
export function learnedLine(tree: DoorsTree, e: LearnedEntry, t: (key: string, vars?: Record<string, string | number>) => string): string {
  if (e.kind === 'door.refused') {
    if (e.key === OFFER_KEY) return t('guide.learned.offer');
    if (e.key.startsWith('@open:')) {
      const app = e.key.slice('@open:'.length);
      return t('guide.learned.open', { app: tree.names[app] ?? app });
    }
    return t('guide.learned.refused', { app: tree.names[e.key] ?? e.key });
  }
  if (e.kind === 'option.preferred') {
    const [nodeId, optionId] = e.key.split(':');
    const label = tree.nodes[nodeId ?? '']?.options?.find(o => o.id === optionId)?.label ?? e.key;
    return t('guide.learned.preferred', { option: label, count: e.count ?? 0 });
  }
  const ask = tree.nodes[e.key]?.ask.replace('{options}', '…') ?? e.key;
  return t('guide.learned.skipped', { question: ask });
}
