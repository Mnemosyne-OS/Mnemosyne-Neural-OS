// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useIntentCatalogue — everything this install can open, for a component that
 * reads commands (the spoken assistant, the typed chat).
 *
 * The shelf is the empty-desktop line's (lib/intentCatalogue, doc 113): the
 * built-in widgets with their per-language vocabulary, synchronously, plus the
 * installed cartridges over IPC. Built-ins are returned at once so the first
 * command of a session is never answered against an empty list; cartridges
 * arrive when the read completes.
 *
 * One IPC read per language per session (project rule 15), and 🎭 a read that
 * could NOT list the cartridges is never cached: the next mount asks again
 * instead of freezing half a shelf for the whole session.
 *
 * @module hooks/useIntentCatalogue
 */
import { useEffect, useMemo, useState } from 'react';
import { builtinEntries, loadIntentCatalogue, withLearnedWords, type LearnedWord } from '../lib/intentCatalogue';
import type { IntentEntry } from '../lib/intentMatch';
import { LANGUAGES, type LangCode } from '../i18n/useI18n';

/** Safety net over the IPC read (project rule 9): the built-in shelf stands in. */
const READ_TIMEOUT_MS = 15_000;

/** A locale string as the catalogue's key — anything unknown reads as English,
 *  the language the dock labels are written in anyway. */
export function asLangCode(lang: string | undefined): LangCode {
  return lang && lang in LANGUAGES ? (lang as LangCode) : 'en';
}

const cache = new Map<LangCode, readonly IntentEntry[]>();

/**
 * The words the person taught the orb from the notebook (doc 207 §14). Read
 * once, then again only when the notebook says it changed. Null = not read yet.
 */
let learnedCache: readonly LearnedWord[] | null = null;
let learnedRead: Promise<readonly LearnedWord[]> | null = null;

function readLearned(): Promise<readonly LearnedWord[]> {
  if (learnedCache) return Promise.resolve(learnedCache);
  if (learnedRead) return learnedRead;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), READ_TIMEOUT_MS); });
  const read = Promise.resolve(window.mnemo?.orbNotebook?.learned?.())
    .then(res => {
      if (res?.success && res.data) return res.data.words as readonly LearnedWord[];
      if (res) console.warn('[useIntentCatalogue] learned words unreadable:', res.error ?? 'no reason given');
      return null;
    })
    .catch(err => { console.warn('[useIntentCatalogue] learned words threw:', err); return null; });
  learnedRead = Promise.race([read, timeout])
    .then(words => {
      if (words === null) return [] as readonly LearnedWord[];
      learnedCache = words;
      return words;
    })
    .finally(() => { if (timer) clearTimeout(timer); learnedRead = null; });
  return learnedRead;
}

/** Test seam. */
export function resetIntentCatalogueCache(): void {
  cache.clear();
  learnedCache = null;
  learnedRead = null;
}

/**
 * @param lang - The person's language
 * @param opts.withLearned - false = the shelf WITHOUT the learned words, as the
 *   learning guard compares against (doc 207 §14.3). Default true.
 */
export function useIntentCatalogue(lang: string | undefined, opts: { withLearned?: boolean } = {}): readonly IntentEntry[] {
  const withLearned = opts.withLearned !== false;
  const code = asLangCode(lang);
  const [entries, setEntries] = useState<readonly IntentEntry[]>(() => cache.get(code) ?? builtinEntries(code));

  useEffect(() => {
    let alive = true;
    const cached = cache.get(code);
    if (cached) {
      setEntries(cached);
      return () => { alive = false; };
    }
    setEntries(builtinEntries(code));
    let timer: ReturnType<typeof setTimeout> | null = null;
    const timeout = new Promise<'timeout'>(resolve => { timer = setTimeout(() => resolve('timeout'), READ_TIMEOUT_MS); });
    void Promise.race([loadIntentCatalogue(code), timeout])
      .then(res => {
        if (!alive) return;
        if (res === 'timeout') {
          console.warn('[useIntentCatalogue] installed cartridges not listed within 15 s — built-ins only for now');
          return;
        }
        if (!res.cartridgesUnread) cache.set(code, res.entries);
        setEntries(res.entries);
      })
      .catch(err => { console.warn('[useIntentCatalogue] catalogue read threw:', err); })
      .finally(() => { if (timer) clearTimeout(timer); });
    return () => { alive = false; };
  }, [code]);

  const [learned, setLearned] = useState<readonly LearnedWord[]>(() => learnedCache ?? []);
  useEffect(() => {
    let alive = true;
    const refresh = () => { void readLearned().then(words => { if (alive) setLearned(words); }); };
    refresh();
    const off = window.mnemo?.orbNotebook?.onChanged?.(() => { learnedCache = null; refresh(); });
    return () => { alive = false; off?.(); };
  }, []);

  return useMemo(() => (withLearned && learned.length ? withLearnedWords(entries, learned, code).entries : entries), [entries, learned, code, withLearned]);
}
