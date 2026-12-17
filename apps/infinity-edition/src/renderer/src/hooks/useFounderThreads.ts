// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useFounderThreads — the conversations with the founder, as main keeps them
 * (doc 101 §14).
 *
 * Main listens to the gate and pushes `feedback:threadsChanged`; this reads the
 * file once on mount and then follows the pushes. It never asks the gate on its
 * own: a window that polls is a window that only listens while it is open.
 *
 * Three states, never two: `view === null` is "not read yet", `error` is "the
 * disk read failed", and a view whose `error` is set is "the last check against
 * the gate failed, this is what we had".
 *
 * @module hooks/useFounderThreads
 */
import { useEffect, useState } from 'react';

/** How long the first read may take before the window says it could not read. */
const READ_TIMEOUT_MS = 15_000;

/** The conversations as main keeps them, followed live; never asks the gate. */
export function useFounderThreads(): { view: FounderThreadsView | null; error: string | null } {
  const [view, setView] = useState<FounderThreadsView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      if (alive) setError((prev) => prev ?? 'IPC_TIMEOUT');
    }, READ_TIMEOUT_MS);
    window.mnemo.feedback.threads()
      .then((res) => {
        if (!alive) return;
        clearTimeout(timer);
        if (res.success && res.data) { setView(res.data); setError(null); }
        else setError(res.error ?? 'READ_FAILED');
      })
      .catch((err: unknown) => {
        if (!alive) return;
        clearTimeout(timer);
        console.warn('[useFounderThreads] read failed:', err);
        setError(err instanceof Error ? err.message : String(err));
      });
    const stop = window.mnemo.feedback.onThreadsChanged((next) => {
      if (!alive) return;
      setView(next);
      setError(null);
    });
    return () => { alive = false; clearTimeout(timer); stop(); };
  }, []);

  return { view, error };
}
