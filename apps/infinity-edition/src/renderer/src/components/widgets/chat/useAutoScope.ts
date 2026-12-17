// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useAutoScope — the extra model call that answers "which vaults?".
 *
 * Runs only in the pill's AUTO position, once per question, before the answer
 * itself. Same shape as useTaskPlan next door: `model:infer` with RAG OFF (the
 * routing question must not itself pull memory in), a hard timeout, and an
 * abort so a turn nobody waits for is not left queued in front of the real one.
 *
 * 🚨 It NEVER fails closed. No candidate, model error, timeout, unreadable
 * answer, an answer naming nothing: all resolve to federated. A router that
 * failed closed would answer from no memory and read exactly like a memory that
 * has forgotten — the failure this whole area exists to make impossible.
 *
 * The verdict is returned rather than applied: the caller stamps it on the
 * message, so the answer's badge says which vaults were read and that nobody
 * typed them.
 *
 * A vault the question NAMES joins the model's pick (autoScope.ts); main says
 * which are named (`memory:vaultsNamedIn`, its rule is memory know-how). On a
 * failure the turn stays federated and main places the named vault first.
 *
 * Every verdict is written to the main journal (`[AUTO-SCOPE]`). Field
 * 2026-11-05 23:13: an AUTO turn read every vault, the router left no trace in
 * the journal, and why it fell back could not be known after the fact — its
 * `console.warn` stayed in a renderer console nobody had open.
 *
 * @module widgets/chat/useAutoScope
 */
import { useCallback, useMemo, useRef } from 'react';
import { autoScopeCandidates, buildAutoScopePrompt, mergeAutoScope, parseAutoScope } from './autoScope';
import type { ChatVaultEntry } from './chatTypes';
import { withIpcTimeout } from '../../../lib/ipcTimeout';

/** Safety net over the call (project rule 9). Short: it answers a list of ids. */
export const AUTO_SCOPE_TIMEOUT_MS = 20_000;

/** The name check is a string match in main: well under the router's own wait. */
export const NAMED_VAULTS_TIMEOUT_MS = 5_000;

/**
 * Room for the answer. A list of ids fits in a few dozen tokens, but a
 * reasoning model thinks first: 256 was spent whole inside `<think>` by the
 * local LFM2.5 on 2026-11-05 (7.1 s, cut by maxTokens, no JSON). 512 at the
 * ~40 tok/s measured that evening is ~13 s, inside the timeout above.
 */
export const AUTO_SCOPE_MAX_TOKENS = 512;

export type AutoScopeReason =
  | 'picked'         // the model named vaults, and they exist
  | 'no_candidate'   // nothing it was allowed to choose from
  | 'model_failed'
  | 'timeout'
  | 'unreadable'     // an answer with no JSON in it
  | 'undecided';     // it answered, and named nothing

export interface AutoScopeVerdict {
  /** The vaults to read. EMPTY means federated — never "no memory". */
  vaultIds: string[];
  reason: AutoScopeReason;
  /** The candidates the question named, read whatever the model said. */
  named: string[];
}

/** One line per AUTO turn in the main journal: the reason, and what was read. */
function journal(verdict: AutoScopeVerdict, candidates: number): void {
  const read = verdict.vaultIds.length > 0 ? `${verdict.vaultIds.length} vault(s)` : 'every vault (federated)';
  const named = verdict.named.length > 0 ? ` · named in the question: ${verdict.named.length}` : '';
  try {
    window.mnemo?.logs?.note?.(`[AUTO-SCOPE] ${verdict.reason} → ${read} · ${candidates} candidate(s)${named}`);
  } catch (err) {
    // The note is telemetry: losing it must never change the scope of the turn.
    console.warn('[AUTO-SCOPE] journal note failed:', err);
  }
}

export interface UseAutoScope {
  /** Resolves the scope for one question. Never throws, never returns null. */
  pick(question: string, vaults: ChatVaultEntry[]): Promise<AutoScopeVerdict>;
}

/**
 * AUTO scope (doc 77 §8.1): the model picks the vaults for one question.
 *
 * It never returns an empty scope that would read as "no memory": every failure
 * (timeout, refusal, unreadable answer, only invented ids) falls back to the
 * federated scope, and a MAXIMUM, muted or sandbox vault is never offered.
 *
 * @returns The picker, one question at a time
 */
