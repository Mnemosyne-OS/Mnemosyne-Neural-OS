// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The image gallery's pending arrivals (field 2026-08-25: « un délai assez
 * long »): the ghost cells of pictures still on their way, per vault, and the
 * spinner pills of vaults created seconds ago. Used by ImageGalleryWidget.
 */
import { useCallback, useEffect, useState } from 'react';
import type { GalleryVault } from './galleryTypes';

export function useGalleryGhosts(selected: string | null, vaults: GalleryVault[] | null) {
  /** Captured/imported files whose ingestion is still running, PER VAULT —
   *  rendered as ∞-pulsing ghost cells when THAT vault is displayed. Keyed
   *  and persistent on purpose (field, same day): a vault switch must not
   *  erase the wait, and a capture sent while ANOTHER vault was displayed
   *  must greet you when you arrive on its vault. */
  const [ghostMap, setGhostMap] = useState<Record<string, { count: number; at: number }>>({});
  const ghosts = selected ? (ghostMap[selected]?.count ?? 0) : 0;
  /** G28: what the DISPLAYED vault still owes to Theia, read from the pills —
   *  the grid shows that many ghost cells even when no capture event was
   *  seen by this widget (a folder adopted while the gallery was closed). */
  const pendingHere = selected ? (vaults?.find(v => v.workspaceId === selected)?.pending ?? 0) : 0;
  const ghostCells = Math.max(ghosts, pendingHere);
  const addGhosts = useCallback(function addGhostsImpl(workspaceId: string, count: number) {
    if (count <= 0) return;
    setGhostMap(prev => ({
      ...prev,
      [workspaceId]: { count: (prev[workspaceId]?.count ?? 0) + count, at: Date.now() },
    }));
  }, []);
  /** Vaults created seconds ago (capture picker / one-shot) that hold no
   *  counted image yet — rendered as spinner ghost pills. */
  const [pendingVaults, setPendingVaults] = useState<string[]>([]);

  useEffect(() => {
    const onPending = (e: Event) => {
      const d = (e as CustomEvent).detail as { workspaceId?: string; vaultName?: string; count?: number } | undefined;
      if (!d) return;
      const vaultName = d.vaultName;
      if (vaultName) setPendingVaults(prev => prev.includes(vaultName) ? prev : [...prev, vaultName]);
      if (d.workspaceId) addGhosts(d.workspaceId, d.count ?? 0);
    };
    window.addEventListener('mnemo:capture-pending', onPending);
    return () => window.removeEventListener('mnemo:capture-pending', onPending);
  }, [addGhosts]);

  // A ghost that never resolves must not stand forever — the indexed push is
  // the truth; this sweep is only the backstop (a refused/unsupported file
  // never gets a pass of its own). Per-vault: fresh arrivals refresh `at`.
  useEffect(function sweepStaleGhosts() {
    if (Object.keys(ghostMap).length === 0) return;
    const timer = setInterval(() => {
      const cutoff = Date.now() - 120_000;
      setGhostMap(prev => {
        const next = Object.fromEntries(Object.entries(prev).filter(([, v]) => v.at >= cutoff));
        return Object.keys(next).length === Object.keys(prev).length ? prev : next;
      });
    }, 15_000);
    return () => clearInterval(timer);
  }, [ghostMap]);
  useEffect(() => {
    if (pendingVaults.length === 0) return;
    const timer = setTimeout(() => setPendingVaults([]), 120_000);
    return () => clearTimeout(timer);
  }, [pendingVaults]);

  // A pending vault materialises the moment the census counts it.
  useEffect(function dropCountedNewborns() {
    if (!vaults || pendingVaults.length === 0) return;
    const names = new Set(vaults.map(v => v.name));
    setPendingVaults(prev => {
      const next = prev.filter(n => !names.has(n));
      return next.length === prev.length ? prev : next;
    });
  }, [vaults, pendingVaults.length]);

  return { setGhostMap, ghostCells, pendingHere, addGhosts, pendingVaults, setPendingVaults };
}
