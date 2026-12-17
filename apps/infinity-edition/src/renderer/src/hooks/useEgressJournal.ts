// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useEgressJournal — the network journal as the person's own screen reads it
 * (doc 284 §12.4): one read of a window, re-read while someone is looking.
 *
 * Three states, never collapsed: `loading`, `error`, `ready`. A re-read that
 * fails after a first success keeps the last data and says the error beside
 * it: a journal that was read does not turn into an empty one.
 *
 * It re-reads every {@link EGRESS_REFRESH_MS} while the document is visible,
 * and never while it is hidden.
 *
 * @module hooks/useEgressJournal
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { withIpcTimeout } from '../lib/ipcTimeout';
import type { EgressScreenData, EgressWindowMinutes } from '../lib/egressView';

export const EGRESS_REFRESH_MS = 30_000;

export type EgressJournalState =
  | { kind: 'loading' }
  | { kind: 'error'; error: string }
  | { kind: 'ready'; data: EgressScreenData; staleError: string | null };

export interface EgressJournal {
  state: EgressJournalState;
  minutes: EgressWindowMinutes;
  setMinutes: (m: EgressWindowMinutes) => void;
  /** Reads again now. */
  refresh: () => void;
  /** True while a read is in flight. */
  reading: boolean;
}

/**
 * The journal over the chosen window. `enabled` false reads nothing (a panel that is not on screen).
 * `refreshMs` paces the re-reads: the live map of the Journaux reads faster than Settings.
 */
export function useEgressJournal(enabled = true, refreshMs: number = EGRESS_REFRESH_MS): EgressJournal {
  const [state, setState] = useState<EgressJournalState>({ kind: 'loading' });
  const [minutes, setMinutesState] = useState<EgressWindowMinutes>(60);
  const [reading, setReading] = useState(false);
  const [tick, setTick] = useState(0);
  /** The window last asked for, read by `setMinutes` without waiting for a render. */
  const chosen = useRef<EgressWindowMinutes>(60);
  /** The read that is out (0: none): a timed re-read waits for it instead of cancelling it. */
  const inFlight = useRef(0);

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    setReading(true);
    const readId = inFlight.current + 1;
    inFlight.current = readId;
    withIpcTimeout(window.mnemo.egress.read({ minutes }), 'egress.read')
      .then((r) => {
        if (cancelled) return;
        if (r?.success && r.data) {
          setState({ kind: 'ready', data: r.data, staleError: null });
        } else {
          const error = r?.error ?? 'UNREADABLE';
          setState((prev) => (prev.kind === 'ready' ? { ...prev, staleError: error } : { kind: 'error', error }));
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const error = err instanceof Error ? err.message : String(err);
        setState((prev) => (prev.kind === 'ready' ? { ...prev, staleError: error } : { kind: 'error', error }));
      })
      .finally(() => {
        if (inFlight.current === readId) inFlight.current = 0;
        if (!cancelled) setReading(false);
      });
    return () => { cancelled = true; };
  }, [enabled, minutes, tick]);

  useEffect(() => {
    if (!enabled) return undefined;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible' && inFlight.current === 0) setTick((n) => n + 1);
    }, refreshMs);
    return () => clearInterval(timer);
  }, [enabled, refreshMs]);

  const refresh = useCallback(() => setTick((n) => n + 1), []);
  const setMinutes = useCallback((m: EgressWindowMinutes) => {
    // The window already chosen: nothing to read again, and nothing to blank
    // (the read effect would not run, the view would wait on « reading » for a tick).
    if (m === chosen.current) return;
    chosen.current = m;
    // Another window is another read: the old lines are not shown under the new label.
    setState({ kind: 'loading' });
    setMinutesState(m);
  }, []);

  return { state, minutes, setMinutes, refresh, reading };
}
