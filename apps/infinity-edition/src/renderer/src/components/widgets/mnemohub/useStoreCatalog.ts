// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useStoreCatalog — the store's card list and the signed catalog it starts from.
 *
 * Loads the server-driven, signed catalog (verified in main) once on mount and
 * owns the card list the widget reconciles with what is installed. Extracted
 * from MnemohubWidget.
 *
 * @module mnemohub/useStoreCatalog
 */
import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { mapCatalogApp, type AppItem, type CatalogApp } from './appCatalog';

export function useStoreCatalog(): {
  apps: AppItem[];
  setApps: Dispatch<SetStateAction<AppItem[]>>;
  catalogLoading: boolean;
  /**
   * True when the catalog could not be read: the gate unreachable with no
   * cached copy, or a refused read. Surfaces "can't reach the store" instead
   * of a silent empty grid.
   */
  catalogOffline: boolean;
  /**
   * Seconds spent waiting on the catalog. Not a progress bar — the fetch
   * exposes no progress to measure — just the honest "yes, still going" after
   * the point where a silent spinner starts to look stuck.
   */
  catalogSeconds: number;
} {
  const [apps, setApps] = useState<AppItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState<boolean>(true);
  const [catalogOffline, setCatalogOffline] = useState<boolean>(false);
  const [catalogSeconds, setCatalogSeconds] = useState(0);

  useEffect(() => {
    if (!catalogLoading) return;
    const started = Date.now();
    const id = setInterval(() => setCatalogSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(id);
  }, [catalogLoading]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await window.mnemo.catalog.get();
        if (!active) return;
        if (res.success && res.data) {
          const catalog = res.data.apps.map((a) => mapCatalogApp(a as CatalogApp));
          const catalogIds = new Set(catalog.map(a => a.id));
          // 🚨 Keep the LOCAL cards the installed sync already built. Replacing
          // the whole list wiped them until the next 4 s tick, so a Memory
          // Packs tab holding only linked packs flashed « no pack listed ».
          setApps(prev => [...catalog, ...prev.filter(a => a.local && !catalogIds.has(a.id))]);
          // source 'empty' = the gate was unreachable AND no last-good cache existed.
          // A genuinely empty (but reachable) catalog reports source 'network', so this
          // reliably means "offline / gate down", never a real empty catalog.
          setCatalogOffline(res.data.apps.length === 0 && res.data.source === 'empty');
        } else {
          // A refused read is not an empty store: without this the grid fell
          // through to the "Build on Mnemosyne" hero, as if nothing existed.
          console.error('[MnemoHub] Catalog read refused:', res.error);
          setCatalogOffline(true);
        }
      } catch (err) {
        console.error('[MnemoHub] Error loading catalog:', err);
        if (active) setCatalogOffline(true);
      } finally {
        if (active) setCatalogLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  return { apps, setApps, catalogLoading, catalogOffline, catalogSeconds };
}
