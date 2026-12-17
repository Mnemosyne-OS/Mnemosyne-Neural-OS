// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useIngestQueue — live view of the sequential per-folder ingest line.
 *
 * [QUEUE] DocWatch executes bulk catch-ups one FOLDER at a time (global FIFO,
 * see core docwatch-engine). This hook mirrors that line for the renderer:
 * hydrate once from the main-process snapshot (a line formed before this
 * component mounted would otherwise be invisible), then follow push events.
 * Every event carries the FULL snapshot, so state is replaced, never
 * reconciled.
 *
 * @module hooks/useIngestQueue
 */
import { useEffect, useState } from 'react';

/**
 * @param vaultId Restrict the returned entries to one vault (the vault panel);
 *                omit for the global line (title bar).
 */
export function useIngestQueue(vaultId?: string): IngestQueueEntry[] {
  const [entries, setEntries] = useState<IngestQueueEntry[]>([]);

  useEffect(() => {
    let disposed = false;
    window.mnemo?.docwatch?.getQueue?.()
      .then(res => {
        if (!disposed && res?.success && res.data) setEntries(res.data.entries);
      })
      .catch(err => console.error('[useIngestQueue] snapshot failed:', err));
    const unsub = window.mnemo?.docwatch?.onQueue?.(evt => {
      if (!disposed) setEntries(evt.entries);
    });
    return () => {
      disposed = true;
      unsub?.();
    };
  }, []);

  return vaultId ? entries.filter(e => e.vaultId === vaultId) : entries;
}
