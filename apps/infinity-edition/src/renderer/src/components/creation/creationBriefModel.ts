// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * creationBriefModel — the pure half of the brief chat (doc 283): the
 * questions the code asks when the cloud cannot, the text they assemble, the
 * cost of the conversation as it is shown, and the pro mode switch.
 *
 * Without the cloud (no key, no credits, offline, an unreadable reply), the
 * code asks the five families of doc 283 §3 itself, without a model (Tony,
 * 01/12). Their words live in the locales; this module only knows their keys.
 *
 * @module components/creation/creationBriefModel
 */

/** The five families of doc 283 §3, in the order the code asks them. */
export const FALLBACK_QUESTIONS = ['units', 'format', 'edit', 'item', 'keys'] as const;
export type FallbackQuestion = (typeof FALLBACK_QUESTIONS)[number];
/** Each family offers this many choices (`creation.brief.fb.<q>.c1` … `c4`). */
export const FALLBACK_CHOICES = 4;

/**
 * The choice of each family that means « none of this » (its number, 1-based),
 * or null. It adds no line, like Skip: « no list » sent to the planner would
 * read as a constraint the person never asked for.
 */
export const NONE_CHOICE: Readonly<Record<FallbackQuestion, number | null>> = { units: 4, format: null, edit: 4, item: 4, keys: 4 };

/** One answer of the code's questions: the family and the words chosen or typed. */
export interface FallbackAnswer { q: FallbackQuestion; answer: string }

/**
 * The request the code's questions assemble: the wish, then one line per
 * answered family (`label : answer.`). A skipped family adds nothing.
 */
export function assembleFallback(wish: string, answers: readonly FallbackAnswer[], line: (q: FallbackQuestion, answer: string) => string): string {
  const lines = answers.filter((a) => a.answer.trim()).map((a) => line(a.q, a.answer.trim()));
  return [wish.trim(), ...lines].join('\n');
}

/**
 * What the conversation cost, as the screen says it: the sum of known costs,
 * `unknown` once one turn said nothing (null), never a 0 for a turn that was
 * never measured. `null` before any cloud turn.
 */
export function briefCost(costs: readonly (number | null)[]): { usd: number; unknown: boolean } | null {
  if (!costs.length) return null;
  return { usd: costs.reduce<number>((s, c) => s + (c ?? 0), 0), unknown: costs.some((c) => c === null) };
}

/** A dollar amount small enough for one chat: two significant digits, never rounded to 0. */
export function usdText(usd: number, lang: string): string {
  return new Intl.NumberFormat(lang, { style: 'currency', currency: 'USD', maximumSignificantDigits: 2 }).format(usd);
}

/** Where the pro mode is kept: a comfort, so a storage that refuses falls back to the chat. */
export const PRO_MODE_KEY = 'mnemo.creation.proMode';

/** True when the person turned the chat off (pro mode). */
export function readProMode(): boolean {
  try {
    return window.localStorage.getItem(PRO_MODE_KEY) === '1';
  } catch (err) {
    console.warn('[CREATION] pro mode unreadable, the chat stays on:', err);
    return false;
  }
}

/** The width the finished app is shown at on the result screen: a phone, a tablet, or the whole pane. */
export type ResultView = 'phone' | 'tablet' | 'fit';
export const RESULT_VIEWS: readonly ResultView[] = ['phone', 'tablet', 'fit'];
export const RESULT_VIEW_KEY = 'mnemo.creation.resultView';

/** The width last chosen for the result; the whole pane when none was kept. */
export function readResultView(): ResultView {
  try {
    const v = window.localStorage.getItem(RESULT_VIEW_KEY);
    return (RESULT_VIEWS as readonly string[]).includes(v ?? '') ? (v as ResultView) : 'fit';
  } catch (err) {
    console.warn('[CREATION] result view unreadable, the whole pane is shown:', err);
    return 'fit';
  }
}

/** Keeps the result's width for the next time (a comfort only). */
export function writeResultView(view: ResultView): void {
  try {
    window.localStorage.setItem(RESULT_VIEW_KEY, view);
  } catch (err) {
    console.warn('[CREATION] result view not kept:', err);
  }
}

/** Keeps the pro mode for the next time. */
export function writeProMode(on: boolean): void {
  try {
    if (on) window.localStorage.setItem(PRO_MODE_KEY, '1');
    else window.localStorage.removeItem(PRO_MODE_KEY);
  } catch (err) {
    console.warn('[CREATION] pro mode not kept:', err);
  }
}
