// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useMediaKey — the per-run key every `mnemo-media://` URL carries (doc 174 §6).
 *
 * Asked once per window life and shared: it does not change while the app
 * runs. Three states, never two: `null` while asking, the key, or the error.
 *
 * @module components/widgets/explorer/useMediaKey
 */
import { useEffect, useState } from 'react';
import { withIpcTimeout } from '../../../lib/ipcTimeout';

let cached: string | null = null;
let inflight: Promise<string> | null = null;

function ask(): Promise<string> {
  if (cached) return Promise.resolve(cached);
  if (!inflight) {
    inflight = withIpcTimeout(window.mnemo.explorer.mediaKey(), 'explorer.mediaKey')
      .then(res => {
        if (!res?.success || !res.data?.key) throw new Error(res?.error ?? 'no media key');
        cached = res.data.key;
        return cached;
      })
      .finally(() => { inflight = null; });
  }
  return inflight;
}

export function useMediaKey(): { key: string | null; error: string | null } {
  const [key, setKey] = useState<string | null>(cached);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (key) return;
    let alive = true;
    ask().then(
      k => { if (alive) setKey(k); },
      err => {
        console.error('[Explorer] media key unavailable:', err);
        if (alive) setError(err instanceof Error ? err.message : String(err));
      },
    );
    return () => { alive = false; };
  }, [key]);
  return { key, error };
}
