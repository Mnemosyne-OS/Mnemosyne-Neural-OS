// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * retrievalPrefs — the persisted retrieval settings, in ONE place.
 *
 * top-K, query mode, focus strategy, focus K and the MMR lambda are global
 * preferences: the chat owns the UI for them, but they are not the chat's
 * property. The voice assistant built its own inference call and passed none of
 * them, so everything the user tuned — scope, K, hybrid/unified, the gearbox,
 * the lens-driven strategy — applied when they typed and silently did not when
 * they spoke. Same memory, same model, two different retrievals.
 *
 * These readers are the single source. useChatSettings seeds its state from
 * them, and the voice path reads them directly; a key can no longer be spelled
 * two ways in two files.
 *
 * @module chat/retrievalPrefs
 */
import { DEFAULT_THINKING_MODE, getThinkingMode, type ThinkingMode } from './thinkingModes';

export const RETRIEVAL_KEYS = {
  topK: 'mnemo:chat_top_k',
  queryMode: 'mnemo:chat_query_mode',
  ragStrategy: 'mnemo:rag_strategy',
  ragFocusK: 'mnemo:rag_focus_k',
  thinkingMode: 'mnemo:chat_thinking_mode',
  lambda: 'mnemo:chat_lambda',
} as const;

/**
 * Whether this window's store holds any retrieval choice. Without one, the
 * values are the built-in defaults, which main already applies to an absent
 * file: mirroring them would only erase the copy main keeps of the person's
 * real choices (open interface prep, lot 6). An unreadable store counts as
 * holding none, so it sends nothing.
 */
export function hasStoredRetrievalPrefs(): boolean {
  try {
    return Object.values(RETRIEVAL_KEYS).some((key) => localStorage.getItem(key) !== null);
  } catch (err) {
    console.warn('[retrievalPrefs] could not read the store, nothing is mirrored:', err);
    return false;
  }
}

export type QueryModePref = 'HYBRID' | 'UNIFIED';
export type RagStrategyPref = 'auto' | 'topk' | 'mmr' | 'phyllotaxis';

// Every reader below funnels through here, so a blocked localStorage would
// otherwise warn on every single retrieval-affecting read — logged once,
// same "say it once, then stay quiet" pattern as useTextToSpeech's bridge
// warning, rather than either flooding the console or staying silent forever.
let rawReadWarned = false;

/** Safe read — a blocked localStorage must not take retrieval down with it. */
function raw(key: string): string | null {
  try { return localStorage.getItem(key); } catch (err) {
    if (!rawReadWarned) {
      rawReadWarned = true;
      console.warn('[retrievalPrefs] localStorage read blocked — retrieval preferences fall back to defaults:', err);
    }
    return null;
  }
}

export function readTopK(): number {
  const v = raw(RETRIEVAL_KEYS.topK);
  // `Number(null)` is 0 and `Number('')` is 0 — both would mean "retrieve
  // nothing", which is not what an unset preference says.
  if (v === null || v.trim() === '') return 5;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 5;
}

export function readQueryMode(): QueryModePref {
  const v = raw(RETRIEVAL_KEYS.queryMode);
  return (v === 'HYBRID' || v === 'UNIFIED') ? v : 'HYBRID';
}

export function readRagStrategy(): RagStrategyPref {
  const v = raw(RETRIEVAL_KEYS.ragStrategy);
  return (v === 'topk' || v === 'mmr' || v === 'phyllotaxis') ? v : 'auto';
}

export function readRagFocusK(): 'auto' | number {
  const v = raw(RETRIEVAL_KEYS.ragFocusK);
  if (!v || v === 'auto') return 'auto';
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 'auto';
}

export function readLambda(): number {
  const n = Number(raw(RETRIEVAL_KEYS.lambda));
  return Number.isFinite(n) && n > 0 ? n : 0.5;
}

/**
 * The thinking mode, which decides the focus strategy when it is left on 'auto'.
 * Read here rather than in useChatSettings alone, because the voice path needs
 * the same answer to resolve 'auto' the same way.
 */
export function readThinkingMode(): ThinkingMode {
  const v = raw(RETRIEVAL_KEYS.thinkingMode);
  return (v === 'rigorous' || v === 'balanced' || v === 'visionary') ? v : DEFAULT_THINKING_MODE;
}

