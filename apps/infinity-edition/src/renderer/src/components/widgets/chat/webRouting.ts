// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * webRouting.ts — Auto mode's decision: does THIS question go to the web?
 *
 * Lifted out of ChatWidget because it is a policy, not a rendering concern: five layers
 * with a deliberate precedence, each earning its place from a measured failure. Keeping
 * it here makes the precedence readable in one screen and testable without mounting a
 * chat — the regexes used to be copy-pasted into the test file, which is exactly how a
 * routing rule and its test quietly drift apart.
 *
 * Layer order, most trustworthy signal first:
 *   1. the user asked for the web in words
 *   2. a trigger word they configured themselves
 *   3. the topic is volatile, or the question points at a date
 *   4. a small model reads intent (any language)
 *   5. the retrieval score, against a calibrated threshold
 *
 * @module chat/webRouting
 */
import { matchFirstTrigger } from './webTriggers';

/**
 * The user ASKED for the web, in words. Wins over every score-based heuristic — "je veux
 * la vraie météo, recherche sur internet" answered from memory is the most infuriating
 * possible failure, and it is what used to happen.
 */
export const EXPLICIT_WEB_RE = /\b(?:(?:recherche|recherches|cherche|regarde|va voir|consulte|v[eé]rifie)\b[^.?!]{0,30}\b(?:internet|web|en ligne|la toile)|search\b[^.?!]{0,30}\b(?:web|internet|online)|look\s+(?:it\s+)?up\b[^.?!]{0,20}\bonline|busca\w*\b[^.?!]{0,30}\b(?:internet|web|en l[ií]nea))/i;

/**
 * Time-sensitive questions go to the web even when memory has something.
 *
 * Two families, both learned the hard way:
 *  - the TOPIC is volatile (weather, prices, news) — a personal memory vault can never
 *    hold tomorrow's forecast, however similar its nearest note happens to score;
 *  - the question POINTS AT A DATE the model cannot know ("demain", "ce soir", "cette
 *    semaine"). "quel temps a caracas demain ?" matched none of the topic words — the
 *    user wrote "temps", not "météo" — and came back with invented figures.
 */
export const TIME_SENSITIVE_RE = /\b(latest|news|today|tonight|tomorrow|now|current(?:ly)?|recent(?:ly)?|prices?|yesterday|breaking|update|this (?:week|weekend|month)|20\d{2}|weather|forecast|derni[eè]res?|actu(?:alit[eé]s?)?|aujourd'?hui|demain|hier|ce soir|cette (?:semaine|ann[eé]e)|week-?end|maintenant|r[eé]cent[e]?|cours|prix|m[eé]t[eé]o|pr[eé]visions?|quel temps|últimas?|noticias|hoy|ma[nñ]ana|anoche|esta (?:semana|noche)|ahora|reciente|precio|clima|pron[oó]stico)\b/i;

/**
 * Only used until the main process can calibrate a real threshold from this install's
 * score history. NOT a meaningful gate on its own: measured over 508 real queries, one
 * scored below 0.60 (p10 = 0.814, median = 0.841), so Auto reached the web in 0.2% of
 * cases. The live threshold rides along with the probe. See main/web/memoryGate.ts.
 */
export const WEB_AUTO_MEMORY_FALLBACK = 0.6;

/** What the caller must provide — injected so this is testable without IPC or React. */
export interface WebRoutingDeps {
  /** Model verdict; null when triage was unavailable (timeout, error, garbage). */
  triage: (question: string) => Promise<{ needsWeb: boolean; query: string } | null>;
  /** Retrieval probe; null when it failed. */
  probe: (question: string) => Promise<{ topScore: number; count: number; weakBelow?: number } | null>;
  /** Localized decision strings. */
  t: (key: string) => string;
}

/** The routing outcome, surfaced under the answer so a skipped search is legible. */
export interface WebRoutingDecision {
  doWeb: boolean;
  /** Human-readable reason, always set in Auto mode. */
  decision: string;
  /** Query the triage already produced — reused instead of reformulating again. */
  preparedQuery?: string;
}

/**
 * Decides whether Auto mode should search the web, and says why.
 *
 * Layers are ordered by how much they actually tell us, and evaluation stops at the
 * first that fires — so the keyword layers cost nothing and the model is only consulted
 * when they stayed silent.
 *
 * @param question - The user's message
 * @param triggerWords - The user's own configured triggers
 * @param deps - Injected model/probe/translation access
 * @returns Whether to search, the reason to display, and any prepared query
 */
export async function decideWebSearch(
  question: string,
  triggerWords: string[],
  deps: WebRoutingDeps,
): Promise<WebRoutingDecision> {
  const { triage, probe, t } = deps;

  if (EXPLICIT_WEB_RE.test(question)) {
    return { doWeb: true, decision: t('chat.webAutoExplicit') };
  }

  // A word the user configured themselves is a standing explicit request: it outranks
  // the built-in lists, the model's opinion and the score.
  const trigger = matchFirstTrigger(question, triggerWords);
  if (trigger) {
    return { doWeb: true, decision: t('chat.webAutoUserTrigger').replace('{word}', trigger) };
  }

  if (TIME_SENSITIVE_RE.test(question)) {
    return { doWeb: true, decision: t('chat.webAutoTimeSensitive') };
  }

  // Keyword layers are a language list and ours covers EN/FR/ES; a model reads intent in
  // any language. Only reached when the cheap layers had nothing to say.
  const verdict = await triage(question);
  if (verdict?.needsWeb) {
    return { doWeb: true, decision: t('chat.webAutoTriage'), preparedQuery: verdict.query || undefined };
  }

  // Last resort. A null verdict (triage unavailable) lands here too — routing must never
  // block an answer, so the score decides on its own.
  const p = await probe(question);
  // D10: a probe that could not run is an UNKNOWN. It still sends the question
  // to the web (memory cannot vouch for itself), but the decision line says
  // "—", never a score of 0.00 that nobody measured.
  const top = p?.topScore ?? null;
  const weakBelow = p?.weakBelow ?? WEB_AUTO_MEMORY_FALLBACK;
  const key = top === null || (p?.count ?? 0) === 0 || top < weakBelow ? 'chat.webAutoMemoryWeak' : 'chat.webAutoMemoryOk';
  return {
    doWeb: key === 'chat.webAutoMemoryWeak',
    decision: t(key).replace('{score}', top === null ? '—' : top.toFixed(2)).replace('{threshold}', weakBelow.toFixed(2)),
  };
}
