// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useEgressPort — the diagnostic port's switch (doc 284 lot 5), as main holds
 * it: read once, then followed through `egress:portChanged`.
 *
 * Three states, never collapsed: `loading`, `error` (the switch could not be
 * read: shown as such, never as « closed »), and `read`.
 *
 * An error is not kept for the whole session: while the switch is unread, it
 * is read again every {@link EGRESS_PORT_RETRY_MS}, so the title-bar pill comes
 * back by itself when main answers (doc 284 §11.2).
 *
 * @module hooks/useEgressPort
 */
import { useCallback, useEffect, useState } from 'react';
import { withIpcTimeout } from '../lib/ipcTimeout';

/** The switch as main stores it: open or closed, and when it last changed. */
export interface EgressPortState { enabled: boolean; changedAt: string | null }

/** How long an unread switch waits before it is read again. */
export const EGRESS_PORT_RETRY_MS = 15_000;

/** What the renderer knows of the switch: still loading, unreadable, or read. */
export type EgressPortReading =
  | { kind: 'loading' }
  | { kind: 'error'; error: string }
  | { kind: 'read'; state: EgressPortState };

/** The switch, followed live, and `set` to flip it (resolves to the error to show, or null). */
export function useEgressPort(): { reading: EgressPortReading; set: (enabled: boolean) => Promise<string | null> } {
  const [reading, setReading] = useState<EgressPortReading>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    withIpcTimeout(window.mnemo.egress.portStatus(), 'egress.portStatus')
      .then((r) => {
        if (!alive) return;
        if (r?.success && r.data) setReading({ kind: 'read', state: r.data });
        else setReading({ kind: 'error', error: r?.error ?? 'UNREADABLE' });
      })
      .catch((err: unknown) => { if (alive) setReading({ kind: 'error', error: err instanceof Error ? err.message : String(err) }); });
    const off = window.mnemo.egress.onPortChanged((state) => { if (alive) setReading({ kind: 'read', state }); });
    return () => { alive = false; off(); };
  }, [attempt]);

  // An unread switch is read again: one timer per error, cleared when the state changes or the hook leaves.
  const unread = reading.kind === 'error';
  useEffect(() => {
    if (!unread) return undefined;
    const timer = setTimeout(() => setAttempt((n) => n + 1), EGRESS_PORT_RETRY_MS);
    return () => clearTimeout(timer);
  }, [unread, attempt]);

  /** Flips the switch; returns the error to show, or null. */
  const set = useCallback(async (enabled: boolean): Promise<string | null> => {
    try {
      const r = await withIpcTimeout(window.mnemo.egress.portSet({ enabled }), 'egress.portSet');
      if (r?.success && r.data) { setReading({ kind: 'read', state: r.data }); return null; }
      return r?.error ?? 'WRITE_FAILED';
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
  }, []);

  return { reading, set };
}
