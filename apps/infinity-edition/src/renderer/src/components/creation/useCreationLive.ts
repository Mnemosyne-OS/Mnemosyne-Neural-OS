// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCreationLive — the Création screen's live state: main's snapshot, then
 * every event folded in (creationLiveModel.applyLiveEvent).
 *
 * The events are listened to BEFORE the snapshot is asked, and kept aside
 * until it arrives: an event sent in between is never lost. A gap in their
 * numbers asks for the snapshot again; a snapshot that cannot be read is asked
 * again a little later. Streamed pieces are also counted over time, for the
 * speed the screen shows.
 *
 * 🪤 Every flag of a mount lives INSIDE the effect, never in a ref: under
 * React.StrictMode (the dev app) the effect runs, is torn down and runs again,
 * and a ref shared by the two runs left the second one waiting on the first
 * one's answer, which its own teardown threw away. The screen then read
 * « reading… » forever (cold review of 01/12, measured with StrictMode).
 *
 * @module components/creation/useCreationLive
 */
import { useEffect, useRef, useState } from 'react';
import type { LiveEvent, LiveSnapshot } from '../../../../shared/types/creation/creationLive';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { applyLiveEvent, rateOf } from './creationLiveModel';

/** Speed samples kept: the last few seconds are enough. */
const SAMPLES_KEEP = 120;
/** Events kept aside while the snapshot is asked; past this many, the snapshot alone catches up. */
const PENDING_KEEP = 5_000;
/** How long before a snapshot that could not be read is asked again. */
const RETRY_MS = 3_000;

/** What the screen reads: null until main's snapshot arrives, then kept current by the events. */
export interface CreationLive {
  snap: LiveSnapshot | null;
  /** The snapshot could not be read (it is asked again). */
  error: string | null;
  /** Streamed pieces per second over the last seconds, or null. */
  rate: number | null;
}

/** Folds events in order; stops at the first gap. */
function fold(events: readonly LiveEvent[], base: LiveSnapshot): { snap: LiveSnapshot; gap: boolean } {
  let s = base;
  for (const e of events) {
    const r = applyLiveEvent(s, e);
    if (r.gap) return { snap: s, gap: true };
    s = r.snap;
  }
  return { snap: s, gap: false };
}

/**
 * Follows the creation jobs while the screen is mounted. It only reads: no
 * job starts or stops from here, and unmounting it leaves the job running.
 */
export function useCreationLive(): CreationLive {
  const [snap, setSnap] = useState<LiveSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rate, setRate] = useState<number | null>(null);
  /** Kept across mounts on purpose: a speed measured before a remount is still the speed. */
  const samples = useRef<{ at: number; pieces: number }[]>([]);

  useEffect(() => {
    // This run's own state: a second StrictMode run starts from nothing, as a real mount does.
    let alive = true;
    let asking = false;
    let base: LiveSnapshot | null = null;
    let pending: LiveEvent[] = [];
    let retry = 0;

    const ask = (): void => {
      if (asking || !alive) return;
      asking = true;
      withIpcTimeout(window.mnemo.creation.live(), 'creation.live')
        .then((res) => {
          if (!alive) return;
          if (!res.success || !res.data) throw new Error(res.error ?? 'CREATION_LIVE_UNREADABLE');
          const answer = res.data;
          const waiting = pending.filter((e) => e.seq > answer.seq);
          pending = [];
          const out = fold(waiting, answer);
          base = out.snap;
          setSnap(out.snap);
          setError(null);
          // A hole even after the snapshot (an event dropped on the way): ask once more.
          if (out.gap) queueMicrotask(ask);
        })
        .catch((err: unknown) => {
          console.error('[CREATION] the live state could not be read:', err);
          if (!alive) return;
          setError(err instanceof Error ? err.message : String(err));
          retry = window.setTimeout(ask, RETRY_MS);
        })
        .finally(() => { asking = false; });
    };

    const off = window.mnemo.creation.onEvent((e) => {
      if (e.type === 'stream') {
        samples.current.push({ at: Date.now(), pieces: e.pieces });
        if (samples.current.length > SAMPLES_KEEP) samples.current.splice(0, samples.current.length - SAMPLES_KEEP);
      }
      if (asking || !base) {
        pending.push(e);
        if (pending.length > PENDING_KEEP) pending = pending.slice(-PENDING_KEEP);
        return;
      }
      const r = applyLiveEvent(base, e);
      if (r.gap) { pending.push(e); ask(); return; }
      if (r.snap === base) return;
      base = r.snap;
      setSnap(r.snap);
    });
    ask();

    // The speed line, once a second: from the samples, never from a guess.
    const tick = window.setInterval(() => {
      const r = rateOf(samples.current, Date.now());
      setRate((prev) => (prev === r ? prev : r));
    }, 1_000);

    return () => {
      alive = false;
      off();
      window.clearInterval(tick);
      window.clearTimeout(retry);
    };
  }, []);

  return { snap, error, rate };
}
