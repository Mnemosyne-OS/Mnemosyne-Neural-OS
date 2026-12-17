// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useVaultWeights — the attention the human gave each vault, and keeping every
 * surface that shows it in agreement.
 *
 * The stored weights are read ONCE before the tiles claim a default. Without
 * that read the Pad assumed 100 for every vault on every mount, so a muted
 * vault came back at full attention after a restart and said so on its own
 * gauge — the setting disagreeing with itself.
 *
 * Every change is broadcast (`mnemo:vaultWeightsChanged`) rather than kept
 * local, because the neural map and the retrieval scope read the same numbers:
 * a weight that only moved here would be a lie told by one panel.
 */
import { useState, useEffect, useCallback } from 'react';
import { publishAttention } from '../../../lib/vaultAttention';
import type { VaultNode } from '../vaultTypes';

export interface UseVaultWeightsParams {
  /** The pad's tree — weights are seeded from it once it has loaded. */
  nodes: VaultNode[];
  weights: Record<string, number>;
  setWeights: React.Dispatch<React.SetStateAction<Record<string, number>>>;
}

export function useVaultWeights({ nodes, weights, setWeights }: UseVaultWeightsParams) {
  // setWeights is the parent's raw useState setter — React guarantees it stable,
  // so listing it in the deps below costs nothing and keeps the rule honest.

  // ── Weight management ─────────────────────────────────────────────────────────
  // The attention the human actually set, read once before the tiles claim a
  // default. Without this the Pad assumed 100 for every vault on every mount, so
  // a muted vault came back at full attention after a restart and said so on its
  // gauge — the setting disagreeing with itself.
  const [storedWeights, setStoredWeights] = useState<Record<string, number> | null>(null);
  useEffect(() => {
    let cancelled = false;
    // 🎭 A file that could not be READ is not a file that was never written:
    // seeding `{}` on `success:false` put every vault at 100 — a muted MAXIMUM
    // vault woke up, and the next slider move wrote that 100 to disk. Nothing
    // is seeded; the tiles keep what they hold (an absent weight is shown as
    // 100 but never written as one).
    window.mnemo.vault.getWeights()
      .then(res => {
        if (cancelled) return;
        if (res?.success === false) {
          console.warn('[VaultPad] stored attention unreadable — nothing seeded:', res.error);
          return;
        }
        setStoredWeights(res?.weights ?? {});
      })
      .catch(err => {
        console.warn('[VaultPad] could not read stored attention — nothing seeded:', err);
      });
    return () => { cancelled = true; };
  }, []);

  // A vault with no remembered weight starts at 100 — "never touched".
  useEffect(() => {
    if (nodes.length === 0 || storedWeights === null) return;
    // Captured for the nested walk — the guard above narrows the state, the
    // closure does not carry that narrowing.
    const stored = storedWeights;
    setWeights(prev => {
      const next = { ...prev };
      function walk(list: VaultNode[]) {
        for (const n of list) {
          if (!(n.manifest.id in next)) next[n.manifest.id] = stored[n.manifest.id] ?? 100;
          walk(n.children);
        }
      }
      walk(nodes);
      return next;
    });
  }, [nodes, storedWeights, setWeights]);

  /**
   * Writes the attention and tells every surface that reads it.
   *
   * The persist + broadcast pair lives in `lib/vaultAttention` because the chat's
   * scope pill is the SECOND editor of this same number: two ways of writing it
   * would be two chances for the pad and the chat to disagree about which vaults
   * answer, which is the whole thing that had to stop.
   */
  const broadcastWeights = useCallback((w: Record<string, number>) => {
    // Build a displayName → weight mapping so NeuralGraph can match
    // (graph nodes use workspaceId/displayName, not manifest.id)
    const byName: Record<string, number> = {};
    function walk(list: VaultNode[]) {
      for (const n of list) {
        byName[n.manifest.displayName] = w[n.manifest.id] ?? 100;
        walk(n.children);
      }
    }
    walk(nodes);
    publishAttention({ byId: w, byName });
  }, [nodes]);

  const handleWeightChange = useCallback((vaultId: string, value: number) => {
    setWeights(prev => {
      const next = { ...prev, [vaultId]: value };
      broadcastWeights(next);
      return next;
    });
  }, [broadcastWeights, setWeights]);

  // Quick actions: mute all / reset all.
  // useCallback because they are props now: the Pad's header wears them, and
  // so does the distance view, which is memoised — a new identity on every
  // telemetry poll would defeat that memo.
  const muteAll = useCallback(() => setWeights(prev => {
    const next = Object.fromEntries(Object.keys(prev).map(k => [k, 0]));
    broadcastWeights(next);
    return next;
  }), [broadcastWeights, setWeights]);
  const resetAll = useCallback(() => setWeights(prev => {
    const next = Object.fromEntries(Object.keys(prev).map(k => [k, 100]));
    broadcastWeights(next);
    return next;
  }), [broadcastWeights, setWeights]);

  /**
   * One vault at full attention, every other one at zero.
   *
   * The Pad's one-click way to say "answer from HERE and nowhere else". It goes
   * through the same broadcast as every other change, so the neural map and the
   * retrieval scope move with it.
   *
   * ⚠️ It OVERWRITES a hand-tuned mix (70/30/50 and so on) — solo, and then
   * "every vault" to come back, both flatten the dial. That is the deal a
   * one-click switch makes, and the reason the far view NAMES the current state
   * instead of assuming it: a custom mix reads as "mixed", never as one of the
   * two presets.
   */
  const soloVault = useCallback((vaultId: string) => setWeights(prev => {
    const next = Object.fromEntries(Object.keys(prev).map(k => [k, k === vaultId ? 100 : 0]));
    // A vault the Pad has not seeded yet would be missing from `prev`, and
    // soloing it would then broadcast a map that does not mention it at all.
    if (!(vaultId in next)) next[vaultId] = 100;
    broadcastWeights(next);
    return next;
  }), [broadcastWeights, setWeights]);

  const activeCount = Object.values(weights).filter(v => v > 0).length;
  const totalCount  = Object.keys(weights).length;

  return { handleWeightChange, soloVault, muteAll, resetAll, activeCount, totalCount };
}
