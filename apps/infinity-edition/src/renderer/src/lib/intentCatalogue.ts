// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * intentCatalogue — everything this install can open, as intentMatch entries.
 *
 * Two shelves, and they do not fail the same way:
 *
 *   - Built-in widgets come from ALL_BUILTIN_ITEMS, a static import. Always
 *     readable, so there is no "unknown" case for them.
 *   - Installed cartridges come over IPC and CAN fail. A refused read is not an
 *     empty shelf (the same distinction launchApp.ts had to learn), so the
 *     result carries `cartridgesUnread` and the caller says so rather than
 *     announcing "nothing matches" after looking at half the app.
 *
 * ⛔ The MnemoHub catalogue — cartridges that are NOT installed — is deliberately
 * out of scope here. It is a remote, signed catalogue, and proposing something
 * that must be downloaded before it exists is a different verb from opening a
 * window: fusing the two produces a button that does not do what it promised
 * (doc 39 §8 is the same lesson from the other direction). It gets its own pass,
 * with its own copy, or not at all.
 */
import { ALL_BUILTIN_ITEMS } from './dockConfig';
import { buildEntry, isUnspaced, type IntentEntry } from './intentMatch';
import { vocabularyFor } from './intentVocabulary';
import { descriptionText, descriptionVocabulary, keywordVocabulary, labelVocabulary } from './intentDescription';
import { isStoreCategory } from '../../../shared/plugins/cartridgeCategories';
import { cartridgeName } from '../../../shared/plugins/cartridgeName';
import type { LangCode } from '../i18n/useI18n';

export interface IntentCatalogue {
  entries: IntentEntry[];
  /** The installed-cartridge list could not be read. */
  cartridgesUnread: boolean;
}

/**
 * The built-in shelf. Pure, synchronous, never fails.
 *
 * Cached per language: the rows are derived from two static tables, so the
 * result is a constant for a given locale — and the panel asks for it twice on
 * every mount (once to draw immediately, once inside the catalogue read). The
 * cache holds at most seven entries, one per shipped language.
 */
const builtinCache = new Map<LangCode, readonly IntentEntry[]>();

export function builtinEntries(lang: LangCode): IntentEntry[] {
  const cached = builtinCache.get(lang);
  // Copied out: callers append cartridges to the array they are given, and a
  // shared array would grow by one shelf on every read.
  if (cached) return [...cached];

  const built = ALL_BUILTIN_ITEMS.map(item => buildEntry({
    id: item.id,
    label: item.label,
    icon: item.icon,
    kind: 'builtin',
    vocabulary: vocabularyFor(item.id, lang),
  }));
  builtinCache.set(lang, built);
  return [...built];
}

/** Shape of one row of `plugins.getInstalled()`, narrowed to what we read. */
interface InstalledRow {
  id?: unknown;
  manifest?: Record<string, unknown>;
  /** The icon main resolved from the manifest (plugin:getInstalled), a `data:` URI. */
  iconUrl?: unknown;
}

/**
 * The icon to draw for a cartridge, or undefined for the 🧩 fallback.
 *
 * 🪤 Read from the ROW, never from `manifest.icon`: the manifest holds what the
 * author wrote (`icon.svg`, a relative path the renderer cannot load), and main
 * resolves it into `row.iconUrl` for exactly this reason. The line read the
 * manifest field and never drew it, so both halves of the bug hid each other
 * (verifier pass, 2026-09-25). Only an inline image passes: the CSP allows
 * `data:` images and nothing that would fetch.
 */
function rowIcon(row: InstalledRow): string | undefined {
  return typeof row.iconUrl === 'string' && row.iconUrl.startsWith('data:image/') ? row.iconUrl : undefined;
}

/**
 * What to call a cartridge on screen.
 *
 * A manifest's `name` is the PACKAGE name — `@mnemosyne-plugins/mnemo-resto` —
 * and `displayName` is the one a human wrote: "MnemoResto". Every other surface
 * in the shell reads them in that order (PluginStandaloneHost, MnemohubWidget,
 * VaultManager). This file read `name` alone, so the refusal list printed thirty
 * npm ids in a row (field, 2026-09-10: « c'est pas beau »). Every cartridge
 * installed on this machine declares a displayName, so nothing was missing — it
 * was being ignored.
 *
 * 🚨 The scope is dropped from the FALLBACK, and that is not cosmetics. Label
 * words score at LABEL_WEIGHT and are deliberately exempt from the
 * NON_DISCRIMINATING cap in intentMatch — someone typing a window's name means
 * that window. A scope left in the label turns "mnemosyne" and "plugins" into a
 * name-strength match on every cartridge of that publisher at once: the exact
 * failure the cap exists to prevent, arriving through the one door it does not
 * guard. A cartridge that declared no display name answers to its own last
 * segment, which is what a person calls it anyway.
 */
export function cartridgeLabel(manifest: Record<string, unknown> | undefined, appId: string): string {
  // One rule, in shared/plugins/cartridgeName: Whisper's hotwords read it too (doc 159 §6).
  return cartridgeName(manifest, appId);
}

