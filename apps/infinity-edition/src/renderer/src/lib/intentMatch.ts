// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * intentMatch — turning "what I would like" into windows that ALREADY exist.
 *
 * The palette (Ctrl+K) asks you to NAME a widget. This asks you to DESCRIBE
 * what you want, and answers with the windows this install can actually open.
 *
 * 🚨 The whole difficulty is the refusal. A nearest-match ranks every entry and
 * hands back the closest one even when nothing fits: "I want to do my taxes"
 * against sixteen widgets still produces a winner. That is the same failure the
 * memory recall has (a miss scores 0.86-1.00, a hit scores 1.00) and the reason
 * the shipped manual (doc 102) has THREE outputs where the middle one IS the
 * feature. Same shape here:
 *
 *   - `idle`      — nothing typed. Not a search, so not an answer.
 *   - `searched` with matches — windows to propose.
 *   - `searched` with NO matches — we looked and found nothing. The caller says
 *     so and lists `catalogue`, which is built from the entries that were
 *     actually searched. A hand-written list of "things I can do" goes stale
 *     the day a widget is added, which is exactly the drift the manual channel
 *     exists to avoid.
 *
 * 🚨 The vocabulary is CLOSED: only words declared in intentVocabulary (plus the
 * translated label's own words) can match anything. That is what makes silence
 * possible at all, and it is why there is no stopword list here — an ordinary
 * word matches nothing because nothing declares it. (The manual needed stopword
 * lists because BM25 over prose lets "how" match a chunk that merely contains
 * "how".) A consequence worth stating: a keyword that does not describe what the
 * widget really does is a lie this file cannot detect. The vocabulary table is
 * where that honesty is kept.
 *
 * 🎭 `cartridgesUnread` is not decoration. The built-in catalogue is a static
 * import and can always be read; the installed-cartridge list comes over IPC and
 * can fail. Saying "nothing matches" after reading half the shelf is a claim
 * made without having looked, so the caller carries the doubt into its copy.
 *
 * Pure on purpose: no React, no i18n, no window. The empty-desktop line is the
 * first caller; the command palette is meant to be the second.
 */

/** One openable thing, with its search terms already folded. */
export interface IntentEntry {
  /** Widget id for a builtin, or the cartridge's widget id. */
  id: string;
  /** Shown to the human, in their language. */
  label: string;
  icon: string;
  iconUrl?: string;
  kind: 'builtin' | 'installed';
  /** Set for `installed` only: what launchAppById needs. */
  appId?: string;
  /**
   * Folded words, as sets: every lookup here is a membership test run once per
   * typed word per entry, on every keystroke.
   */
  labelTerms: ReadonlySet<string>;
  /**
   * The name's words this line scores by, when not all of them should
   * (lib/intentDescription.labelVocabulary). Absent = labelTerms. The voice
   * router keeps reading labelTerms: « Ouvre Memory Explorer » is opened by
   * the whole name, filler word included.
   */
  labelMatchTerms?: ReadonlySet<string>;
  keywordTerms: ReadonlySet<string>;
  /**
   * Words lent by a cartridge's description (lib/intentDescription), already
   * filtered. Empty for a built-in. Weighed BELOW a declared keyword: see
   * DESCRIPTION_WEIGHT.
   */
  descriptionTerms: ReadonlySet<string>;
  /** What the card shows under the name: the cartridge's description. Absent for a built-in. */
  summary?: string;
  /**
   * The store category the manifest DECLARES (`Research`, `Memory`…). 🎭 Absent
   * when it declares none or an unknown one: the Hub files those under `System`
   * so they are listed somewhere, but printing « Système » on a card would be a
   * category nobody chose.
   */
  category?: string;
  /**
   * The keywords written in a script that has no spaces, precomputed.
   *
   * Almost always EMPTY — only the Chinese vocabulary populates it. Keeping it
   * separate means the containment scan below costs one length check for every
   * other locale, instead of a regex per keyword per entry per keystroke.
   */
  unspacedTerms: readonly string[];
}

/** One proposal, and why it is here. */
export interface IntentMatch {
  entry: IntentEntry;
  score: number;
  /**
   * The words the HUMAN typed that put this card here, in their own spelling.
   *
   * Carried so the card can say "because you said « pdf »". A proposal that
   * cannot explain itself is indistinguishable from a guess, and a reason that
   * reads absurd is caught by the person reading it — which is the only review
   * this vocabulary will ever get on a machine we do not own.
   */
  because: string[];
  /**
   * At least one counted word is the window's NAME or a keyword its author
   * DECLARED. False when only description prose put it here.
   *
   * 🚨 The voice router opens a window without asking, so it reads this: a
   * single word of someone's prose (« clients » in MnemoResto's description)
   * must not open a window on its own. The line shows such a card, with its
   * reason, and the person decides (verifier pass, 2026-10-08, doc 113 §15.2).
   */
  declared: boolean;
}

export type IntentOutcome =
  | { state: 'idle' }
  | {
      state: 'searched';
      matches: IntentMatch[];
      /** Every label that was searched, in catalogue order. Built from `entries`. */
      catalogue: string[];
      /** The installed-cartridge list could not be read: half the shelf is unknown. */
      cartridgesUnread: boolean;
    };

/** A label match is worth three keyword matches. */
const LABEL_WEIGHT = 6;
const KEYWORD_WEIGHT = 2;
/**
 * A description word counts half a declared keyword.
 *
 * 🚨 Not equal, and the reason is the voice router (doc 121), which treats a
 * tie at the top as "ask the model". « clients » is a keyword MnemoCRM declared
 * and a word MnemoResto's description happens to use: at equal weight
 * « ouvre mes clients » stopped opening the CRM. What an author declared
 * outranks what their prose mentions. Integers on purpose: the tie check is an
 * equality.
 */
const DESCRIPTION_WEIGHT = 1;

/** How many proposals a scene may hold before it stops being a proposal. */
export const DEFAULT_LIMIT = 4;

/**
 * Past this many entries, a keyword stops telling them apart.
 *
 * The same number the vocabulary's own drift test enforces, for the same
 * reason — kept here as well because installed cartridges add vocabulary at
 * runtime, where that test cannot reach.
 */
export const NON_DISCRIMINATING = 3;

/**
 * lowercase → strip accents → strip a plural 's'.
 *
 * The plural pass is what the manual channel had to learn the hard way: "work"
 * against "works" is one letter and was a complete miss. Guarded three ways —
 * short words keep their 's' ("dos", "gps"), and "ss" is never a plural
 * ("process", "progress").
 *
 * 🪤 It is still WRONG for words whose final s is not a plural, and the collision
 * is not theoretical: French "mois" (month) folds onto "moi" (me), so declaring
 * "mois" on the agenda made "raconte-moi une blague" propose the calendar. The
 * fold is symmetric, so the damage only ever comes through the vocabulary table:
 * the rule is that a word may not be declared if folding it lands on a different,
 * common word. Pinned by a test so this stays a fact and not a memory.
 */
export function foldTerm(raw: string): string {
  const folded = raw.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (folded.length > 3 && folded.endsWith('s') && !folded.endsWith('ss')) {
    return folded.slice(0, -1);
  }
  return folded;
}

/** True for a term written in a script that does not separate words with spaces. */
export function isUnspaced(term: string): boolean {
  return !/[a-z0-9]/i.test(term) && term.length >= 2;
}

/** One typed word: what the human wrote, and what it matches on. */
export interface IntentToken {
  raw: string;
  term: string;
}

/**
 * Splits a sentence into searchable words.
 *
 * Single letters are dropped (they carry no intent and match by accident);
 * two is the floor because "id", "ia" and "ai" are real. Duplicates collapse so
 * that saying "notes notes notes" does not treble a score.
 */
export function tokenizeIntent(raw: string): IntentToken[] {
  const parts = String(raw ?? '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const out: IntentToken[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const term = foldTerm(part);
    if (term.length < 2 || seen.has(term)) continue;
    seen.add(term);
    out.push({ raw: part, term });
  }
  return out;
}

/** Folds a space-separated vocabulary string into deduped terms. */
export function foldVocabulary(raw: string): string[] {
  return tokenizeIntent(raw).map(t => t.term);
}

/**
 * Builds one entry. Label words are folded into their own bucket so a person
 * who types the widget's actual name always outranks a keyword brush.
 *
 * ⚠️ The label is the DOCK label, which this app does not translate: the rail
 * says "Notes", "Vault", "Gallery" in every language (keybindings.ts builds the
 * widget actions straight from ALL_BUILTIN_ITEMS.label). So this is a floor in
 * every locale, but an English one — it is not the same thing as a translated
 * name being searchable, and the vocabulary table carries that weight instead.
 */
export function buildEntry(input: {
  id: string;
  label: string;
  icon: string;
  iconUrl?: string;
  kind: 'builtin' | 'installed';
  appId?: string;
  vocabulary?: string;
  /** Words lent by a description, already filtered (lib/intentDescription). */
  description?: string;
  /** The words the NAME scores by on this line, when not every word of it should (lib/intentDescription.labelVocabulary). */
  labelVocabulary?: string;
  summary?: string;
  category?: string;
}): IntentEntry {
  const keywords = foldVocabulary(input.vocabulary ?? '');
  return {
    id: input.id,
    label: input.label,
    icon: input.icon,
    iconUrl: input.iconUrl,
    kind: input.kind,
    appId: input.appId,
    labelTerms: new Set(foldVocabulary(input.label)),
    ...(input.labelVocabulary !== undefined ? { labelMatchTerms: new Set(foldVocabulary(input.labelVocabulary)) } : {}),
    keywordTerms: new Set(keywords),
    descriptionTerms: new Set(foldVocabulary(input.description ?? '')),
    summary: input.summary || undefined,
    category: input.category || undefined,
    unspacedTerms: keywords.filter(isUnspaced),
  };
}

/** One typed word that touched an entry, and how it touched it. */
interface Hit {
  token: IntentToken;
  /** The word is the entry's NAME, a declared keyword, or a word of its description. */
  kind: 'label' | 'keyword' | 'description';
}

/**
 * Which typed words touch which entries — the whole matrix, walked ONCE.
 *
 * Both the noise rule and the score need this, and they used to walk it
 * separately. A term is recorded at its best kind only: a word that is both the
 * label and a keyword is still one word the human said.
 */
function collectHits(entries: readonly IntentEntry[], tokens: readonly IntentToken[]): Hit[][] {
  return entries.map(entry => {
    const found: Hit[] = [];
    for (const token of tokens) {
      if ((entry.labelMatchTerms ?? entry.labelTerms).has(token.term)) found.push({ token, kind: 'label' });
      else if (entry.keywordTerms.has(token.term)) found.push({ token, kind: 'keyword' });
      else if (entry.descriptionTerms.has(token.term)) found.push({ token, kind: 'description' });
    }
    return found;
  });
}

/** How many CARTRIDGES each word reaches, counted two ways, and what the built-ins own. */
interface Reach {
  /** Cartridges that DECLARE the word as a keyword. */
  declared: Map<string, number>;
  /** Cartridges the word brushes at all: declared keywords plus description prose. */
  any: Map<string, number>;
  /** Words a built-in window is named by or declares. */
  builtin: Set<string>;
}

/**
 * How many entries each word merely BRUSHES.
 *
 * 🚨 Label hits do not count. An entry whose name IS the word is not brushing
 * it, so it must not push the word over the line and silence everyone else.
 *
 * 🚨 And prose does not count against a DECLARED keyword. « history » is a
 * keyword of Loom, MnemoClio and MnemoScience and a word of the translator's
 * description: counted together it reached four, so the three cartridges that
 * declare it went silent and « open history » opened the Conversations window
 * instead (verifier pass, 2026-10-08). A declared keyword is capped by the
 * entries that declare it; a description word by everything it touches.
 *
 * Built-ins are not counted: their keywords are the reviewed table, held to
 * three windows by its own test, and Conversations declaring « history » was
 * one more reason the three cartridges declaring it went silent. What a
 * built-in owns is recorded instead, for the description rule below.
 */
function wordReach(entries: readonly IntentEntry[], hits: readonly Hit[][]): Reach {
  const declared = new Map<string, number>();
  const any = new Map<string, number>();
  const builtin = new Set<string>();
  hits.forEach((found, i) => {
    const isBuiltin = entries[i]?.kind === 'builtin';
    for (const hit of found) {
      const term = hit.token.term;
      if (isBuiltin) {
        if (hit.kind !== 'description') builtin.add(term);
        continue;
      }
      if (hit.kind === 'label') continue;
      any.set(term, (any.get(term) ?? 0) + 1);
      if (hit.kind === 'keyword') declared.set(term, (declared.get(term) ?? 0) + 1);
    }
  });
  return { declared, any, builtin };
}

/**
 * Searches the catalogue for one sentence.
 *
 * @param query   - What the human typed, unmodified
 * @param entries - Everything this install can open, in catalogue order
 */
export function matchIntent(
  query: string,
  entries: readonly IntentEntry[],
  opts: { cartridgesUnread?: boolean; limit?: number } = {},
): IntentOutcome {
  if (!String(query ?? '').trim()) return { state: 'idle' };

  const cartridgesUnread = opts.cartridgesUnread === true;
  const catalogue = entries.map(e => e.label);
  const tokens = tokenizeIntent(query);
  if (tokens.length === 0) {
    // Punctuation only. Searched, found nothing — never idle: the human typed.
    return { state: 'searched', matches: [], catalogue, cartridgesUnread };
  }

  /*
   * 🚨 A word that reaches half the shelf is not a keyword, it is noise.
   *
   * Field, 2026-09-09: typing "vault" returned the Vault window and THREE
   * cartridges, each because its own description says "vault" — every cartridge
   * that reads memory says "vault". The declared vocabulary is protected from
   * this by a test (no word may reach more than three windows), but a cartridge
   * brings its keywords in at runtime, where no test can see them.
   *
   * So the rule is enforced here too, at match time, and only against KEYWORD
   * matches: a term that keyword-matches more than NON_DISCRIMINATING entries
   * stops counting for them. A LABEL match always survives — someone who types
   * the name of a window means that window, however common the word is.
   *
   * 🚨 And only against CARTRIDGE keywords. A built-in's keywords are the
   * hand-read table of intentVocabulary, already held to three windows by its
   * own test; the reach count, though, includes the cartridges. So two
   * cartridges declaring "import" pushed it past the line and silenced the
   * Vault and Conversations windows that DECLARE it: a third party's manifest
   * cancelling the reviewed vocabulary (verifier pass, 2026-09-25, doc 113 §14).
   * The cartridges still lose the word; the built-ins keep it.
   */
  const hits = collectHits(entries, tokens);
  const reach = wordReach(entries, hits);

  /*
   * Built once, not per entry. Only the containment pass below reads it, and
   * that pass runs for every entry that scored nothing — i.e. on the whole
   * catalogue every time a sentence matches nothing, which is the branch this
   * feature exists for.
   */
  let haystack: string | null = null;

  const scored: IntentMatch[] = [];
  entries.forEach((entry, i) => {
    let score = 0;
    let declared = false;
    const because: string[] = [];
    for (const hit of hits[i] ?? []) {
      const term = hit.token.term;
      if (hit.kind === 'label') {
        score += LABEL_WEIGHT;
        declared = true;
      } else if (hit.kind === 'keyword' && (entry.kind === 'builtin' || (reach.declared.get(term) ?? 0) <= NON_DISCRIMINATING)) {
        score += KEYWORD_WEIGHT;
        declared = true;
      } else if (
        hit.kind === 'description'
        && (reach.any.get(term) ?? 0) <= NON_DISCRIMINATING
        // A word a built-in window is NAMED by or declares belongs to that
        // window: « I want to write a note » is the Notes window, and six
        // cartridges whose prose says « note » only added cards around it.
        && !reach.builtin.has(term)
      ) {
        score += DESCRIPTION_WEIGHT;
      } else {
        continue;  // A noisy word never appears as the reason either.
      }
      because.push(hit.token.raw);
    }

    /*
     * Scripts without spaces (Chinese here) survive tokenizing as one long
     * token, so word equality can never fire. Those keywords are matched by
     * containment instead. `unspacedTerms` is empty for every Latin locale, so
     * this costs one length check there rather than a regex per keyword.
     */
    if (score === 0 && entry.unspacedTerms.length > 0) {
      haystack ??= tokens.map(t => t.term).join(' ');
      for (const term of entry.unspacedTerms) {
        if (haystack.includes(term)) {
          score += KEYWORD_WEIGHT;
          declared = true;
          because.push(term);
        }
      }
    }

    if (score > 0) scored.push({ entry, score, because, declared });
  });

  // Stable by construction: Array.prototype.sort has been required to be stable
  // since ES2019, so equal scores keep catalogue order rather than an arbitrary
  // one that would reshuffle between renders.
  scored.sort((a, b) => b.score - a.score);

  const limit = opts.limit ?? DEFAULT_LIMIT;
  return { state: 'searched', matches: scored.slice(0, limit), catalogue, cartridgesUnread };
}