export function useAutoScope(): UseAutoScope {
  // One at a time: a second question cannot start while the first is streaming,
  // and this guards the re-entrant case a retry could still create.
  const runningRef = useRef(false);

  const pick = useCallback(async (question: string, vaults: ChatVaultEntry[]): Promise<AutoScopeVerdict> => {
    const candidates = autoScopeCandidates(vaults);
    // Both at once: the names are read in main while the router thinks.
    const [named, decided] = await Promise.all([namedIn(question, candidates), ask(question, candidates)]);
    // The model's pick is widened by the named vaults, never replaced. Every
    // other outcome stays federated: main places the named vault first there,
    // so a name never narrows the turn (autoScope.ts).
    const verdict: AutoScopeVerdict = decided.reason === 'picked'
      ? { vaultIds: mergeAutoScope(named, decided.vaultIds), reason: 'picked', named }
      : { vaultIds: [], reason: decided.reason, named };
    journal(verdict, candidates.length);
    return verdict;

    /**
     * The candidates the question names. Main holds the rule (when a one-word
     * name counts); only the candidates sent are answered, and only their ids
     * are kept. A failure names nothing: the model's pick still stands.
     */
    async function namedIn(q: string, cands: ReturnType<typeof autoScopeCandidates>): Promise<string[]> {
      if (cands.length === 0) return [];
      try {
        const res = await withIpcTimeout(
          window.mnemo.memory.vaultsNamedIn({ question: q, candidates: cands.map(c => ({ key: c.id, name: c.name })) }),
          'memory.vaultsNamedIn', NAMED_VAULTS_TIMEOUT_MS,
        );
        if (!res?.success || !Array.isArray(res.data)) {
          console.warn('[AUTO-SCOPE] named vaults not read:', res?.error);
          return [];
        }
        const allowed = new Set(cands.map(c => c.id));
        return res.data.filter(id => allowed.has(id));
      } catch (err) {
        console.warn('[AUTO-SCOPE] named vaults not read:', err instanceof Error ? err.message : err);
        return [];
      }
    }

    /** The router call itself: the model's own pick, or why there is none. */
    async function ask(q: string, cands: ReturnType<typeof autoScopeCandidates>): Promise<{ vaultIds: string[]; reason: AutoScopeReason }> {
      // Nothing the model may choose from — every vault is protected, muted, a
      // sandbox, or the list has not arrived. Federated, and the caller says so.
      if (cands.length === 0 || runningRef.current) {
        return { vaultIds: [], reason: 'no_candidate' };
      }
      const { systemPrompt, prompt } = buildAutoScopePrompt(q, cands);
      let timer: ReturnType<typeof setTimeout> | null = null;
      runningRef.current = true;
      try {
        const result = await Promise.race([
          window.mnemo.model.infer({
            prompt, systemPrompt, stream: false, disableRAG: true,
            temperature: 0, maxTokens: AUTO_SCOPE_MAX_TOKENS,
          }) as Promise<{ success?: boolean; text?: string; error?: string } | undefined>,
          new Promise<'timeout'>(resolve => { timer = setTimeout(() => resolve('timeout'), AUTO_SCOPE_TIMEOUT_MS); }),
        ]);
        if (result === 'timeout') {
          // The routing turn may still be running in main; stop it so the answer
          // the human is waiting for is not queued behind it.
          void window.mnemo.model.abort().catch(err => console.warn('[AUTO-SCOPE] abort failed:', err));
          return { vaultIds: [], reason: 'timeout' };
        }
        if (!result || result.success === false || typeof result.text !== 'string') {
          console.warn('[AUTO-SCOPE] the router call failed:', result?.error);
          return { vaultIds: [], reason: 'model_failed' };
        }
        const picked = parseAutoScope(result.text, cands.map(c => c.id));
        if (picked === null) {
          console.warn('[AUTO-SCOPE] no JSON in the router answer');
          return { vaultIds: [], reason: 'unreadable' };
        }
        return picked.length > 0
          ? { vaultIds: picked, reason: 'picked' }
          : { vaultIds: [], reason: 'undecided' };
      } catch (err) {
        console.error('[AUTO-SCOPE] the router call threw:', err);
        return { vaultIds: [], reason: 'model_failed' };
      } finally {
        if (timer) clearTimeout(timer);
        runningRef.current = false;
      }
    }
  }, []);

  // Memoised: this object lands in the chat's send() dependency list, and a new
  // identity on every render would rebuild the whole turn handler for nothing.
  return useMemo(() => ({ pick }), [pick]);
}