/**
 * What 'auto' means, in ONE place.
 *
 * A strategy the human PINNED always wins; left on 'auto', the thinking mode
 * decides. The chat and the voice assistant each spelled this rule out for
 * themselves, and the mirror below needs the same answer — a third copy of a
 * two-line rule is how three surfaces come to retrieve differently from the
 * same settings.
 */
export function resolveFocusStrategy(
  strategy: RagStrategyPref,
  thinkingMode: ThinkingMode,
): 'topk' | 'mmr' | 'phyllotaxis' {
  return strategy !== 'auto' ? strategy : getThinkingMode(thinkingMode).focusStrategy;
}

/**
 * Fired on this window after a write made OUTSIDE useChatSettings (the orb's
 * ring, doc 159 §15), so an open chat follows instead of showing the mode the
 * orb just replaced.
 */
export const RETRIEVAL_PREFS_EVENT = 'mnemo:retrievalPrefsChanged';

/**
 * Records a thinking mode the way the chat rail does: the mode AND the MMR
 * lambda it implies, so the next retrieval, typed or spoken, follows it. Main's
 * mirror is refreshed and the window told.
 *
 * @param id - The mode chosen
 */
export function writeThinkingMode(id: ThinkingMode): void {
  const spec = getThinkingMode(id);
  try {
    localStorage.setItem(RETRIEVAL_KEYS.thinkingMode, spec.id);
    localStorage.setItem(RETRIEVAL_KEYS.lambda, String(spec.lambda));
  } catch (err) {
    console.warn('[retrievalPrefs] could not save the thinking mode, it stays as it was:', err);
  }
  mirrorRetrievalPrefs();
  window.dispatchEvent(new CustomEvent(RETRIEVAL_PREFS_EVENT));
}

/** The six preferences as their owner holds them, before 'auto' is resolved. */
export interface RetrievalPrefsSnapshot {
  topK: number;
  queryMode: QueryModePref;
  lambda: number;
  ragStrategy: RagStrategyPref;
  ragFocusK: 'auto' | number;
  thinkingMode: ThinkingMode;
}

/**
 * Hands main the RESOLVED preferences, so the surfaces it drives retrieve the
 * way the human tuned this window.
 *
 * These settings live in localStorage, which the main process cannot read. The
 * capture browser's Ask panel runs its turn from main and was therefore
 * answering on the built-in defaults — top-K 5, no query mode, no MMR — while
 * the chat two windows away used whatever the human had set. Same memory, same
 * model, two different retrievals: the exact failure this module's header
 * describes for the voice assistant, by a route that fix could not reach.
 *
 * Resolved rather than raw: 'auto' is answered here, where the thinking-mode
 * table lives. Fire-and-forget — a mirror that fails leaves the panel on the
 * previous values, which is a worse answer, never a broken one, so it must not
 * take a settings change down with it.
 *
 * @param snapshot - The live values. Omit to read them back from storage; the
 *   caller that HOLDS them passes them, because a hook's persist effects and
 *   this one run in declaration order, and a mirror that depends on that order
 *   is a mirror that goes one change stale the day someone reorders them.
 */
export function mirrorRetrievalPrefs(snapshot?: RetrievalPrefsSnapshot): void {
  const s: RetrievalPrefsSnapshot = snapshot ?? {
    topK: readTopK(),
    queryMode: readQueryMode(),
    lambda: readLambda(),
    ragStrategy: readRagStrategy(),
    ragFocusK: readRagFocusK(),
    thinkingMode: readThinkingMode(),
  };
  const prefs: MirroredRetrievalPrefs = {
    topK: s.topK,
    queryMode: s.queryMode,
    lambda: s.lambda,
    focusStrategy: resolveFocusStrategy(s.ragStrategy, s.thinkingMode),
    // Absent leaves the size to main's gearbox — which is what 'auto' asks for.
    ...(typeof s.ragFocusK === 'number' ? { focusK: s.ragFocusK } : {}),
  };
  try {
    void window.mnemo?.retrieval?.setPrefs(prefs)?.catch((err: unknown) => {
      console.warn('[retrievalPrefs] could not mirror to main — main-side surfaces keep the previous values:', err);
    });
  } catch (err) {
    // A bridge that is not there at all (a test harness, an older preload).
    console.warn('[retrievalPrefs] the mirror bridge is unavailable:', err);
  }
}