/**
 * Reads the installed cartridges and turns them into entries.
 *
 * 🚨 A cartridge's search words are its OWN name, the `keywords` its author
 * DECLARED, and the words of its OWN description — never a hand-written row in
 * intentVocabulary: we do not know what a third party's cartridge does, and
 * inventing keywords for someone else's app is how the line would confidently
 * propose the wrong window.
 *
 * The description was refused until 2026-10-08 because, read raw, it declared
 * « de », « la », « the », « your » for every cartridge and broke silence on a
 * shelf too small for the noise cap (doc 113 §14). It now goes through
 * intentDescription, which drops function words, short words and the
 * ecosystem's filler, and the bench runs every real manifest one at a time to
 * hold that. It is also the only vocabulary a cartridge carries in the reader's
 * language: keywords are English, `descriptionI18n.fr` says « frise ».
 */
export async function loadIntentCatalogue(lang: LangCode): Promise<IntentCatalogue> {
  const entries = builtinEntries(lang);

  let rows: InstalledRow[];
  try {
    const res = await window.mnemo?.plugins?.getInstalled?.();
    if (!res?.success) {
      console.warn('[intentCatalogue] installed cartridges unreadable:', res?.error ?? 'no reason given');
      return { entries, cartridgesUnread: true };
    }
    rows = (res.plugins ?? []) as InstalledRow[];
  } catch (err) {
    console.warn('[intentCatalogue] installed cartridges threw:', err);
    return { entries, cartridgesUnread: true };
  }

  for (const row of rows) {
    const appId = typeof row?.id === 'string' ? row.id : '';
    if (!appId) continue;
    const manifest = row.manifest;
    const label = cartridgeLabel(manifest, appId);
    entries.push(buildEntry({
      id: `cartridge:${appId}`,
      label,
      labelVocabulary: labelVocabulary(label),
      icon: '🧩',
      iconUrl: rowIcon(row),
      kind: 'installed',
      appId,
      vocabulary: keywordVocabulary(manifest),
      description: descriptionVocabulary(manifest, lang),
      summary: descriptionText(manifest, lang),
      category: isStoreCategory(manifest?.category) ? manifest.category : undefined,
    }));
  }

  return { entries, cartridgesUnread: false };
}

/**
 * A word the person taught the orb from the notebook (doc 207 §14), as main
 * keeps it. `term` is folded like a catalogue term; `target` is an entry id
 * (`notes`, `cartridge:<appId>`).
 */
export interface LearnedWord {
  id: string;
  word: string;
  term: string;
  lang: string;
  target: string;
  targetLabel: string;
  entryId: string;
  sentence: string;
  at: number;
}

/** Why a learned word does not answer right now. */
export type LearnedSuspension = { by: string } | { missing: true };

/**
 * Where a learned term collides with ANOTHER entry: a name or a keyword equal
 * to it, or, for a term without Latin letters (matched by containment in
 * intentMatch), one that contains it or that it contains. Returns that entry's
 * label, or null. Guards 1 and 2 of doc 207 §14.3, the half that depends on
 * what is installed, so it is run again every time the catalogue is built.
 */
export function learnedCollision(term: string, target: string, entries: readonly IntentEntry[]): string | null {
  const inside = isUnspaced(term);
  for (const e of entries) {
    if (e.id === target) continue;
    for (const set of [e.labelTerms, e.labelMatchTerms, e.keywordTerms]) {
      if (!set) continue;
      for (const other of set) {
        if (other === term) return e.label;
        if ((inside || isUnspaced(other)) && other.length >= 2 && (other.includes(term) || term.includes(other))) return e.label;
      }
    }
  }
  return null;
}

/**
 * The catalogue with the person's learned words added to their windows, in
 * one language. A word whose window is not installed, or that another entry
 * now declares (a cartridge installed after it was learned), is SUSPENDED:
 * left out, never deleted (doc 207 §14.3). Entries are copied, never mutated:
 * the built-in shelf is cached and shared.
 */
export function withLearnedWords(
  entries: readonly IntentEntry[],
  learned: readonly LearnedWord[],
  lang: LangCode,
): { entries: IntentEntry[]; suspended: Map<string, LearnedSuspension> } {
  const suspended = new Map<string, LearnedSuspension>();
  const add = new Map<string, string[]>();
  for (const w of learned) {
    if (w.lang !== lang) continue;
    if (!entries.some(e => e.id === w.target)) { suspended.set(w.id, { missing: true }); continue; }
    const by = learnedCollision(w.term, w.target, entries);
    if (by) { suspended.set(w.id, { by }); continue; }
    add.set(w.target, [...(add.get(w.target) ?? []), w.term]);
  }
  if (add.size === 0) return { entries: [...entries], suspended };
  return {
    entries: entries.map(e => {
      const terms = add.get(e.id);
      if (!terms) return e;
      return {
        ...e,
        keywordTerms: new Set([...e.keywordTerms, ...terms]),
        unspacedTerms: [...e.unspacedTerms, ...terms.filter(isUnspaced)],
      };
    }),
    suspended,
  };
}
