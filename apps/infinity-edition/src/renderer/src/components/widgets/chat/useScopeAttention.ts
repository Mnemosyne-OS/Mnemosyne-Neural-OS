// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The seam between the chat's scope pill and the Vaults pad's attention.
 *
 * ## What was wrong
 *
 * Which vaults answer was written in two places that never spoke: the pad's
 * attention (weight 0 = muted, and the core has skipped muted vaults since doc
 * 77 §7) and the chat's read scope. Soloing a vault in the pad DID narrow every
 * following answer — the pill just went on saying "All". Reported as "I pick a
 * vault in Vaults, I click on chat, the selected vault did not follow".
 *
 * The other half of the same gap had teeth: scoping the chat to a vault the pad
 * has muted makes the core answer `Vault "X" is muted (RAG attention 0)` — no
 * memory at all, and nothing on screen to say why.
 *
 * ## The rule
 *
 * 🚨 Neither surface tells the truth about the other — **the one the human
 * touched last does**. That is only enforceable if there is ONE stored fact, so
 * the attention is it: the pill PROJECTS it (`scopeFromAttention`) and an edit
 * made in the pill WRITES it (`attentionFromScope` → `publishAttention`). Two
 * editors, one number; they cannot disagree.
 *
 * ⚠️ Memory OFF is the exception in both directions: no attention can express
 * "this conversation reads nothing", so turning it off must not silence a
 * single vault for the rest of the app, and no attention change may cancel it.
 *
 * Lifted out of ChatWidget so the wiring itself is exercised — the pure rules
 * are tested in chatScopeSelection.test.ts, and every one of them can be right
 * while the seam that calls them is wrong.
 */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { publishAttention } from '../../../lib/vaultAttention';
import {
  SCOPE_AUTO, SCOPE_OFF, attentionFromScope, sameScope, scopeFromAttention, scopeModeOf,
} from './chatScopeSelection';
import type { ChatVaultEntry } from './chatTypes';

export interface UseScopeAttentionParams {
  /** The vaults, each carrying whether the attention lets it answer. */
  vaultList: ChatVaultEntry[];
  /** vaultId → 0-100, as the human left it. Missing = 100. */
  weights: Record<string, number>;
  scope: string[];
  setScope: (next: string[] | ((prev: string[]) => string[])) => void;
}

export interface ScopeAttention {
  /** A scope chosen in the chat: applied here AND written to the attention. */
  applyScope: (ids: string[]) => void;
  /** The scope a conversation reopens on — see below. */
  setScopeFromConversation: (stored: string[]) => void;
}

/**
 * Keeps the chat's scope pill a PROJECTION of the vault attention (doc 77 §8).
 *
 * The attention is the one stored fact: the pill follows it, and a pick in the
 * pill is written back to it. OFF and AUTO belong to the conversation and are
 * never written, because no attention can express them.
 *
 * @param params - The vault list, the current weights, and the scope setter
 * @returns The two ways a scope is set: by the human, and by reopening a conversation
 */
export function useScopeAttention(
  { vaultList, weights, setScope }: UseScopeAttentionParams,
): ScopeAttention {
  // Read by the callbacks without rebuilding them: the list gets a new identity
  // on every attention change, and applyScope is a prop of the pill.
  const listRef = useRef(vaultList);
  listRef.current = vaultList;
  const weightsRef = useRef(weights);
  weightsRef.current = weights;

  /**
   * Who answers, from the FRESHEST fact available.
   *
   * 🪤 Not `v.state`. The list is rebuilt by an async scan, the weights land on
   * the broadcast itself — so between a click here and that scan coming back
   * there is a window where the list still carries the OLD states. Projecting
   * from it in that window reverted the human's own click (caught by the test,
   * never seen on screen). The weight is the fact; the state is a copy of it
   * one round-trip behind, and only stands in for a vault the map never
   * mentioned.
   */
  const answering = useMemo(
    () => vaultList.map(v => {
      const w = weights[v.id];
      const attention = typeof w === 'number' ? w : (v.state === 'SUSPENDED' ? 0 : 100);
      return { id: v.id, state: attention > 0 ? 'ACTIVE' : 'SUSPENDED' };
    }),
    [vaultList, weights],
  );
  // Read by setScopeFromConversation, which must project from the SAME fact.
  const answeringRef = useRef(answering);
  answeringRef.current = answering;

  // The pill follows the attention. Keyed on the attention, never on the scope:
  // re-projecting because the scope moved would undo every pick the instant it
  // was made.
  useEffect(() => {
    // An empty list means the vaults have not arrived, never that none answers —
    // projecting from it would blank the scope on every mount.
    if (answering.length === 0) return;
    setScope(prev => {
      // OFF and AUTO are properties of THIS conversation: no attention can
      // express either, so no attention may cancel them.
      const mode = scopeModeOf(prev);
      if (mode === 'off' || mode === 'auto') return prev;
      const next = scopeFromAttention(answering);
      return sameScope(prev, next) ? prev : next;
    });
  }, [answering, setScope]);

  const applyScope = useCallback((ids: string[]) => {
    setScope(ids);
    const mode = scopeModeOf(ids);
    // Neither silences a vault: switching a conversation off, or handing the
    // choice to the model, must not go and mute anything for the whole app.
    if (mode === 'off' || mode === 'auto') return;
    const list = listRef.current;
    // Nothing to write the scope onto: with no vault list, `attentionFromScope`
    // would send a map that mentions no vault — and vault:setWeights REPLACES
    // the persisted file. The projection sets the scope again when the list
    // lands, so the pill is not left claiming something nobody stored.
    if (list.length === 0) return;
    const byId = attentionFromScope(ids, list, weightsRef.current);
    // The neural map matches on the display name, which the list carries as its
    // join key (`slug`) — the name it SHOWS can be a resolved app label.
    const byName: Record<string, number> = {};
    for (const v of list) byName[v.slug ?? v.name] = byId[v.id] ?? 100;
    publishAttention({ byId, byName });
  }, [setScope]);

  /**
   * A saved subset is NOT re-applied: it would silence vaults the human has
   * since turned back on, from a window they only meant to read — and the rule
   * is that their last edit governs. What the conversation was saved with stays
   * on its own past messages' badges, where it is still a fact.
   *
   * The two MODES are restored, because no attention can express them and
   * nothing else would ever bring them back: memory OFF, and AUTO.
   */
  const setScopeFromConversation = useCallback((stored: string[]) => {
    const mode = scopeModeOf(stored);
    if (mode === 'off')  { setScope([SCOPE_OFF]);  return; }
    if (mode === 'auto') { setScope([SCOPE_AUTO]); return; }
    // From the weights, like the effect above, not from the list's `state`: in
    // the window after a click the list still carries the old states, and a
    // conversation reloaded then reverted the click (verification pass, doc 77).
    setScope(scopeFromAttention(answeringRef.current));
  }, [setScope]);

  return { applyScope, setScopeFromConversation };
}
