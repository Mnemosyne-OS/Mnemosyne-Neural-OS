// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * hooks/useVaultPadTelemetry.ts — the Vault Pad's live numbers.
 *
 * Three polls, one hook: machine RAM, per-vault memory footprint, and per-vault
 * spine statistics. They share nothing with the Pad's interaction state (folding,
 * selection, creation, drag) — they are a data feed the tiles read — and they are
 * where the Pad's cost lives, so keeping them together is what makes that cost
 * reviewable in one place.
 *
 * The cadences are deliberate and NOT uniform:
 *   - RAM: 5s, one cheap metrics call.
 *   - memory footprint: 8s, one call for every vault at once.
 *   - spine stats: a GROUP BY over the whole chronicle table, PER VAULT. App
 *     sandboxes are polled (few, and they change while you watch); human vaults
 *     are read once and then only while DocWatch is ingesting.
 *
 * Every poll bails out when the readout has not changed: these fire forever on an
 * idle Pad, and a fresh object would re-render the whole tile grid to show the
 * same numbers.
 *
 * @module hooks/useVaultPadTelemetry
 */
import { useCallback, useEffect, useState } from 'react';
import type { SpineStatRow, VaultManifest } from '../components/widgets/vaultTypes';


/**
 * Memory stats come back keyed by the core's workspaceId (the lowercased vault
 * path), while the Pad walks manifests keyed by UUID. Looking the map up by
 * `manifest.id` therefore never hit, and EVERY tile rendered its RAM footprint
 * as "—" — the stat looked unimplemented rather than mis-keyed. Normalize both
 * sides to the same shape. The fallback branch of vault:memoryStats keys by
 * manifest.id instead, so the map carries both and the lookup tries both.
 */
