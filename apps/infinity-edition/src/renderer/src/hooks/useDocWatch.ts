// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useDocWatch.ts — React hook for real-time DocWatch observability
 *
 * Subscribes to DocWatch events via the mnemo.docwatch.onEvent preload.
 * Maintains a circular feed of the last N events + ingestion stats.
 *
 * @usage
 *   const { events, lastEvent, isActive, stats, clearEvents } = useDocWatch({ vaultId });
 */
import { useState, useEffect, useCallback, useRef } from 'react';

export interface DocWatchEvent {
  type:         'detected' | 'skipped' | 'embedding' | 'indexing' | 'ingested' | 'deleted' | 'error';
  vaultId:      string;
  vaultName:    string;
  fileName:     string;
  filePath:     string;
  sizeBytes?:   number;
  vectorDim?:   number;
  chronicleId?: string;
  message?:     string;
  timestamp:    string;
  /** [WATCHER-ERROR] 'watcher' = the vault's watcher itself died (the folder is
   *  no longer watched at all); 'file' (default) = one file's pipeline failed. */
  scope?: 'file' | 'watcher';
  /** [WATCHER-ERROR] The errno the failure ACTUALLY carries ('ENOSPC', 'EACCES'…),
   *  absent when it carries none. Naming a cause without it would be invented. */
  errorCode?: string;
}

export interface DocWatchStats {
  ingested: number;
  errors:   number;
  skipped:  number;
  lastFile: string;
}

const MAX_EVENTS = 50; // circular feed

interface UseDocWatchOptions {
  /** Filter on a specific vault (undefined = all vaults) */
  vaultId?: string;
  /** Max number of events kept (default: 50) */
  maxEvents?: number;
}

export function useDocWatch({ vaultId, maxEvents = MAX_EVENTS }: UseDocWatchOptions = {}) {
  const [events,      setEvents]      = useState<DocWatchEvent[]>([]);
  const [lastEvent,   setLastEvent]   = useState<DocWatchEvent | null>(null);
  const [isActive,    setIsActive]    = useState(false);
  const [engineAlive, setEngineAlive] = useState(false);
  const [stats,       setStats]       = useState<DocWatchStats>({
    ingested: 0, errors: 0, skipped: 0, lastFile: '',
  });

  const lastIngestTimeRef = useRef<number>(0);
  const activeTimerRef    = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearEvents = useCallback(() => setEvents([]), []);

  // Poll the engine status (every 5s)
  useEffect(() => {
    const checkEngine = async () => {
      try {
        const res = await window.mnemo.docwatch.isActive();
        setEngineAlive(res?.active ?? false);
      } catch (err) {
        // preload not ready yet (e.g. very early in boot) — logged, not surfaced,
        // since the next 5s poll will recover on its own.
        console.warn('[useDocWatch] engine status check failed:', err);
      }
    };
    checkEngine();
    const interval = setInterval(checkEngine, 5000);
    return () => clearInterval(interval);
  }, []);

  // Replay buffered events on mount
  // Solves the issue: events arrived during boot before the component exists
  useEffect(() => {
    const replay = async () => {
      try {
        const res = await window.mnemo.docwatch.getRecentEvents(maxEvents);
        if (!res?.events?.length) return;
        const evts = (res.events as DocWatchEvent[]).filter(
          e => !vaultId || e.vaultId === vaultId
        );
        if (evts.length === 0) return;
        setEvents(evts.slice().reverse()); // most recent first
        setLastEvent(evts[evts.length - 1] ?? null);
        // Recompute stats from history
        const newStats = { ingested: 0, errors: 0, skipped: 0, lastFile: '' };
        for (const e of evts) {
          if (e.type === 'ingested') { newStats.ingested++; newStats.lastFile = e.fileName; }
          else if (e.type === 'error')   newStats.errors++;
          else if (e.type === 'skipped') newStats.skipped++;
        }
        setStats(newStats);
      } catch (err) {
        // preload not ready yet — logged, not surfaced; the buffered-event replay
        // is a best-effort catch-up, not something the user needs to see fail.
        console.warn('[useDocWatch] event replay failed:', err);
      }
    };
    replay();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vaultId]); // only on mount and when vaultId changes

  useEffect(() => {
    const stop = window.mnemo.docwatch.onEvent((evt: DocWatchEvent) => {
      if (vaultId && evt.vaultId !== vaultId) return;

      setLastEvent(evt);
      setEvents(prev => [evt, ...prev].slice(0, maxEvents));

      // Accumulate stats locally (no IPC re-fetch on every event)
      if (evt.type === 'ingested') {
        setStats(s => ({ ...s, ingested: s.ingested + 1, lastFile: evt.fileName }));
      } else if (evt.type === 'error') {
        setStats(s => ({ ...s, errors: s.errors + 1 }));
      } else if (evt.type === 'skipped') {
        setStats(s => ({ ...s, skipped: s.skipped + 1 }));
      }

      // "In progress" indicator for 4s after the last event
      setIsActive(true);
      lastIngestTimeRef.current = Date.now();
      if (activeTimerRef.current) clearTimeout(activeTimerRef.current);
      activeTimerRef.current = setTimeout(() => {
        setIsActive(false);
        activeTimerRef.current = null;
      }, 4000);
    });

    return () => {
      stop?.();
      if (activeTimerRef.current) clearTimeout(activeTimerRef.current);
    };
  }, [vaultId, maxEvents]);

  /** Reloads stats from the main process (useful on mount). */
  const refreshStats = useCallback(async () => {
    try {
      const res = await window.mnemo.docwatch.getStats(vaultId);
      if (res?.success && res.stats) {
        const s = vaultId ? res.stats[vaultId] : Object.values(res.stats)[0];
        if (s) setStats(s as DocWatchStats);
      }
    } catch (err) {
      console.warn('[useDocWatch] refreshStats failed:', err);
    }
  }, [vaultId]);

  return { events, lastEvent, isActive, engineAlive, stats, clearEvents, refreshStats };
}
