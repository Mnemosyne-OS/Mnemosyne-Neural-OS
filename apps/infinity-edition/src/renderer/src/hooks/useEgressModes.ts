// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useEgressModes — the strict mode and the content-inspection mode of the
 * diagnostic port (doc 284 lot 7, §3.2), as main holds them: read once, then
 * followed through `egress:modesChanged` (the inspection ends by itself).
 *
 * Three states, never collapsed: `loading`, `error`, `read`.
 *
 * @module hooks/useEgressModes
 */
import { useCallback, useEffect, useState } from 'react';
import { withIpcTimeout } from '../lib/ipcTimeout';

export type EgressModesData = NonNullable<Awaited<ReturnType<typeof window.mnemo.egress.modes>>['data']>;
type SetModesRequest = Parameters<typeof window.mnemo.egress.setModes>[0];

export type EgressModesReading =
  | { kind: 'loading' }
  | { kind: 'error'; error: string }
  | { kind: 'read'; modes: EgressModesData };

/**
 * The modes, followed live, `set` to change one (resolves to the error to
 * show, or null), and `retry` to read them again after a failed read.
 */
export function useEgressModes(): { reading: EgressModesReading; set: (req: SetModesRequest) => Promise<string | null>; retry: () => void } {
  const [reading, setReading] = useState<EgressModesReading>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    withIpcTimeout(window.mnemo.egress.modes(), 'egress.modes')
      .then((r) => {
        if (!alive) return;
        if (r?.success && r.data) setReading({ kind: 'read', modes: r.data });
        else setReading({ kind: 'error', error: r?.error ?? 'UNREADABLE' });
      })
      .catch((err: unknown) => { if (alive) setReading({ kind: 'error', error: err instanceof Error ? err.message : String(err) }); });
    const off = window.mnemo.egress.onModesChanged((modes) => { if (alive) setReading({ kind: 'read', modes }); });
    return () => { alive = false; off(); };
  }, [attempt]);

  const retry = useCallback(() => { setReading({ kind: 'loading' }); setAttempt((n) => n + 1); }, []);

  const set = useCallback(async (req: SetModesRequest): Promise<string | null> => {
    try {
      const r = await withIpcTimeout(window.mnemo.egress.setModes(req), 'egress.setModes');
      if (r?.success && r.data) { setReading({ kind: 'read', modes: r.data }); return null; }
      return r?.error ?? 'WRITE_FAILED';
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
  }, []);

  return { reading, set, retry };
}