export function normalizePath(p: string): string {
  return p.toLowerCase().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

/** What the Pad reads back. `ram` is null until the first tick — never a zeroed placeholder. */
export interface VaultPadTelemetry {
  ram: { usedGB: number; totalGB: number; pct: number } | null;
  /** normalizePath(vaultId | absolutePath) -> estimated bytes. Absent = not read yet, never 0. */
  vaultMemStats: Record<string, number>;
  /** manifest.id -> spine rows. Absent = the read failed or has not run; the tile shows "…". */
  spineStatsByVault: Record<string, SpineStatRow[]>;
}

/**
 * Polls the Pad's live numbers.
 *
 * @param manifests - Every vault currently on the Pad, sandboxes included
 * @param dwActive - Whether DocWatch is ingesting; human-vault stats follow it
 * @returns The three live readouts, each empty/null until its first successful read
 */
export function useVaultPadTelemetry(
  manifests: VaultManifest[],
  dwActive: boolean,
): VaultPadTelemetry {
  const [ram, setRam] = useState<{ usedGB: number; totalGB: number; pct: number } | null>(null);
  const [vaultMemStats, setVaultMemStats] = useState<Record<string, number>>({}); // vaultId -> estimatedBytes
  const [spineStatsByVault, setSpineStatsByVault] = useState<Record<string, SpineStatRow[]>>({});

  // ── RAM polling ───────────────────────────────────────────────────────────────
  useEffect(() => {
    const fetchRam = async () => {
      const m = await window.mnemo.metrics.get();
      if (!m) return;
      const usedGB  = m.memUsedBytes  ? +(m.memUsedBytes  / 1024 ** 3).toFixed(1)
                                      : +((m.memUsed / 100) * m.memTotal).toFixed(1);
      const totalGB = m.memTotal ?? 0;
      const pct     = Math.round((usedGB / totalGB) * 100);
      // Same bail-out as the mem-stats poll: unchanged readout → no re-render.
      setRam(prev => (prev && prev.usedGB === usedGB && prev.totalGB === totalGB) ? prev : { usedGB, totalGB, pct });
    };
    fetchRam();
    const id = setInterval(fetchRam, 5000);
    return () => clearInterval(id);
  }, []);

  // ── Per-vault memory stats polling ────────────────────────────────────────────────────────
  useEffect(() => {
    const fetchMemStats = async () => {
      const res = await window.mnemo.vault.memoryStats();
      if (!res?.success || !res.stats) return;
      const byId: Record<string, number> = {};
      for (const s of res.stats) byId[normalizePath(s.vaultId)] = s.estimatedBytes;
      // Bail when identical: this poll fires every 8s and a fresh object would
      // re-render the WHOLE tile grid even with nothing to show — the "everything
      // feels a bit laggy" tax on an idle Pad.
      setVaultMemStats(prev => {
        const pk = Object.keys(prev), nk = Object.keys(byId);
        if (pk.length === nk.length && nk.every(k => prev[k] === byId[k])) return prev;
        return byId;
      });
    };
    fetchMemStats();
    const id = setInterval(fetchMemStats, 8000);
    return () => clearInterval(id);
  }, []);

  /**
   * Reads spine stats for a set of vaults into the map.
   *
   * Keyed by absolutePath, NOT displayName: the main-side lookup matches on the
   * vault PATH, and only an app sandbox's displayName happens to equal its folder
   * slug. A human vault's displayName is free-form ("Pensées" living in
   * journal-personnel/pensees), so it matched nothing and warned on every tick.
   *
   * This query is a GROUP BY over the whole chronicle table — a full scan per
   * vault. It is deliberately NOT run for every vault on a timer; see the two
   * callers below for who pays it and when.
   */
  const readSpineStats = useCallback(async (targets: VaultManifest[], isCancelled: () => boolean) => {
    if (targets.length === 0) return;
    const entries = await Promise.all(targets.map(async m => {
      try {
        const res = await window.mnemo.vault.spineStats(m.absolutePath);
        // Only a SUCCESSFUL read updates the map. A failure must leave the
        // entry absent → the metric resolves to null → the tile shows "…".
        // Mapping a failure to [] would render an indistinguishable fake 0.
        return res?.success ? ([m.id, res.stats ?? []] as const) : null;
      } catch (err) {
        console.warn(`[useVaultPadTelemetry] spineStats read failed for ${m.id}:`, err);
        return null;
      }
    }));
    if (isCancelled()) return;
    const ok = entries.filter((e): e is NonNullable<typeof e> => e !== null);
    if (ok.length > 0) setSpineStatsByVault(prev => ({ ...prev, ...Object.fromEntries(ok) }));
  }, []);

  // ── App-sandbox spine stats (8s) ──────────────────────────────────────────
  // Polled, NOT sampled once at load: an app declares its tile at boot but
  // ingests its chronicles asynchronously a few seconds later. A mount-only
  // read caught the vault while it was still empty and froze every app metric
  // at 0 until a manual refresh — which read as "my apps write nothing".
  // Only the sandboxes are on this timer: they are few, and they are the ones
  // that change while you watch.
  useEffect(() => {
    const apps = manifests.filter(m => m.appSandbox);
    if (apps.length === 0) return;
    let cancelled = false;
    const tick = () => readSpineStats(apps, () => cancelled);
    tick();
    const id = setInterval(tick, 8000);
    return () => { cancelled = true; clearInterval(id); };
  }, [manifests, readSpineStats]);

  // ── Human-vault spine stats — once, then only while DocWatch is working ────
  // These carry the chronicle count and the indexing gauge, and there are many of
  // them. Putting them on the 8s timer meant a full table scan per vault every 8
  // seconds, forever — a fan spinning up over numbers that had not moved. But the
  // numbers only CAN move while the ingestion pipeline runs, and the footer
  // already knows when that is. So: read once when the pad learns its vaults,
  // then follow dwActive. When it goes quiet, the effect re-runs one last time
  // and lands the final count.
  useEffect(() => {
    const human = manifests.filter(m => !m.appSandbox);
    if (human.length === 0) return;
    let cancelled = false;
    const tick = () => readSpineStats(human, () => cancelled);
    tick();
    if (!dwActive) return () => { cancelled = true; };
    const id = setInterval(tick, 8000);
    return () => { cancelled = true; clearInterval(id); };
  }, [manifests, dwActive, readSpineStats]);

  return { ram, vaultMemStats, spineStatsByVault };
}
